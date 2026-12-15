package jp.raisetech.raisetimeline.post;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.stream.Stream;
import jp.raisetech.raisetimeline.ControllerTest;
import jp.raisetech.raisetimeline.error.ApiException;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockPart;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.request.MockMultipartHttpServletRequestBuilder;

/**
 * 投稿とタイムラインのコントローラーの単体テスト（DBを使わず、サービスはモック）。
 * コントローラーはgetPartsで読むため、部品はMockPartで作る（MockMultipartFileはgetPartsに入らない）。
 */
@ControllerTest(PostController.class)
class PostControllerUnitTest {

    static final long VIEWER = 11;
    static final long POST = 333;
    static final PostResponse RESPONSE = new PostResponse(POST, "本文", OffsetDateTime.parse("2026-12-01T01:02:03Z"),
            new PostResponse.Author("hanako", "花子"), 7, true, 5, List.of(new PostResponse.Image(44, 20, 10)));
    static final String RESPONSE_JSON = "{\"id\":333,\"body\":\"本文\",\"createdAt\":\"2026-12-01T01:02:03Z\","
            + "\"author\":{\"handle\":\"hanako\",\"displayName\":\"花子\"},\"likeCount\":7,\"liked\":true,\"commentCount\":5,"
            + "\"images\":[{\"id\":44,\"width\":20,\"height\":10}]}";

    @Autowired
    MockMvc mvc;
    @MockitoBean
    PostService posts;

    ResultActions send(MockHttpServletRequestBuilder request) throws Exception {
        return mvc.perform(request.with(jwt().jwt(j -> j.subject("11"))));
    }

    ResultActions create(MockPart... parts) throws Exception {
        return create("/api/posts", parts);
    }

    ResultActions create(String uri, MockPart... parts) throws Exception {
        MockMultipartHttpServletRequestBuilder request = multipart(uri);
        for (MockPart part : parts) {
            request.part(part);
        }
        return mvc.perform(request.with(jwt().jwt(j -> j.subject("11"))));
    }

    static MockPart text(String name, String value) {
        return new MockPart(name, null, value.getBytes(StandardCharsets.UTF_8));
    }

    static MockPart file(String name, String filename, String content) {
        return new MockPart(name, filename, content.getBytes(StandardCharsets.UTF_8));
    }

    /** サービスに渡った画像の中身を、渡った順に返す。 */
    List<String> uploadsPassedWith(String body) throws IOException {
        ArgumentCaptor<List<PostService.Upload>> uploads = ArgumentCaptor.captor();
        verify(posts).create(eq(VIEWER), eq(body), uploads.capture());
        List<String> contents = new ArrayList<>();
        for (PostService.Upload upload : uploads.getValue()) {
            try (InputStream in = upload.open()) {
                contents.add(new String(in.readAllBytes(), StandardCharsets.UTF_8));
            }
        }
        return contents;
    }

    // P-1
    @Test
    void 一覧はscopeの省略で全員followingでフォロー中を返しbeforeを渡す() throws Exception {
        when(posts.list(VIEWER, PostService.Scope.ALL, null)).thenReturn(new PostResponse.Page(List.of(RESPONSE), true));
        when(posts.list(VIEWER, PostService.Scope.FOLLOWING, 222L)).thenReturn(new PostResponse.Page(List.of(), false));

        send(get("/api/posts")).andExpect(status().isOk())
                .andExpect(content().string("{\"items\":[" + RESPONSE_JSON + "],\"hasMore\":true}"));
        send(get("/api/posts?scope=following&before=222")).andExpect(status().isOk())
                .andExpect(content().string("{\"items\":[],\"hasMore\":false}"));
    }

    // P-1
    @ParameterizedTest
    @ValueSource(strings = {"", "all", "FOLLOWING"})
    void scopeがfollowing以外なら400でサービスを呼ばない(String scope) throws Exception {
        send(get("/api/posts").param("scope", scope)).andExpect(status().isBadRequest())
                .andExpect(content().string("{\"message\":\"入力内容を確かめてください\",\"errors\":["
                        + "{\"field\":\"scope\",\"message\":\"scopeは省略するかfollowingにしてください\"}]}"));
        verifyNoInteractions(posts);
    }

    // P-2
    @Test
    void beforeやidが数値でなければ400でサービスを呼ばない() throws Exception {
        for (MockHttpServletRequestBuilder request : List.of(
                get("/api/posts?before=abc"), get("/api/posts/abc"), delete("/api/posts/abc"))) {
            send(request).andExpect(status().isBadRequest())
                    .andExpect(content().string("{\"message\":\"リクエストの形が正しくありません\",\"errors\":[]}"));
        }
        verifyNoInteractions(posts);
    }

