package jp.raisetech.raisetimeline.image;

import java.util.List;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

/** post_imagesの読み書き（MyBatis）。SQLは同じパッケージの階層のImageMapper.xmlにある。 */
@Mapper
public interface ImageMapper {

    /** 投稿の画像の情報。 */
    record PostImageRow(Long id, Long postId, Integer width, Integer height) {}

    /** 画像を返すための保存先と種類。 */
    record StoredImage(String storageKey, String contentType) {}

    void insert(@Param("postId") long postId, @Param("position") int position, @Param("storageKey") String storageKey,
            @Param("contentType") String contentType, @Param("width") int width, @Param("height") int height);

    /** 表示する投稿の画像を1回でまとめて取る。投稿ごとに並び順で返す。 */
    List<PostImageRow> findByPostIds(@Param("postIds") List<Long> postIds);

    StoredImage findById(@Param("id") long id);

    List<String> findKeysByPostId(@Param("postId") long postId);
}
