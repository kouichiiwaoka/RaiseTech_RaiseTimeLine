#!/usr/bin/env bash
# バックエンドが応答するまで待ち、/api/health の結果を表示する。
#
# 使い方（リポジトリのルートで実行。引数は取らない）:
#   scripts/wait-backend.sh
#
# - scripts/start-backend.sh を run_in_background で起動した後に、前景で実行する。
# - 3秒ごとに http://127.0.0.1:8082/api/health を確かめ、最大180秒待つ。
# 終了コード: 0=status と db が ok  1=応答したが ok ではない、または180秒以内に応答しなかった  64=使い方の誤り
set -uo pipefail

if [ $# -ne 0 ]; then
  echo "引数は取りません" >&2
  exit 64
fi

url=http://127.0.0.1:8082/api/health
body=""
for _ in $(seq 1 60); do
  body=$(curl -s "$url" || true)
  [ -n "$body" ] && break
  sleep 3
done

if [ -z "$body" ]; then
  echo "180秒以内に ${url} が応答しませんでした（起動したシェルの出力で理由を確かめてください）" >&2
  exit 1
fi
echo "$body"
if [ "$body" = '{"status":"ok","db":"ok"}' ]; then
  echo "バックエンドとDBが動いています"
  exit 0
fi
echo "応答しましたが、status と db が ok ではありません" >&2
exit 1
