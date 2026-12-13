package jp.raisetech.raisetimeline.comment;

import java.util.List;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

/**
 * commentsの読み書き（MyBatis）。SQLは同じパッケージの階層のCommentMapper.xmlにある。一覧はidの昇順で、afterより大きいidを取る。
 * コメントした人はJOINで一緒に取り、コメントごとにusersを問い合わせない（N+1を起こさない）。
 */
@Mapper
public interface CommentMapper {

    /** コメントし、採番したidを返す。投稿が無いときは挿入せず、nullを返す。 */
    Long insert(@Param("postId") long postId, @Param("userId") long userId, @Param("body") String body);

    CommentRow findById(long id);

    /** 投稿のコメント。limitは1ページの件数＋1（続きがあるかを知るため）。 */
    List<CommentRow> findByPost(@Param("postId") long postId, @Param("after") Long after, @Param("limit") int limit);

    /** 本人のコメントだけを消し、消した件数を返す。 */
    int deleteOwn(@Param("id") long id, @Param("userId") long userId);

    boolean exists(long id);
}
