package jp.raisetech.raisetimeline.user;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.http.HttpResponse;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.atomic.AtomicInteger;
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
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/**
 * プロフィール・ユーザー検索・フォローのAPIを、実際のサーバーに送って確かめる。
 * SQLの回数を数えるため、テストを並列に実行しない前提とする。
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = "server.address=127.0.0.1")
@Import(TestcontainersConfiguration.class)
class UserApiTest {

    static final AtomicInteger SEQ = new AtomicInteger();
    static final ObjectMapper JSON = new ObjectMapper();

    @LocalServerPort
    int port;

    @Autowired
    JdbcTemplate jdbc;

    @Autowired
    SqlCounter sql;

    @Autowired
    DataSource dataSource;

    record Account(Browser browser, String handle, long id) {}

    /** 他のテストと重ならないユーザーID。prefixで検索のテスト用にそろえられる。 */
    Account signedUp(String handle) throws Exception {
        Browser b = new Browser(port);
        HttpResponse<String> res = b.post("/api/auth/signup", "{\"email\":\"" + handle + "@example.com\",\"password\":\"pass_word1\","
                + "\"handle\":\"" + handle + "\",\"displayName\":\"表示" + handle + "\"}");
        assertThat(res.statusCode()).isEqualTo(201);
        long id = jdbc.queryForObject("SELECT id FROM users WHERE handle = ?", Long.class, handle);
        return new Account(b, handle, id);
    }

    Account signedUp() throws Exception {
        return signedUp("u" + SEQ.incrementAndGet() + "_" + (System.nanoTime() % 100000));
    }

    /** 検索のテスト用に、ほかのテストのユーザーと先頭が重ならない3文字の接頭辞。 */
    static String uniquePrefix() {
        // 36の5乗以上・2倍未満の数は36進数でいつも6桁になり、接頭辞どうしが互いの先頭にならない
        long base = 36L * 36 * 36 * 36 * 36;
        return "z" + Long.toString(base + Math.floorMod(System.nanoTime(), base), 36);
    }

    static JsonNode json(HttpResponse<String> res) throws Exception {
        return JSON.readTree(res.body());
    }

    static long post(Account a, String body) throws Exception {
        HttpResponse<String> res = a.browser().postMultipart("/api/posts", List.of(Part.text("body", body)));
        assertThat(res.statusCode()).isEqualTo(201);
        return json(res).get("id").asLong();
    }

    static List<String> handles(JsonNode page) {
        List<String> list = new ArrayList<>();
        page.get("items").forEach(n -> list.add(n.get("handle").asString()));
        return list;
    }

    /** 認証のSQLを除いた、このAPIのSQL。 */
    List<String> appSql() {
        return sql.executedIn("post", "user", "image", "like", "comment");
    }

    int followRows() {
        return jdbc.queryForObject("SELECT count(*) FROM follows", Integer.class);
    }

    // --- プロフィール ---

    @Test
    void プロフィールは数とフォローの状態を返しメールアドレスを含めない() throws Exception {
        Account me = signedUp();
        Account other = signedUp();
        post(other, "1");
        post(other, "2");
        assertThat(me.browser().put("/api/users/" + other.handle() + "/follow").statusCode()).isEqualTo(200);
        assertThat(other.browser().put("/api/users/" + me.handle() + "/follow").statusCode()).isEqualTo(200);

        HttpResponse<String> res = me.browser().get("/api/users/" + other.handle());
        assertThat(res.statusCode()).isEqualTo(200);
        JsonNode p = json(res);
        assertThat(p.get("handle").asString()).isEqualTo(other.handle());
        assertThat(p.get("displayName").asString()).isEqualTo("表示" + other.handle());
        assertThat(p.get("bio").asString()).isEmpty();
        assertThat(java.time.OffsetDateTime.parse(p.get("createdAt").asString()))
                .isBetween(java.time.OffsetDateTime.now().minusHours(1), java.time.OffsetDateTime.now().plusMinutes(1));
        assertThat(p.get("postCount").asLong()).isEqualTo(2);
        assertThat(p.get("followingCount").asLong()).isEqualTo(1);
        assertThat(p.get("followerCount").asLong()).isEqualTo(1);
        assertThat(p.get("following").asBoolean()).isTrue();
        assertThat(p.has("email")).isFalse();
        assertThat(p.has("id")).isFalse();
        assertThat(res.body()).doesNotContain("@example.com");

        // 本人が見てもメールアドレスは出ず、自分へのfollowingはfalse
        JsonNode own = json(other.browser().get("/api/users/" + other.handle()));
        assertThat(own.has("email")).isFalse();
        assertThat(own.get("following").asBoolean()).isFalse();
    }

    @Test
    void 投稿の削除とフォローの解除で数が減る() throws Exception {
        Account me = signedUp();
        Account other = signedUp();
        long postId = post(other, "消す");
        me.browser().put("/api/users/" + other.handle() + "/follow");
        assertThat(other.browser().delete("/api/posts/" + postId).statusCode()).isEqualTo(204);
        assertThat(me.browser().delete("/api/users/" + other.handle() + "/follow").statusCode()).isEqualTo(200);

        JsonNode p = json(me.browser().get("/api/users/" + other.handle()));
        assertThat(p.get("postCount").asLong()).isZero();
        assertThat(p.get("followerCount").asLong()).isZero();
        assertThat(p.get("following").asBoolean()).isFalse();
        assertThat(json(me.browser().get("/api/users/" + me.handle())).get("followingCount").asLong()).isZero();
    }

    @Test
    void 無いユーザーはどのAPIも404でフォローの行は増えない() throws Exception {
        Account me = signedUp();
        int before = followRows();
        for (String path : List.of("/api/users/nobody_xx", "/api/users/nobody_xx/posts",
                "/api/users/nobody_xx/following", "/api/users/nobody_xx/followers")) {
            assertThat(me.browser().get(path).statusCode()).as(path).isEqualTo(404);
        }
        assertThat(me.browser().put("/api/users/nobody_xx/follow").statusCode()).isEqualTo(404);
        assertThat(me.browser().delete("/api/users/nobody_xx/follow").statusCode()).isEqualTo(404);
        assertThat(followRows()).isEqualTo(before);
    }

    // --- その人の投稿 ---

    @Test
    void その人の投稿を新しい順に20件ずつ返しほかの人の投稿は混ざらない() throws Exception {
        Account me = signedUp();
        Account other = signedUp();
        assertThat(me.browser().get("/api/users/" + other.handle() + "/posts").body())
                .isEqualTo("{\"items\":[],\"hasMore\":false}");
        List<Long> ids = new ArrayList<>();
        for (int i = 0; i < 21; i++) {
            ids.add(post(other, "投稿" + i));
            post(me, "自分" + i);
        }
        jdbc.update("INSERT INTO likes (post_id, user_id) VALUES (?, ?)", ids.get(20), me.id());

        JsonNode first = json(me.browser().get("/api/users/" + other.handle() + "/posts"));
        List<Long> got = new ArrayList<>();
        first.get("items").forEach(n -> got.add(n.get("id").asLong()));
        assertThat(got).isEqualTo(ids.reversed().subList(0, 20));
        assertThat(first.get("hasMore").asBoolean()).isTrue();
        JsonNode top = first.get("items").get(0);
        assertThat(top.get("author").get("handle").asString()).isEqualTo(other.handle());
        assertThat(top.get("likeCount").asLong()).isEqualTo(1);
        assertThat(top.get("liked").asBoolean()).isTrue();

        JsonNode second = json(me.browser().get("/api/users/" + other.handle() + "/posts?before=" + got.get(19)));
        assertThat(second.get("items").size()).isEqualTo(1);
        assertThat(second.get("items").get(0).get("id").asLong()).isEqualTo(ids.get(0));
        assertThat(second.get("hasMore").asBoolean()).isFalse();

        assertThat(me.browser().get("/api/users/" + other.handle() + "/posts?before=abc").statusCode()).isEqualTo(400);
    }

    @Test
    void その人の投稿の一覧はSQLの回数が件数によらない() throws Exception {
        Account me = signedUp();
        Account other = signedUp();
        post(other, "1件");
        sql.reset();
        me.browser().get("/api/users/" + other.handle() + "/posts");
        int one = appSql().size();
        assertThat(appSql()).anyMatch(id -> id.endsWith("PostMapper.findByUser"));
        for (int i = 0; i < 20; i++) {
            post(other, "追加" + i);
        }
        sql.reset();
        me.browser().get("/api/users/" + other.handle() + "/posts");
        assertThat(appSql()).hasSize(one);
    }

    // --- プロフィールの変更 ---

    @Test
    void 自分の表示名と自己紹介を前後の空白を除いて保存し投稿とコメントの表示名も変わる() throws Exception {
        Account me = signedUp();
        long postId = post(me, "投稿");
        me.browser().post("/api/posts/" + postId + "/comments", "{\"body\":\"コメント\"}");

        HttpResponse<String> res = me.browser().putJson("/api/users/me",
                "{\"displayName\":\"  新しい名前 \\n\",\"bio\":\"\\r\\n 1行目\\r\\n2行目  \"}");
        assertThat(res.statusCode()).isEqualTo(200);
        JsonNode p = json(res);
        assertThat(p.get("displayName").asString()).isEqualTo("新しい名前");
        assertThat(p.get("bio").asString()).isEqualTo("1行目\n2行目");
        assertThat(p.get("handle").asString()).isEqualTo(me.handle());
        assertThat(p.has("email")).isFalse();

        assertThat(json(me.browser().get("/api/posts/" + postId)).get("author").get("displayName").asString())
                .isEqualTo("新しい名前");
        assertThat(json(me.browser().get("/api/posts/" + postId + "/comments")).get("items").get(0)
                .get("author").get("displayName").asString()).isEqualTo("新しい名前");
        assertThat(json(me.browser().get("/api/users/" + me.handle())).get("bio").asString()).isEqualTo("1行目\n2行目");
    }

    @Test
    void 自己紹介は省略や改行だけなら空にし160文字まで受け付ける() throws Exception {
        Account me = signedUp();
        String bio160 = "😀".repeat(160);
        assertThat(json(me.browser().putJson("/api/users/me",
                "{\"displayName\":\"名前\",\"bio\":\" " + bio160 + " \"}")).get("bio").asString()).isEqualTo(bio160);
        assertThat(json(me.browser().putJson("/api/users/me", "{\"displayName\":\"名前\"}")).get("bio").asString()).isEmpty();
        assertThat(json(me.browser().putJson("/api/users/me",
                "{\"displayName\":\"名前\",\"bio\":\"\\n\\n\"}")).get("bio").asString()).isEmpty();
        String name30 = "😀".repeat(30);
        assertThat(json(me.browser().putJson("/api/users/me",
                "{\"displayName\":\"" + name30 + "\"}")).get("displayName").asString()).isEqualTo(name30);
    }

    @Test
    void 表示名と自己紹介がルールに合わなければ400で変わらない() throws Exception {
        Account me = signedUp();
        me.browser().putJson("/api/users/me", "{\"displayName\":\"元の名前\",\"bio\":\"元\"}");
        List<String> bad = List.of(
                "{\"displayName\":\"\"}",
                "{\"displayName\":\"  \\n \"}",
                "{\"displayName\":\"\u00A0\u200B\"}",
                "{\"bio\":\"名前なし\"}",
                "{\"displayName\":\"" + "あ".repeat(31) + "\"}",
                "{\"displayName\":\"改\\n行\"}",
                "{\"displayName\":\"N\\u0000UL\"}",
                "{\"displayName\":\"名前\",\"bio\":\"" + "あ".repeat(161) + "\"}",
                "{\"displayName\":\"名前\",\"bio\":\"N\\u0000UL\"}",
                "{\"displayName\":");
        for (String body : bad) {
            HttpResponse<String> res = me.browser().putJson("/api/users/me", body);
            assertThat(res.statusCode()).as(body).isEqualTo(400);
        }
        JsonNode p = json(me.browser().get("/api/users/" + me.handle()));
        assertThat(p.get("displayName").asString()).isEqualTo("元の名前");
        assertThat(p.get("bio").asString()).isEqualTo("元");
    }

    @Test
    void ほかの人の情報を混ぜて変更しても自分だけが変わる() throws Exception {
        Account me = signedUp();
        Account other = signedUp();
        HttpResponse<String> res = me.browser().putJson("/api/users/me", "{\"displayName\":\"変えた名前\",\"bio\":\"変えた\","
                + "\"id\":" + other.id() + ",\"userId\":" + other.id() + ",\"handle\":\"" + other.handle()
                + "\",\"email\":\"" + other.handle() + "@example.com\"}");
        assertThat(res.statusCode()).isEqualTo(200);
        assertThat(json(res).get("handle").asString()).isEqualTo(me.handle());

        String row = "SELECT email || ' ' || handle || ' ' || display_name || ' ' || bio FROM users WHERE id = ?";
        assertThat(jdbc.queryForObject(row, String.class, me.id()))
                .isEqualTo(me.handle() + "@example.com " + me.handle() + " 変えた名前 変えた");
        assertThat(jdbc.queryForObject(row, String.class, other.id()))
                .isEqualTo(other.handle() + "@example.com " + other.handle() + " 表示" + other.handle() + " ");
    }

    // --- 検索 ---

    @Test
    void 先頭が一致する人をユーザーIDの順に返し完全一致が先頭で自分も含む() throws Exception {
        String pre = uniquePrefix();
        Account me = signedUp(pre + "b");
        signedUp(pre);
        signedUp(pre + "a");
        signedUp(pre + "_x");
        signedUp("q" + pre); // 先頭でなく途中に含む人は出ない
        me.browser().put("/api/users/" + pre + "a/follow");

        JsonNode page = json(me.browser().get("/api/users?handlePrefix=" + pre));
        assertThat(handles(page)).containsExactly(pre, pre + "_x", pre + "a", pre + "b");
        assertThat(page.get("hasMore").asBoolean()).isFalse();
        JsonNode a = page.get("items").get(2);
        assertThat(a.get("following").asBoolean()).isTrue();
        assertThat(a.get("displayName").asString()).isEqualTo("表示" + pre + "a");
        assertThat(a.has("bio")).isTrue();
        assertThat(a.has("email")).isFalse();
        assertThat(page.get("items").get(3).get("following").asBoolean()).isFalse();

        // 前後の空白、先頭の@、英大文字を直して探す（%20は空白、%40は@）
        assertThat(handles(json(me.browser().get("/api/users?handlePrefix=%20%40" + pre.toUpperCase() + "A%20"))))
                .containsExactly(pre + "a");
        // _は任意の1文字ではなく文字そのもの
        assertThat(handles(json(me.browser().get("/api/users?handlePrefix=" + pre + "_")))).containsExactly(pre + "_x");
        // 該当なしは空の一覧
        assertThat(me.browser().get("/api/users?handlePrefix=" + pre + "zzz").body())
                .isEqualTo("{\"items\":[],\"hasMore\":false}");
    }

    @Test
    void 検索は20人ずつ返しafterで続きを取る() throws Exception {
        String pre = uniquePrefix();
        Account me = signedUp(pre);
        for (int i = 0; i < 21; i++) {
            signedUp(pre + String.format("%02d", i));
        }
        JsonNode first = json(me.browser().get("/api/users?handlePrefix=" + pre));
        List<String> got = handles(first);
        assertThat(got).hasSize(20);
        assertThat(got.get(0)).isEqualTo(pre);
        assertThat(first.get("hasMore").asBoolean()).isTrue();

        JsonNode second = json(me.browser().get("/api/users?handlePrefix=" + pre + "&after=" + got.get(19)));
        assertThat(handles(second)).containsExactly(pre + "19", pre + "20");
        assertThat(second.get("hasMore").asBoolean()).isFalse();
    }

    @Test
    void 検索の入力がルールに合わなければ400() throws Exception {
        Account me = signedUp();
        for (String q : List.of("/api/users", "/api/users?handlePrefix=", "/api/users?handlePrefix=%20%20",
                "/api/users?handlePrefix=%40", "/api/users?handlePrefix=%40%40ab", "/api/users?handlePrefix=a-b",
                "/api/users?handlePrefix=%E3%81%82", "/api/users?handlePrefix=a%25",
                "/api/users?handlePrefix=" + "a".repeat(16),
                "/api/users?handlePrefix=ab&after=A-B")) {
            assertThat(me.browser().get(q).statusCode()).as(q).isEqualTo(400);
        }
        // @を除いて15文字なら受け付ける
        assertThat(me.browser().get("/api/users?handlePrefix=%40" + "a".repeat(15)).statusCode()).isEqualTo(200);
    }

    // --- フォロー ---

    @Test
    void フォローの付け外しは何度送っても今の状態と数を返す() throws Exception {
        Account me = signedUp();
        Account other = signedUp();
        String path = "/api/users/" + other.handle() + "/follow";

        assertThat(me.browser().delete(path).body()).isEqualTo("{\"following\":false,\"followerCount\":0}");
        assertThat(me.browser().put(path).body()).isEqualTo("{\"following\":true,\"followerCount\":1}");
        assertThat(me.browser().put(path).body()).isEqualTo("{\"following\":true,\"followerCount\":1}");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM follows WHERE follower_id = ? AND followee_id = ?",
                Integer.class, me.id(), other.id())).isEqualTo(1);
        assertThat(me.browser().delete(path).body()).isEqualTo("{\"following\":false,\"followerCount\":0}");
    }

    @Test
    void 自分へのフォローと解除は400で行は増えない() throws Exception {
        Account me = signedUp();
        int before = followRows();
        assertThat(me.browser().put("/api/users/" + me.handle() + "/follow").statusCode()).isEqualTo(400);
        assertThat(me.browser().delete("/api/users/" + me.handle() + "/follow").statusCode()).isEqualTo(400);
        assertThat(followRows()).isEqualTo(before);
    }

    @Test
    void 同時に何度フォローしても1行だけで数も1() throws Exception {
        Account me = signedUp();
        Account other = signedUp();
        ExecutorService pool = Executors.newFixedThreadPool(10);
        try {
            List<Future<Integer>> results = new ArrayList<>();
            for (int i = 0; i < 10; i++) {
                results.add(pool.submit(() -> me.browser().put("/api/users/" + other.handle() + "/follow").statusCode()));
            }
            for (Future<Integer> f : results) {
                assertThat(f.get()).isEqualTo(200);
            }
        } finally {
            pool.shutdown();
        }
        assertThat(jdbc.queryForObject("SELECT count(*) FROM follows WHERE followee_id = ?", Integer.class, other.id()))
                .isEqualTo(1);
        assertThat(json(me.browser().get("/api/users/" + other.handle())).get("followerCount").asLong()).isEqualTo(1);
    }

    // 同じフォローの書き込みが確定する前に届いても、一意制約の違反で500にせず200で1行にする
    @Test
    void 確定前の同じフォローと重なっても200で1行() throws Exception {
        Account me = signedUp();
        Account other = signedUp();

        HttpResponse<String> res = HeldTransaction.commitWhileWaiting(dataSource,
                "INSERT INTO follows (follower_id, followee_id) VALUES (?, ?)", new Object[] {me.id(), other.id()},
                () -> me.browser().put("/api/users/" + other.handle() + "/follow"));

        assertThat(res.statusCode()).isEqualTo(200);
        assertThat(json(res).get("following").asBoolean()).isTrue();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM follows WHERE followee_id = ?", Integer.class, other.id()))
                .isEqualTo(1);
    }

    // --- フォローの一覧 ---

    @Test
    void フォローの一覧は新しい順に20人ずつ返し見る人のフォローの状態を付ける() throws Exception {
        Account target = signedUp();
        Account viewer = signedUp();
        List<Account> followed = new ArrayList<>();
        for (int i = 0; i < 21; i++) {
            Account a = signedUp();
            followed.add(a);
            target.browser().put("/api/users/" + a.handle() + "/follow");
            a.browser().put("/api/users/" + target.handle() + "/follow");
        }
        // 見る人は最後にフォローされた人をフォローしている。見る人自身も一覧に入る
        viewer.browser().put("/api/users/" + followed.get(20).handle() + "/follow");
        target.browser().put("/api/users/" + viewer.handle() + "/follow");

        JsonNode first = json(viewer.browser().get("/api/users/" + target.handle() + "/following"));
        List<String> got = handles(first);
        assertThat(got).hasSize(20);
        assertThat(got.get(0)).isEqualTo(viewer.handle());
        assertThat(got.get(1)).isEqualTo(followed.get(20).handle());
        assertThat(first.get("hasMore").asBoolean()).isTrue();
        JsonNode self = first.get("items").get(0);
        assertThat(self.get("following").asBoolean()).isFalse();
        assertThat(first.get("items").get(1).get("following").asBoolean()).isTrue();
        assertThat(first.get("items").get(2).get("following").asBoolean()).isFalse();
        assertThat(self.has("email")).isFalse();
        assertThat(self.has("bio")).isTrue();

        long last = first.get("items").get(19).get("followId").asLong();
        JsonNode second = json(viewer.browser().get("/api/users/" + target.handle() + "/following?before=" + last));
        assertThat(handles(second)).containsExactly(followed.get(1).handle(), followed.get(0).handle());
        assertThat(second.get("hasMore").asBoolean()).isFalse();

        // ST-51-1：フォロワーも全体が新しい順に並ぶ（followed.get(20)が最後にフォローした）
        List<String> newestFollowers = new ArrayList<>();
        for (int i = 20; i >= 0; i--) {
            newestFollowers.add(followed.get(i).handle());
        }
        JsonNode followers = json(viewer.browser().get("/api/users/" + target.handle() + "/followers"));
        assertThat(handles(followers)).isEqualTo(newestFollowers.subList(0, 20));
        assertThat(followers.get("items").get(0).get("following").asBoolean()).isTrue();
        assertThat(followers.get("hasMore").asBoolean()).isTrue();
        long lastFollower = followers.get("items").get(19).get("followId").asLong();
        JsonNode followers2 = json(viewer.browser().get("/api/users/" + target.handle() + "/followers?before=" + lastFollower));
        assertThat(handles(followers2)).isEqualTo(newestFollowers.subList(20, 21));
        assertThat(followers2.get("hasMore").asBoolean()).isFalse();

        // ST-51-3：続きまで読んだ人数が、プロフィールの数と一致する
        JsonNode profile = json(viewer.browser().get("/api/users/" + target.handle()));
        assertThat(profile.get("followingCount").asLong()).isEqualTo(got.size() + handles(second).size());
        assertThat(profile.get("followerCount").asLong()).isEqualTo(handles(followers).size() + handles(followers2).size());

        assertThat(viewer.browser().get("/api/users/" + target.handle() + "/followers?before=x").statusCode())
                .isEqualTo(400);
    }

    @Test
    void フォローの一覧はSQLの回数が人数によらない() throws Exception {
        Account target = signedUp();
        Account first = signedUp();
        target.browser().put("/api/users/" + first.handle() + "/follow");
        sql.reset();
        target.browser().get("/api/users/" + target.handle() + "/following");
        int one = appSql().size();
        assertThat(appSql()).anyMatch(id -> id.endsWith("FollowMapper.findFollowing"));
        for (int i = 0; i < 5; i++) {
            target.browser().put("/api/users/" + signedUp().handle() + "/follow");
        }
        sql.reset();
        target.browser().get("/api/users/" + target.handle() + "/following");
        assertThat(appSql()).hasSize(one);
    }

    // --- フォロー中のタイムライン ---

    @Test
    void フォローすると相手の投稿がフォロー中のタイムラインに出て解除すると消える() throws Exception {
        Account me = signedUp();
        Account other = signedUp();
        long mine = post(me, "自分");
        long theirs = post(other, "相手");
        long notFollowed = post(signedUp(), "知らない人");

        me.browser().put("/api/users/" + other.handle() + "/follow");
        List<Long> got = new ArrayList<>();
        json(me.browser().get("/api/posts?scope=following")).get("items").forEach(n -> got.add(n.get("id").asLong()));
        assertThat(got).contains(theirs, mine).doesNotContain(notFollowed);
        assertThat(got.indexOf(theirs)).isLessThan(got.indexOf(mine));

        me.browser().delete("/api/users/" + other.handle() + "/follow");
        List<Long> after = new ArrayList<>();
        json(me.browser().get("/api/posts?scope=following")).get("items").forEach(n -> after.add(n.get("id").asLong()));
        assertThat(after).contains(mine).doesNotContain(theirs);
    }

    // --- 未ログイン ---

    @Test
    void ログインしていなければどのAPIも401でデータは変わらない() throws Exception {
        Account other = signedUp();
        Browser anonymous = new Browser(port);
        int before = followRows();
        String h = other.handle();
        for (String path : List.of("/api/users/" + h, "/api/users/" + h + "/posts", "/api/users?handlePrefix=u",
                "/api/users/" + h + "/following", "/api/users/" + h + "/followers")) {
            assertThat(anonymous.get(path).statusCode()).as(path).isEqualTo(401);
        }
        assertThat(anonymous.put("/api/users/" + h + "/follow").statusCode()).isEqualTo(401);
        assertThat(anonymous.delete("/api/users/" + h + "/follow").statusCode()).isEqualTo(401);
        assertThat(anonymous.putJson("/api/users/me", "{\"displayName\":\"乗っ取り\"}").statusCode()).isEqualTo(401);
        assertThat(followRows()).isEqualTo(before);
        assertThat(json(other.browser().get("/api/users/" + h)).get("displayName").asString()).isEqualTo("表示" + h);
    }
}
