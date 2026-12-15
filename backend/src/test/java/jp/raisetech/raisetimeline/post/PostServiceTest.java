package jp.raisetech.raisetimeline.post;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.doNothing;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.stream.LongStream;
import java.util.stream.Stream;
import jp.raisetech.raisetimeline.error.ApiException;
import jp.raisetech.raisetimeline.error.ErrorResponse;
import jp.raisetech.raisetimeline.image.ImageMapper;
import jp.raisetech.raisetimeline.image.ImageProcessor;
import jp.raisetech.raisetimeline.image.ImageStorage;
import jp.raisetech.raisetimeline.post.PostService.Scope;
import jp.raisetech.raisetimeline.post.PostService.Upload;
import org.assertj.core.api.ThrowableAssert.ThrowingCallable;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.MethodSource;
import org.mockito.ArgumentCaptor;
import org.mockito.InOrder;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * 投稿のサービスの単体テスト（SpringとDBを使わない）。
 * TransactionTemplateは本物を使い、コミットとファイルの操作の順番を確かめる。
 * idの取り違えに気付けるよう、見る人・相手・投稿のidはすべて違う値にする。
 */
@ExtendWith(MockitoExtension.class)
class PostServiceTest {

    static final long USER = 11;
    static final long OTHER = 22;
    static final long POST = 333;
    static final int MB5 = 5 * 1024 * 1024;

    @Mock
    PostMapper posts;
    @Mock
    ImageMapper images;
    @Mock
    ImageProcessor processor;
    @Mock
    ImageStorage storage;
    @Mock
    PlatformTransactionManager txManager;

    PostService service;

    @BeforeEach
    void setUp() {
        service = new PostService(posts, images, processor, storage, new TransactionTemplate(txManager));
    }

    static PostRow row(long id) {
        return new PostRow(id, OTHER, "本文" + id, OffsetDateTime.parse("2026-01-02T03:04:05Z"), "hanako", "花子",
                7L, true, 5L);
    }

    static Upload upload(int... bytes) {
        byte[] data = new byte[bytes.length];
        for (int i = 0; i < bytes.length; i++) {
            data[i] = (byte) bytes[i];
        }
        return () -> new ByteArrayInputStream(data);
    }

    /** 1バイト目がnの画像を、幅10n・高さ100nとして書き直す。画像ごとに違う値にして、順番の入れ替わりに気付けるようにする。 */
    void processByFirstByte() {
        when(processor.process(any())).thenAnswer(inv -> {
            byte n = ((byte[]) inv.getArgument(0))[0];
            return new ImageProcessor.Processed(new byte[] {n, n}, n % 2 == 0 ? ImageProcessor.PNG : ImageProcessor.JPEG,
                    10 * n, 100 * n);
        });
    }

    /** 保存しようとした鍵を、保存した順に返す。 */
    List<String> savedKeys(int count) throws IOException {
        ArgumentCaptor<String> keys = ArgumentCaptor.forClass(String.class);
        verify(storage, times(count)).save(keys.capture(), any());
        return keys.getAllValues();
    }

    /** 保存したのは1枚だけで、そのファイルを消したこと。 */
    void assertOnlySavedFileDeleted() throws IOException {
        String key = savedKeys(1).get(0);
        verify(storage).delete(key);
    }

    static void assertApiError(ThrowingCallable call, int status, String message) {
        assertThatThrownBy(call).isInstanceOfSatisfying(ApiException.class, e -> {
            assertThat(e.getStatus().value()).isEqualTo(status);
            assertThat(e).hasMessage(message);
        });
    }

    static void assertFieldError(ThrowingCallable call, String field, String message) {
        assertThatThrownBy(call).isInstanceOfSatisfying(ApiException.class, e -> {
            assertThat(e.getStatus().value()).isEqualTo(400);
            assertThat(e.getErrors()).containsExactly(new ErrorResponse.FieldError(field, message));
        });
    }

    // --- 本文の規則（P-1） ---

    static Stream<Arguments> validBodies() {
        String max = "あ".repeat(280);
        return Stream.of(
                Arguments.of("a", "a"),
                Arguments.of(max, max),
                Arguments.of("😀".repeat(280), "😀".repeat(280)),
                Arguments.of(" \n　" + max + "　\r\n ", max),
                Arguments.of("a\r\nb\rc\nd", "a\nb\nc\nd"),
                // CRLFは1文字と数えるため、LFにそろえて280文字なら受け付ける
                Arguments.of("a\r\n".repeat(139) + "ab", "a\n".repeat(139) + "ab"));
    }

    @ParameterizedTest
    @MethodSource("validBodies")
    void 本文は改行をLFにそろえ前後の空白を除いて280文字まで受け付ける(String raw, String expected) {
        assertThat(PostService.normalizeBody(raw)).isEqualTo(expected);
    }

