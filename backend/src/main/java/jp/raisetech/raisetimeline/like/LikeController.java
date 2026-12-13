package jp.raisetech.raisetimeline.like;

import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** いいねのAPI（docs/technical-architecture.md「APIの一覧」）。 */
@RestController
@RequestMapping("/api/posts/{id}/like")
public class LikeController {

    private final LikeService likes;

    public LikeController(LikeService likes) {
        this.likes = likes;
    }

    @PutMapping
    public LikeResponse like(@AuthenticationPrincipal Jwt principal, @PathVariable long id) {
        return likes.like(Long.parseLong(principal.getSubject()), id);
    }

    @DeleteMapping
    public LikeResponse unlike(@AuthenticationPrincipal Jwt principal, @PathVariable long id) {
        return likes.unlike(Long.parseLong(principal.getSubject()), id);
    }
}
