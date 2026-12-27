package jp.raisetech.raisetimeline.image;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import javax.imageio.ImageIO;
import jp.raisetech.raisetimeline.error.ApiException;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.test.util.ReflectionTestUtils;

/** 画像の確かめと書き直し、保存先の鍵の確かめ（DBを使わない単体テスト）。 */
class ImageProcessorTest {

    final ImageProcessor processor = new ImageProcessor();

    /** 3x2の画像の(x, y)が、向きを直した後にどこへ移るか（Exifの定義）。 */
    static int[] moved(int orientation, int x, int y, int w, int h) {
        return switch (orientation) {
            case 2 -> new int[] {w - 1 - x, y};
            case 3 -> new int[] {w - 1 - x, h - 1 - y};
            case 4 -> new int[] {x, h - 1 - y};
            case 5 -> new int[] {y, x};
            case 6 -> new int[] {h - 1 - y, x};
            case 7 -> new int[] {h - 1 - y, w - 1 - x};
            case 8 -> new int[] {y, w - 1 - x};
            default -> new int[] {x, y};
        };
    }

    // 向き1〜8で、すべての画素が決まった位置へ移る
    @ParameterizedTest
    @ValueSource(ints = {1, 2, 3, 4, 5, 6, 7, 8})
    void 向きのとおりに画素が移る(int orientation) {
        int w = 3;
        int h = 2;
        BufferedImage src = TestImages.pattern(w, h, BufferedImage.TYPE_INT_RGB);
        BufferedImage out = ImageProcessor.orient(src, orientation, false);

        boolean swap = orientation >= 5;
        assertThat(out.getWidth()).isEqualTo(swap ? h : w);
        assertThat(out.getHeight()).isEqualTo(swap ? w : h);
        for (int y = 0; y < h; y++) {
            for (int x = 0; x < w; x++) {
                int[] p = moved(orientation, x, y, w, h);
                assertThat(out.getRGB(p[0], p[1])).as("向き%d (%d,%d)", orientation, x, y).isEqualTo(src.getRGB(x, y));
            }
        }
    }

    @Test
    void Exifの向き6のJPEGは縦横を入れ替えて付加情報を消す() throws Exception {
        byte[] input = TestImages.withExif(TestImages.jpeg(20, 10), 6, "SECRET-MARK");
        assertThat(ImageProcessor.orientation(input)).isEqualTo(6);

        ImageProcessor.Processed p = processor.process(input);
        assertThat(p.contentType()).isEqualTo(ImageProcessor.JPEG);
        assertThat(p.width()).isEqualTo(10);
        assertThat(p.height()).isEqualTo(20);
        assertThat(TestImages.contains(p.data(), "SECRET-MARK".getBytes(StandardCharsets.US_ASCII))).isFalse();
        assertThat(TestImages.contains(p.data(), "Exif".getBytes(StandardCharsets.US_ASCII))).isFalse();
        BufferedImage read = ImageIO.read(new ByteArrayInputStream(p.data()));
        assertThat(read.getWidth()).isEqualTo(10);
        assertThat(read.getHeight()).isEqualTo(20);
    }

    // 向きの上限
    @Test
    void Exifの向き8のJPEGも縦横を入れ替える() {
        ImageProcessor.Processed p = processor.process(TestImages.withExif(TestImages.jpeg(20, 10), 8, "x"));
        assertThat(p.width()).isEqualTo(10);
        assertThat(p.height()).isEqualTo(20);
    }

    @Test
    void 付加情報を読めなければ向きは1とする() {
        assertThat(ImageProcessor.orientation(new byte[] {1, 2, 3})).isEqualTo(1);
    }

    // 量子化表（DQT）の先頭は、標準の値16を品質に応じて縮めたもの。品質0.9なら3、ImageIOの既定の0.75なら8
    @Test
    void JPEGは決めた品質で書き出す() {
        byte[] input = TestImages.jpeg(20, 10);
        assertThat(firstQuantizer(input)).isEqualTo(8);
        assertThat(firstQuantizer(processor.process(input).data())).isEqualTo(3);
    }

    /** DQTの印（FF DB）の後ろの、長さ2バイトと表の番号1バイトの次にある値。 */
    static int firstQuantizer(byte[] jpeg) {
        for (int i = 0; i + 5 < jpeg.length; i++) {
            if (jpeg[i] == (byte) 0xFF && jpeg[i + 1] == (byte) 0xDB) {
                return jpeg[i + 5] & 0xFF;
            }
        }
        throw new IllegalStateException("DQTが見つかりません");
    }

    @Test
    void 展開の途中のデータを一時ファイルに書かない設定にする() {
        ImageIO.setUseCache(true);
        new ImageProcessor();
        assertThat(ImageIO.getUseCache()).isFalse();
    }

    // 展開した画像は大きいため、メモリを使い切らないよう1枚ずつ扱う
    @Test
    void ほかの画像を展開している間は待ち終わったら続ける() throws Exception {
        Semaphore decoding = (Semaphore) ReflectionTestUtils.getField(processor, "decoding");
        byte[] input = TestImages.jpeg(20, 10);
        decoding.acquire();
        CompletableFuture<ImageProcessor.Processed> waiting = CompletableFuture.supplyAsync(() -> processor.process(input));
        try {
            assertThatThrownBy(() -> waiting.get(500, TimeUnit.MILLISECONDS)).isInstanceOf(TimeoutException.class);
        } finally {
            decoding.release();
        }
        assertThat(waiting.get(10, TimeUnit.SECONDS).width()).isEqualTo(20);
        assertThat(decoding.availablePermits()).isEqualTo(1);
    }

