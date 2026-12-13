package jp.raisetech.raisetimeline.image;

import java.io.IOException;
import java.io.InputStream;

/**
 * 画像の本体の保存先（docs/technical-architecture.md「画像の保存」）。
 * ローカルはディレクトリ、本番はS3の実装に差し替える。keyはUUIDの文字列で、利用者のファイル名は使わない。
 */
public interface ImageStorage {

    void save(String key, byte[] data) throws IOException;

    /** 保存した画像を開く。無ければjava.nio.file.NoSuchFileExceptionを投げる。 */
    InputStream open(String key) throws IOException;

    void delete(String key) throws IOException;
}
