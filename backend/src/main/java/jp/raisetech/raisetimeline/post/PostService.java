package jp.raisetech.raisetimeline.post;

import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;
import jp.raisetech.raisetimeline.error.ApiException;
import jp.raisetech.raisetimeline.error.ErrorResponse;
import jp.raisetech.raisetimeline.image.ImageMapper;
import jp.raisetech.raisetimeline.image.ImageProcessor;
import jp.raisetech.raisetimeline.image.ImageStorage;
import jp.raisetech.raisetimeline.validation.VisibleText;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

/** 投稿の作成・取得・削除と、タイムラインの一覧（docs/design/functional-specification.md F-04〜F-08）。 */
@Service
public class PostService {

    private static final Logger log = LoggerFactory.getLogger(PostService.class);

    static final int PAGE_SIZE = 20;
    static final int BODY_MAX = 280;
    static final int IMAGES_MAX = 4;
    /** 1枚の上限（5MB）。multipartの設定で先に413になるため、ここは読み過ぎない歯止め。 */
    static final int IMAGE_MAX_BYTES = 5 * 1024 * 1024;

    private final PostMapper posts;
    private final ImageMapper images;
    private final ImageProcessor processor;
    private final ImageStorage storage;
    private final TransactionTemplate tx;

    public PostService(PostMapper posts, ImageMapper images, ImageProcessor processor, ImageStorage storage,
            TransactionTemplate tx) {
        this.posts = posts;
        this.images = images;
        this.processor = processor;
        this.storage = storage;
        this.tx = tx;
    }

    /** 一覧の範囲。 */
    public enum Scope { ALL, FOLLOWING }

    /** 受け取った画像の部品。1枚ずつ読むため、開くのは処理する直前にする。 */
    @FunctionalInterface
    public interface Upload {
        InputStream open() throws IOException;
    }

