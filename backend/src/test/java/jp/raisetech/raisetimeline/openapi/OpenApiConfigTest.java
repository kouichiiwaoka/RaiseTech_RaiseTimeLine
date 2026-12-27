package jp.raisetech.raisetimeline.openapi;

import static org.assertj.core.api.Assertions.assertThat;

import io.swagger.v3.oas.models.OpenAPI;
import io.swagger.v3.oas.models.Operation;
import io.swagger.v3.oas.models.PathItem;
import io.swagger.v3.oas.models.Paths;
import org.junit.jupiter.api.Test;

/**
 * API仕様書の設定の単体テスト（SpringとDBを使わない）。
 * springdocは作った仕様書を使い回すため、OpenApiTestはPITの変異を見つけられない。ここで直接確かめる。
 */
class OpenApiConfigTest {

    @Test
    void 公開のパスのすべての操作からだけ鍵の要件を外す() {
        Operation login = new Operation();
        Operation loginGet = new Operation();
        Operation posts = new Operation();
        OpenAPI api = new OpenAPI().paths(new Paths()
                .addPathItem("/api/auth/login", new PathItem().post(login).get(loginGet))
                .addPathItem("/api/posts", new PathItem().get(posts)));

        new OpenApiConfig().publicPaths().customise(api);

        assertThat(login.getSecurity()).isNotNull().isEmpty();
        assertThat(loginGet.getSecurity()).isNotNull().isEmpty();
        assertThat(posts.getSecurity()).isNull();
    }
}
