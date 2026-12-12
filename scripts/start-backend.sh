#!/usr/bin/env bash
# PostgreSQLのコンテナ（必要ならDocker Desktopも）を起動してから、バックエンドを起動する。
#
# 使い方（リポジトリのルートで実行。引数は取らない）:
#   scripts/start-backend.sh
#
# - 前景で動き続ける。クロは Bash の run_in_background で起動し、止めるときは scripts/stop-local.sh を使う。
# - DBは docker/compose.yaml の raisetimeline-postgres（127.0.0.1:5433）。待ち受けは127.0.0.1:8082（application.yml）。
# - 5433・8082番を本リポジトリ以外が使っていれば、止めずに使用元を表示して終わる。
# - 起動時にFlywayがマイグレーションを適用する。
set -euo pipefail
cd "$(dirname "$0")/.."

fail() {
  echo "$1" >&2
  exit 1
}

compose() {
  docker compose -f docker/compose.yaml "$@"
}

[ $# -eq 0 ] || fail "引数は取りません"
if lsof -nP -iTCP:8082 -sTCP:LISTEN >/dev/null 2>&1; then
  lsof -nP -iTCP:8082 -sTCP:LISTEN >&2
  fail "8082番が使用中のため起動しません（使用元は上の一覧。止めるかどうかはこうくんが判断する）"
fi

if ! docker info >/dev/null 2>&1; then
  echo "Docker Desktop を起動します"
  # 直前に終了した直後は open が効かないことがあるため、30秒ごとに開き直す
  for i in $(seq 0 59); do
    if [ $((i % 15)) -eq 0 ]; then
      open -a Docker || fail "Docker Desktop を開けませんでした（Docker.app が入っているか確かめてください）"
    fi
    docker info >/dev/null 2>&1 && break
    sleep 2
  done
  docker info >/dev/null 2>&1 || fail "Docker Desktop が120秒以内に起動しませんでした"
fi

# 5433番を本リポジトリのコンテナ以外が使っていないか（Docker Desktopの転送プロセスは区別できないため、コンテナ名で確かめる）
if lsof -nP -iTCP:5433 -sTCP:LISTEN >/dev/null 2>&1; then
  docker port raisetimeline-postgres 5432 2>/dev/null | grep -qx '127.0.0.1:5433' || {
    lsof -nP -iTCP:5433 -sTCP:LISTEN >&2
    fail "5433番を本リポジトリ以外が使っているため起動しません（使用元は上の一覧）"
  }
fi

compose up -d postgres
for _ in $(seq 1 60); do
  [ "$(docker inspect -f '{{.State.Health.Status}}' raisetimeline-postgres 2>/dev/null)" = healthy ] && break
  sleep 2
done
[ "$(docker inspect -f '{{.State.Health.Status}}' raisetimeline-postgres 2>/dev/null)" = healthy ] ||
  fail "PostgreSQLのコンテナ raisetimeline-postgres が120秒以内に healthy になりませんでした（docker compose -f docker/compose.yaml ps で確かめてください）"
# trust方式のため、127.0.0.1以外に公開していたら止める
[ "$(docker port raisetimeline-postgres 5432 2>/dev/null)" = '127.0.0.1:5433' ] || {
  compose stop postgres
  fail "PostgreSQLのコンテナが127.0.0.1:5433以外にも公開されているため、コンテナを止めました"
}
echo "PostgreSQL が healthy です。バックエンドを起動します（127.0.0.1:8082）"

exec backend/gradlew -p backend bootRun --console=plain