    // P-3
    @Test
    void 投稿すると201で本文をそのまま画像を送った順に渡す() throws Exception {
        when(posts.create(eq(VIEWER), any(), any())).thenReturn(RESPONSE);

        create(file("images", "b.png", "1枚目"), text("body", " こんにちは😀\r\n"), file("images", "a.jpg", "2枚目"))
                .andExpect(status().isCreated())
                .andExpect(content().string(RESPONSE_JSON));

        assertThat(uploadsPassedWith(" こんにちは😀\r\n")).containsExactly("1枚目", "2枚目");
    }

    // P-4（本文が要るかどうかはサービスが決める）
    @Test
    void 本文の部品が無ければクエリの値を使わずnullを渡す() throws Exception {
        create("/api/posts?body=query").andExpect(status().isCreated());

        assertThat(uploadsPassedWith(null)).isEmpty();
    }

    // P-5
    @Test
    void 画像はファイル名と中身の両方が空の部品だけを無視する() throws Exception {
        create(text("body", "本文"), file("images", "", ""), file("images", "", "名前なし"), file("images", "empty.png", ""))
                .andExpect(status().isCreated());

        assertThat(uploadsPassedWith("本文")).containsExactly("名前なし", "");
    }

    static Stream<Arguments> 受け付けない部品() {
        return Stream.of(
                Arguments.of("images", "画像はファイルで送ってください", text("images", "文字")),
                Arguments.of("body", "本文と画像のほかは送れません", file("body", "body.txt", "本文")),
                Arguments.of("other", "本文と画像のほかは送れません", text("other", "x")),
                Arguments.of("photo", "本文と画像のほかは送れません", file("photo", "a.png", "x")),
                Arguments.of("body", "本文は1つだけ送ってください", text("body", "2つ目")),
                // P-7。8192バイトは下のテストで受け付ける
                Arguments.of("body", "本文は280文字までです", text("body", "a".repeat(8193))));
    }

    // P-5・P-6・P-7
    @ParameterizedTest
    @MethodSource("受け付けない部品")
    void 受け付けない部品があれば400で理由を返しサービスを呼ばない(String field, String message, MockPart part) throws Exception {
        create(text("body", "本文"), part).andExpect(status().isBadRequest())
                .andExpect(content().string("{\"message\":\"入力内容を確かめてください\",\"errors\":["
                        + "{\"field\":\"" + field + "\",\"message\":\"" + message + "\"}]}"));
        verifyNoInteractions(posts);
    }

    // P-6
    @Test
    void 誤りが2種類あれば両方の理由を返す() throws Exception {
        create(text("other", "x"), text("body", "1"), text("body", "2")).andExpect(status().isBadRequest())
                .andExpect(content().string("{\"message\":\"入力内容を確かめてください\",\"errors\":["
                        + "{\"field\":\"other\",\"message\":\"本文と画像のほかは送れません\"},"
                        + "{\"field\":\"body\",\"message\":\"本文は1つだけ送ってください\"}]}"));
        verifyNoInteractions(posts);
    }

    // P-7
    @Test
    void 本文の部品は8192バイトまで切らずに渡す() throws Exception {
        String body = "あ".repeat(2730) + "ab";
        assertThat(body.getBytes(StandardCharsets.UTF_8)).hasSize(8192);

        create(text("body", body)).andExpect(status().isCreated());

        assertThat(uploadsPassedWith(body)).isEmpty();
    }

    // P-8
    @Test
    void 投稿を1件返し無ければサービスの404を返す() throws Exception {
        when(posts.find(VIEWER, POST)).thenReturn(RESPONSE)
                .thenThrow(new ApiException(HttpStatus.NOT_FOUND, "投稿が見つかりません"));

        send(get("/api/posts/333")).andExpect(status().isOk()).andExpect(content().string(RESPONSE_JSON));
        send(get("/api/posts/333")).andExpect(status().isNotFound())
                .andExpect(content().string("{\"message\":\"投稿が見つかりません\",\"errors\":[]}"));
    }

    // P-8
    @Test
    void 削除すると204を返しほかの人の投稿ならサービスの403を返す() throws Exception {
        send(delete("/api/posts/333")).andExpect(status().isNoContent()).andExpect(content().string(""));
        verify(posts).delete(VIEWER, POST);
        verifyNoMoreInteractions(posts);

        doThrow(new ApiException(HttpStatus.FORBIDDEN, "断る理由")).when(posts).delete(VIEWER, POST);
        send(delete("/api/posts/333")).andExpect(status().isForbidden())
                .andExpect(content().string("{\"message\":\"断る理由\",\"errors\":[]}"));
    }

    // P-8
    @Test
    void JSONでの投稿は415() throws Exception {
        send(post("/api/posts").contentType(MediaType.APPLICATION_JSON).content("{\"body\":\"本文\"}"))
                .andExpect(status().isUnsupportedMediaType());
        verifyNoInteractions(posts);
    }
}
