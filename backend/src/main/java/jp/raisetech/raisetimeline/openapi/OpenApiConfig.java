package jp.raisetech.raisetimeline.openapi;

import io.swagger.v3.oas.models.Components;
import io.swagger.v3.oas.models.OpenAPI;
import io.swagger.v3.oas.models.info.Info;
import io.swagger.v3.oas.models.security.SecurityRequirement;
import io.swagger.v3.oas.models.security.SecurityScheme;
import java.util.List;
import jp.raisetech.raisetimeline.auth.SecurityConfig;
import org.springdoc.core.customizers.OpenApiCustomizer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * API仕様書（docs/design/technical-architecture.md「API仕様書」）。
 * springdocがコントローラーから仕様書を作る。コントローラーには仕様書のためのアノテーションを付けず、
 * 題名とアクセストークン（Bearer）の付け方だけをここで足す。
 */
@Configuration
public class OpenApiConfig {

    static final String BEARER = "bearerAuth";

    @Bean
    OpenAPI openApi() {
        return new OpenAPI()
                .info(new Info().title("RaiseTimeLine API").version("0.0.1"))
                .components(new Components().addSecuritySchemes(BEARER,
                        new SecurityScheme().type(SecurityScheme.Type.HTTP).scheme("bearer").bearerFormat("JWT")))
                .addSecurityItem(new SecurityRequirement().addList(BEARER));
    }

    /** ログインしていなくても使えるパス（SecurityConfig.PUBLIC_PATHS）は、全体に付けたアクセストークンの要件を外す。 */
    @Bean
    OpenApiCustomizer publicPaths() {
        return api -> api.getPaths().forEach((path, item) -> {
            if (SecurityConfig.PUBLIC_PATHS.contains(path)) {
                item.readOperations().forEach(op -> op.setSecurity(List.of()));
            }
        });
    }
}
