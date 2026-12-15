package jp.raisetech.raisetimeline.user;

import static org.hamcrest.Matchers.containsString;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.OffsetDateTime;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Stream;
import jp.raisetech.raisetimeline.ControllerTest;
import jp.raisetech.raisetimeline.error.ApiException;
import jp.raisetech.raisetimeline.post.PostResponse;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import tools.jackson.databind.json.JsonMapper;

/** プロフィール・ユーザー検索・フォローのコントローラーの単体テスト（DBを使わず、サービスはモック）。 */
@ControllerTest(UserController.class)
class UserControllerUnitTest {

    static final long VIEWER = 11;
    static final UserResponses.Profile PROFILE = new UserResponses.Profile("taro", "太郎", "自己紹介",
            OffsetDateTime.parse("2026-12-01T01:02:03Z"), 2, 3, 4, true);
    static final String PROFILE_JSON = "{\"handle\":\"taro\",\"displayName\":\"太郎\",\"bio\":\"自己紹介\","
            + "\"createdAt\":\"2026-12-01T01:02:03Z\",\"postCount\":2,\"followingCount\":3,\"followerCount\":4,\"following\":true}";

    @Autowired
    MockMvc mvc;
    @Autowired
    JsonMapper json;
    @MockitoBean
    UserService users;

    ResultActions send(MockHttpServletRequestBuilder request) throws Exception {
        return mvc.perform(request.with(jwt().jwt(j -> j.subject("11"))));
    }

