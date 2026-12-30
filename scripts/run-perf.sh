#!/usr/bin/env bash
# パフォーマンステスト（APIとDBはk6、画面はPlaywright）を、使い捨てのDBと架空のデータで実行する。開発用のDB・画像・ログ・ポートには触れない。
#
# 使い方（リポジトリのルートで実行）:
#   scripts/run-perf.sh                 load と同じ
#   scripts/run-perf.sh smoke           1人で全操作を1回ずつ
#   scripts/run-perf.sh load [時間]     20人。基準と比べる（既定は5m。10sから20mまで）
#   scripts/run-perf.sh stress [人数]   20人から段階的に増やす（既定は100まで。20・50・100・150・200）
#   scripts/run-perf.sh image           画像の投稿を同時に1、2、4件
#   scripts/run-perf.sh plan            一覧と検索のSQLの実行計画
#   scripts/run-perf.sh browser         画面の表示の速さと操作への反応。基準と比べる
#   scripts/run-perf.sh rehearsal       本番の測定（scripts/run-perf-production.sh）を、本番に送る前に短く試す
#
# - load・stress・image は、測る前に30秒の慣らしを流す。
# - PostgreSQLのコンテナ raisetimeline-postgres の中に、DB raisetimeline_perf を作り、終わったら消す。
#   中断（Ctrl+C）でも消す。前回の強制終了で残っていれば、始める前に消す。開発用のDB raisetimeline は操作しない。
# - APIは8093番で起動し、終わったら止める。8093番か、E2Eテストの8092・5185番が使用中なら、止めずに使用元を表示して終わる。
# - browser は、ビルドした画面を5185番で出し、このMacの Google Chrome で開く。終わったらどちらも止める。
# - 画像とAPIのログは一時ディレクトリ（$TMPDIR の下）に書く。ファイル削除を禁止しているため消さず、OSの片付けに任せる。
# - 結果は perf/results/（Gitの対象外）に書き、自動では消さない。
# - コンテナが止まっていたら起動し、終わったら止める。前から動いていたら止めない。
# 測るときの準備と結果の読み方は operations/testing-rules.md の「パフォーマンステスト」。
# 終了コード: 0は成功、99は基準を外れた、130は中断、64は使い方の誤り、1は準備か画面の測定の失敗。ほかはk6の終了コード
set -uo pipefail
cd "$(dirname "$0")/.."

DB=raisetimeline_perf
CONTAINER=raisetimeline-postgres
PORT=8093
BASE_URL="http://127.0.0.1:$PORT"
WEB_PORT=5185
WEB_URL="http://127.0.0.1:$WEB_PORT"
JAR=backend/build/libs/raisetimeline-backend-0.0.1-SNAPSHOT.jar
HEAP=1g
# 始める前に警告を出す値と、増えたとみなすスワップの量（MB）
SWAP_WARN_MB=1024
FREE_WARN_PERCENT=30
SWAP_GROWTH_MB=50

fail() {
  echo "$1" >&2
  exit 1
}
usage() {
  sed -n '4,12p' "$0" >&2
  exit 64
}

type=${1:-load}
value=${2:-}
[ $# -le 2 ] || usage
duration=5m
max_users=100
case "$type" in
  smoke|image|plan|browser|rehearsal) [ $# -le 1 ] || usage ;;
  load)
    if [ $# -eq 2 ]; then
      [[ "$value" =~ ^([1-9][0-9]{0,3})([sm])$ ]] || usage
      seconds=${BASH_REMATCH[1]}
      [ "${BASH_REMATCH[2]}" = m ] && seconds=$((seconds * 60))
      # アクセストークンの期限（30分）を超えないようにする
      { [ "$seconds" -ge 10 ] && [ "$seconds" -le 1200 ]; } || usage
      duration=$value
    fi ;;
  stress)
    if [ $# -eq 2 ]; then
      case "$value" in 20|50|100|150|200) max_users=$value ;; *) usage ;; esac
    fi ;;
  *) usage ;;
esac

check_ports() {
  local port
  for port in "$PORT" 8092 "$WEB_PORT"; do
    if lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1; then
      lsof -nP -iTCP:"$port" -sTCP:LISTEN >&2
      fail "${port}番が使用中のため測りません（使用元は上の一覧。パフォーマンステストかE2Eテストを実行中か、前回の実行が残っている）"
    fi
  done
}

