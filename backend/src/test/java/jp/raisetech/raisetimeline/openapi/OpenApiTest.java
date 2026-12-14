package jp.raisetech.raisetimeline.openapi;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.redirectedUrl;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import jp.raisetech.raisetimeline.TestcontainersConfiguration;
import org.hamcrest.Matchers;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.test.web.servlet.MockMvc;

/** API仕様書とSwagger UI（#50）。 */
@SpringBootTest
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class OpenApiTest {

    static final String DOCS_CSP =
            "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'";

    @Autowired
    MockMvc mvc;

    @Test
    void T1_トークン無しで仕様書が取れ_各APIとBearerの付け方が載り_公開のパスには鍵が付かない() throws Exception {
        mvc.perform(get("/v3/api-docs"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.info.title").value("RaiseTimeLine API"))
                .andExpect(jsonPath("$.paths['/api/posts']").exists())
                .andExpect(jsonPath("$.paths['/api/images/{id}']").exists())
                .andExpect(jsonPath("$.paths['/api/users/{handle}']").exists())
                .andExpect(jsonPath("$.components.securitySchemes.bearerAuth.scheme").value("bearer"))
                .andExpect(jsonPath("$.security[0].bearerAuth").exists())
                .andExpect(jsonPath("$.paths['/api/auth/signup'].post.security", Matchers.empty()))
                .andExpect(jsonPath("$.paths['/api/auth/login'].post.security", Matchers.empty()))
                .andExpect(jsonPath("$.paths['/api/auth/refresh'].post.security", Matchers.empty()))
                .andExpect(jsonPath("$.paths['/api/auth/logout'].post.security", Matchers.empty()))
                .andExpect(jsonPath("$.paths['/api/health'].get.security", Matchers.empty()))
                .andExpect(jsonPath("$.paths['/api/auth/me'].get.security").doesNotExist())
                .andExpect(jsonPath("$.paths['/api/posts'].get.security").doesNotExist())
                .andExpect(header().string("Content-Security-Policy", DOCS_CSP));
    }

    @Test
    void T2_トークン無しでSwagger_UIと設定とYAMLが取れる() throws Exception {
        mvc.perform(get("/swagger-ui.html"))
                .andExpect(status().is3xxRedirection())
                .andExpect(redirectedUrl("/swagger-ui/index.html"));
        mvc.perform(get("/swagger-ui/index.html"))
                .andExpect(status().isOk())
                .andExpect(header().string("Content-Security-Policy", DOCS_CSP));
        mvc.perform(get("/swagger-ui/swagger-ui.css")).andExpect(status().isOk());
        mvc.perform(get("/v3/api-docs/swagger-config")).andExpect(status().isOk());
        mvc.perform(get("/v3/api-docs.yaml")).andExpect(status().isOk());
    }

    @Test
    void T3_APIの側は今までどおりトークン無しで401と元のCSP() throws Exception {
        mvc.perform(get("/api/posts"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.message").value("ログインしてください"))
                .andExpect(header().string("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'"));
    }

    @Test
    void T4_不正なトークンが付いていても仕様書は取れる() throws Exception {
        mvc.perform(get("/v3/api-docs").header("Authorization", "Bearer broken"))
                .andExpect(status().isOk());
    }

    @Nested
    @SpringBootTest(properties = {"springdoc.api-docs.enabled=false", "springdoc.swagger-ui.enabled=false"})
    @AutoConfigureMockMvc
    @Import(TestcontainersConfiguration.class)
    class 無効にした場合 {

        @Autowired
        MockMvc mvc;

        @Test
        void T5_設定で無効にすると仕様書とSwagger_UIは404() throws Exception {
            // 仕様書のパスはapiDocsSecurityがpermitAllのまま受けるため、401ではなく、返す処理が無い404になる
            mvc.perform(get("/v3/api-docs")).andExpect(status().isNotFound());
            mvc.perform(get("/swagger-ui/index.html")).andExpect(status().isNotFound());
        }
    }
}
