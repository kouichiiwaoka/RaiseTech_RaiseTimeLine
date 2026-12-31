package jp.raisetech.raisetimeline.image;

import java.io.IOException;
import java.io.InputStream;
import java.util.regex.Pattern;

/**
 * 画像の本体の保存先（docs/design/technical-architecture.md「画像の保存」）。
 * app.images.storageの値で、ディレクトリ（local）かS3（s3）の実装を選ぶ。keyはUUIDの文字列で、利用者のファイル名は使わない。
 */
public interface ImageStorage {

    /** UUIDの形だけを受け付け、保存先の外（..や/を含む名前）を指せないようにする。 */
    Pattern KEY = Pattern.compile("[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}");

    void save(String key, byte[] data) throws IOException;

    /** 保存した画像を開く。無ければjava.nio.file.NoSuchFileExceptionを投げる。 */
    InputStream open(String key) throws IOException;

    void delete(String key) throws IOException;

    static void requireKey(String key) {
        if (key == null || !KEY.matcher(key).matches()) {
            throw new IllegalArgumentException("画像の鍵の形が正しくありません");
        }
    }
}
