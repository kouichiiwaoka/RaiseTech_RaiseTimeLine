package jp.raisetech.raisetimeline.comment;

import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.OffsetDateTime;
import java.util.List;
import jp.raisetech.raisetimeline.ControllerTest;
import jp.raisetech.raisetimeline.error.ApiException;
import jp.raisetech.raisetimeline.post.PostResponse.Author;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/** コメントのコントローラーの単体テスト（DBを使わず、サービスはモック）。 */
@ControllerTest(CommentController.class)
class CommentControllerUnitTest {

    static final long VIEWER = 11;
    static final long POST = 333;
    static final long COMMENT = 5555;
    static final CommentResponse RESPONSE = new CommentResponse(COMMENT, "コメント",
            OffsetDateTime.parse("2026-12-01T01:02:03Z"), new Author("hanako", "花子"));
    static final String RESPONSE_JSON = "{\"id\":5555,\"body\":\"コメント\",\"createdAt\":\"2026-12-01T01:02:03Z\","
            + "\"author\":{\"handle\":\"hanako\",\"displayName\":\"花子\"}}";
    static final String UNREADABLE = "{\"message\":\"リクエストの形が正しくありません\",\"errors\":[]}";

    @Autowired
    MockMvc mvc;
    @MockitoBean
    CommentService comments;

    ResultActions send(MockHttpServletRequestBuilder request) throws Exception {
        return mvc.perform(request.with(jwt().jwt(j -> j.subject("11"))));
    }

    ResultActions create(String json) throws Exception {
        return send(post("/api/posts/333/comments").contentType(MediaType.APPLICATION_JSON).content(json));
    }

    // C-1
    @Test
    void 一覧は投稿のidとafterを渡して返す() throws Exception {
        when(comments.list(POST, null)).thenReturn(new CommentResponse.Page(List.of(RESPONSE), true));
        when(comments.list(POST, 4444L)).thenReturn(new CommentResponse.Page(List.of(), false));

        send(get("/api/posts/333/comments")).andExpect(status().isOk())
                .andExpect(content().string("{\"items\":[" + RESPONSE_JSON + "],\"hasMore\":true}"));
        send(get("/api/posts/333/comments?after=4444")).andExpect(status().isOk())
                .andExpect(content().string("{\"items\":[],\"hasMore\":false}"));
    }

    // C-1
    @ParameterizedTest
    @ValueSource(strings = {"/api/posts/333/comments?after=abc", "/api/posts/abc/comments"})
    void 一覧のafterやidが数値でなければ400(String uri) throws Exception {
        send(get(uri)).andExpect(status().isBadRequest()).andExpect(content().string(UNREADABLE));
        verifyNoInteractions(comments);
    }

    // C-2
    @Test
    void コメントすると201で本文をそのまま渡し作ったコメントを返す() throws Exception {
        when(comments.create(VIEWER, POST, " コメント\n")).thenReturn(RESPONSE);

        create("{\"body\":\" コメント\\n\"}").andExpect(status().isCreated()).andExpect(content().string(RESPONSE_JSON));
    }

    // C-2（本文が要るかどうかはサービスが決める）
    @Test
    void 本文の項目が無ければnullを渡しサービスの400を返す() throws Exception {
        when(comments.create(VIEWER, POST, null)).thenThrow(new ApiException(HttpStatus.BAD_REQUEST, "断る理由"));

        create("{}").andExpect(status().isBadRequest())
                .andExpect(content().string("{\"message\":\"断る理由\",\"errors\":[]}"));
    }

    // C-3
    @ParameterizedTest
    @ValueSource(strings = {"{\"body\":", "", "null"})
    void 本文のJSONが読めなければ400でサービスを呼ばない(String json) throws Exception {
        create(json).andExpect(status().isBadRequest()).andExpect(content().string(UNREADABLE));
        verifyNoInteractions(comments);
    }

    // C-4
    @Test
    void 削除すると204を返しほかの人のコメントならサービスの403を返す() throws Exception {
        send(delete("/api/comments/5555")).andExpect(status().isNoContent()).andExpect(content().string(""));
        verify(comments).delete(VIEWER, COMMENT);

        doThrow(new ApiException(HttpStatus.FORBIDDEN, "断る理由")).when(comments).delete(VIEWER, COMMENT);
        send(delete("/api/comments/5555")).andExpect(status().isForbidden())
                .andExpect(content().string("{\"message\":\"断る理由\",\"errors\":[]}"));
    }
}