    static Stream<Arguments> invalidBodies() {
        return Stream.of(
                Arguments.of(null, "本文を入力してください"),
                Arguments.of("", "本文を入力してください"),
                Arguments.of(" \n　\r\n\t", "本文を入力してください"),
                Arguments.of("a\0b", "本文に使えない文字が含まれています"),
                Arguments.of("あ".repeat(281), "本文は280文字までです"),
                Arguments.of("😀".repeat(281), "本文は280文字までです"));
    }

    @ParameterizedTest
    @MethodSource("invalidBodies")
    void 本文が空かNULを含むか281文字なら400(String raw, String message) {
        assertFieldError(() -> PostService.normalizeBody(raw), "body", message);
    }

    // --- 投稿の作成（P-2〜P-10） ---

    @Test
    void 画像の無い投稿は整えた本文で保存して保存後の投稿を返す() {
        when(posts.insert(USER, "こんにちは")).thenReturn(POST);
        when(posts.findById(POST, USER)).thenReturn(row(POST));

        PostResponse res = service.create(USER, "  こんにちは\r\n", List.of());

        assertThat(res.id()).isEqualTo(POST);
        assertThat(res.images()).isEmpty();
        verify(txManager).commit(any());
        verifyNoInteractions(storage, processor);
    }

    @Test
    void 画像4枚は送った順に保存しファイルの保存が終わってからトランザクションを始める() throws Exception {
        processByFirstByte();
        when(posts.insert(USER, "写真")).thenReturn(POST);
        when(posts.findById(POST, USER)).thenReturn(row(POST));

        service.create(USER, "写真", List.of(upload(1), upload(2), upload(3), upload(4)));

        List<String> keys = savedKeys(4);
        assertThat(keys).doesNotHaveDuplicates();
        InOrder order = inOrder(storage, txManager, posts, images);
        for (int n = 1; n <= 4; n++) {
            order.verify(storage).save(keys.get(n - 1), new byte[] {(byte) n, (byte) n});
        }
        order.verify(txManager).getTransaction(any());
        order.verify(posts).insert(USER, "写真");
        for (int n = 1; n <= 4; n++) {
            order.verify(images).insert(POST, n, keys.get(n - 1), n % 2 == 0 ? "image/png" : "image/jpeg", 10 * n, 100 * n);
        }
        order.verify(txManager).commit(any());
        verify(storage, never()).delete(any());
    }

    @Test
    void 画像が5枚か本文が誤りなら画像を開かずに400() {
        Upload mustNotOpen = () -> {
            throw new AssertionError("画像を開いた");
        };
        List<Upload> five = List.of(mustNotOpen, mustNotOpen, mustNotOpen, mustNotOpen, mustNotOpen);

        assertFieldError(() -> service.create(USER, "本文", five), "images", "画像は4枚までです");
        assertFieldError(() -> service.create(USER, " ", List.of(mustNotOpen)), "body", "本文を入力してください");
        // 両方が誤りなら本文を先に知らせる
        assertFieldError(() -> service.create(USER, " ", five), "body", "本文を入力してください");
        verifyNoInteractions(posts, images, storage, processor, txManager);
    }

    @Test
    void ちょうど5MBの画像は受け付ける() throws Exception {
        when(processor.process(any())).thenReturn(new ImageProcessor.Processed(new byte[] {1}, ImageProcessor.JPEG, 1, 1));
        when(posts.insert(USER, "本文")).thenReturn(POST);
        when(posts.findById(POST, USER)).thenReturn(row(POST));

        service.create(USER, "本文", List.of(() -> new ByteArrayInputStream(new byte[MB5])));

        ArgumentCaptor<byte[]> input = ArgumentCaptor.forClass(byte[].class);
        verify(processor).process(input.capture());
        assertThat(input.getValue()).hasSize(MB5);
        savedKeys(1);
    }

    @Test
    void 二枚目が5MBを1バイトでも超えたら413で一枚目のファイルを消す() throws Exception {
        processByFirstByte();

        assertApiError(() -> service.create(USER, "本文",
                List.of(upload(1), () -> new ByteArrayInputStream(new byte[MB5 + 1]))),
                413, "画像は1枚5MBまで、全体で25MBまでです");

        verify(processor, times(1)).process(any());
        assertOnlySavedFileDeleted();
        verifyNoInteractions(posts, txManager);
    }

    @Test
    void 二枚目の画像が不正なら同じ例外のまま一枚目のファイルを消す() throws Exception {
        ApiException invalid = new ApiException(HttpStatus.BAD_REQUEST, "不正な画像");
        when(processor.process(any()))
                .thenReturn(new ImageProcessor.Processed(new byte[] {1}, ImageProcessor.JPEG, 1, 1))
                .thenThrow(invalid);

        assertThatThrownBy(() -> service.create(USER, "本文", List.of(upload(1), upload(2)))).isSameAs(invalid);

        assertOnlySavedFileDeleted();
        verifyNoInteractions(posts, txManager);
    }

