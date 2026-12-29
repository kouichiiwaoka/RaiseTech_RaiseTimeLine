package jp.raisetech.raisetimeline.image;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.request;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.file.NoSuchFileException;
import java.util.concurrent.atomic.AtomicBoolean;
import jp.raisetech.raisetimeline.ControllerTest;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.http.HttpMethod;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

/** 画像を返すコントローラーの単体テスト（DBとファイルを使わず、Mapperと保存先はモック）。 */
@ControllerTest(ImageController.class)
@ExtendWith(OutputCaptureExtension.class)
class ImageControllerUnitTest {

    static final long IMAGE = 44;
    static final String KEY = "key-of-image";
    static final String NOT_FOUND = "{\"message\":\"画像が見つかりません\",\"errors\":[]}";

    @Autowired
    MockMvc mvc;
    @MockitoBean
    ImageMapper images;
    @MockitoBean
    ImageStorage storage;

    ResultActions getImage(String id) throws Exception {
        return mvc.perform(get("/api/images/" + id).with(jwt().jwt(j -> j.subject("11"))));
    }

    // I-1
    @ParameterizedTest
    @ValueSource(strings = {"image/jpeg", "image/png"})
    void DBの種類と保存先の中身を返す(String contentType) throws Exception {
        byte[] data = {1, 2, 3, (byte) 0xFF};
        when(images.findById(IMAGE)).thenReturn(new ImageMapper.StoredImage(KEY, contentType));
        when(storage.open(KEY)).thenReturn(new ByteArrayInputStream(data));

        getImage("44").andExpect(status().isOk())
                .andExpect(content().contentType(contentType))
                .andExpect(content().bytes(data));
    }

    /** 閉じないと、S3への接続が1回ごとに残る。 */
    @ParameterizedTest
    @CsvSource({"GET,", "GET,*", "HEAD,", "HEAD,*"})
    void 本文を返さない場合も保存先の中身を閉じる(String method, String ifNoneMatch) throws Exception {
        AtomicBoolean closed = new AtomicBoolean();
        when(images.findById(IMAGE)).thenReturn(new ImageMapper.StoredImage(KEY, "image/png"));
        when(storage.open(KEY)).thenReturn(new ByteArrayInputStream(new byte[] {1}) {
            @Override
            public void close() {
                closed.set(true);
            }
        });

        var request = request(HttpMethod.valueOf(method), "/api/images/44").with(jwt().jwt(j -> j.subject("11")));
        if (ifNoneMatch != null) {
            request.header("If-None-Match", ifNoneMatch);
        }
        mvc.perform(request);
        assertThat(closed).isTrue();
    }

    // I-2
    @Test
    void DBに無い画像は404で保存先を開かない() throws Exception {
        getImage("44").andExpect(status().isNotFound()).andExpect(content().string(NOT_FOUND));
        getImage("abc").andExpect(status().isBadRequest());
        verifyNoInteractions(storage);
    }

    // I-3
    @Test
    void ファイルが無い画像は404で鍵をログに残す(CapturedOutput output) throws Exception {
        when(images.findById(IMAGE)).thenReturn(new ImageMapper.StoredImage(KEY, "image/png"));
        when(storage.open(KEY)).thenThrow(new NoSuchFileException("/path/to/file"));

        getImage("44").andExpect(status().isNotFound()).andExpect(content().string(NOT_FOUND));
        assertThat(output.getOut()).contains("storage_key=" + KEY);
    }

    // I-4
    @Test
    void 保存先の障害は404にせず詳細を出さない500にする(CapturedOutput output) throws Exception {
        when(images.findById(IMAGE)).thenReturn(new ImageMapper.StoredImage(KEY, "image/png"));
        when(storage.open(KEY)).thenThrow(new IOException("内部の秘密の詳細"));

        getImage("44").andExpect(status().isInternalServerError())
                .andExpect(content().string("{\"message\":\"サーバーでエラーが起きました\",\"errors\":[]}"));
        assertThat(output.getOut()).contains("内部の秘密の詳細");
    }
}
