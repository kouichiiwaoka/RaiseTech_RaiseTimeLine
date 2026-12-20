package jp.raisetech.raisetimeline.image;

import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.zip.CRC32;
import javax.imageio.ImageIO;

/** テストで送る画像を作る。 */
public final class TestImages {

    private TestImages() {}

    /** 位置ごとに違う色を塗った画像。 */
    public static BufferedImage pattern(int w, int h, int type) {
        BufferedImage img = new BufferedImage(w, h, type);
        for (int y = 0; y < h; y++) {
            for (int x = 0; x < w; x++) {
                img.setRGB(x, y, color(x, y));
            }
        }
        return img;
    }

    /** 区別しやすい不透明な色。JPEGの圧縮でもずれにくいよう、大きく離した値にする。 */
    public static int color(int x, int y) {
        return 0xFF000000 | ((x * 80) % 256) << 16 | ((y * 80) % 256) << 8 | 0x40;
    }

    public static byte[] encode(BufferedImage img, String format) {
        try {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            ImageIO.write(img, format, out);
            return out.toByteArray();
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    public static byte[] jpeg(int w, int h) {
        return encode(pattern(w, h, BufferedImage.TYPE_INT_RGB), "jpeg");
    }

    public static byte[] png(int w, int h) {
        return encode(pattern(w, h, BufferedImage.TYPE_INT_ARGB), "png");
    }

    /** 白黒の大きなPNG（画素数の境界を、送る大きさを抑えて確かめる）。 */
    public static byte[] blackWhitePng(int w, int h) {
        return encode(new BufferedImage(w, h, BufferedImage.TYPE_BYTE_BINARY), "png");
    }

    /** IHDRで寸法だけを大きく言い、画素の中身を持たないPNG。展開すれば巨大になる。 */
    public static byte[] hugeHeaderPng(int w, int h) {
        ByteBuffer ihdr = ByteBuffer.allocate(13).putInt(w).putInt(h).put((byte) 8).put((byte) 2).put((byte) 0)
                .put((byte) 0).put((byte) 0);
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        out.writeBytes(new byte[] {(byte) 0x89, 'P', 'N', 'G', '\r', '\n', 0x1A, '\n'});
        chunk(out, "IHDR", ihdr.array());
        chunk(out, "IEND", new byte[0]);
        return out.toByteArray();
    }

    /** 寸法は読めるが画素データが壊れたPNG。文字のチャンクと画素データの両方に目印の文字を入れる。 */
    public static byte[] brokenPngWithText(String marker) {
        ByteBuffer ihdr = ByteBuffer.allocate(13).putInt(4).putInt(4).put((byte) 8).put((byte) 2).put((byte) 0)
                .put((byte) 0).put((byte) 0);
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        out.writeBytes(new byte[] {(byte) 0x89, 'P', 'N', 'G', '\r', '\n', 0x1A, '\n'});
        chunk(out, "IHDR", ihdr.array());
        chunk(out, "tEXt", ("Comment\0" + marker).getBytes(StandardCharsets.US_ASCII));
        chunk(out, "IDAT", marker.getBytes(StandardCharsets.US_ASCII));
        chunk(out, "IEND", new byte[0]);
        return out.toByteArray();
    }

    private static void chunk(ByteArrayOutputStream out, String type, byte[] data) {
        byte[] t = type.getBytes(StandardCharsets.US_ASCII);
        out.writeBytes(ByteBuffer.allocate(4).putInt(data.length).array());
        out.writeBytes(t);
        out.writeBytes(data);
        CRC32 crc = new CRC32();
        crc.update(t);
        crc.update(data);
        out.writeBytes(ByteBuffer.allocate(4).putInt((int) crc.getValue()).array());
    }

    /**
     * JPEGの先頭（SOIの直後）に、向きだけを持つExif（APP1）と、目印の文字を入れたコメント（COM）を差し込む。
     * 書き直した画像に目印が残らないことで、付加情報が消えたことを確かめる。
     */
    public static byte[] withExif(byte[] jpeg, int orientation, String marker) {
        ByteBuffer tiff = ByteBuffer.allocate(26);
        tiff.put((byte) 'M').put((byte) 'M').putShort((short) 0x2A).putInt(8)
                .putShort((short) 1)
                .putShort((short) 0x0112).putShort((short) 3).putInt(1).putShort((short) orientation).putShort((short) 0)
                .putInt(0);
        byte[] exifHeader = "Exif\0\0".getBytes(StandardCharsets.US_ASCII);
        byte[] markerBytes = marker.getBytes(StandardCharsets.US_ASCII);
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        out.writeBytes(Arrays.copyOf(jpeg, 2));
        int app1Length = 2 + exifHeader.length + tiff.capacity();
        out.writeBytes(new byte[] {(byte) 0xFF, (byte) 0xE1, (byte) (app1Length >> 8), (byte) app1Length});
        out.writeBytes(exifHeader);
        out.writeBytes(tiff.array());
        int comLength = 2 + markerBytes.length;
        out.writeBytes(new byte[] {(byte) 0xFF, (byte) 0xFE, (byte) (comLength >> 8), (byte) comLength});
        out.writeBytes(markerBytes);
        out.writeBytes(Arrays.copyOfRange(jpeg, 2, jpeg.length));
        return out.toByteArray();
    }

    /**
     * 画素データ（SOSの後ろ）の途中で切ったJPEG。ヘッダは揃っているため寸法は読め、
     * ImageIOは残りを埋めて読み進めることがある。
     */
    public static byte[] truncatedJpeg(int w, int h) {
        byte[] jpeg = jpeg(w, h);
        int sos = -1;
        for (int i = 0; i + 1 < jpeg.length; i++) {
            if (jpeg[i] == (byte) 0xFF && jpeg[i + 1] == (byte) 0xDA) {
                sos = i;
                break;
            }
        }
        if (sos < 0) {
            throw new IllegalStateException("SOSが見つかりません");
        }
        return Arrays.copyOf(jpeg, sos + (jpeg.length - sos) / 2);
    }

    /**
     * 4チャネルのCMYKのJPEG。ラスタを直接書き出し、Photoshopなどが付けるAdobeの印（APP14、色変換なし＝CMYK）を
     * SOIの直後に差し込む。
     */
    public static byte[] cmykJpeg(int w, int h) {
        byte[] raw = rawFourChannelJpeg(w, h);
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        out.writeBytes(Arrays.copyOf(raw, 2));
        out.writeBytes(new byte[] {(byte) 0xFF, (byte) 0xEE, 0, 14, 'A', 'd', 'o', 'b', 'e', 0, 100, 0, 0, 0, 0, 0});
        out.writeBytes(Arrays.copyOfRange(raw, 2, raw.length));
        return out.toByteArray();
    }

    private static byte[] rawFourChannelJpeg(int w, int h) {
        java.awt.image.WritableRaster raster = java.awt.image.Raster.createInterleavedRaster(
                java.awt.image.DataBuffer.TYPE_BYTE, w, h, 4, null);
        for (int y = 0; y < h; y++) {
            for (int x = 0; x < w; x++) {
                raster.setPixel(x, y, new int[] {x * 10 % 256, y * 10 % 256, 64, 32});
            }
        }
        javax.imageio.ImageWriter writer = ImageIO.getImageWritersByFormatName("jpeg").next();
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        try (javax.imageio.stream.ImageOutputStream ios = ImageIO.createImageOutputStream(out)) {
            writer.setOutput(ios);
            writer.write(null, new javax.imageio.IIOImage(raster, null, null), null);
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        } finally {
            writer.dispose();
        }
        return out.toByteArray();
    }

    /** バイト列に部分列が含まれるか。 */
    public static boolean contains(byte[] data, byte[] part) {
        outer:
        for (int i = 0; i + part.length <= data.length; i++) {
            for (int j = 0; j < part.length; j++) {
                if (data[i + j] != part[j]) {
                    continue outer;
                }
            }
            return true;
        }
        return false;
    }
}