swap_mb() { sysctl -n vm.swapusage | awk '{ print int($6) }'; }
free_percent() { memory_pressure -Q | awk -F': ' '/free percentage/ { print int($2) }'; }
rss_mb() { ps -o rss= -p "$1" 2>/dev/null | awk '{ print int($1 / 1024) }'; }
db_mb() {
  docker stats --no-stream --format '{{.MemUsage}}' "$CONTAINER" 2>/dev/null |
    awk '{ v = $1 + 0; if ($1 ~ /GiB/) v *= 1024; print int(v) }'
}

check_ports
if [ "$type" = browser ]; then
  tool="測る側（Chromeは含まない）"
  [ -f frontend/node_modules/vite/bin/vite.js ] || fail "画面の依存がありません（npm ci --prefix frontend で入れる）"
else
  tool=k6
  command -v k6 >/dev/null || fail "k6 がありません（brew install k6 で入れる）"
fi
docker info >/dev/null 2>&1 || fail "Docker Desktop が動いていません。起動してから実行してください"

swap_before=$(swap_mb)
free_before=$(free_percent)
echo "== スワップの使用量 ${swap_before}MB、メモリの空き ${free_before}%"
if [ "$swap_before" -ge "$SWAP_WARN_MB" ] || [ "$free_before" -lt "$FREE_WARN_PERCENT" ]; then
  echo "== 警告: メモリが足りないおそれがあります。正確に測るには、ほかのアプリを閉じるか、Macを再起動してください" >&2
fi

echo "== APIをビルドします"
backend/gradlew -p backend bootJar --no-daemon --console=plain -q || fail "APIをビルドできませんでした"

# DBの作成と削除は管理用のDB postgres につないで行う。対象の名前は固定し、開発用のDBを指さない
admin_sql() {
  docker exec "$CONTAINER" psql -q -v ON_ERROR_STOP=1 -U raisetimeline -d postgres -c "$1"
}

started_container=false
owns_db=false
api_pid=
web_pid=
tool_pid=
sampler_pid=
cleaned=false
stop_process() {
  [ -n "$1" ] || return 0
  kill "$1" 2>/dev/null
  wait "$1" 2>/dev/null
}
cleanup() {
  $cleaned && return
  cleaned=true
  # 片付けの途中でもう一度中断されても、最後まで片付ける
  trap '' INT TERM HUP PIPE
  stop_process "$sampler_pid"
  stop_process "$tool_pid"
  stop_process "$web_pid"
  stop_process "$api_pid"
  if $owns_db; then
    if admin_sql "DROP DATABASE IF EXISTS $DB WITH (FORCE)"; then
      echo "== 使い捨てのDB $DB を消しました"
    else
      echo "== 使い捨てのDB $DB を消せませんでした。次の実行の始めに消します" >&2
    fi
  fi
  if $started_container; then
    docker compose -f docker/compose.yaml stop postgres >/dev/null && echo "== この実行で起動したPostgreSQLのコンテナを止めました"
  fi
}
trap cleanup EXIT
trap 'cleanup; echo "== 中断しました" >&2; exit 130' INT TERM HUP

if [ "$(docker inspect -f '{{.State.Running}}' "$CONTAINER" 2>/dev/null)" != true ]; then
  # 起動の途中で中断されても止められるよう、起動の前に印を付ける
  started_container=true
  docker compose -f docker/compose.yaml up -d postgres || fail "PostgreSQLのコンテナを起動できませんでした"
fi
for _ in $(seq 1 60); do
  [ "$(docker inspect -f '{{.State.Health.Status}}' "$CONTAINER" 2>/dev/null)" = healthy ] && break
  sleep 2
done
[ "$(docker inspect -f '{{.State.Health.Status}}' "$CONTAINER" 2>/dev/null)" = healthy ] ||
  fail "PostgreSQLのコンテナが120秒以内に healthy になりませんでした"
[ "$(docker port "$CONTAINER" 5432 2>/dev/null)" = '127.0.0.1:5433' ] ||
  fail "PostgreSQLのコンテナが127.0.0.1:5433以外にも公開されているため実行しません"

