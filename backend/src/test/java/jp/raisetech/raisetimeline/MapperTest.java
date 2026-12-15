package jp.raisetech.raisetimeline;

import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;
import org.mybatis.spring.boot.test.autoconfigure.MybatisTest;
import org.springframework.context.annotation.Import;

/**
 * Mapperだけを、使い捨てのPostgreSQLに対して確かめるテストに付ける。サービスやコントローラーは起動しない。
 * 各テストは最後にロールバックする。どのクラスも同じ設定にそろえ、Springとコンテナを使い回す。
 * コミットする@SpringBootTestとはコンテナが別のため、どのテストも表が空の状態から始まる。
 *
 * <p>同じトランザクションの中では、MyBatisが同じ問い合わせの結果を覚えている（1次キャッシュ）。JdbcTemplateの書き込みでは
 * 捨てられないため、「Mapperで読む、TestRowsで入れる、同じ引数でもう一度読む」と古い結果が返る。
 */
@Target(ElementType.TYPE)
@Retention(RetentionPolicy.RUNTIME)
@MybatisTest
@Import({TestcontainersConfiguration.class, TestRows.class})
public @interface MapperTest {}