    @Test
    void 二枚目の保存に失敗したら書きかけの二枚目も消す() throws Exception {
        processByFirstByte();
        IOException failure = new IOException("保存の失敗");
        doNothing().doThrow(failure).when(storage).save(anyString(), any());

        assertThatThrownBy(() -> service.create(USER, "本文", List.of(upload(1), upload(2))))
                .isInstanceOf(UncheckedIOException.class).hasCause(failure);

        List<String> keys = savedKeys(2);
        verify(storage).delete(keys.get(0));
        verify(storage).delete(keys.get(1));
        verifyNoInteractions(posts, txManager);
    }

    @Test
    void 二枚目を読めなければ一枚目のファイルを消す() throws Exception {
        processByFirstByte();
        IOException failure = new IOException("読み取りの失敗");

        assertThatThrownBy(() -> service.create(USER, "本文", List.of(upload(1), () -> {
            throw failure;
        }))).isInstanceOf(UncheckedIOException.class).hasCause(failure);

        assertOnlySavedFileDeleted();
        verifyNoInteractions(posts, txManager);
    }

    @ParameterizedTest
    @CsvSource({"投稿の行", "画像の行", "コミット"})
    void DBの書き込みに失敗したら同じ例外のまま全部のファイルを消す(String where) throws Exception {
        processByFirstByte();
        RuntimeException failure = new IllegalStateException("DBの失敗");
        switch (where) {
            case "投稿の行" -> when(posts.insert(USER, "本文")).thenThrow(failure);
            // 1枚目の行は書けて、2枚目の行で失敗する
            case "画像の行" -> doNothing().doThrow(failure).when(images)
                    .insert(anyLong(), anyInt(), anyString(), anyString(), anyInt(), anyInt());
            default -> doThrow(failure).when(txManager).commit(any());
        }

        assertThatThrownBy(() -> service.create(USER, "本文", List.of(upload(1), upload(2)))).isSameAs(failure);

        List<String> keys = savedKeys(2);
        verify(storage).delete(keys.get(0));
        verify(storage).delete(keys.get(1));
        if (!where.equals("コミット")) {
            verify(txManager).rollback(any());
            verify(txManager, never()).commit(any());
        }
    }

    @Test
    void コミットの後の読み取りに失敗してもファイルを消さない() throws Exception {
        processByFirstByte();
        RuntimeException failure = new IllegalStateException("読み取りの失敗");
        when(posts.insert(USER, "本文")).thenReturn(POST);
        when(posts.findById(POST, USER)).thenThrow(failure);

        assertThatThrownBy(() -> service.create(USER, "本文", List.of(upload(1)))).isSameAs(failure);

        verify(txManager).commit(any());
        verify(storage, never()).delete(any());
    }

    @Test
    void 後始末で一つ消せなくても残りを消し元の例外を返す() throws Exception {
        processByFirstByte();
        RuntimeException failure = new IllegalStateException("DBの失敗");
        when(posts.insert(USER, "本文")).thenThrow(failure);
        doThrow(new IOException("消せない")).doNothing().when(storage).delete(anyString());

        assertThatThrownBy(() -> service.create(USER, "本文", List.of(upload(1), upload(2)))).isSameAs(failure);

        for (String key : savedKeys(2)) {
            verify(storage).delete(key);
        }
    }

    // --- 取得（P-11〜P-13） ---

    @Test
    void 投稿の各項目と画像を並び順のまま返す() {
        when(posts.findById(POST, USER)).thenReturn(row(POST));
        when(images.findByPostIds(List.of(POST))).thenReturn(List.of(
                new ImageMapper.PostImageRow(92L, POST, 10, 20), new ImageMapper.PostImageRow(91L, POST, 30, 40)));

        assertThat(service.find(USER, POST)).isEqualTo(new PostResponse(POST, "本文333",
                OffsetDateTime.parse("2026-01-02T03:04:05Z"), new PostResponse.Author("hanako", "花子"), 7, true, 5,
                List.of(new PostResponse.Image(92, 10, 20), new PostResponse.Image(91, 30, 40))));
    }

    @Test
    void 無い投稿は404() {
        assertApiError(() -> service.find(USER, POST), 404, "投稿が見つかりません");
        verifyNoInteractions(images);
    }

    /** 一覧の入口。どれも「1ページの件数＋1」を求め、21件目があれば続きありにする。 */
    enum Entry {
        ALL, FOLLOWING, BY_USER;