# ビルドの間に別の実行が始まっていれば、そのDBを消さないよう、ここでもう一度調べる
check_ports
owns_db=true
admin_sql "DROP DATABASE IF EXISTS $DB WITH (FORCE)" || fail "前回の $DB を消せませんでした"
admin_sql "CREATE DATABASE $DB" || fail "$DB を作れませんでした"
pool_size=10
if [ "$type" = plan ]; then
  # 設定は後からつないだ接続にだけ効くため、APIを起動する前に行う。
  # 同じ接続で繰り返させるため、接続を減らす。Flywayが起動のときに2本使うため、2本より減らせない
  pool_size=2
  for setting in "session_preload_libraries = 'auto_explain'" "auto_explain.log_min_duration = 0" \
    "auto_explain.log_analyze = on" "auto_explain.log_buffers = on"; do
    admin_sql "ALTER DATABASE $DB SET $setting" || fail "実行計画の設定をできませんでした"
  done
fi

tmp_dir=$(mktemp -d "${TMPDIR:-/tmp}/raisetimeline-perf.XXXXXX") || fail "一時ディレクトリを作れませんでした"
echo "== 使い捨てのDB: $DB  画像とログ: $tmp_dir"

# 測る間に別のビルドが走っても影響しないよう、jarを写して使う。
# 設定の名前を誤って開発用のDBや画像に触れないよう、引数で渡し、作業ディレクトリも一時ディレクトリにする
cp "$JAR" "$tmp_dir/api.jar" || fail "jarを写せませんでした"
auth_options=(--app.jwt.access-token-ttl=30m)
if [ "$type" = rehearsal ]; then
  # 招待コードとCookieの扱いを本番に合わせる。期限は、短い間にトークンの取り直しが2回は起きる長さにする
  invite=$(openssl rand -hex 16)
  auth_options=(--app.jwt.access-token-ttl=40s --app.jwt.cookie-secure=true
    --app.signup.require-invite-code=true "--app.signup.invite-code=$invite")
fi
(
  cd "$tmp_dir" &&
    exec java "-Xms$HEAP" "-Xmx$HEAP" -jar api.jar \
      "--server.port=$PORT" \
      "--spring.datasource.url=jdbc:postgresql://127.0.0.1:5433/$DB" \
      "--spring.datasource.hikari.maximum-pool-size=$pool_size" \
      "${auth_options[@]}" \
      "--app.images.local-dir=$tmp_dir/images" \
      "--logging.file.name=$tmp_dir/logs/raisetimeline.log" >"$tmp_dir/api-console.log" 2>&1
) &
api_pid=$!
healthy() { curl -s -f --max-time 5 "$BASE_URL/api/health" >/dev/null 2>&1; }
for _ in $(seq 1 90); do
  healthy && break
  kill -0 "$api_pid" 2>/dev/null || break
  sleep 1
done
healthy || fail "APIが起動しませんでした（ログ: $tmp_dir/api-console.log）"

# 実行計画を記録する設定でも、準備のSQLは記録しない
perf_sql() {
  docker exec -i -e PGOPTIONS='-c auto_explain.log_min_duration=-1' "$CONTAINER" \
    psql -q -tA -v ON_ERROR_STOP=1 -U raisetimeline -d "$DB" "$@"
}
[ "$(perf_sql -c "SELECT to_regclass('public.users') IS NOT NULL")" = t ] ||
  fail "$DB に表がありません。APIが別のDBにつないでいるおそれがあるため、測りません"

# パスワードは実行のたびに作り、表示も保存もしない
password=$(openssl rand -hex 16)
data="ユーザー2,000、投稿10万、いいね50万、コメント20万、フォロー5万"
if [ "$type" = rehearsal ]; then
  data="本番の測定と同じく、測る前にAPIで作った少しのデータ"
else
  printf '{"email":"perf1@example.com","password":"%s","handle":"haru_1","displayName":"架空の利用者1"}' "$password" |
    curl -s -f -o /dev/null -H 'Content-Type: application/json' --data-binary @- "$BASE_URL/api/auth/signup" ||
    fail "最初の1人を登録できませんでした"
  echo "== 架空のデータを入れます"
  perf_sql <perf/seed.sql || fail "データを入れられませんでした"
fi
case "$type" in
  smoke|image|browser|rehearsal)
    java perf/MakeImage.java "$tmp_dir/perf.jpg" || fail "測定用の画像を作れませんでした" ;;
esac

