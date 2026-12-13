package jp.raisetech.raisetimeline.post;

import java.util.List;
import jp.raisetech.raisetimeline.error.ApiException;
import jp.raisetech.raisetimeline.error.ErrorResponse;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** 投稿の作成・取得・削除と、タイムラインの一覧（docs/functional-specification.md F-04・F-05・F-07・F-08）。 */
@Service
public class PostService {

    static final int PAGE_SIZE = 20;
    static final int BODY_MAX = 280;

    private final PostMapper posts;

    public PostService(PostMapper posts) {
        this.posts = posts;
    }

    /** 一覧の範囲。 */
    public enum Scope { ALL, FOLLOWING }

    @Transactional
    public PostResponse create(long userId, String rawBody) {
        String body = normalizeBody(rawBody);
        long id = posts.insert(userId, body);
        return PostResponse.of(posts.findById(id, userId));
    }

    /** viewerIdは見る人のID（いいねしたかを返すため）。 */
    public PostResponse find(long viewerId, long id) {
        PostRow row = posts.findById(id, viewerId);
        if (row == null) {
            throw notFound();
        }
        return PostResponse.of(row);
    }

    public PostResponse.Page list(long userId, Scope scope, Long before) {
        List<PostRow> rows = scope == Scope.FOLLOWING
                ? posts.findFollowing(userId, before, PAGE_SIZE + 1)
                : posts.findAll(userId, before, PAGE_SIZE + 1);
        boolean hasMore = rows.size() > PAGE_SIZE;
        List<PostResponse> items = rows.stream().limit(PAGE_SIZE).map(PostResponse::of).toList();
        return new PostResponse.Page(items, hasMore);
    }

    /** 本人の投稿だけを消す。画像・いいね・コメントは外部キーのON DELETE CASCADEで一緒に消える。 */
    @Transactional
    public void delete(long userId, long id) {
        if (posts.deleteOwn(id, userId) == 1) {
            return;
        }
        if (posts.exists(id)) {
            throw new ApiException(HttpStatus.FORBIDDEN, "ほかの人の投稿は削除できません");
        }
        throw notFound();
    }

    /**
     * 本文を保存する形にそろえて確かめる（docs/functional-specification.md「入力のルール」）。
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
