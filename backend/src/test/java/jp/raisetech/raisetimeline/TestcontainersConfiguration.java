package jp.raisetech.raisetimeline;

import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.context.annotation.Bean;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

/**
 * テスト用のPostgreSQLをコンテナで用意する。開発用のDB（127.0.0.1:5433）は使わない。
 * 版は docker/compose.yaml と同じにする。
 */
@TestConfiguration(proxyBeanMethods = false)
public class TestcontainersConfiguration {

    @Bean
    @ServiceConnection
    PostgreSQLContainer postgresContainer() {
        return new PostgreSQLContainer(DockerImageName.parse("postgres:18.7"));
    }

    /** SQLの回数を数える。テストの設定を1つにそろえ、テストクラスの間でSpringとコンテナを使い回すためここに置く。 */
    @Bean
    SqlCounter sqlCounter() {
        return new SqlCounter();
    }
}
