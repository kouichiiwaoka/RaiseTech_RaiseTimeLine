package jp.raisetech.raisetimeline.like;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** いいねのAPI（docs/design/technical-architecture.md「APIの一覧」）。 */
@Tag(name = "いいね", description = "投稿へのいいねの付け外し")
@RestController
@RequestMapping("/api/posts/{id}/like")
public class LikeController {

    private final LikeService likes;

    public LikeController(LikeService likes) {
        this.likes = likes;
    }

    @Operation(summary = "いいねを付ける", description = "付いていても同じ結果を返す。")
    @ApiResponse(responseCode = "200", description = "付けた後の状態")
    @ApiResponse(responseCode = "404", description = "投稿が無い")
    @PutMapping
    public LikeResponse like(
            @Parameter(hidden = true) @AuthenticationPrincipal Jwt principal,
            @Parameter(description = "投稿のID", example = "1") @PathVariable long id) {
        return likes.like(Long.parseLong(principal.getSubject()), id);
    }

    @Operation(summary = "いいねを外す", description = "付いていなくても同じ結果を返す。")
    @ApiResponse(responseCode = "200", description = "外した後の状態")
    @ApiResponse(responseCode = "404", description = "投稿が無い")
    @DeleteMapping
    public LikeResponse unlike(
            @Parameter(hidden = true) @AuthenticationPrincipal Jwt principal,
            @Parameter(description = "投稿のID", example = "1") @PathVariable long id) {
        return likes.unlike(Long.parseLong(principal.getSubject()), id);
    }
}
