package jp.raisetech.raisetimeline.comment;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.http.HttpResponse;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import javax.sql.DataSource;
import jp.raisetech.raisetimeline.HeldTransaction;
import jp.raisetech.raisetimeline.SqlCounter;
import jp.raisetech.raisetimeline.TestcontainersConfiguration;
import jp.raisetech.raisetimeline.auth.Browser;
import jp.raisetech.raisetimeline.auth.Browser.Part;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;

/**
 * いいね・コメントのAPIと、投稿に付く件数を、実際のサーバーに送って確かめる。
 * SQLの回数を数えるため、テストを並列に実行しない前提とする。
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = "server.address=127.0.0.1")
@Import(TestcontainersConfiguration.class)
class LikeCommentApiTest {

    static final AtomicInteger SEQ = new AtomicInteger();
    static final Pattern ID = Pattern.compile("\"id\":(\\d+)");

    @LocalServerPort
    int port;

    @Autowired
    JdbcTemplate jdbc;

    @Autowired
    SqlCounter sql;

    @Autowired
    DataSource dataSource;

    record Account(Browser browser, String handle, long id) {}

    Account signedUp() throws Exception {
        String handle = "l" + SEQ.incrementAndGet() + "_" + (System.nanoTime() % 100000);
        Browser b = new Browser(port);
        HttpResponse<String> res = b.post("/api/auth/signup", "{\"email\":\"" + handle + "@example.com\",\"password\":\"pass_word1\","
                + "\"handle\":\"" + handle + "\",\"displayName\":\"表示" + handle + "\"}");
        assertThat(res.statusCode()).isEqualTo(201);
        long id = jdbc.queryForObject("SELECT id FROM users WHERE handle = ?", Long.class, handle);
        return new Account(b, handle, id);
    }

    static long post(Account a, String body) throws Exception {
        HttpResponse<String> res = a.browser().postMultipart("/api/posts", List.of(Part.text("body", body)));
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

    static HttpResponse<String> comment(Account a, long postId, String body) throws Exception {
        return a.browser().post("/api/posts/" + postId + "/comments", "{\"body\":\"" + body + "\"}");
    }

    long count(String sqlText, Object... args) {
        return jdbc.queryForObject(sqlText, Long.class, args);
    }

    long missingPostId() {
        Long max = jdbc.queryForObject("SELECT max(id) FROM posts", Long.class);
        return (max == null ? 0 : max) + 1000;
    }

    // ---- いいね ----

    @Test
    void いいねを付けると状態と数を返し二重に付けても1件() throws Exception {
        Account a = signedUp();
        Account b = signedUp();
        long id = post(a, "いいねされる投稿");

        HttpResponse<String> first = b.browser().put("/api/posts/" + id + "/like");
        HttpResponse<String> again = b.browser().put("/api/posts/" + id + "/like");
        HttpResponse<String> other = a.browser().put("/api/posts/" + id + "/like");

        assertThat(first.statusCode()).isEqualTo(200);
        assertThat(first.body()).isEqualTo("{\"liked\":true,\"likeCount\":1}");
        assertThat(again.body()).isEqualTo("{\"liked\":true,\"likeCount\":1}");
        assertThat(other.body()).isEqualTo("{\"liked\":true,\"likeCount\":2}");
        assertThat(count("SELECT count(*) FROM likes WHERE post_id = ?", id)).isEqualTo(2);
    }

    @Test
    void いいねを外すと状態と数を返し付いていなくても200() throws Exception {
        Account a = signedUp();
        Account b = signedUp();
        long id = post(a, "外す投稿");
        a.browser().put("/api/posts/" + id + "/like");
        b.browser().put("/api/posts/" + id + "/like");

        HttpResponse<String> removed = b.browser().delete("/api/posts/" + id + "/like");
        HttpResponse<String> again = b.browser().delete("/api/posts/" + id + "/like");

        assertThat(removed.statusCode()).isEqualTo(200);
        assertThat(removed.body()).isEqualTo("{\"liked\":false,\"likeCount\":1}");
        assertThat(again.statusCode()).isEqualTo(200);
        assertThat(again.body()).isEqualTo("{\"liked\":false,\"likeCount\":1}");
    }

    @Test
    void 存在しない投稿へのいいねは付けても外しても404で行は増えない() throws Exception {
        Account a = signedUp();
        long missing = missingPostId();
        long before = count("SELECT count(*) FROM likes");

        HttpResponse<String> put = a.browser().put("/api/posts/" + missing + "/like");
        HttpResponse<String> del = a.browser().delete("/api/posts/" + missing + "/like");

        assertThat(put.statusCode()).isEqualTo(404);
        assertThat(put.body()).isEqualTo("{\"message\":\"投稿が見つかりません\",\"errors\":[]}");
        assertThat(del.statusCode()).isEqualTo(404);
        assertThat(count("SELECT count(*) FROM likes")).isEqualTo(before);
    }

    @Test
    void 同じ人が同時にいいねしても行は1つで全部200() throws Exception {
        Account a = signedUp();
        long id = post(a, "同時にいいねされる投稿");
        ExecutorService pool = Executors.newFixedThreadPool(10);
        try {
            List<Future<HttpResponse<String>>> results = new ArrayList<>();
            for (int i = 0; i < 10; i++) {
                results.add(pool.submit(() -> a.browser().put("/api/posts/" + id + "/like")));
            }
            for (Future<HttpResponse<String>> r : results) {
                assertThat(r.get().statusCode()).isEqualTo(200);
            }
        } finally {
            pool.shutdown();
        }
        assertThat(count("SELECT count(*) FROM likes WHERE post_id = ?", id)).isEqualTo(1);
    }

    // 投稿の削除が確定する前にいいねが届き、削除の確定を待った後は、500ではなく404にする
    @Test
    void 削除の途中の投稿へのいいねは削除の確定を待って404で行は残らない() throws Exception {
        Account a = signedUp();
        long id = post(a, "いいねと同時に消える投稿");

        HttpResponse<String> res = HeldTransaction.commitWhileWaiting(dataSource,
                "DELETE FROM posts WHERE id = ?", new Object[] {id},
                () -> a.browser().put("/api/posts/" + id + "/like"));

        assertThat(res.statusCode()).isEqualTo(404);
        assertThat(res.body()).isEqualTo("{\"message\":\"投稿が見つかりません\",\"errors\":[]}");
        assertThat(count("SELECT count(*) FROM likes WHERE post_id = ?", id)).isZero();
    }

    // ---- 投稿に付く件数 ----

    @Test
    void 投稿の1件と一覧に件数と見る人ごとのlikedが付く() throws Exception {
        Account a = signedUp();
        Account b = signedUp();
        long id = post(a, "数える投稿");
        b.browser().put("/api/posts/" + id + "/like");
        comment(a, id, "1つ目");
        comment(a, id, "同じ人の2つ目");
        comment(b, id, "3つ目");

        String byA = a.browser().get("/api/posts/" + id).body();
        String byB = b.browser().get("/api/posts/" + id).body();
        assertThat(byA).contains("\"likeCount\":1,\"liked\":false,\"commentCount\":3");
        assertThat(byB).contains("\"likeCount\":1,\"liked\":true,\"commentCount\":3");

        jdbc.update("INSERT INTO follows (follower_id, followee_id) VALUES (?, ?)", b.id(), a.id());
        String following = b.browser().get("/api/posts?scope=following").body();
        assertThat(following).contains("\"id\":" + id + ",").contains("\"likeCount\":1,\"liked\":true,\"commentCount\":3");
        String all = b.browser().get("/api/posts").body();
        assertThat(all).contains("\"likeCount\":1,\"liked\":true,\"commentCount\":3");
    }

    // ST-30-3
    @Test
    void コメントを削除した後に取り直すと投稿の1件と一覧の数が減っている() throws Exception {
        Account a = signedUp();
        long id = post(a, "コメントを消す投稿");
        long first = firstId(comment(a, id, "消すコメント").body());
        comment(a, id, "残すコメント");
        assertThat(a.browser().get("/api/posts/" + id).body()).contains("\"commentCount\":2");

        assertThat(a.browser().delete("/api/comments/" + first).statusCode()).isEqualTo(204);

        assertThat(a.browser().get("/api/posts/" + id).body()).contains("\"commentCount\":1");
        assertThat(a.browser().get("/api/posts?scope=following").body())
                .contains("\"id\":" + id + ",").contains("\"commentCount\":1").doesNotContain("\"commentCount\":2");
        assertThat(ids(a.browser().get("/api/posts/" + id + "/comments").body())).hasSize(1).doesNotContain(first);
    }

    // ST-44-5
    @Test
    void コメントの一覧の応答にメールアドレスを含めない() throws Exception {
        Account a = signedUp();
        Account b = signedUp();
        long id = post(a, "コメントの一覧を見る投稿");
        comment(b, id, "Bのコメント");

        HttpResponse<String> res = a.browser().get("/api/posts/" + id + "/comments");
        assertThat(res.statusCode()).isEqualTo(200);
        assertThat(res.body()).contains("\"handle\":\"" + b.handle() + "\"")
                .doesNotContain("email").doesNotContain("@example.com");
    }

    // ---- コメント ----

    @Test
    void コメントすると201で整えた本文と書いた人を返す() throws Exception {
        Account a = signedUp();
        long id = post(a, "コメントされる投稿");

        HttpResponse<String> res = comment(a, id, "  こんにちは\\r\\n世界  ");

        assertThat(res.statusCode()).isEqualTo(201);
        assertThat(res.body()).contains("\"body\":\"こんにちは\\n世界\"")
                .contains("\"author\":{\"handle\":\"" + a.handle() + "\",\"displayName\":\"表示" + a.handle() + "\"}")
                .doesNotContain("email");
    }

    @Test
    void コメントの本文が空や281文字やNULなら400で行は増えない() throws Exception {
        Account a = signedUp();
        long id = post(a, "本文を確かめる投稿");
        long before = count("SELECT count(*) FROM comments");

        assertThat(comment(a, id, "   ").statusCode()).isEqualTo(400);
        assertThat(comment(a, id, "\u00A0\u200B").statusCode()).isEqualTo(400);
        assertThat(comment(a, id, "あ".repeat(281)).statusCode()).isEqualTo(400);
        assertThat(comment(a, id, "a\\u0000b").statusCode()).isEqualTo(400);
        assertThat(a.browser().post("/api/posts/" + id + "/comments", "{}").statusCode()).isEqualTo(400);
        assertThat(count("SELECT count(*) FROM comments")).isEqualTo(before);

        assertThat(comment(a, id, "あ".repeat(280)).statusCode()).isEqualTo(201);
    }

    @Test
    void 存在しない投稿へのコメントと一覧は404() throws Exception {
        Account a = signedUp();
        long missing = missingPostId();

        assertThat(comment(a, missing, "届かない").statusCode()).isEqualTo(404);
        assertThat(a.browser().get("/api/posts/" + missing + "/comments").statusCode()).isEqualTo(404);
    }

    // 投稿の削除が確定する前にコメントが届き、削除の確定を待った後は、500ではなく404にする。
    // 削除はコメントも連鎖して消すため、行が0件かどうかでは挿入の有無を見分けられない。主に404と本文で確かめる
    @Test
    void 削除の途中の投稿へのコメントは削除の確定を待って404で行は残らない() throws Exception {
        Account a = signedUp();
        long id = post(a, "コメントと同時に消える投稿");

        HttpResponse<String> res = HeldTransaction.commitWhileWaiting(dataSource,
                "DELETE FROM posts WHERE id = ?", new Object[] {id},
                () -> comment(a, id, "間に合わない"));

        assertThat(res.statusCode()).isEqualTo(404);
        assertThat(res.body()).isEqualTo("{\"message\":\"投稿が見つかりません\",\"errors\":[]}");
        assertThat(count("SELECT count(*) FROM comments WHERE post_id = ?", id)).isZero();
    }

    @Test
    void コメントは古い順に20件ずつでafterで続きを取る() throws Exception {
        Account a = signedUp();
        long id = post(a, "コメントの多い投稿");
        for (int i = 1; i <= 20; i++) {
            assertThat(comment(a, id, "c" + i).statusCode()).isEqualTo(201);
        }
        String exactly20 = a.browser().get("/api/posts/" + id + "/comments").body();
        assertThat(exactly20).endsWith("\"hasMore\":false}");

        comment(a, id, "c21");
        String page1 = a.browser().get("/api/posts/" + id + "/comments").body();
        List<Long> ids1 = ids(page1);
        assertThat(ids1).hasSize(20).isSorted();
        assertThat(page1).contains("\"body\":\"c1\"").endsWith("\"hasMore\":true}");

        String page2 = a.browser().get("/api/posts/" + id + "/comments?after=" + ids1.get(19)).body();
        assertThat(ids(page2)).hasSize(1);
        assertThat(page2).contains("\"body\":\"c21\"").endsWith("\"hasMore\":false}");

        assertThat(a.browser().get("/api/posts/" + id + "/comments?after=abc").statusCode()).isEqualTo(400);
    }

    @Test
    void 自分のコメントは消せてほかの人のは403で残り無いものは404() throws Exception {
        Account a = signedUp();
        Account b = signedUp();
        long id = post(a, "削除を確かめる投稿");
        long byB = firstId(comment(b, id, "Bのコメント").body());

        HttpResponse<String> forbidden = a.browser().delete("/api/comments/" + byB);
        assertThat(forbidden.statusCode()).isEqualTo(403);
        assertThat(forbidden.body()).isEqualTo("{\"message\":\"ほかの人のコメントは削除できません\",\"errors\":[]}");
        assertThat(count("SELECT count(*) FROM comments WHERE id = ?", byB)).isEqualTo(1);

        assertThat(b.browser().delete("/api/comments/" + byB).statusCode()).isEqualTo(204);
        assertThat(b.browser().delete("/api/comments/" + byB).statusCode()).isEqualTo(404);
    }

    @Test
    void 投稿を消すとコメントも消えコメント一覧は404() throws Exception {
        Account a = signedUp();
        long id = post(a, "消す投稿");
        comment(a, id, "一緒に消える");
        a.browser().put("/api/posts/" + id + "/like");

        assertThat(a.browser().delete("/api/posts/" + id).statusCode()).isEqualTo(204);
        assertThat(count("SELECT count(*) FROM comments WHERE post_id = ?", id)).isEqualTo(0);
        assertThat(count("SELECT count(*) FROM likes WHERE post_id = ?", id)).isEqualTo(0);
        assertThat(a.browser().get("/api/posts/" + id + "/comments").statusCode()).isEqualTo(404);
    }

    @Test
    void ログインしていなければ401() throws Exception {
        Browser anonymous = new Browser(port);
        assertThat(anonymous.put("/api/posts/1/like").statusCode()).isEqualTo(401);
        assertThat(anonymous.delete("/api/posts/1/like").statusCode()).isEqualTo(401);
        assertThat(anonymous.get("/api/posts/1/comments").statusCode()).isEqualTo(401);
        assertThat(anonymous.post("/api/posts/1/comments", "{\"body\":\"x\"}").statusCode()).isEqualTo(401);
        assertThat(anonymous.delete("/api/comments/1").statusCode()).isEqualTo(401);
    }

    // ---- N+1が起きていないこと ----

    @Test
    void 件数が増えてもSQLの回数は変わらない() throws Exception {
        Account a = signedUp();
        Account b = signedUp();
        jdbc.update("INSERT INTO follows (follower_id, followee_id) VALUES (?, ?)", b.id(), a.id());
        long id = 0;
        for (int i = 0; i < 21; i++) {
            id = post(a, "N+1を確かめる投稿" + i);
            b.browser().put("/api/posts/" + id + "/like");
            comment(b, id, "コメント" + i);
        }
        for (int i = 0; i < 21; i++) {
            comment(b, id, "多いコメント" + i);
        }

        // 画像は表示する投稿の分を1回で取る（#11）
        assertThat(sqlFor(b, "/api/posts")).containsExactly("PostMapper.findAll", "ImageMapper.findByPostIds");
        assertThat(sqlFor(b, "/api/posts?scope=following"))
                .containsExactly("PostMapper.findFollowing", "ImageMapper.findByPostIds");
        assertThat(sqlFor(b, "/api/posts/" + id)).containsExactly("PostMapper.findById", "ImageMapper.findByPostIds");
        assertThat(sqlFor(b, "/api/posts/" + id + "/comments")).containsExactly("PostMapper.exists", "CommentMapper.findByPost");

        sql.reset();
        assertThat(b.browser().put("/api/posts/" + id + "/like").statusCode()).isEqualTo(200);
        assertThat(names()).containsExactly("LikeMapper.insert", "LikeMapper.state");
    }

    List<String> sqlFor(Account a, String path) throws Exception {
        sql.reset();
        HttpResponse<String> res = a.browser().get(path);
        assertThat(res.statusCode()).isEqualTo(200);
        return names();
    }

    /** 投稿・いいね・コメントのMapperのSQLだけを、クラス名.メソッド名で返す（認証のSQLは除く）。 */
    List<String> names() {
        return sql.executedIn("post", "like", "comment", "image").stream()
                .map(id -> id.substring(id.lastIndexOf('.', id.lastIndexOf('.') - 1) + 1))
                .toList();
    }
}
