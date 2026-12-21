#!/usr/bin/env bash
# テストの対象になるコードと設定の状態を、1行の指紋（SHA-256）で表示する。
# 全件のテストが成功したときに記録し、マージの前に出し直して比べる（operations/testing-rules.md 第3章「実行する回数」）。
#
# 使い方（リポジトリのルートで実行。引数は取らない）:
#   scripts/test-fingerprint.sh
#
# 含めるもの: Gitの追跡対象と、未追跡で.gitignoreに無いファイルの、パス・中身・実行権限（.mdを除く）。
#             追跡対象で消えたファイルは「消えた」として含める。NodeとJavaの版。
# 含めないもの: .mdの文書、.gitignoreにあるもの（build・node_modules・ログ・画像など）。
# コミットしたかどうかでは変わらない。ファイルを書き換えず、Gitの中身も変えない（hash-objectは-wを付けない）。
set -euo pipefail
cd "$(dirname "$0")/.."
export LC_ALL=C

if [ $# -ne 0 ]; then
  echo "引数は取りません" >&2
  exit 64
fi

{
  echo "node $(node -v 2>/dev/null || echo none)"
  echo "java $(java -version 2>&1 | head -n 1 || echo none)"
  git ls-files -co --exclude-standard -z | sort -zu | while IFS= read -r -d '' f; do
    case "$f" in
      *.md) continue ;;
    esac
    if [ -L "$f" ]; then
      echo "link $f $(readlink "$f")"
    elif [ -f "$f" ]; then
      mode=-
      [ -x "$f" ] && mode=x
      echo "file $f $mode $(git hash-object --no-filters -- "$f")"
    else
      echo "missing $f"
    fi
  done
} | shasum -a 256 | cut -d ' ' -f 1
