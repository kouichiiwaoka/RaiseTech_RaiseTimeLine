package jp.raisetech.raisetimeline.health;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

/** 起動の確認用。APIが動いていて、DBに問い合わせられるかを返す。 */
@RestController
public class HealthController {

    private static final Logger log = LoggerFactory.getLogger(HealthController.class);

    /** 応答の形。項目の順番を固定するためrecordにする。 */
    public record Health(String status, String db) {}

    private final JdbcTemplate jdbcTemplate;

    public HealthController(JdbcTemplate jdbcTemplate) {
        this.jdbcTemplate = jdbcTemplate;
    }

    @GetMapping("/api/health")
    public ResponseEntity<Health> health() {
        try {
            jdbcTemplate.queryForObject("SELECT 1", Integer.class);
            return ResponseEntity.ok(new Health("ok", "ok"));
        } catch (RuntimeException e) {
            // 監視の条件（infra/terraform/monitoring.tf）がこの文言を見ている。変えるときは一緒に変える
            log.error("DBに問い合わせできません", e);
            return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE).body(new Health("ng", "ng"));
        }
    }
}
