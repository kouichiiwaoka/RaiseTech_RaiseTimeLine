package jp.raisetech.raisetimeline.image;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;

import java.util.List;
import jp.raisetech.raisetimeline.MapperTest;
import jp.raisetech.raisetimeline.TestRows;
import jp.raisetech.raisetimeline.image.ImageMapper.PostImageRow;
import jp.raisetech.raisetimeline.image.ImageMapper.StoredImage;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

@MapperTest
class ImageMapperTest {

    @Autowired
    ImageMapper images;

    @Autowired
    TestRows rows;

    @Test
    void 複数の投稿の画像を投稿ごとに並び順で返し指定しない投稿は含まない() {
        long a = rows.user("aaa");
        long p1 = rows.post(a);
        long p2 = rows.post(a);
        long other = rows.post(a);
        // 保存した順と並び順を逆にする
        images.insert(p2, 1, "p2-1", "image/png", 50, 60);
        images.insert(p1, 2, "p1-2", "image/png", 30, 40);
        images.insert(p1, 1, "p1-1", "image/jpeg", 10, 20);
        images.insert(other, 1, "other-1", "image/png", 70, 80);

        assertThat(images.findByPostIds(List.of(p2, p1)))
                .extracting(PostImageRow::postId, PostImageRow::width, PostImageRow::height)
                .containsExactly(tuple(p1, 10, 20), tuple(p1, 30, 40), tuple(p2, 50, 60));
        assertThat(images.findByPostIds(List.of(p2))).extracting(PostImageRow::id).containsExactly(
                rows.one(Long.class, "SELECT id FROM post_images WHERE storage_key = 'p2-1'"));
    }

    @Test
    void 画像のidから保存先の鍵と種類を返し無ければnull() {
        long postId = rows.post(rows.user("aaa"));
        images.insert(postId, 1, "key-1", "image/jpeg", 10, 20);
        images.insert(postId, 2, "key-2", "image/png", 10, 20);
        long id = rows.one(Long.class, "SELECT id FROM post_images WHERE storage_key = 'key-2'");

        assertThat(images.findById(id)).isEqualTo(new StoredImage("key-2", "image/png"));
        assertThat(images.findById(id + 1000)).isNull();
    }

    @Test
    void 投稿の画像の鍵だけを返し画像が無ければ空() {
        long a = rows.user("aaa");
        long p1 = rows.post(a);
        long p2 = rows.post(a);
        long none = rows.post(a);
        images.insert(p1, 1, "p1-1", "image/png", 1, 1);
        images.insert(p1, 2, "p1-2", "image/png", 1, 1);
        images.insert(p2, 1, "p2-1", "image/png", 1, 1);

        assertThat(images.findKeysByPostId(p1)).containsExactlyInAnyOrder("p1-1", "p1-2");
        assertThat(images.findKeysByPostId(none)).isEmpty();
    }
}