login_body() { printf '{"email":"perf1@example.com","password":"%s"}' "$password"; }
if [ "$type" = browser ]; then
  # 架空の画像の行にはファイルが無く、開くと500になるため消す。画像付きの投稿は、測るときにAPIで作る
  perf_sql -c "DELETE FROM post_images" || fail "画像の行を消せませんでした"
  # frontend/dist に触れないよう、一時ディレクトリへビルドする
  echo "== 画面をビルドします"
  (cd frontend && exec node node_modules/vite/bin/vite.js build --outDir "$tmp_dir/web" --emptyOutDir --logLevel warn) ||
    fail "画面をビルドできませんでした"
  # 中継先を渡し忘れると開発用のAPI（8082番）へ送るため、必ずRTL_API_ORIGINを付ける。npxを挟むと、止めても子が残ることがある
  (
    cd frontend &&
      RTL_API_ORIGIN=$BASE_URL exec node node_modules/vite/bin/vite.js preview --outDir "$tmp_dir/web" \
        --host 127.0.0.1 --port "$WEB_PORT" --strictPort >"$tmp_dir/web-console.log" 2>&1
  ) &
  web_pid=$!
  for _ in $(seq 1 30); do
    curl -s -f -o /dev/null --max-time 5 "$WEB_URL/" && break
    kill -0 "$web_pid" 2>/dev/null || break
    sleep 1
  done
  # この実行だけのパスワードでログインできれば、中継先は使い捨てのDBのAPIだと分かる
  login_body | curl -s -f -o /dev/null --max-time 10 -H 'Content-Type: application/json' --data-binary @- "$WEB_URL/api/auth/login" ||
    fail "画面から使い捨てのDBのAPIにつながりませんでした（ログ: $tmp_dir/web-console.log）"
fi

mkdir -p perf/results
name="$(date +%Y%m%d-%H%M%S)-$type"
result="perf/results/$name.md"
# 環境変数にあるk6の設定で、外へ送ったり結果が変わったりしないようにする
for var in $(compgen -e K6_); do unset "$var"; done
quiet=
[ -t 1 ] || quiet=--quiet
started_at=$(date +%s)
# ビルドとデータの投入で増えた分を含めないよう、測り始める直前の値と比べる
swap_before=$(swap_mb)
echo "== 測ります: $type"
if [ "$type" = browser ]; then
  PERF_WEB_URL=$WEB_URL PERF_PASSWORD=$password PERF_IMAGE="$tmp_dir/perf.jpg" \
    PERF_SUMMARY="$tmp_dir/summary.md" PERF_JSON="$PWD/perf/results/$name.json" \
    node frontend/perf/browser.ts &
elif [ "$type" = rehearsal ]; then
  K6_AUTO_EXTENSION_RESOLUTION=false PERF_BASE_URL=$BASE_URL PERF_PASSWORD=$password PERF_INVITE_CODE=$invite \
    PERF_REHEARSAL=1 PERF_RUN=$(openssl rand -hex 3) PERF_MAIN_SECONDS=45 PERF_IMAGE_SECONDS=15 PERF_IMAGE="$tmp_dir/perf.jpg" \
    PERF_SUMMARY="$tmp_dir/summary.md" PERF_JSON="$PWD/perf/results/$name.json" \
    k6 run --no-usage-report $quiet perf/production.ts &
else
  K6_AUTO_EXTENSION_RESOLUTION=false PERF_TYPE=$type PERF_BASE_URL=$BASE_URL PERF_PASSWORD=$password \
    PERF_DURATION=$duration PERF_MAX_USERS=$max_users PERF_IMAGE="$tmp_dir/perf.jpg" \
    PERF_SUMMARY="$tmp_dir/summary.md" PERF_JSON="$PWD/perf/results/$name.json" \
    k6 run --no-usage-report $quiet perf/scenarios.ts &
fi
tool_pid=$!
# 5秒ごとに、スワップ、API、測る側、DBのメモリ（MB）を記録する。このスクリプトが無くなれば終わる
(
  while kill -0 $$ 2>/dev/null; do
    echo "$(swap_mb) $(rss_mb "$api_pid") $(rss_mb "$tool_pid") $(db_mb)"
    sleep 5
  done
) >"$tmp_dir/memory.txt" 2>/dev/null &
sampler_pid=$!
wait "$tool_pid"
status=$?
tool_pid=
stop_process "$sampler_pid"
sampler_pid=
swap_after=$(swap_mb)

