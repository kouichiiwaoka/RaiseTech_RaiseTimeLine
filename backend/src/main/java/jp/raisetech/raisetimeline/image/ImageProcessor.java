package jp.raisetech.raisetimeline.image;

import com.drew.imaging.jpeg.JpegMetadataReader;
import com.drew.metadata.Metadata;
import com.drew.metadata.exif.ExifIFD0Directory;
import java.awt.Graphics2D;
import java.awt.geom.AffineTransform;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.Arrays;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.Semaphore;
import javax.imageio.IIOImage;
import javax.imageio.ImageIO;
import javax.imageio.ImageReader;
import javax.imageio.ImageWriteParam;
import javax.imageio.ImageWriter;
import javax.imageio.stream.ImageInputStream;
import javax.imageio.stream.ImageOutputStream;
import jp.raisetech.raisetimeline.error.ApiException;
import jp.raisetech.raisetimeline.error.ErrorResponse;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;

/**
 * 受け取った画像を確かめて、保存する形に書き直す（docs/design/technical-architecture.md「画像の保存」）。
 *
 * <p>種類はファイル名やContent-Typeではなく先頭のバイトで決める。寸法だけを先に読んで画素数を確かめてから展開し、
 * Exifの向きのとおりに回転・反転して書き直す。書き直しで撮影場所などの付加情報（ICCプロファイルを含む）は消える。
 * 展開した画像は1枚で最大320MBほど（16ビットの透過PNG）になり、向きを直す間は直した後の160MBも持つため、
 * 展開から書き出しまではアプリ全体で同時に1枚だけにする。
 */
@Component
public class ImageProcessor {

    public static final String JPEG = "image/jpeg";
    public static final String PNG = "image/png";
    /** 縦横の積の上限（docs/design/functional-specification.md「入力のルール」）。 */
    static final long MAX_PIXELS = 40_000_000L;
    static final float JPEG_QUALITY = 0.9f;

    private static final byte[] JPEG_MAGIC = {(byte) 0xFF, (byte) 0xD8, (byte) 0xFF};
    private static final byte[] PNG_MAGIC = {(byte) 0x89, 'P', 'N', 'G', '\r', '\n', 0x1A, '\n'};

    private static final org.slf4j.Logger log = org.slf4j.LoggerFactory.getLogger(ImageProcessor.class);

    private final Semaphore decoding = new Semaphore(1, true);

    public ImageProcessor() {
        // 展開の途中のデータを一時ファイルに書かない
        ImageIO.setUseCache(false);
    }

    /** 書き直した画像。width・heightは向きを直した後の寸法。 */
    public record Processed(byte[] data, String contentType, int width, int height) {}

    public Processed process(byte[] input) {
        String contentType = detect(input);
        ImageReader reader = reader(contentType);
        try (ImageInputStream in = ImageIO.createImageInputStream(new ByteArrayInputStream(input))) {
            reader.setInput(in, true, true);
            // 画素データの途中で切れたJPEGは、例外ではなく警告を出して残りを埋めて読むため、警告で見分ける。
            // 実際の写真によくある「マーカーの前の余分なバイト」などの警告では断らない
            AtomicBoolean cutOff = new AtomicBoolean();
            reader.addIIOReadWarningListener((source, warning) -> {
                if (warning != null && warning.toLowerCase(Locale.ROOT).contains("premature end")) {
                    cutOff.set(true);
                }
            });
            int width = reader.getWidth(0);
            int height = reader.getHeight(0);
            if ((long) width * height > MAX_PIXELS) {
                throw invalid("画像は4,000万画素までです");
            }
            int orientation = JPEG.equals(contentType) ? orientation(input) : 1;
            decoding.acquireUninterruptibly();
            try {
                BufferedImage source = reader.read(0);
                if (cutOff.get()) {
                    throw new IOException("画素データの途中で切れています");
                }
                BufferedImage upright = orient(source, orientation, PNG.equals(contentType));
                return new Processed(write(upright, contentType), contentType, upright.getWidth(), upright.getHeight());
            } finally {
                decoding.release();
            }
        } catch (IOException | RuntimeException e) {
            if (e instanceof ApiException api) {
                throw api;
            }
            // 壊れている、途中で切れているなど、読めない画像。想定外の不具合と見分けられるよう理由をログに残す
            log.info("画像を読み込めませんでした: {}", e.toString());
            throw invalid("画像を読み込めませんでした");
        } finally {
            reader.dispose();
        }
    }

