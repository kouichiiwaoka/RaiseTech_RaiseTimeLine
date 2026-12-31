package jp.raisetech.raisetimeline.post;

import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.Part;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import jp.raisetech.raisetimeline.error.ApiException;
import jp.raisetech.raisetimeline.error.ErrorResponse;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** 投稿とタイムラインのAPI（docs/design/technical-architecture.md「APIの一覧」）。 */
@RestController
@RequestMapping("/api/posts")
public class PostController {

    static final String BODY_PART = "body";
    static final String IMAGES_PART = "images";
    /** 本文の部品の大きさの上限。280文字を4バイトずつ、改行をCRLFで送っても収まり、前後の空白にも余裕を残す。 */
    static final int BODY_MAX_BYTES = 8 * 1024;

    private final PostService posts;

    public PostController(PostService posts) {
        this.posts = posts;
    }

    /** scopeを省略すると全員、followingならフォロー中の人と自分。それ以外（空を含む）は400。 */
    @GetMapping
    public PostResponse.Page list(@AuthenticationPrincipal Jwt principal,
            @RequestParam(required = false) String scope, @RequestParam(required = false) Long before) {
        PostService.Scope s;
        if (scope == null) {
            s = PostService.Scope.ALL;
        } else if (scope.equals("following")) {
            s = PostService.Scope.FOLLOWING;
        } else {
            throw new ApiException(HttpStatus.BAD_REQUEST, "入力内容を確かめてください",
                    List.of(new ErrorResponse.FieldError("scope", "scopeは省略するかfollowingにしてください")));
        }
        return posts.list(userId(principal), s, before);
    }

    /**
     * 本文をmultipart/form-dataの「body」の部品、画像を「images」のファイルの部品（送った順）で受け取る。クエリの値は使わない。
     * ほかの部品が付いていたら黙って捨てずに400にする。ファイルを選ばなかったときにブラウザが送る、
     * ファイル名が空で中身の無い「images」の部品は無視する。
     */
    @PostMapping(consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<PostResponse> create(@AuthenticationPrincipal Jwt principal, HttpServletRequest request)
            throws IOException, ServletException {
        List<String> bodies = new ArrayList<>();
        List<PostService.Upload> uploads = new ArrayList<>();
        List<ErrorResponse.FieldError> errors = new ArrayList<>();
        for (Part part : request.getParts()) {
            if (IMAGES_PART.equals(part.getName())) {
                String filename = part.getSubmittedFileName();
                if (filename == null) {
                    errors.add(new ErrorResponse.FieldError(IMAGES_PART, "画像はファイルで送ってください"));
                } else if (!(filename.isEmpty() && part.getSize() == 0)) {
                    uploads.add(part::getInputStream);
                }
                continue;
            }
            if (!BODY_PART.equals(part.getName()) || part.getSubmittedFileName() != null) {
                errors.add(new ErrorResponse.FieldError(part.getName(), "本文と画像のほかは送れません"));
                continue;
            }
            // 本文は280文字（UTF-8で最大でも数KB）しか要らないため、文字の部品が大きくても全部はメモリに読まない
            if (part.getSize() > BODY_MAX_BYTES) {
                errors.add(new ErrorResponse.FieldError(BODY_PART, "本文は" + PostService.BODY_MAX + "文字までです"));
                continue;
            }
            try (InputStream in = part.getInputStream()) {
                bodies.add(new String(in.readNBytes(BODY_MAX_BYTES), StandardCharsets.UTF_8));
            }
        }
        if (bodies.size() > 1) {
            errors.add(new ErrorResponse.FieldError(BODY_PART, "本文は1つだけ送ってください"));
        }
        if (!errors.isEmpty()) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "入力内容を確かめてください", errors);
        }
        PostResponse created = posts.create(userId(principal), bodies.isEmpty() ? null : bodies.get(0), uploads);
        return ResponseEntity.status(HttpStatus.CREATED).body(created);
    }

    @GetMapping("/{id}")
    public PostResponse find(@AuthenticationPrincipal Jwt principal, @PathVariable long id) {
        return posts.find(userId(principal), id);
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Void> delete(@AuthenticationPrincipal Jwt principal, @PathVariable long id) {
        posts.delete(userId(principal), id);
        return ResponseEntity.noContent().build();
    }

    private static long userId(Jwt principal) {
        return Long.parseLong(principal.getSubject());
    }
}
