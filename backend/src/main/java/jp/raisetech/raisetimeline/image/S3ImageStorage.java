package jp.raisetech.raisetimeline.image;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.file.NoSuchFileException;
import software.amazon.awssdk.core.exception.SdkException;
import software.amazon.awssdk.core.sync.RequestBody;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.model.NoSuchKeyException;

/** 画像をAmazon S3のバケットに保存する。S3の失敗は、ローカルと同じくIOExceptionにそろえる。 */
public final class S3ImageStorage implements ImageStorage {

    private final S3Client s3;
    private final String bucket;

    public S3ImageStorage(S3Client s3, String bucket) {
        this.s3 = s3;
        this.bucket = bucket;
    }

    @Override
    public void save(String key, byte[] data) throws IOException {
        ImageStorage.requireKey(key);
        // RequestBody.fromBytesは中身をもう1つ写すため、大きい画像でメモリを余分に使わないよう直接読ませる
        RequestBody body = RequestBody.fromContentProvider(
                () -> new ByteArrayInputStream(data), data.length, "application/octet-stream");
        try {
            s3.putObject(r -> r.bucket(bucket).key(key), body);
        } catch (SdkException e) {
            throw new IOException("画像をS3に保存できません", e);
        }
    }

    /** 全体をメモリに載せず、S3から受け取りながら返す。呼んだ側が閉じる。 */
    @Override
    public InputStream open(String key) throws IOException {
        ImageStorage.requireKey(key);
        try {
            return s3.getObject(r -> r.bucket(bucket).key(key));
        } catch (NoSuchKeyException e) {
            // バケットが無い場合（NoSuchBucket）も404だが、設定の誤りのためここには含めない
            NoSuchFileException missing = new NoSuchFileException(key);
            missing.initCause(e);
            throw missing;
        } catch (SdkException e) {
            throw new IOException("画像をS3から取得できません", e);
        }
    }

    /** 無い画像を消しても、S3は成功を返す。 */
    @Override
    public void delete(String key) throws IOException {
        ImageStorage.requireKey(key);
        try {
            s3.deleteObject(r -> r.bucket(bucket).key(key));
        } catch (SdkException e) {
            throw new IOException("画像をS3から削除できません", e);
        }
    }
}
