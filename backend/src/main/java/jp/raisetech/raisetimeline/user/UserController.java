package jp.raisetech.raisetimeline.user;

import jakarta.validation.Valid;
import jp.raisetech.raisetimeline.post.PostResponse;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * プロフィール・ユーザー検索・フォローのAPI（docs/design/technical-architecture.md「APIの一覧」）。
 * ユーザーIDは3文字以上のため、/api/users/meは誰かのユーザーIDと重ならない。
 */
@RestController
@RequestMapping("/api/users")
public class UserController {

    private final UserService users;

    public UserController(UserService users) {
        this.users = users;
    }

    @GetMapping
    public UserResponses.Page<UserResponses.Summary> search(@AuthenticationPrincipal Jwt principal,
            @RequestParam(required = false) String handlePrefix, @RequestParam(required = false) String after) {
        return users.search(userId(principal), handlePrefix, after);
    }

    @PutMapping("/me")
    public UserResponses.Profile update(@AuthenticationPrincipal Jwt principal,
            @Valid @RequestBody UpdateProfileRequest body) {
        return users.update(userId(principal), body);
    }

    @GetMapping("/{handle}")
    public UserResponses.Profile profile(@AuthenticationPrincipal Jwt principal, @PathVariable String handle) {
        return users.profile(userId(principal), handle);
    }

    @GetMapping("/{handle}/posts")
    public PostResponse.Page posts(@AuthenticationPrincipal Jwt principal, @PathVariable String handle,
            @RequestParam(required = false) Long before) {
        return users.posts(userId(principal), handle, before);
    }

    @PutMapping("/{handle}/follow")
    public UserResponses.Follow follow(@AuthenticationPrincipal Jwt principal, @PathVariable String handle) {
        return users.follow(userId(principal), handle);
    }

    @DeleteMapping("/{handle}/follow")
    public UserResponses.Follow unfollow(@AuthenticationPrincipal Jwt principal, @PathVariable String handle) {
        return users.unfollow(userId(principal), handle);
    }

    @GetMapping("/{handle}/following")
    public UserResponses.Page<UserResponses.FollowEntry> following(@AuthenticationPrincipal Jwt principal,
            @PathVariable String handle, @RequestParam(required = false) Long before) {
        return users.following(userId(principal), handle, before);
    }

    @GetMapping("/{handle}/followers")
    public UserResponses.Page<UserResponses.FollowEntry> followers(@AuthenticationPrincipal Jwt principal,
            @PathVariable String handle, @RequestParam(required = false) Long before) {
        return users.followers(userId(principal), handle, before);
    }

    private static long userId(Jwt principal) {
        return Long.parseLong(principal.getSubject());
    }
}
