package jp.raisetech.raisetimeline.image;

import java.io.IOException;
import java.io.InputStream;
import java.nio.file.NoSuchFileException;
import jp.raisetech.raisetimeline.error.ApiException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.io.InputStreamResource;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

/**
 * 画像を返す（docs/design/technical-architecture.md「画像の保存」）。ログインの確認はSecurityConfigが毎回行う。
 * Content-TypeはDBの値にし、X-Content-Type-Options: nosniffはSpring Securityの既定で付く。
 */
@RestController
public class ImageController {

    private static final Logger log = LoggerFactory.getLogger(ImageController.class);

    private final ImageMapper images;
    private final ImageStorage storage;

    public ImageController(ImageMapper images, ImageStorage storage) {
        this.images = images;
        this.storage = storage;
    }

    @GetMapping("/api/images/{id}")
    public ResponseEntity<InputStreamResource> get(@PathVariable long id) throws IOException {
        ImageMapper.StoredImage image = images.findById(id);
        if (image == null) {
            throw notFound();
        }
        InputStream in;
        try {
            in = storage.open(image.storageKey());
        } catch (NoSuchFileException e) {
            // DBに情報があるのにファイルが無い。利用者には無い画像と同じに見せ、調べられるようにログに残す。
            // 監視の条件（infra/terraform/monitoring.tf）がこの文言を見ている。変えるときは一緒に変える
            log.error("画像のファイルがありません storage_key={}", image.storageKey());
            throw notFound();
        }
        return ResponseEntity.ok().contentType(MediaType.parseMediaType(image.contentType()))
                .body(new InputStreamResource(in));
    }

    private static ApiException notFound() {
        return new ApiException(HttpStatus.NOT_FOUND, "画像が見つかりません");
    }
}