    // 範囲外の向きは直さない
    @ParameterizedTest
    @ValueSource(ints = {0, 9})
    void 範囲外の向きは直さずに通す(int orientation) {
        ImageProcessor.Processed p = processor.process(TestImages.withExif(TestImages.jpeg(20, 10), orientation, "x"));
        assertThat(p.width()).isEqualTo(20);
        assertThat(p.height()).isEqualTo(10);
    }

    @Test
    void 壊れたExifは直さずに通す() {
        byte[] input = TestImages.withExif(TestImages.jpeg(20, 10), 6, "x");
        input[6] = 'X'; // "Exif"の印を壊す
        assertThat(ImageProcessor.orientation(input)).isEqualTo(1);
        assertThat(processor.process(input).width()).isEqualTo(20);
    }

    @Test
    void PNGは透過を残してPNGのまま書き直す() throws Exception {
        BufferedImage src = TestImages.pattern(4, 3, BufferedImage.TYPE_INT_ARGB);
        src.setRGB(0, 0, 0x00000000);
        ImageProcessor.Processed p = processor.process(TestImages.encode(src, "png"));
        assertThat(p.contentType()).isEqualTo(ImageProcessor.PNG);
        BufferedImage read = ImageIO.read(new ByteArrayInputStream(p.data()));
        assertThat(read.getRGB(0, 0) >>> 24).isZero();
        assertThat(read.getRGB(1, 1)).isEqualTo(src.getRGB(1, 1));
    }

    @Test
    void 種類は中身で決め画像でなければ400() {
        assertInvalid(new byte[] {1, 2, 3}, "画像はJPEGかPNGにしてください");
        assertInvalid("GIF89a......".getBytes(StandardCharsets.US_ASCII), "画像はJPEGかPNGにしてください");
        assertInvalid(new byte[0], "画像はJPEGかPNGにしてください");
    }

    @Test
    void 途中で切れたPNGは400() {
        byte[] png = TestImages.png(50, 50);
        assertInvalid(java.util.Arrays.copyOf(png, png.length / 2), "画像を読み込めませんでした");
    }

    @Test
    void 画素データの途中で切れたJPEGは400() {
        assertInvalid(TestImages.truncatedJpeg(200, 200), "画像を読み込めませんでした");
    }

    // CMYKのJPEGはImageIOで読めるため受け付け、RGBのJPEGに書き直す
    @Test
    void CMYKのJPEGはRGBのJPEGに書き直して受け付ける() throws Exception {
        ImageProcessor.Processed p = processor.process(TestImages.cmykJpeg(20, 10));
        assertThat(p.contentType()).isEqualTo(ImageProcessor.JPEG);
        assertThat(p.width()).isEqualTo(20);
        assertThat(p.height()).isEqualTo(10);
        BufferedImage read = ImageIO.read(new ByteArrayInputStream(p.data()));
        assertThat(read.getRaster().getNumBands()).isEqualTo(3);
    }

    // 画素データが揃っていて終わりの印（EOI）だけが無いものは、欠けが無いため受け付ける
    @Test
    void 終わりの印だけが無いJPEGは受け付ける() {
        byte[] jpeg = TestImages.jpeg(200, 200);
        assertThat(processor.process(java.util.Arrays.copyOf(jpeg, jpeg.length - 2)).width()).isEqualTo(200);
    }

    // 途中切れの扱いで、正常な画像や終わりの後ろに余りがある画像まで断らない
    @Test
    void 正常なJPEGと終わりの後ろに余りがあるJPEGは受け付ける() {
        assertThat(processor.process(TestImages.jpeg(200, 200)).width()).isEqualTo(200);
        assertThat(processor.process(TestImages.withExif(TestImages.jpeg(200, 100), 1, "x")).width()).isEqualTo(200);
        byte[] jpeg = TestImages.jpeg(200, 200);
        byte[] padded = java.util.Arrays.copyOf(jpeg, jpeg.length + 4);
        assertThat(processor.process(padded).width()).isEqualTo(200);
    }

    @Test
    void 画素数は展開する前に確かめる() {
        // 展開すれば数十GBになる寸法でも、メモリを使わずに断る
        assertInvalid(TestImages.hugeHeaderPng(100_000, 100_000), "画像は4,000万画素までです");
        assertInvalid(TestImages.blackWhitePng(8000, 5001), "画像は4,000万画素までです");
    }

    @Test
    void ちょうど4000万画素は受け付ける() {
        ImageProcessor.Processed p = processor.process(TestImages.blackWhitePng(8000, 5000));
        assertThat(p.width()).isEqualTo(8000);
        assertThat(p.height()).isEqualTo(5000);
    }

    @Test
    void 保存先の鍵はUUIDの形だけ受け付ける(@TempDir Path dir) throws Exception {
        LocalImageStorage storage = new LocalImageStorage(dir);
        String key = java.util.UUID.randomUUID().toString();
        storage.save(key, new byte[] {1});
        assertThat(storage.path(key).getParent()).isEqualTo(dir.toAbsolutePath().normalize());
        for (String bad : new String[] {"../x", "/etc/passwd", "a/b", "", key + "/..", key.toUpperCase()}) {
            assertThatThrownBy(() -> storage.open(bad)).isInstanceOf(IllegalArgumentException.class);
        }
        assertThatThrownBy(() -> storage.delete(null)).isInstanceOf(IllegalArgumentException.class);
    }

    void assertInvalid(byte[] input, String message) {
        assertThatThrownBy(() -> processor.process(input))
                .isInstanceOfSatisfying(ApiException.class, e -> {
                    assertThat(e.getStatus().value()).isEqualTo(400);
                    assertThat(e.getErrors()).singleElement().satisfies(f -> {
                        assertThat(f.field()).isEqualTo("images");
                        assertThat(f.message()).isEqualTo(message);
                    });
                });
    }
}