        /** この入口が呼ぶはずのMapperのメソッド。whenとverifyの両方で使う。 */
        List<PostRow> query(PostMapper posts, Long before) {
            return switch (this) {
                case ALL -> posts.findAll(USER, before, 21);
                case FOLLOWING -> posts.findFollowing(USER, before, 21);
                case BY_USER -> posts.findByUser(USER, OTHER, before, 21);
            };
        }

        PostResponse.Page call(PostService service, Long before) {
            return switch (this) {
                case ALL -> service.list(USER, Scope.ALL, before);
                case FOLLOWING -> service.list(USER, Scope.FOLLOWING, before);
                case BY_USER -> service.listByUser(USER, OTHER, before);
            };
        }
    }

    // モックは引数が違う呼び出しに空の一覧を返すため、入口やidを取り違えると件数が合わず失敗する
    @ParameterizedTest
    @CsvSource({"ALL,20,20,false", "ALL,21,20,true", "FOLLOWING,20,20,false", "FOLLOWING,21,20,true",
            "BY_USER,20,20,false", "BY_USER,21,20,true"})
    void 一覧は20件まで返し21件目があれば続きありにする(Entry entry, int found, int returned, boolean hasMore) {
        List<PostRow> rows = LongStream.range(0, found).mapToObj(i -> row(900 - i)).toList();
        when(entry.query(posts, 1000L)).thenReturn(rows);
        // 2件目の投稿にだけ画像がある
        when(images.findByPostIds(any())).thenReturn(List.of(new ImageMapper.PostImageRow(91L, 899L, 30, 40)));

        PostResponse.Page page = entry.call(service, 1000L);

        List<Long> shown = LongStream.range(0, returned).mapToObj(i -> 900 - i).toList();
        assertThat(page.hasMore()).isEqualTo(hasMore);
        assertThat(page.items()).extracting(PostResponse::id).isEqualTo(shown);
        assertThat(page.items().get(0).images()).isEmpty();
        assertThat(page.items().get(1).images()).containsExactly(new PostResponse.Image(91, 30, 40));
        // 画像は表示する分だけを1回で取る
        verify(images, times(1)).findByPostIds(shown);
    }

    @ParameterizedTest
    @CsvSource({"ALL", "FOLLOWING", "BY_USER"})
    void 一覧が空なら続きなしで画像を問い合わせない(Entry entry) {
        assertThat(entry.call(service, null)).isEqualTo(new PostResponse.Page(List.of(), false));
        entry.query(verify(posts), null);
        verifyNoInteractions(images);
    }

    // --- 削除（P-14・P-15） ---

    @Test
    void 自分の投稿は削除がコミットされてから画像のファイルを消す() throws Exception {
        when(images.findKeysByPostId(POST)).thenReturn(List.of("k1", "k2"));
        when(posts.deleteOwn(POST, USER)).thenReturn(1);

        service.delete(USER, POST);

        // 行を消すと鍵も連鎖して消えるため、鍵は先に読む
        InOrder order = inOrder(images, posts, txManager, storage);
        order.verify(images).findKeysByPostId(POST);
        order.verify(posts).deleteOwn(POST, USER);
        order.verify(txManager).commit(any());
        order.verify(storage).delete("k1");
        order.verify(storage).delete("k2");
    }

    @ParameterizedTest
    @CsvSource({"true,403,ほかの人の投稿は削除できません", "false,404,投稿が見つかりません"})
    void ほかの人の投稿は403で無い投稿は404にしファイルを消さない(boolean exists, int status, String message) {
        when(images.findKeysByPostId(POST)).thenReturn(List.of("k1"));
        when(posts.deleteOwn(POST, USER)).thenReturn(0);
        when(posts.exists(POST)).thenReturn(exists);

        assertApiError(() -> service.delete(USER, POST), status, message);

        verify(txManager).rollback(any());
        verify(txManager, never()).commit(any());
        verifyNoInteractions(storage);
    }

    @Test
    void 削除のコミットに失敗したらファイルを消さない() {
        RuntimeException failure = new IllegalStateException("コミットの失敗");
        when(images.findKeysByPostId(POST)).thenReturn(List.of("k1"));
        when(posts.deleteOwn(POST, USER)).thenReturn(1);
        doThrow(failure).when(txManager).commit(any());

        assertThatThrownBy(() -> service.delete(USER, POST)).isSameAs(failure);
        verifyNoInteractions(storage);
    }

    @Test
    void 削除の後にファイルを一つ消せなくても成功し残りを消す() throws Exception {
        when(images.findKeysByPostId(POST)).thenReturn(List.of("k1", "k2"));
        when(posts.deleteOwn(POST, USER)).thenReturn(1);
        doThrow(new IOException("消せない")).when(storage).delete("k1");

        service.delete(USER, POST);

        verify(storage).delete("k2");
    }
}