    ResultActions update(Map<String, Object> body) throws Exception {
        return send(put("/api/users/me").contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body)));
    }

    // U-1
    @Test
    void 検索の文字とafterをそのまま渡して返す() throws Exception {
        when(users.search(VIEWER, " @Ta", "jiro")).thenReturn(
                new UserResponses.Page<>(List.of(new UserResponses.Summary("taro", "太郎", "自己紹介", true)), true));

        send(get("/api/users").param("handlePrefix", " @Ta").param("after", "jiro")).andExpect(status().isOk())
                .andExpect(content().string("{\"items\":[{\"handle\":\"taro\",\"displayName\":\"太郎\",\"bio\":\"自己紹介\","
                        + "\"following\":true}],\"hasMore\":true}"));
    }

    // U-1（検索の文字が要るかどうかはサービスが決める）
    @Test
    void 検索の文字を省略するとnullを渡しサービスの400を返す() throws Exception {
        when(users.search(VIEWER, null, null)).thenThrow(new ApiException(HttpStatus.BAD_REQUEST, "断る理由"));

        send(get("/api/users")).andExpect(status().isBadRequest())
                .andExpect(content().string("{\"message\":\"断る理由\",\"errors\":[]}"));
    }

    static Stream<Arguments> 変更できる値() {
        String name30 = "😀".repeat(30);
        String bio160 = "😀".repeat(160);
        return Stream.of(
                Arguments.of(" 　太郎\n", " 1行目\r\n2行目\r3行目\n", "太郎", "1行目\n2行目\n3行目"),
                Arguments.of("太郎", null, "太郎", ""),
                Arguments.of(" " + name30 + " ", " " + bio160 + " ", name30, bio160));
    }

    // U-2
    @ParameterizedTest
    @MethodSource("変更できる値")
    void 表示名と自己紹介を整えて自分の変更として渡す(String name, String bio, String savedName, String savedBio) throws Exception {
        UpdateProfileRequest saved = new UpdateProfileRequest(savedName, savedBio);
        when(users.update(VIEWER, saved)).thenReturn(PROFILE);
        Map<String, Object> body = new HashMap<>();
        body.put("displayName", name);
        body.put("bio", bio);

        update(body).andExpect(status().isOk()).andExpect(content().string(PROFILE_JSON));
        verify(users).update(VIEWER, saved);
        verifyNoMoreInteractions(users);
    }

    // U-2
    @Test
    void 自己紹介の項目を省略すると空にして渡す() throws Exception {
        update(Map.of("displayName", "太郎")).andExpect(status().isOk());
        verify(users).update(VIEWER, new UpdateProfileRequest("太郎", ""));
    }

    static Stream<Arguments> 変更できない値() {
        String badName = "表示名に改行や使えない文字は使えません";
        return Stream.of(
                Arguments.of(Map.of("bio", "名前なし"), "displayName", "表示名を入力してください"),
                Arguments.of(Map.of("displayName", " 　\n"), "displayName", "表示名を入力してください"),
                Arguments.of(Map.of("displayName", "あ".repeat(31)), "displayName", "表示名は30文字までです"),
                Arguments.of(Map.of("displayName", "改\n行"), "displayName", badName),
                Arguments.of(Map.of("displayName", "a\u0000b"), "displayName", badName),
                Arguments.of(Map.of("displayName", "太郎", "bio", "あ".repeat(161)), "bio", "自己紹介は160文字までです"),
                Arguments.of(Map.of("displayName", "太郎", "bio", "a\u0000b"), "bio", "自己紹介に使えない文字が含まれています"));
    }

    // U-3
    @ParameterizedTest
    @MethodSource("変更できない値")
    void 変更がルールに合わなければ400で項目と理由を返しサービスを呼ばない(Map<String, Object> body, String field, String message)
            throws Exception {
        update(body).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value("入力内容を確かめてください"))
                .andExpect(content().string(containsString("{\"field\":\"" + field + "\",\"message\":\"" + message + "\"}")));
        verifyNoInteractions(users);
    }

    // U-4
    @Test
    void プロフィールを返しいなければサービスの404を返す() throws Exception {
        when(users.profile(VIEWER, "taro")).thenReturn(PROFILE)
                .thenThrow(new ApiException(HttpStatus.NOT_FOUND, "ユーザーが見つかりません"));

        send(get("/api/users/taro")).andExpect(status().isOk()).andExpect(content().string(PROFILE_JSON));
        send(get("/api/users/taro")).andExpect(status().isNotFound())
                .andExpect(content().string("{\"message\":\"ユーザーが見つかりません\",\"errors\":[]}"));
    }

    // U-4
    @Test
    void その人の投稿の一覧は相手とbeforeを渡して返す() throws Exception {
        when(users.posts(VIEWER, "taro", null)).thenReturn(new PostResponse.Page(List.of(), true));
        when(users.posts(VIEWER, "taro", 222L)).thenReturn(new PostResponse.Page(List.of(), false));

        send(get("/api/users/taro/posts")).andExpect(status().isOk())
                .andExpect(content().string("{\"items\":[],\"hasMore\":true}"));
        send(get("/api/users/taro/posts?before=222")).andExpect(status().isOk())
                .andExpect(content().string("{\"items\":[],\"hasMore\":false}"));
    }

    // U-4
    @Test
    void フォロー中とフォロワーの一覧を取り違えずbeforeを渡して返す() throws Exception {
        when(users.following(VIEWER, "taro", null)).thenReturn(entries(66, "jiro"));
        when(users.following(VIEWER, "taro", 222L)).thenReturn(entries(67, "saburo"));
        when(users.followers(VIEWER, "taro", null)).thenReturn(entries(68, "shiro"));
        when(users.followers(VIEWER, "taro", 222L)).thenReturn(entries(69, "goro"));

        send(get("/api/users/taro/following")).andExpect(status().isOk()).andExpect(content().string(entriesJson(66, "jiro")));
        send(get("/api/users/taro/following?before=222")).andExpect(content().string(entriesJson(67, "saburo")));
        send(get("/api/users/taro/followers")).andExpect(status().isOk()).andExpect(content().string(entriesJson(68, "shiro")));
        send(get("/api/users/taro/followers?before=222")).andExpect(content().string(entriesJson(69, "goro")));
    }

    static UserResponses.Page<UserResponses.FollowEntry> entries(long followId, String handle) {
        return new UserResponses.Page<>(List.of(new UserResponses.FollowEntry(followId, handle, "名前", "紹介", true)), true);
    }

    static String entriesJson(long followId, String handle) {
        return "{\"items\":[{\"followId\":" + followId + ",\"handle\":\"" + handle
                + "\",\"displayName\":\"名前\",\"bio\":\"紹介\",\"following\":true}],\"hasMore\":true}";
    }

    // U-4
    @ParameterizedTest
    @ValueSource(strings = {"posts", "following", "followers"})
    void 一覧のbeforeが数値でなければ400でサービスを呼ばない(String list) throws Exception {
        send(get("/api/users/taro/" + list + "?before=abc")).andExpect(status().isBadRequest())
                .andExpect(content().string("{\"message\":\"リクエストの形が正しくありません\",\"errors\":[]}"));
        verifyNoInteractions(users);
    }

    // U-5
    @Test
    void フォローと解除を取り違えず状態と数を返す() throws Exception {
        when(users.follow(VIEWER, "taro")).thenReturn(new UserResponses.Follow(true, 7));
        when(users.unfollow(VIEWER, "taro")).thenReturn(new UserResponses.Follow(false, 6))
                .thenThrow(new ApiException(HttpStatus.NOT_FOUND, "ユーザーが見つかりません"));

        send(put("/api/users/taro/follow")).andExpect(status().isOk())
                .andExpect(content().string("{\"following\":true,\"followerCount\":7}"));
        send(delete("/api/users/taro/follow")).andExpect(status().isOk())
                .andExpect(content().string("{\"following\":false,\"followerCount\":6}"));
        send(delete("/api/users/taro/follow")).andExpect(status().isNotFound());
    }
}
