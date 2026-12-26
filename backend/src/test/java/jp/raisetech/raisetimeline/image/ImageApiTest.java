package jp.raisetech.raisetimeline.image;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Set;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import java.util.stream.Stream;
import jp.raisetech.raisetimeline.SqlCounter;
import jp.raisetech.raisetimeline.TestcontainersConfiguration;
import jp.raisetech.raisetimeline.auth.Browser;
import jp.raisetech.raisetimeline.auth.Browser.Part;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;

/**
 * 画像の添付と取得のAPIを、実際のサーバーに送って確かめる（#11）。
 * 失敗した操作で行もファイルも増えないことを、表と保存先のディレクトリ全体の数で確かめるため、テストを並列に実行しない前提とする。
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = "server.address=127.0.0.1")
@Import(TestcontainersConfiguration.class)
class ImageApiTest {

    static final AtomicInteger SEQ = new AtomicInteger();
    static final Pattern IMAGE = Pattern.compile("\\{\"id\":(\\d+),\"width\":(\\d+),\"height\":(\\d+)}");
    static final int FIVE_MB = 5 * 1024 * 1024;

    @LocalServerPort
    int port;

    @Autowired
    JdbcTemplate jdbc;

    @Autowired
    SqlCounter sql;

    @Value("${app.images.local-dir}")
    Path dir;

    record Account(Browser browser, String handle) {}

    record Image(long id, int width, int height) {}

    Account signedUp() throws Exception {
        String handle = "i" + SEQ.incrementAndGet() + "_" + (System.nanoTime() % 100000);
        Browser b = new Browser(port);
        HttpResponse<String> res = b.post("/api/auth/signup", "{\"email\":\"" + handle + "@example.com\",\"password\":\"pass_word1\","
                + "\"handle\":\"" + handle + "\",\"displayName\":\"表示" + handle + "\"}");
        assertThat(res.statusCode()).isEqualTo(201);
        return new Account(b, handle);
    }

    static Part jpegPart(byte[] data) {
        return new Part("images", "photo.jpg", "image/jpeg", data);
    }

    static Part pngPart(byte[] data) {
        return new Part("images", "picture.png", "image/png", data);
    }

    static HttpResponse<String> post(Account a, Part... parts) throws Exception {
        List<Part> all = new ArrayList<>(List.of(Part.text("body", "画像の投稿")));
        all.addAll(List.of(parts));
        return a.browser().postMultipart("/api/posts", all);
    }

    static long postId(String json) {
        Matcher m = Pattern.compile("^\\{\"id\":(\\d+)").matcher(json);
        assertThat(m.find()).isTrue();
        return Long.parseLong(m.group(1));
    }

    static List<Image> images(String json) {
        List<Image> list = new ArrayList<>();
        Matcher m = IMAGE.matcher(json);
        while (m.find()) {
            list.add(new Image(Long.parseLong(m.group(1)), Integer.parseInt(m.group(2)), Integer.parseInt(m.group(3))));
        }
        return list;
    }

    Set<String> files() throws IOException {
        if (!Files.exists(dir)) {
            return Set.of();
        }
        try (Stream<Path> s = Files.list(dir)) {
            return s.map(p -> p.getFileName().toString()).collect(Collectors.toSet());
        }
    }

    /**
     * post_imagesの行（APIで作ったUUIDの鍵）には、どれもファイルがあること。
     * ファイルだけが残る場合（削除の失敗）はImageStorageFailureTestが作るため、ここでは逆向きを見ず、
     * 失敗した操作でファイルが増えないことはsnapshotで確かめる。
     */
    void assertConsistent() throws IOException {
        List<String> keys = jdbc.queryForList("SELECT storage_key FROM post_images", String.class).stream()
                .filter(k -> k.matches("[0-9a-f-]{36}")).toList();
        assertThat(files()).containsAll(keys);
    }

    record Snapshot(long posts, long images, Set<String> files) {}

    Snapshot snapshot() throws IOException {
        return new Snapshot(jdbc.queryForObject("SELECT count(*) FROM posts", Long.class),
                jdbc.queryForObject("SELECT count(*) FROM post_images", Long.class), files());
    }

    // I1・I12（順番・Content-Typeの偽り・本文と画像の部品の混在）
    @Test
    void JPEGとPNGを送った順に保存し投稿の応答に入れる() throws Exception {
        Account a = signedUp();
        // 部品の名前のContent-Typeと拡張子を入れ替えても、中身で種類を決める
        List<Part> parts = List.of(
                new Part("images", "x.png", "image/png", TestImages.jpeg(30, 20)),
                Part.text("body", "混ぜて送る"),
                new Part("images", "y.jpg", "image/jpeg", TestImages.png(8, 6)));
        HttpResponse<String> res = a.browser().postMultipart("/api/posts", parts);

        assertThat(res.statusCode()).isEqualTo(201);
        long id = postId(res.body());
        List<Image> got = images(res.body());
        assertThat(got).extracting(Image::width, Image::height)
                .containsExactly(org.assertj.core.groups.Tuple.tuple(30, 20), org.assertj.core.groups.Tuple.tuple(8, 6));
        List<java.util.Map<String, Object>> rows = jdbc.queryForList(
                "SELECT id, position, content_type, storage_key FROM post_images WHERE post_id = ? ORDER BY position", id);
        assertThat(rows).extracting(r -> r.get("position").toString(), r -> r.get("content_type"))
                .containsExactly(org.assertj.core.groups.Tuple.tuple("1", "image/jpeg"),
                        org.assertj.core.groups.Tuple.tuple("2", "image/png"));
        assertThat(rows).extracting(r -> ((Number) r.get("id")).longValue()).containsExactly(got.get(0).id(), got.get(1).id());
        for (java.util.Map<String, Object> r : rows) {
            String key = (String) r.get("storage_key");
            assertThat(key).matches("[0-9a-f-]{36}").doesNotContain("x").doesNotContain("png");
            assertThat(dir.resolve(key)).exists();
        }
        // 1件の取得と一覧にも同じ画像が入る
        assertThat(a.browser().get("/api/posts/" + id).body()).isEqualTo(res.body());
        assertThat(a.browser().get("/api/posts?scope=following").body()).contains(res.body());
        assertConsistent();
    }

    // I2・I3
    @Test
    void 画像はログインした人だけが向きを直した形で取得できる() throws Exception {
        Account a = signedUp();
        Account other = signedUp();
        HttpResponse<String> res = post(a, jpegPart(TestImages.withExif(TestImages.jpeg(20, 10), 6, "GPS-SECRET")));
        assertThat(res.statusCode()).isEqualTo(201);
        Image image = images(res.body()).get(0);
        assertThat(image.width()).isEqualTo(10);
        assertThat(image.height()).isEqualTo(20);

        HttpResponse<byte[]> got = other.browser().getBytes("/api/images/" + image.id());
        assertThat(got.statusCode()).isEqualTo(200);
        assertThat(got.headers().firstValue("Content-Type")).hasValue("image/jpeg");
        assertThat(got.headers().firstValue("X-Content-Type-Options")).hasValue("nosniff");
        String key = jdbc.queryForObject("SELECT storage_key FROM post_images WHERE id = ?", String.class, image.id());
        assertThat(got.body()).isEqualTo(Files.readAllBytes(dir.resolve(key)));
        assertThat(TestImages.contains(got.body(), "GPS-SECRET".getBytes(StandardCharsets.US_ASCII))).isFalse();
        BufferedImageSize size = BufferedImageSize.of(got.body());
        assertThat(size).isEqualTo(new BufferedImageSize(10, 20));

        HttpResponse<String> anonymous = new Browser(port).get("/api/images/" + image.id());
        assertThat(anonymous.statusCode()).isEqualTo(401);
        long missing = jdbc.queryForObject("SELECT coalesce(max(id), 0) + 1000 FROM post_images", Long.class);
        HttpResponse<String> notFound = a.browser().get("/api/images/" + missing);
        assertThat(notFound.statusCode()).isEqualTo(404);
        assertThat(notFound.body()).isEqualTo("{\"message\":\"画像が見つかりません\",\"errors\":[]}");
        assertThat(a.browser().get("/api/images/abc").statusCode()).isEqualTo(400);
    }

    record BufferedImageSize(int width, int height) {
        static BufferedImageSize of(byte[] data) throws IOException {
            java.awt.image.BufferedImage img = javax.imageio.ImageIO.read(new java.io.ByteArrayInputStream(data));
            return new BufferedImageSize(img.getWidth(), img.getHeight());
        }
    }

    @Test
    void 行はあるのにファイルが無い画像は404() throws Exception {
        Account a = signedUp();
        HttpResponse<String> res = post(a, pngPart(TestImages.png(4, 4)));
        Image image = images(res.body()).get(0);
        // ファイルの無い鍵に差し替えて、行だけがある状態を作る（元のファイルは削除のときに残らないよう、後で戻す）
        String key = jdbc.queryForObject("SELECT storage_key FROM post_images WHERE id = ?", String.class, image.id());
        jdbc.update("UPDATE post_images SET storage_key = ? WHERE id = ?", java.util.UUID.randomUUID().toString(), image.id());

        try {
            HttpResponse<String> got = a.browser().get("/api/images/" + image.id());
            assertThat(got.statusCode()).isEqualTo(404);
        } finally {
            jdbc.update("UPDATE post_images SET storage_key = ? WHERE id = ?", key, image.id());
        }
        assertThat(a.browser().delete("/api/posts/" + postId(res.body())).statusCode()).isEqualTo(204);
        assertConsistent();
    }

    // I4・I5・I8（1枚でも誤りがあれば、先に保存した画像も残さない）
    @Test
    void ルールに合わない画像が1枚でもあれば400で何も残さない() throws Exception {
        Account a = signedUp();
        Snapshot before = snapshot();
        byte[] ok = TestImages.png(4, 4);

        HttpResponse<String> five = post(a, pngPart(ok), pngPart(ok), pngPart(ok), pngPart(ok), pngPart(ok));
        assertThat(five.statusCode()).isEqualTo(400);
        assertThat(five.body()).contains("{\"field\":\"images\",\"message\":\"画像は4枚までです\"}");

        // ST-22-1：拡張子と種類をJPEGにした文字のファイルも、中身で断る
        HttpResponse<String> textJpeg = post(a, new Part("images", "a.jpg", "image/jpeg",
                "画像ではない".getBytes(StandardCharsets.UTF_8)));
        assertThat(textJpeg.statusCode()).isEqualTo(400);
        assertThat(textJpeg.body()).contains("{\"field\":\"images\",\"message\":\"画像はJPEGかPNGにしてください\"}");

        HttpResponse<String> text = post(a, pngPart(ok), new Part("images", "a.png", "image/png",
                "画像ではない".getBytes(StandardCharsets.UTF_8)));
        assertThat(text.statusCode()).isEqualTo(400);
        assertThat(text.body()).contains("{\"field\":\"images\",\"message\":\"画像はJPEGかPNGにしてください\"}");

        HttpResponse<String> gif = post(a, pngPart(ok), new Part("images", "a.gif", "image/gif",
                TestImages.encode(TestImages.pattern(4, 4, java.awt.image.BufferedImage.TYPE_INT_RGB), "gif")));
        assertThat(gif.statusCode()).isEqualTo(400);

        byte[] png = TestImages.png(50, 50);
        HttpResponse<String> broken = post(a, pngPart(ok), pngPart(Arrays.copyOf(png, png.length / 2)));
        assertThat(broken.statusCode()).isEqualTo(400);
        assertThat(broken.body()).contains("画像を読み込めませんでした");

        // 画素データの途中で切れたJPEGは、灰色で埋めて保存せずに断る
        HttpResponse<String> cutJpeg = post(a, pngPart(ok), jpegPart(TestImages.truncatedJpeg(200, 200)));
        assertThat(cutJpeg.statusCode()).isEqualTo(400);
        assertThat(cutJpeg.body()).contains("画像を読み込めませんでした");

        HttpResponse<String> huge = post(a, pngPart(ok), pngPart(TestImages.hugeHeaderPng(100_000, 100_000)));
        assertThat(huge.statusCode()).isEqualTo(400);
        assertThat(huge.body()).contains("画像は4,000万画素までです");

        // 本文の無い、画像だけの投稿はできない
        HttpResponse<String> noBody = a.browser().postMultipart("/api/posts", List.of(pngPart(ok)));
        assertThat(noBody.statusCode()).isEqualTo(400);
        assertThat(noBody.body()).contains("{\"field\":\"body\",\"message\":\"本文を入力してください\"}");

        assertThat(snapshot()).isEqualTo(before);
    }

    @Test
    void ファイルを選ばなかった空の部品は無視する() throws Exception {
        Account a = signedUp();
        HttpResponse<String> res = post(a, new Part("images", "", "application/octet-stream", new byte[0]));
        assertThat(res.statusCode()).isEqualTo(201);
        assertThat(res.body()).contains("\"images\":[]");
    }

    // I7（5MBの境界と全体の上限）
    @Test
    void 一枚5MBまで受け付けそれを超えるか全体が25MBを超えると413() throws Exception {
        Account a = signedUp();
        // PNGの終わりの後ろに埋め草を足して、ちょうど5MBにする（読み取りでは無視される）
        byte[] exact = Arrays.copyOf(TestImages.png(4, 4), FIVE_MB);
        assertThat(post(a, pngPart(exact)).statusCode()).isEqualTo(201);

        Snapshot before = snapshot();
        HttpResponse<String> over = post(a, pngPart(Arrays.copyOf(exact, FIVE_MB + 1)));
        assertThat(over.statusCode()).isEqualTo(413);
        assertThat(over.body()).isEqualTo("{\"message\":\"画像は1枚5MBまで、全体で25MBまでです\",\"errors\":[]}");

        byte[] part = Arrays.copyOf(exact, FIVE_MB - 1024);
        HttpResponse<String> total = post(a, pngPart(part), pngPart(part), pngPart(part), pngPart(part), pngPart(part),
                pngPart(part));
        assertThat(total.statusCode()).isEqualTo(413);
        assertThat(snapshot()).isEqualTo(before);
        assertConsistent();
    }

    // I9（DBへの書き込みの失敗）
    @Test
    void DBへの書き込みに失敗したら保存したファイルを消す() throws Exception {
        Account a = signedUp();
        // 幅が7777の画像の行だけを断る仕掛けを、テストの間だけ付ける
        jdbc.execute("CREATE FUNCTION reject_test_image() RETURNS trigger AS $$ BEGIN"
                + " IF NEW.width = 7777 THEN RAISE EXCEPTION 'テストで断る'; END IF; RETURN NEW; END $$ LANGUAGE plpgsql");
        jdbc.execute("CREATE TRIGGER reject_test_image BEFORE INSERT ON post_images FOR EACH ROW EXECUTE FUNCTION reject_test_image()");
        try {
            Snapshot before = snapshot();
            HttpResponse<String> res = post(a, pngPart(TestImages.png(4, 4)), pngPart(TestImages.blackWhitePng(7777, 1)));
            assertThat(res.statusCode()).isEqualTo(500);
            assertThat(snapshot()).isEqualTo(before);
        } finally {
            jdbc.execute("DROP TRIGGER reject_test_image ON post_images");
            jdbc.execute("DROP FUNCTION reject_test_image()");
        }
        assertConsistent();
    }

    // I10
    @Test
    void 投稿を削除すると画像のファイルも消えほかの人の削除や無い投稿では消えない() throws Exception {
        Account a = signedUp();
        Account b = signedUp();
        HttpResponse<String> res = post(a, pngPart(TestImages.png(4, 4)), jpegPart(TestImages.jpeg(5, 5)));
        long id = postId(res.body());
        List<String> keys = jdbc.queryForList("SELECT storage_key FROM post_images WHERE post_id = ?", String.class, id);
        assertThat(keys).hasSize(2);

        assertThat(b.browser().delete("/api/posts/" + id).statusCode()).isEqualTo(403);
        assertThat(a.browser().delete("/api/posts/" + (id + 100000)).statusCode()).isEqualTo(404);
        assertThat(keys).allSatisfy(k -> assertThat(dir.resolve(k)).exists());

        assertThat(a.browser().delete("/api/posts/" + id).statusCode()).isEqualTo(204);
        assertThat(keys).allSatisfy(k -> assertThat(dir.resolve(k)).doesNotExist());
        assertThat(a.browser().get("/api/images/" + images(res.body()).get(0).id()).statusCode()).isEqualTo(404);
        assertConsistent();
    }

    // I11
    @Test
    void 一覧の画像は表示する分を1回で取る() throws Exception {
        Account a = signedUp();
        for (int i = 0; i < 3; i++) {
            assertThat(post(a, pngPart(TestImages.png(4, 4)), pngPart(TestImages.png(3, 3))).statusCode()).isEqualTo(201);
        }
        sql.reset();
        HttpResponse<String> res = a.browser().get("/api/posts?scope=following");
        assertThat(res.statusCode()).isEqualTo(200);
        assertThat(images(res.body())).hasSize(6);
        assertThat(sql.executedIn("post", "image").stream().filter(s -> s.contains("ImageMapper")).toList())
                .containsExactly("jp.raisetech.raisetimeline.image.ImageMapper.findByPostIds");
    }
}
