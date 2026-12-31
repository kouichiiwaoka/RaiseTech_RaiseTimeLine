# 本番のAPIのイメージ。リポジトリのルートで、本番のCPU（ARM）向けにビルドする:
#   docker buildx build --platform linux/arm64 -t raisetimeline-api backend
# 渡す環境変数は docs/design/technical-architecture.md「本番で渡す環境変数」。秘密の値はイメージに入れない。

# jarはCPUによらず同じため、ビルドするMacのCPUのまま動かす。テストはCIで実行するため、ここでは動かさない
FROM --platform=$BUILDPLATFORM eclipse-temurin:25.0.5.1_2-jdk-noble AS build
WORKDIR /src
COPY gradlew settings.gradle build.gradle ./
COPY gradle gradle
COPY src/main src/main
RUN --mount=type=cache,target=/root/.gradle ./gradlew bootJar --no-daemon --console=plain \
    && cp build/libs/*-SNAPSHOT.jar /app.jar

FROM eclipse-temurin:25.0.5.1_2-jre-noble
WORKDIR /app
# RDSの証明書を確かめるための、東京リージョンの公開のCA。AWSが中身を変えるとハッシュが合わずビルドが止まる。
# そのときは https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/UsingWithRDS.SSL.html で変更を確かめてから、ハッシュを直す
ADD --chmod=644 --checksum=sha256:d1df75221341812a657d7c7b070ff61ce78824fbf05acf499f7e394f5ff58d50 \
    https://truststore.pki.rds.amazonaws.com/ap-northeast-1/ap-northeast-1-bundle.pem rds-ca.pem
COPY --from=build /app.jar app.jar

ENV SPRING_PROFILES_ACTIVE=prod
# root以外で動かす。書き込むのは/tmpだけ
USER 10001:10001
EXPOSE 8082
# JAVA_TOOL_OPTIONSは、JSONでない行をログに出すため使わない。
# ヒープはメモリの70%まで（2GBなら約1.4GB）。標準の25%では、大きい画像の展開に足りない。
# メモリが足りなくなったら終了し、ECSに作り直させる
ENTRYPOINT ["java", "-XX:MaxRAMPercentage=70", "-XX:+ExitOnOutOfMemoryError", "-jar", "app.jar"]
