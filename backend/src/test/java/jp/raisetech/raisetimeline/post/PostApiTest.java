package jp.raisetech.raisetimeline.post;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.http.HttpResponse;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import jp.raisetech.raisetimeline.TestcontainersConfiguration;
import jp.raisetech.raisetimeline.auth.Browser;
import jp.raisetech.raisetimeline.auth.Browser.Part;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;

/**
 * 投稿とタイムラインのAPIを、実際のサーバーに送って確かめる。
 * DBはTestcontainersの使い捨てで、ほかのテストクラスと共有する。全員の一覧はほかのテストの投稿も含むため、
 * 確かめる範囲は「このテストで作った投稿」か、新しいユーザーの「フォロー中」に絞る。
 * 失敗した操作でデータが変わらないことは表全体の件数で確かめるため、テストを並列に実行しない前提とする。
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = "server.address=127.0.0.1")
@Import(TestcontainersConfiguration.class)
class PostApiTest {

    static final AtomicInteger SEQ = new AtomicInteger();
    /** 投稿のid。画像の"id"を拾わないよう、本文の前のものだけを取る。 */
    static final Pattern ID = Pattern.compile("\"id\":(\\d+),\"body\"");
    static final String ISO_UTC = "\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?Z";

    @LocalServerPort
    int port;

    @Autowired
    JdbcTemplate jdbc;

    record Account(Browser browser, String handle, long id) {}

    Account signedUp() throws Exception {
        String handle = "p" + SEQ.incrementAndGet() + "_" + (System.nanoTime() % 100000);
        Browser b = new Browser(port);
        HttpResponse<String> res = b.post("/api/auth/signup", "{\"email\":\"" + handle + "@example.com\",\"password\":\"pass_word1\","
                + "\"handle\":\"" + handle + "\",\"displayName\":\"表示" + handle + "\"}");
        assertThat(res.statusCode()).isEqualTo(201);
        long id = jdbc.queryForObject("SELECT id FROM users WHERE handle = ?", Long.class, handle);
        return new Account(b, handle, id);
    }

    static HttpResponse<String> create(Browser b, String body) throws Exception {
        return b.postMultipart("/api/posts", List.of(Part.text("body", body)));
    }

    static long createId(Browser b, String body) throws Exception {
        HttpResponse<String> res = create(b, body);
        assertThat(res.statusCode()).isEqualTo(201);
        return firstId(res.body());
    }

    static long firstId(String json) {
        Matcher m = ID.matcher(json);
        assertThat(m.find()).isTrue();
        return Long.parseLong(m.group(1));
    }

    static List<Long> ids(String json) {
        List<Long> ids = new ArrayList<>();
        Matcher m = ID.matcher(json);
        while (m.find()) {
            ids.add(Long.parseLong(m.group(1)));
        }
        return ids;
    }

    long count(String table) {
        return jdbc.queryForObject("SELECT count(*) FROM " + table, Long.class);
    }

    /** posts・likes・comments・post_imagesの件数。失敗した操作でデータが変わらないことを確かめる。 */
    List<Long> counts() {
        return List.of(count("posts"), count("likes"), count("comments"), count("post_images"));
    }

    long maxPostId() {
        Long max = jdbc.queryForObject("SELECT max(id) FROM posts", Long.class);
        return max == null ? 0 : max;
    }

    void follow(Account follower, Account followee) {
        jdbc.update("INSERT INTO follows (follower_id, followee_id) VALUES (?, ?)", follower.id(), followee.id());
    }

    /** 投稿にいいね・コメント・画像の行を付ける（それぞれのAPIはまだ無いため、SQLで入れる）。 */
    void attach(long postId, Account by) {
        jdbc.update("INSERT INTO likes (post_id, user_id) VALUES (?, ?)", postId, by.id());
        jdbc.update("INSERT INTO comments (post_id, user_id, body) VALUES (?, ?, 'コメント')", postId, by.id());
        jdbc.update("INSERT INTO post_images (post_id, position, storage_key, content_type, width, height)"
                + " VALUES (?, 1, ?, 'image/png', 10, 10)", postId, "test-" + postId + "-" + System.nanoTime());
    }

    long attachedRows(long postId) {
        return jdbc.queryForObject("SELECT (SELECT count(*) FROM likes WHERE post_id = ?)"
                + " + (SELECT count(*) FROM comments WHERE post_id = ?)"
                + " + (SELECT count(*) FROM post_images WHERE post_id = ?)", Long.class, postId, postId, postId);
    }

    // T1
    @Test
    void 投稿すると前後の空白を除いた本文と投稿した人を返す() throws Exception {
        Account a = signedUp();
        HttpResponse<String> res = create(a.browser(), "  こんにちは\r\n世界  \n");

        assertThat(res.statusCode()).isEqualTo(201);
        long id = firstId(res.body());
        assertThat(res.body()).matches("\\{\"id\":" + id + ",\"body\":\"こんにちは\\\\n世界\",\"createdAt\":\"" + ISO_UTC
                + "\",\"author\":\\{\"handle\":\"" + a.handle() + "\",\"displayName\":\"表示" + a.handle() + "\"},"
                + "\"likeCount\":0,\"liked\":false,\"commentCount\":0,\"images\":\\[]}");
        assertThat(res.body()).doesNotContain("email").doesNotContain("@example.com");
        assertThat(jdbc.queryForObject("SELECT body FROM posts WHERE id = ?", String.class, id)).isEqualTo("こんにちは\n世界");
        assertThat(jdbc.queryForObject("SELECT user_id FROM posts WHERE id = ?", Long.class, id)).isEqualTo(a.id());
    }

    // T2
    @Test
    void 本文は280文字まで受け付け281文字は断る() throws Exception {
        Account a = signedUp();
        String emoji = "😀";
        // 絵文字（サロゲートペア）とCRLFの改行を含めて、コードポイントで280文字
        String ok = emoji.repeat(100) + "\r\n" + "あ".repeat(179);
        assertThat(create(a.browser(), ok).statusCode()).isEqualTo(201);

        List<Long> before = counts();
        HttpResponse<String> res = create(a.browser(), emoji.repeat(100) + "\n" + "あ".repeat(180));
        assertThat(res.statusCode()).isEqualTo(400);
        assertThat(res.body()).isEqualTo(
                "{\"message\":\"入力内容を確かめてください\",\"errors\":[{\"field\":\"body\",\"message\":\"本文は280文字までです\"}]}");
        assertThat(counts()).isEqualTo(before);
    }

    // T3
    @Test
    void 本文が空や空白だけや無いときとNULを含むときは400で保存しない() throws Exception {
        Account a = signedUp();
        List<Long> before = counts();
        for (String body : List.of("", " \n\u3000\r\n ", "\u00A0", "\u200B\n\u200B", "\u3164", "\u2800", "\uFE0F")) {
            HttpResponse<String> res = create(a.browser(), body);
            assertThat(res.statusCode()).isEqualTo(400);
            assertThat(res.body()).contains("{\"field\":\"body\",\"message\":\"本文を入力してください\"}");
        }
        HttpResponse<String> none = a.browser().postMultipart("/api/posts", List.of());
        assertThat(none.statusCode()).isEqualTo(400);

        HttpResponse<String> noBody = a.browser().postMultipart("/api/posts", List.of(Part.text("other", "x")));
        assertThat(noBody.statusCode()).isEqualTo(400);
        assertThat(noBody.body()).contains("\"field\":\"other\"");

        HttpResponse<String> nul = create(a.browser(), "あ\u0000い");
        assertThat(nul.statusCode()).isEqualTo(400);
        assertThat(nul.body()).contains("{\"field\":\"body\",\"message\":\"本文に使えない文字が含まれています\"}");
        assertThat(counts()).isEqualTo(before);
    }

    // T3（画像・束縛元）
    @Test
    void 画像の部品や2つの本文やJSONやクエリの本文は受け付けない() throws Exception {
        Account a = signedUp();
        List<Long> before = counts();

        // 画像の部品はファイルで送る。ファイルでない画像の部品や、知らない部品は400
        HttpResponse<String> image = a.browser().postMultipart("/api/posts", List.of(Part.text("body", "本文"),
                Part.text("images", "文字")));
        assertThat(image.statusCode()).isEqualTo(400);
        assertThat(image.body()).contains("{\"field\":\"images\",\"message\":\"画像はファイルで送ってください\"}");
        HttpResponse<String> other = a.browser().postMultipart("/api/posts", List.of(Part.text("body", "本文"),
                new Part("photo", "a.png", "image/png", new byte[] {1, 2, 3})));
        assertThat(other.statusCode()).isEqualTo(400);
        assertThat(other.body()).contains("{\"field\":\"photo\",\"message\":\"本文と画像のほかは送れません\"}");

        HttpResponse<String> two = a.browser().postMultipart("/api/posts", List.of(Part.text("body", "1"), Part.text("body", "2")));
        assertThat(two.statusCode()).isEqualTo(400);
        assertThat(two.body()).contains("本文は1つだけ送ってください");

        assertThat(a.browser().post("/api/posts", "{\"body\":\"JSON\"}").statusCode()).isEqualTo(415);

        // 本文の部品が大きすぎる（上限8KBを超える）
        HttpResponse<String> huge = create(a.browser(), "あ".repeat(10_000));
        assertThat(huge.statusCode()).isEqualTo(400);
        assertThat(huge.body()).contains("{\"field\":\"body\",\"message\":\"本文は280文字までです\"}");

        // 壊れたmultipart（終わりの境界が無い）は500にせず400
        HttpResponse<String> broken = a.browser().postRaw("/api/posts", "multipart/form-data; boundary=xyz",
                "--xyz\r\nContent-Disposition: form-data; name=\"body\"\r\n\r\n途中で切れた");
        assertThat(broken.statusCode()).isEqualTo(400);

        HttpResponse<String> query = a.browser().postMultipart("/api/posts?body=query", List.of());
        assertThat(query.statusCode()).isEqualTo(400);
        assertThat(query.body()).contains("本文を入力してください");
        assertThat(counts()).isEqualTo(before);
    }

    // T4
    @Test
    void 投稿を1件取得できほかの人の投稿も取れる() throws Exception {
        Account a = signedUp();
        Account b = signedUp();
        HttpResponse<String> created = create(a.browser(), "取得する投稿");
        long id = firstId(created.body());

        HttpResponse<String> mine = a.browser().get("/api/posts/" + id);
        HttpResponse<String> theirs = b.browser().get("/api/posts/" + id);
        assertThat(mine.statusCode()).isEqualTo(200);
        assertThat(mine.body()).isEqualTo(created.body());
        assertThat(theirs.statusCode()).isEqualTo(200);
        assertThat(theirs.body()).isEqualTo(created.body());
    }

    // T5
    @Test
    void 無い投稿と削除済みの投稿は404で数値でないidは400() throws Exception {
        Account a = signedUp();
        long id = createId(a.browser(), "消す投稿");
        assertThat(a.browser().delete("/api/posts/" + id).statusCode()).isEqualTo(204);

        HttpResponse<String> deleted = a.browser().get("/api/posts/" + id);
        assertThat(deleted.statusCode()).isEqualTo(404);
        assertThat(deleted.body()).isEqualTo("{\"message\":\"投稿が見つかりません\",\"errors\":[]}");
        assertThat(a.browser().get("/api/posts/" + (maxPostId() + 1000)).statusCode()).isEqualTo(404);
        assertThat(a.browser().get("/api/posts/abc").statusCode()).isEqualTo(400);
    }

    // T6
    @Test
    void 自分の投稿を削除するといいねとコメントと画像も消える() throws Exception {
        Account a = signedUp();
        Account b = signedUp();
        long id = createId(a.browser(), "削除する投稿");
        attach(id, b);
        assertThat(attachedRows(id)).isEqualTo(3);

        HttpResponse<String> res = a.browser().delete("/api/posts/" + id);
        assertThat(res.statusCode()).isEqualTo(204);
        assertThat(res.body()).isEmpty();
        assertThat(attachedRows(id)).isZero();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM posts WHERE id = ?", Long.class, id)).isZero();
    }

    // T7
    @Test
    void ほかの人の投稿は削除できず何も消えない() throws Exception {
        Account a = signedUp();
        Account b = signedUp();
        long id = createId(a.browser(), "残る投稿");
        attach(id, a);
        List<Long> before = counts();

        HttpResponse<String> res = b.browser().delete("/api/posts/" + id);
        assertThat(res.statusCode()).isEqualTo(403);
        assertThat(res.body()).isEqualTo("{\"message\":\"ほかの人の投稿は削除できません\",\"errors\":[]}");
        assertThat(counts()).isEqualTo(before);
        assertThat(attachedRows(id)).isEqualTo(3);
    }

    // T8
    @Test
    void 無い投稿の削除は404() throws Exception {
        Account a = signedUp();
        List<Long> before = counts();
        assertThat(a.browser().delete("/api/posts/" + (maxPostId() + 1000)).statusCode()).isEqualTo(404);
        assertThat(counts()).isEqualTo(before);
    }

    // T9・境界
    @Test
    void フォロー中は自分の投稿を新しい順に20件ずつ返し続きがあるかを返す() throws Exception {
        Account a = signedUp();
        // 0件
        assertThat(a.browser().get("/api/posts?scope=following").body()).isEqualTo("{\"items\":[],\"hasMore\":false}");

        List<Long> created = new ArrayList<>();
        for (int i = 0; i < 20; i++) {
            created.add(createId(a.browser(), "投稿" + i));
        }
        List<Long> newestFirst = created.reversed();
        // ちょうど20件
        HttpResponse<String> twenty = a.browser().get("/api/posts?scope=following");
        assertThat(ids(twenty.body())).isEqualTo(newestFirst);
        assertThat(twenty.body()).endsWith("\"hasMore\":false}");

        // 21件
        created.add(createId(a.browser(), "投稿20"));
        newestFirst = created.reversed();
        HttpResponse<String> first = a.browser().get("/api/posts?scope=following");
        assertThat(ids(first.body())).isEqualTo(newestFirst.subList(0, 20));
        assertThat(first.body()).endsWith("\"hasMore\":true}");
        long last = newestFirst.get(19);
        HttpResponse<String> second = a.browser().get("/api/posts?scope=following&before=" + last);
        assertThat(ids(second.body())).isEqualTo(newestFirst.subList(20, 21));
        assertThat(second.body()).endsWith("\"hasMore\":false}");

        // 最小のid以下、0、負は空
        for (String before : List.of(String.valueOf(created.get(0)), "0", "-1")) {
            assertThat(a.browser().get("/api/posts?scope=following&before=" + before).body())
                    .isEqualTo("{\"items\":[],\"hasMore\":false}");
        }
    }

    // T9（全員）
    @Test
    void 全員の一覧はほかの人の投稿も新しい順に返す() throws Exception {
        Account a = signedUp();
        Account b = signedUp();
        long x = createId(a.browser(), "全員1");
        long y = createId(b.browser(), "全員2");
        long z = createId(a.browser(), "全員3");
        // ほかのテストが同時に投稿しても範囲に入らないよう、作った投稿のすぐ上から読む
        HttpResponse<String> res = b.browser().get("/api/posts?before=" + (z + 1));
        assertThat(res.statusCode()).isEqualTo(200);
        List<Long> got = ids(res.body());
        assertThat(got.subList(0, 3)).isEqualTo(List.of(z, y, x));
        assertThat(got).isSortedAccordingTo((p, q) -> Long.compare(q, p)).doesNotHaveDuplicates().hasSizeLessThanOrEqualTo(20);
        assertThat(res.body()).contains("\"author\":{\"handle\":\"" + b.handle() + "\"");
    }

    // T10（全員の一覧はほかのテストの古い投稿も続くため、続きの先頭がこのテストの残りの投稿と一致することを見る）
    @ParameterizedTest
    @ValueSource(strings = {"following", "all"})
    void 読み込みの間に投稿や削除があっても重複も飛ばしもしない(String scope) throws Exception {
        // 全員の一覧はscopeを省略する
        String list = scope.equals("following") ? "/api/posts?scope=following&" : "/api/posts?";
        Account a = signedUp();
        List<Long> created = new ArrayList<>();
        for (int i = 0; i < 25; i++) {
            created.add(createId(a.browser(), "続き" + i));
        }
        List<Long> newestFirst = created.reversed();
        HttpResponse<String> first = a.browser().get(list);
        List<Long> page1 = ids(first.body());
        assertThat(page1).isEqualTo(newestFirst.subList(0, 20));

        long added = createId(a.browser(), "後から足した投稿");
        long removed = newestFirst.get(22);
        assertThat(a.browser().delete("/api/posts/" + removed).statusCode()).isEqualTo(204);

        List<Long> page2 = ids(a.browser().get(list + "before=" + page1.get(19)).body());
        List<Long> expected = new ArrayList<>(newestFirst.subList(20, 25));
        expected.remove(removed);
        assertThat(page2.subList(0, expected.size())).isEqualTo(expected);
        assertThat(page2).doesNotContain(added, removed).doesNotContainAnyElementsOf(page1)
                .isSortedAccordingTo((p, q) -> Long.compare(q, p));
        if (scope.equals("following")) {
            assertThat(page2).isEqualTo(expected);
        }
    }

    // ST-44-5（一覧と1件の応答に、投稿した人のメールアドレスを含めない）
    @Test
    void 投稿の一覧と1件の応答にメールアドレスを含めない() throws Exception {
        Account a = signedUp();
        long id = createId(a.browser(), "メールアドレスを出さない投稿");
        for (String path : List.of("/api/posts", "/api/posts?scope=following", "/api/posts/" + id,
                "/api/users/" + a.handle() + "/posts")) {
            HttpResponse<String> res = a.browser().get(path);
            assertThat(res.statusCode()).as(path).isEqualTo(200);
            // 全員の一覧はほかのテストの本文も含むため、本文に出うる文字ではなく、項目名と自分のアドレスで確かめる
            assertThat(res.body()).as(path).contains("\"handle\":\"" + a.handle() + "\"")
                    .doesNotContain("\"email\"").doesNotContain(a.handle() + "@example.com");
        }
    }

    // T11
    @Test
    void フォロー中はフォローしている人と自分の投稿だけを返す() throws Exception {
        Account me = signedUp();
        Account followed = signedUp();
        Account other = signedUp();
        follow(me, followed);
        long mine = createId(me.browser(), "自分");
        long theirs = createId(followed.browser(), "フォロー中の人");
        long others = createId(other.browser(), "フォローしていない人");

        List<Long> got = ids(me.browser().get("/api/posts?scope=following").body());
        assertThat(got).isEqualTo(List.of(theirs, mine)).doesNotContain(others);
        // フォローされている側の「フォロー中」には、フォローしている人の投稿は出ない
        assertThat(ids(followed.browser().get("/api/posts?scope=following").body())).isEqualTo(List.of(theirs));
    }

    // T12
    @Test
    void scopeやbeforeが正しくなければ400() throws Exception {
        Account a = signedUp();
        HttpResponse<String> bad = a.browser().get("/api/posts?scope=xxx");
        assertThat(bad.statusCode()).isEqualTo(400);
        assertThat(bad.body()).contains("\"field\":\"scope\"");
        assertThat(a.browser().get("/api/posts?scope=").statusCode()).isEqualTo(400);
        assertThat(a.browser().get("/api/posts?before=abc").statusCode()).isEqualTo(400);
        assertThat(a.browser().get("/api/posts?before=99999999999999999999").statusCode()).isEqualTo(400);
    }

    // T13
    @Test
    void ログインしていなければ4つとも401でデータは変わらない() throws Exception {
        Account a = signedUp();
        long id = createId(a.browser(), "未ログインの確認");
        Browser anonymous = new Browser(port);
        List<Long> before = counts();

        assertThat(anonymous.get("/api/posts").statusCode()).isEqualTo(401);
        assertThat(anonymous.get("/api/posts/" + id).statusCode()).isEqualTo(401);
        assertThat(create(anonymous, "未ログインの投稿").statusCode()).isEqualTo(401);
        assertThat(anonymous.delete("/api/posts/" + id).statusCode()).isEqualTo(401);
        assertThat(counts()).isEqualTo(before);
    }
}
