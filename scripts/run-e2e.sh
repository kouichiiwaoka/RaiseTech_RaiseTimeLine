#!/usr/bin/env bash
# E2Eテスト（Playwright）を、使い捨てのDBで実行する。開発用のDB・画像・ログ・ポートには触れない。
#
# 使い方（リポジトリのルートで実行）:
#   scripts/run-e2e.sh                     7本すべて
#   scripts/run-e2e.sh e2e/m1-auth.spec.ts 1本に絞る（引数は playwright test にそのまま渡す）
#
# - PostgreSQLのコンテナ raisetimeline-postgres の中に、DB raisetimeline_e2e を作り、終わったら消す。
#   中断（Ctrl+C）でも消す。前回の中断で残っていれば、始める前に消す。開発用のDB raisetimeline は操作しない。
# - バックエンドを8092番、画面を5185番で起動する（Playwrightの webServer が起動し、終わると止める）。
#   どちらかが使用中なら、止めずに使用元を表示して終わる。同時に2つ実行することもこれで防ぐ。
# - 画像とログは一時ディレクトリ（$TMPDIR の下）に書く。ファイル削除を禁止しているため消さず、OSの片付けに任せる。
# - コンテナが止まっていたら起動し、終わったら止める。前から動いていたら止めない。
# - ブラウザは、入っている Google Chrome を使う。CI（.github/workflows/ci.yml）でも同じスクリプトを使う。
# 終了コード: playwright test の終了コード。準備に失敗したら1、使い方の誤りは64
set -uo pipefail
cd "$(dirname "$0")/.."

DB=raisetimeline_e2e
CONTAINER=raisetimeline-postgres

fail() {
  echo "$1" >&2
  exit 1
}

# 8093番はパフォーマンステスト（scripts/run-perf.sh）のAPI。同時に動かすと測定の値が変わるため、実行しない
for port in 8092 5185 8093; do
  if lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1; then
    lsof -nP -iTCP:"$port" -sTCP:LISTEN >&2
    fail "${port}番が使用中のため実行しません（使用元は上の一覧。E2Eテストかパフォーマンステストを実行中か、前回の実行が残っている）"
  fi
done

docker info >/dev/null 2>&1 || fail "Docker Desktop が動いていません。起動してから実行してください"

started_container=false
if [ "$(docker inspect -f '{{.State.Running}}' "$CONTAINER" 2>/dev/null)" != true ]; then
  docker compose -f docker/compose.yaml up -d postgres || fail "PostgreSQLのコンテナを起動できませんでした"
  started_container=true
fi
for _ in $(seq 1 60); do
  [ "$(docker inspect -f '{{.State.Health.Status}}' "$CONTAINER" 2>/dev/null)" = healthy ] && break
  sleep 2
done
[ "$(docker inspect -f '{{.State.Health.Status}}' "$CONTAINER" 2>/dev/null)" = healthy ] ||
  fail "PostgreSQLのコンテナが120秒以内に healthy になりませんでした"
[ "$(docker port "$CONTAINER" 5432 2>/dev/null)" = '127.0.0.1:5433' ] ||
  fail "PostgreSQLのコンテナが127.0.0.1:5433以外にも公開されているため実行しません"

# DBの作成と削除は管理用のDB postgres につないで行う。対象の名前は固定し、開発用のDBを指さない
admin_sql() {
  docker exec "$CONTAINER" psql -q -v ON_ERROR_STOP=1 -U raisetimeline -d postgres -c "$1"
}

cleaned=false
cleanup() {
  $cleaned && return
  cleaned=true
  if admin_sql "DROP DATABASE IF EXISTS $DB WITH (FORCE)"; then
    echo "== 使い捨てのDB $DB を消しました"
  else
    echo "== 使い捨てのDB $DB を消せませんでした。次の実行の始めに消します" >&2
  fi
  if $started_container; then
    docker compose -f docker/compose.yaml stop postgres >/dev/null && echo "== この実行で起動したPostgreSQLのコンテナを止めました"
  fi
}
trap cleanup EXIT
trap 'cleanup; echo "== 中断しました" >&2; exit 130' INT TERM HUP

admin_sql "DROP DATABASE IF EXISTS $DB WITH (FORCE)" || fail "前回の $DB を消せませんでした"
admin_sql "CREATE DATABASE $DB" || fail "$DB を作れませんでした"

tmp_dir=$(mktemp -d "${TMPDIR:-/tmp}/raisetimeline-e2e.XXXXXX") || fail "一時ディレクトリを作れませんでした"
echo "== 使い捨てのDB: $DB  画像とログ: $tmp_dir"

(
  cd frontend &&
    E2E_DB_URL="jdbc:postgresql://127.0.0.1:5433/$DB" E2E_TMP_DIR="$tmp_dir" npx playwright test "$@"
)
status=$?
exit "$status"
