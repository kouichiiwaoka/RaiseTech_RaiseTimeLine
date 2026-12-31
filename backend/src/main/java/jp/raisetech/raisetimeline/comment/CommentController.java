package jp.raisetech.raisetimeline.comment;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** コメントのAPI（docs/design/technical-architecture.md「APIの一覧」）。 */
@RestController
public class CommentController {

    private final CommentService comments;

    public CommentController(CommentService comments) {
        this.comments = comments;
    }

    @GetMapping("/api/posts/{id}/comments")
    public CommentResponse.Page list(@PathVariable long id, @RequestParam(required = false) Long after) {
        return comments.list(id, after);
    }

    /** 本文をJSONの{"body": "..."}で受け取る。 */
    @PostMapping("/api/posts/{id}/comments")
    public ResponseEntity<CommentResponse> create(@AuthenticationPrincipal Jwt principal, @PathVariable long id,
            @RequestBody CommentResponse.Request request) {
        CommentResponse created = comments.create(userId(principal), id, request.body());
        return ResponseEntity.status(HttpStatus.CREATED).body(created);
    }

    @DeleteMapping("/api/comments/{id}")
    public ResponseEntity<Void> delete(@AuthenticationPrincipal Jwt principal, @PathVariable long id) {
        comments.delete(userId(principal), id);
        return ResponseEntity.noContent().build();
    }

    private static long userId(Jwt principal) {
        return Long.parseLong(principal.getSubject());
    }
}
