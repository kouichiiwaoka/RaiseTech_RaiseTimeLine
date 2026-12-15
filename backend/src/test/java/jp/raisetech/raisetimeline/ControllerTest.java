package jp.raisetech.raisetimeline;

import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;
import jp.raisetech.raisetimeline.auth.SecurityConfig;
import jp.raisetech.raisetimeline.user.UserMapper;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.core.annotation.AliasFor;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

/**
 * 指定したコントローラーだけを、DBを使わずに確かめるテストに付ける。サービスは各テストで{@link MockitoBean}にする。
 * SecurityConfigは自動では読まれず、標準の設定だとCSRFの確認で403になるため取り込む。UserMapperはSecurityConfigが使う。
 */
@Target(ElementType.TYPE)
@Retention(RetentionPolicy.RUNTIME)
@WebMvcTest
@Import(SecurityConfig.class)
@MockitoBean(types = UserMapper.class)
public @interface ControllerTest {

    @AliasFor(annotation = WebMvcTest.class, attribute = "controllers")
    Class<?>[] value();
}
