package jp.raisetech.raisetimeline.like;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.when;

import jp.raisetech.raisetimeline.error.ApiException;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.InOrder;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

/** いいねのサービスの単体テスト（SpringとDBを使わない）。 */
@ExtendWith(MockitoExtension.class)
class LikeServiceTest {

    static final long USER = 11;
    static final long POST = 333;

    @Mock
    LikeMapper likes;
    @InjectMocks
    LikeService service;

    // 0件は、すでに付いていた場合。エラーにせず今の状態を返す
    @ParameterizedTest
    @ValueSource(ints = {1, 0})
    void いいねを付けた後に読んだ状態と数を返す(int inserted) {
        when(likes.insert(POST, USER)).thenReturn(inserted);
        when(likes.state(POST, USER)).thenReturn(new LikeMapper.LikeState(true, 3L, true));

        assertThat(service.like(USER, POST)).isEqualTo(new LikeResponse(true, 3));

        InOrder order = inOrder(likes);
        order.verify(likes).insert(POST, USER);
        order.verify(likes).state(POST, USER);
        order.verifyNoMoreInteractions();
    }

    // 0件は、付いていなかった場合
    @ParameterizedTest
    @ValueSource(ints = {1, 0})
    void いいねを外した後に読んだ状態と数を返す(int deleted) {
        when(likes.delete(POST, USER)).thenReturn(deleted);
        when(likes.state(POST, USER)).thenReturn(new LikeMapper.LikeState(true, 2L, false));

        assertThat(service.unlike(USER, POST)).isEqualTo(new LikeResponse(false, 2));

        InOrder order = inOrder(likes);
        order.verify(likes).delete(POST, USER);
        order.verify(likes).state(POST, USER);
        order.verifyNoMoreInteractions();
    }

    @Test
    void 無い投稿へのいいねは付けても外しても404() {
        when(likes.state(POST, USER)).thenReturn(new LikeMapper.LikeState(false, 0L, false));

        assertThatThrownBy(() -> service.like(USER, POST)).isInstanceOfSatisfying(ApiException.class,
                e -> assertThat(e.getStatus().value()).isEqualTo(404)).hasMessage("投稿が見つかりません");
        assertThatThrownBy(() -> service.unlike(USER, POST)).isInstanceOfSatisfying(ApiException.class,
                e -> assertThat(e.getStatus().value()).isEqualTo(404)).hasMessage("投稿が見つかりません");
    }
}
