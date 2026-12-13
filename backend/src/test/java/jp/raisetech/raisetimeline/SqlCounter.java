package jp.raisetech.raisetimeline;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Properties;
import org.apache.ibatis.cache.CacheKey;
import org.apache.ibatis.executor.Executor;
import org.apache.ibatis.mapping.BoundSql;
import org.apache.ibatis.mapping.MappedStatement;
import org.apache.ibatis.plugin.Interceptor;
import org.apache.ibatis.plugin.Intercepts;
import org.apache.ibatis.plugin.Invocation;
import org.apache.ibatis.plugin.Signature;
import org.apache.ibatis.session.ResultHandler;
import org.apache.ibatis.session.RowBounds;

/**
 * MyBatisが実行したSQLを、Mapperのメソッド名（例: jp.raisetech.raisetimeline.post.PostMapper.findAll）で記録する。
 * N+1が起きていないことを、1リクエストのSQLの回数で確かめるためのテスト用の部品。
 * テストはサーバーのスレッドで動くSQLを数えるため、テストを並列に実行しない前提とする。
 */
@Intercepts({
        @Signature(type = Executor.class, method = "update", args = {MappedStatement.class, Object.class}),
        @Signature(type = Executor.class, method = "query",
                args = {MappedStatement.class, Object.class, RowBounds.class, ResultHandler.class}),
        @Signature(type = Executor.class, method = "query",
                args = {MappedStatement.class, Object.class, RowBounds.class, ResultHandler.class, CacheKey.class,
                        BoundSql.class})})
public class SqlCounter implements Interceptor {

    private final List<String> executed = Collections.synchronizedList(new ArrayList<>());

    @Override
    public Object intercept(Invocation invocation) throws Throwable {
        executed.add(((MappedStatement) invocation.getArgs()[0]).getId());
        return invocation.proceed();
    }

    @Override
    public void setProperties(Properties properties) {
        // 設定は無い
    }

    public void reset() {
        executed.clear();
    }

    /** 記録したもののうち、名前にpackageNameを含むもの（認証のSQLを除くため）。 */
    public List<String> executedIn(String... packageNames) {
        synchronized (executed) {
            return executed.stream()
                    .filter(id -> java.util.Arrays.stream(packageNames).anyMatch(p -> id.contains("." + p + ".")))
                    .toList();
        }
    }
}
