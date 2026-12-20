package jp.raisetech.raisetimeline.health;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.spi.ILoggingEvent;
import jp.raisetech.raisetimeline.TestcontainersConfiguration;
import jp.raisetech.raisetimeline.logging.LogCapture;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.RegisterExtension;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders;
import org.springframework.test.web.servlet.result.MockMvcResultMatchers;

@SpringBootTest
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class HealthControllerTest {

    @RegisterExtension
    final LogCapture logs = new LogCapture(HealthController.class);

    @Autowired
    MockMvc mvc;

    @MockitoSpyBean
    JdbcTemplate jdbc;

    @Test
    void DBにつながるとstatusとdbがokになる() throws Exception {
        mvc.perform(MockMvcRequestBuilders.get("/api/health"))
                .andExpect(MockMvcResultMatchers.status().isOk())
                .andExpect(MockMvcResultMatchers.content().string("{\"status\":\"ok\",\"db\":\"ok\"}"));
    }

    @Test
    void DBに問い合わせできないと503とngを返しERRORを残す() throws Exception {
        doThrow(new DataAccessResourceFailureException("down")).when(jdbc).queryForObject(anyString(), eq(Integer.class));

        mvc.perform(MockMvcRequestBuilders.get("/api/health"))
                .andExpect(MockMvcResultMatchers.status().isServiceUnavailable())
                .andExpect(MockMvcResultMatchers.content().string("{\"status\":\"ng\",\"db\":\"ng\"}"));
        assertThat(logs.events()).extracting(ILoggingEvent::getLevel).containsExactly(Level.ERROR);
    }
}