    /**
     * 投稿する（docs/design/database-design.md「画像ファイル」）。本文を確かめてから、画像を1枚ずつ書き直してファイルに保存し、
     * 最後に投稿と画像の行を1つのトランザクションで書く。画像の誤り・保存の失敗・DBの書き込みかコミットの失敗では、
     * 保存済みのファイルを消して投稿全体を保存しない。画像の処理の間はDBの接続を持たない。
     */
    public PostResponse create(long userId, String rawBody, List<Upload> uploads) {
        String body = normalizeBody(rawBody);
        if (uploads.size() > IMAGES_MAX) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "入力内容を確かめてください",
                    List.of(new ErrorResponse.FieldError("images", "画像は" + IMAGES_MAX + "枚までです")));
        }
        List<String> savedKeys = new ArrayList<>();
        long id;
        try {
            List<Saved> saved = new ArrayList<>();
            for (Upload upload : uploads) {
                byte[] input;
                try (InputStream in = upload.open()) {
                    input = in.readNBytes(IMAGE_MAX_BYTES + 1);
                }
                if (input.length > IMAGE_MAX_BYTES) {
                    throw new ApiException(HttpStatus.CONTENT_TOO_LARGE, "画像は1枚5MBまで、全体で25MBまでです");
                }
                ImageProcessor.Processed p = processor.process(input);
                String key = UUID.randomUUID().toString();
                // 書き込みの途中で失敗しても書きかけのファイルを消せるよう、保存の前に後始末の対象へ入れる
                savedKeys.add(key);
                storage.save(key, p.data());
                saved.add(new Saved(key, p.contentType(), p.width(), p.height()));
            }
            id = tx.execute(s -> {
                long postId = posts.insert(userId, body);
                for (int i = 0; i < saved.size(); i++) {
                    Saved img = saved.get(i);
                    images.insert(postId, i + 1, img.key(), img.contentType(), img.width(), img.height());
                }
                return postId;
            });
        } catch (IOException e) {
            removeFiles(savedKeys);
            throw new UncheckedIOException(e);
        } catch (RuntimeException | Error e) {
            removeFiles(savedKeys);
            throw e;
        }
        // コミットの後は、応答を作る読み取りに失敗してもファイルを消さない
        return find(userId, id);
    }

    private record Saved(String key, String contentType, int width, int height) {}

    /** viewerIdは見る人のID（いいねしたかを返すため）。 */
    public PostResponse find(long viewerId, long id) {
        PostRow row = posts.findById(id, viewerId);
        if (row == null) {
            throw notFound();
        }
        return withImages(List.of(row)).get(0);
    }

    public PostResponse.Page list(long userId, Scope scope, Long before) {
        List<PostRow> rows = scope == Scope.FOLLOWING
                ? posts.findFollowing(userId, before, PAGE_SIZE + 1)
                : posts.findAll(userId, before, PAGE_SIZE + 1);
        boolean hasMore = rows.size() > PAGE_SIZE;
        List<PostResponse> items = withImages(rows.stream().limit(PAGE_SIZE).toList());
        return new PostResponse.Page(items, hasMore);
    }

    /** その人の投稿（プロフィール）。並び方と続きの取り方はタイムラインと同じ。 */
    public PostResponse.Page listByUser(long viewerId, long userId, Long before) {
        List<PostRow> rows = posts.findByUser(viewerId, userId, before, PAGE_SIZE + 1);
        boolean hasMore = rows.size() > PAGE_SIZE;
        return new PostResponse.Page(withImages(rows.stream().limit(PAGE_SIZE).toList()), hasMore);
    }

    /** 表示する投稿の画像を、投稿ごとに問い合わせず1回で取って振り分ける。 */
    private List<PostResponse> withImages(List<PostRow> rows) {
        if (rows.isEmpty()) {
            return List.of();
        }
        Map<Long, List<PostResponse.Image>> byPost = images.findByPostIds(rows.stream().map(PostRow::id).toList())
                .stream()
                .collect(Collectors.groupingBy(ImageMapper.PostImageRow::postId,
                        Collectors.mapping(r -> new PostResponse.Image(r.id(), r.width(), r.height()), Collectors.toList())));
        return rows.stream().map(r -> PostResponse.of(r, byPost.getOrDefault(r.id(), List.of()))).toList();
    }

    /**
     * 本人の投稿だけを消す。画像の行・いいね・コメントは外部キーのON DELETE CASCADEで一緒に消える。
     * 画像のファイルは、DBの削除が確定してから消す（docs/design/database-design.md「画像ファイル」）。
     */
    public void delete(long userId, long id) {
        List<String> keys = tx.execute(s -> {
            List<String> k = images.findKeysByPostId(id);
            if (posts.deleteOwn(id, userId) == 1) {
                return k;
            }
            if (posts.exists(id)) {
                throw new ApiException(HttpStatus.FORBIDDEN, "ほかの人の投稿は削除できません");
            }
            throw notFound();
        });
        removeFiles(keys);
    }

    /** ファイルを消す。消せなくても投稿の処理の結果は変えず、ログにstorage_keyを残す。 */
    private void removeFiles(List<String> keys) {
        for (String key : keys) {
            try {
                storage.delete(key);
            } catch (Exception e) {
                log.warn("画像のファイルを消せませんでした storage_key={}", key, e);
            }
        }
    }

    /**
     * 本文を保存する形にそろえて確かめる（docs/design/functional-specification.md「入力のルール」）。
     * ブラウザのフォームは改行をCRLFで送るため、LFにそろえてから前後の空白と改行を除き、コードポイントで数える。
     * PostgreSQLの文字列はNUL（U+0000）を保存できないため、入力の誤りとして断る。
     * コメントの本文も同じ規則のため、CommentServiceからも使う。
     */
    public static String normalizeBody(String raw) {
        if (raw == null) {
            throw invalidBody("本文を入力してください");
        }
        String body = raw.replace("\r\n", "\n").replace('\r', '\n').strip();
        if (body.isEmpty()) {
            throw invalidBody("本文を入力してください");
        }
        if (body.indexOf('\0') >= 0) {
            throw invalidBody("本文に使えない文字が含まれています");
        }
        if (!VisibleText.Validator.hasVisible(body)) {
            throw invalidBody("本文を入力してください");
        }
        if (body.codePointCount(0, body.length()) > BODY_MAX) {
            throw invalidBody("本文は" + BODY_MAX + "文字までです");
        }
        return body;
    }

    private static ApiException invalidBody(String message) {
        return new ApiException(HttpStatus.BAD_REQUEST, "入力内容を確かめてください",
                List.of(new ErrorResponse.FieldError("body", message)));
    }

    private static ApiException notFound() {
        return new ApiException(HttpStatus.NOT_FOUND, "投稿が見つかりません");
    }
}