if ! healthy; then
  echo "== 測った後にAPIが応答しません（ログ: $tmp_dir/api-console.log）" >&2
  [ "$status" -ne 0 ] || status=1
fi

peaks=$(awk -v after="$swap_after" 'NF == 4 { for (i = 1; i <= 4; i++) if ($i > m[i]) m[i] = $i }
  END { if (after > m[1]) m[1] = after; print m[1] + 0, m[2] + 0, m[3] + 0, m[4] + 0 }' "$tmp_dir/memory.txt")
read -r swap_peak api_peak tool_peak db_peak <<<"$peaks"
note="なし"
if [ $((swap_peak - swap_before)) -ge "$SWAP_GROWTH_MB" ]; then
  note="参考値。測る間にスワップが$((swap_peak - swap_before))MB増えたため、ディスクを待つ時間が混ざっているおそれがある"
fi
dirty=
[ -z "$(git status --porcelain)" ] || dirty="（未コミットの変更あり）"
{
  echo "# パフォーマンステストの結果: $type"
  echo
  echo "- 日時: $(date '+%Y-%m-%d %H:%M')"
  echo "- コミット: $(git rev-parse --short HEAD)$dirty"
  [ "$type" != load ] || echo "- 測った時間: $duration"
  echo "- データ: ${data}（測り始めの件数）"
  echo "- スワップ: 前${swap_before}MB、最大${swap_peak}MB、後${swap_after}MB"
  echo "- メモリの最大（スワップに出た分は入らない）: API ${api_peak}MB（ヒープの上限${HEAP}）、${tool} ${tool_peak}MB、DBのコンテナ ${db_peak}MB"
  echo "- 注意: $note"
  echo "- 終了コード: $status"
  echo
  if [ -f "$tmp_dir/summary.md" ]; then cat "$tmp_dir/summary.md"; else echo "測定が途中で失敗したため、結果の表は無い。"; fi
} >"$result"
sed -n '3,10p' "$result"
echo "== 結果: $result"

if [ "$type" = plan ]; then
  plans="perf/results/$name-plans.txt"
  # コンテナのログから auto_explain の塊だけを抜き、SQLごとに最初、最後、最も遅い回の計画を出す。開発用のDBの行は書かない
  docker logs --since "$started_at" "$CONTAINER" 2>&1 | awk '
    function flush_block() {
      if (key ~ /FROM posts|handle LIKE|FROM users u WHERE/) {
        shown = (plan ~ /[$][0-9]/ ? "汎用のプラン" : "値ごとのプラン") "、値は " values "\n" plan
        if (!(key in n)) { order[++keys] = key; first[key] = shown }
        n[key]++; final[key] = shown
        if (ms + 0 > max[key] + 0) { max[key] = ms; slowest[key] = shown }
      }
      key = plan = values = ""; inside = in_plan = 0
    }
    /LOG:  duration: .* ms  plan:$/ { flush_block(); inside = 1; ms = $0; sub(/.*duration: /, "", ms); sub(/ ms.*/, "", ms); next }
    inside && /^\t/ {
      line = substr($0, 2)
      if (!in_plan && line ~ /\(cost=/) in_plan = 1
      if (in_plan) plan = plan line "\n"
      else if (line ~ /^Query Parameters: /) { values = line; sub(/^Query Parameters: /, "", values) }
      else { sub(/^Query Text: /, "", line); gsub(/[ \t]+/, " ", line); sub(/^ /, "", line); key = key (key == "" ? "" : " ") line }
      next
    }
    inside { flush_block() }
    END {
      flush_block()
      for (i = 1; i <= keys; i++) {
        k = order[i]
        printf "==== SQL %d（%d回）\n%s\n\n-- 最初の回: %s\n-- 最後の回: %s\n-- 最も遅い回（%sミリ秒）: %s\n", i, n[k], k, first[k], final[k], max[k], slowest[k]
      }
    }' >"$plans"
  sql_count=$(grep -c '^==== SQL' "$plans")
  echo "== 実行計画: ${plans}（SQL ${sql_count}種類）"
  if [ "$sql_count" -eq 0 ]; then
    echo "== 実行計画を1つも読めませんでした" >&2
    printf '\n実行計画を1つも読めなかったため、終了コードは1。\n' >>"$result"
    status=1
  fi
fi
exit "$status"