    static String detect(byte[] input) {
        if (startsWith(input, JPEG_MAGIC)) {
            return JPEG;
        }
        if (startsWith(input, PNG_MAGIC)) {
            return PNG;
        }
        throw invalid("画像はJPEGかPNGにしてください");
    }

    /** Exifの向き（1〜8）。無い、範囲外、読めない場合は直さない（1）。 */
    static int orientation(byte[] jpeg) {
        try {
            Metadata metadata = JpegMetadataReader.readMetadata(new ByteArrayInputStream(jpeg));
            ExifIFD0Directory exif = metadata.getFirstDirectoryOfType(ExifIFD0Directory.class);
            if (exif == null || !exif.containsTag(ExifIFD0Directory.TAG_ORIENTATION)) {
                return 1;
            }
            int value = exif.getInt(ExifIFD0Directory.TAG_ORIENTATION);
            return value >= 1 && value <= 8 ? value : 1;
        } catch (Exception e) {
            return 1;
        }
    }

    /**
     * 向きのとおりに回転・反転した新しい画像を作る。元の(x, y)が表示の(x', y')に移る。
     * 5〜8は縦横が入れ替わる。PNGは透過を残し、JPEGはRGBにする。
     */
    static BufferedImage orient(BufferedImage source, int orientation, boolean keepAlpha) {
        int w = source.getWidth();
        int h = source.getHeight();
        // AffineTransformの引数は(m00, m10, m01, m11, m02, m12)。x' = m00*x + m01*y + m02、y' = m10*x + m11*y + m12
        AffineTransform t = switch (orientation) {
            case 2 -> new AffineTransform(-1, 0, 0, 1, w, 0);   // 左右の反転
            case 3 -> new AffineTransform(-1, 0, 0, -1, w, h);  // 180度
            case 4 -> new AffineTransform(1, 0, 0, -1, 0, h);   // 上下の反転
            case 5 -> new AffineTransform(0, 1, 1, 0, 0, 0);    // 左上と右下を結ぶ線で反転
            case 6 -> new AffineTransform(0, 1, -1, 0, h, 0);   // 時計回りに90度
            case 7 -> new AffineTransform(0, -1, -1, 0, h, w);  // 右上と左下を結ぶ線で反転
            case 8 -> new AffineTransform(0, -1, 1, 0, 0, w);   // 反時計回りに90度
            default -> new AffineTransform();
        };
        boolean swap = orientation >= 5;
        BufferedImage target = new BufferedImage(swap ? h : w, swap ? w : h,
                keepAlpha ? BufferedImage.TYPE_INT_ARGB : BufferedImage.TYPE_INT_RGB);
        Graphics2D g = target.createGraphics();
        try {
            g.drawImage(source, t, null);
        } finally {
            g.dispose();
        }
        return target;
    }

    private static byte[] write(BufferedImage image, String contentType) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        if (PNG.equals(contentType)) {
            if (!ImageIO.write(image, "png", out)) {
                throw new IOException("PNGを書き出せません");
            }
            return out.toByteArray();
        }
        ImageWriter writer = ImageIO.getImageWritersByFormatName("jpeg").next();
        try (ImageOutputStream ios = ImageIO.createImageOutputStream(out)) {
            writer.setOutput(ios);
            ImageWriteParam param = writer.getDefaultWriteParam();
            param.setCompressionMode(ImageWriteParam.MODE_EXPLICIT);
            param.setCompressionQuality(JPEG_QUALITY);
            writer.write(null, new IIOImage(image, null, null), param);
        } finally {
            writer.dispose();
        }
        return out.toByteArray();
    }

    private static ImageReader reader(String contentType) {
        Iterator<ImageReader> readers = ImageIO.getImageReadersByMIMEType(contentType);
        return readers.next();
    }

    private static boolean startsWith(byte[] input, byte[] magic) {
        return input.length >= magic.length && Arrays.equals(input, 0, magic.length, magic, 0, magic.length);
    }

    static ApiException invalid(String message) {
        return new ApiException(HttpStatus.BAD_REQUEST, "入力内容を確かめてください",
                List.of(new ErrorResponse.FieldError("images", message)));
    }
}
