#!/usr/bin/env bash
# ローカルで動かしたバックエンド・フロントエンド・PostgreSQLのコンテナを止める。
# ほかに動いているコンテナが1つも無いときだけ、Docker Desktop も終了する。
#
# 使い方（リポジトリのルートで実行。引数は取らない）:
#   scripts/stop-local.sh
#
# - 8082・5175番で待ち受けるプロセスのうち、作業ディレクトリが本リポジトリの中にあるものだけに SIGTERM を送る。
#   ほかのプロジェクトのプロセスは止めずに表示する。
# - PostgreSQLは docker compose stop で本リポジトリのコンテナだけを止める（データは残る）。
# - ほかのコンテナ（前の課題のDBなど）が動いていれば、Docker Desktop は終了せずに名前を表示する。
#   ほかのプロジェクトでコンテナを作っている途中で0件に見えるときは終了してしまうため、その最中には実行しない。
set -euo pipefail
cd "$(dirname "$0")/.."
root=$(pwd -P)

if [ $# -ne 0 ]; then
  echo "引数は取りません" >&2
  exit 1
fi

# 作業ディレクトリが本リポジトリの中にあるか
in_repo() {
  local cwd
  cwd=$(lsof -a -d cwd -p "$1" -Fn 2>/dev/null | sed -n 's/^n//p' | head -n 1)
  case "$cwd" in
    "$root" | "$root"/*) return 0 ;;
    *) echo "  PID $1 の作業ディレクトリは本リポジトリの外（${cwd:-不明}）のため止めません"; return 1 ;;
  esac
}

stop_port() {
  local port=$1 name=$2 pids pid sent=false
  pids=$(lsof -nP -t -iTCP:"$port" -sTCP:LISTEN 2>/dev/null || true)
  if [ -z "$pids" ]; then
    echo "${name}（${port}番）：動いていません"
    return
  fi
  for pid in $pids; do
    if in_repo "$pid"; then
      if kill -TERM "$pid" 2>/dev/null; then
        echo "${name}（${port}番）：PID $pid に SIGTERM を送りました"
        sent=true
      else
        echo "${name}（${port}番）：PID $pid に SIGTERM を送れませんでした（既に終わった可能性）"
      fi
    fi
  done
  $sent || return 0
  for _ in $(seq 1 30); do
    lsof -nP -t -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1 || return 0
    sleep 0.5
  done
  echo "${name}（${port}番）：まだ待ち受けています（lsof -nP -iTCP:$port -sTCP:LISTEN で確かめてください）" >&2
}

stop_port 8082 "バックエンド"
stop_port 5175 "フロントエンド"

if ! docker info >/dev/null 2>&1; then
  echo "Docker Desktop：動いていません"
  exit 0
fi
docker compose -f docker/compose.yaml stop
others=$(docker ps --format '{{.Names}}')
if [ -n "$others" ]; then
  echo "ほかのコンテナが動いているため、Docker Desktop は終了しません："
  echo "$others"
else
  osascript -e 'quit app "Docker"'
  echo "Docker Desktop を終了しました"
fi
