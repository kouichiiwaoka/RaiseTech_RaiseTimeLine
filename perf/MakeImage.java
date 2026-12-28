import java.awt.image.BufferedImage;
import java.io.File;
import java.util.Random;
import javax.imageio.ImageIO;

/**
 * パフォーマンステストで投稿する1,200万画素のJPEGを作る。scripts/run-perf.sh が一時ディレクトリに作る。
 * 使い方: java perf/MakeImage.java <出力先>
 * 写真に近い重さになるよう、なだらかな色の変化に弱いノイズを足す。1MBから5MB（APIの上限）を外れたら失敗にする。
 */
public class MakeImage {

    public static void main(String[] args) throws Exception {
        int width = 4000;
        int height = 3000;
        BufferedImage image = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
        Random random = new Random(102);
        for (int y = 0; y < height; y++) {
            for (int x = 0; x < width; x++) {
                int noise = random.nextInt(24);
                int r = x * 200 / width + noise;
                int g = y * 200 / height + noise;
                int b = (x + y) * 200 / (width + height) + noise;
                image.setRGB(x, y, r << 16 | g << 8 | b);
            }
        }
        File out = new File(args[0]);
        if (!ImageIO.write(image, "jpg", out)) {
            throw new IllegalStateException("JPEGを書き出せません");
        }
        long bytes = out.length();
        if (bytes < 1024 * 1024 || bytes > 5 * 1024 * 1024) {
            throw new IllegalStateException("画像の大きさが1MBから5MBの範囲にありません: " + bytes);
        }
        System.out.printf("測定用の画像: %dx%d %.1fMB%n", width, height, bytes / 1024.0 / 1024.0);
    }
}
