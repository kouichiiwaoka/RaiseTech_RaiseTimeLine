package jp.raisetech.raisetimeline.comment;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.stream.LongStream;
import jp.raisetech.raisetimeline.error.ApiException;
import jp.raisetech.raisetimeline.error.ErrorResponse;
import jp.raisetech.raisetimeline.post.PostMapper;
import jp.raisetech.raisetimeline.post.PostResponse.Author;
import org.assertj.core.api.ThrowableAssert.ThrowingCallable;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

/** コメントのサービスの単体テスト（SpringとDBを使わない）。本文の規則の境界はPostServiceTestで確かめる。 */
@ExtendWith(MockitoExtension.class)
class CommentServiceTest {

    static final long USER = 11;
    static final long POST = 333;
    static final long COMMENT = 4444;
    static final OffsetDateTime AT = OffsetDateTime.parse("2026-01-02T03:04:05Z");

    @Mock
    CommentMapper comments;
    @Mock
    PostMapper posts;
    @InjectMocks
    CommentService service;

    static CommentRow row(long id) {
        return new CommentRow(id, POST, USER, "コメント" + id, AT, "hanako", "花子");
    }

    static void assertApiError(ThrowingCallable call, int status, String message) {
        assertThatThrownBy(call).isInstanceOfSatisfying(ApiException.class, e -> {
            assertThat(e.getStatus().value()).isEqualTo(status);
            assertThat(e).hasMessage(message);
        });
    }

    @ParameterizedTest
    @CsvSource({"0,0,false", "20,20,false", "21,20,true"})
    void 一覧は20件まで返し21件目があれば続きありにする(int found, int returned, boolean hasMore) {
        when(posts.exists(POST)).thenReturn(true);
        when(comments.findByPost(POST, 500L, 21))
                .thenReturn(LongStream.range(0, found).mapToObj(i -> row(501 + i)).toList());

        CommentResponse.Page page = service.list(POST, 500L);

        assertThat(page.hasMore()).isEqualTo(hasMore);
        assertThat(page.items()).extracting(CommentResponse::id)
                .isEqualTo(LongStream.range(0, returned).mapToObj(i -> 501 + i).toList());
    }

    @Test
    void 無い投稿の一覧は404でコメントを取りに行かない() {
        assertApiError(() -> service.list(POST, null), 404, "投稿が見つかりません");
        verifyNoInteractions(comments);
    }

    @Test
    void コメントは整えた本文で保存して書いた人と一緒に返す() {
        when(comments.insert(POST, USER, "いいですね\n本当に")).thenReturn(COMMENT);
        when(comments.findById(COMMENT)).thenReturn(row(COMMENT));

        assertThat(service.create(USER, POST, " いいですね\r\n本当に "))
                .isEqualTo(new CommentResponse(COMMENT, "コメント4444", AT, new Author("hanako", "花子")));
    }

    @Test
    void 本文が空なら400で保存しない() {
        assertThatThrownBy(() -> service.create(USER, POST, "  ")).isInstanceOfSatisfying(ApiException.class, e -> {
            assertThat(e.getStatus().value()).isEqualTo(400);
            assertThat(e.getErrors()).containsExactly(new ErrorResponse.FieldError("body", "本文を入力してください"));
        });
        verifyNoInteractions(comments);
    }

    @Test
    void 無い投稿へのコメントは404() {
        when(comments.insert(POST, USER, "届かない")).thenReturn(null);

        assertApiError(() -> service.create(USER, POST, "届かない"), 404, "投稿が見つかりません");
        verify(comments, never()).findById(anyLong());
    }

    @Test
    void 自分のコメントは消せる() {
        when(comments.deleteOwn(COMMENT, USER)).thenReturn(1);

        service.delete(USER, COMMENT);

        verify(comments).deleteOwn(COMMENT, USER);
    }

    @ParameterizedTest
    @CsvSource({"true,403,ほかの人のコメントは削除できません", "false,404,コメントが見つかりません"})
    void ほかの人のコメントは403で無いコメントは404(boolean exists, int status, String message) {
        when(comments.deleteOwn(COMMENT, USER)).thenReturn(0);
        when(comments.exists(COMMENT)).thenReturn(exists);

        assertApiError(() -> service.delete(USER, COMMENT), status, message);
    }
}
