package jp.raisetech.raisetimeline.like;

import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import jp.raisetech.raisetimeline.ControllerTest;
import jp.raisetech.raisetimeline.error.ApiException;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/** いいねのコントローラーの単体テスト（DBを使わず、サービスはモック）。 */
@ControllerTest(LikeController.class)
class LikeControllerUnitTest {

    static final long VIEWER = 11;
    static final long POST = 333;

    @Autowired
    MockMvc mvc;
    @MockitoBean
    LikeService likes;

    ResultActions send(MockHttpServletRequestBuilder request) throws Exception {
        return mvc.perform(request.with(jwt().jwt(j -> j.subject("11"))));
    }

    // L-1
    @Test
    void 付けると200で状態と数を返す() throws Exception {
        when(likes.like(VIEWER, POST)).thenReturn(new LikeResponse(true, 7));

        send(put("/api/posts/333/like")).andExpect(status().isOk())
                .andExpect(content().string("{\"liked\":true,\"likeCount\":7}"));
        verify(likes).like(VIEWER, POST);
        verifyNoMoreInteractions(likes);
    }

    // L-1
    @Test
    void 外すと200で状態と数を返す() throws Exception {
        when(likes.unlike(VIEWER, POST)).thenReturn(new LikeResponse(false, 6));

        send(delete("/api/posts/333/like")).andExpect(status().isOk())
                .andExpect(content().string("{\"liked\":false,\"likeCount\":6}"));
        verify(likes).unlike(VIEWER, POST);
        verifyNoMoreInteractions(likes);
    }

    // L-2
    @Test
    void 無い投稿はサービスの404を返し数値でないidは400() throws Exception {
        send(put("/api/posts/abc/like")).andExpect(status().isBadRequest());
        send(delete("/api/posts/abc/like")).andExpect(status().isBadRequest());
        verifyNoInteractions(likes);

        when(likes.like(VIEWER, POST)).thenThrow(new ApiException(HttpStatus.NOT_FOUND, "投稿が見つかりません"));
        send(put("/api/posts/333/like")).andExpect(status().isNotFound())
                .andExpect(content().string("{\"message\":\"投稿が見つかりません\",\"errors\":[]}"));
    }
}
