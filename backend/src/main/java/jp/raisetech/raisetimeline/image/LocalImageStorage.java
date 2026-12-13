package jp.raisetech.raisetimeline.image;

import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.util.regex.Pattern;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/** 画像をローカルのディレクトリ（app.images.local-dir）に保存する。 */
@Component
public class LocalImageStorage implements ImageStorage {

    /** UUIDの形だけを受け付け、ディレクトリの外（..や/を含む名前）を指せないようにする。 */
    private static final Pattern KEY = Pattern.compile("[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}");

    private final Path dir;

    public LocalImageStorage(@Value("${app.images.local-dir}") Path dir) {
        this.dir = dir.toAbsolutePath().normalize();
        try {
            Files.createDirectories(this.dir);
        } catch (IOException e) {
            throw new UncheckedIOException("画像のディレクトリを作れません", e);
        }
    }

    @Override
    public void save(String key, byte[] data) throws IOException {
        Files.write(path(key), data, StandardOpenOption.CREATE_NEW, StandardOpenOption.WRITE);
    }

    @Override
    public InputStream open(String key) throws IOException {
        return Files.newInputStream(path(key));
    }

    @Override
    public void delete(String key) throws IOException {
        Files.deleteIfExists(path(key));
    }

    Path path(String key) {
        if (key == null || !KEY.matcher(key).matches()) {
            throw new IllegalArgumentException("画像の鍵の形が正しくありません");
        }
        return dir.resolve(key);
    }
}
