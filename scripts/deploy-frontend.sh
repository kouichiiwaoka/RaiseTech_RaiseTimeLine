#!/usr/bin/env bash
# 指定したコミットの画面をビルドし、本番の画面用のS3に置く。前の版に戻すときも、前のコミットを渡して使う。
#
# 使い方（リポジトリのルートで実行。手順は docs/deployment.md）:
#   scripts/deploy-frontend.sh <コミット>（例: origin/main）
#
# - 渡せるのは、origin/main に入っていて、招待コードの入力がある版（4dbaa97）以降のコミットだけ。
# - コミットの中身を一時ディレクトリに取り出してビルドするため、未コミットの変更は入らない。
#   一時ディレクトリは消さない（macOSが後で片付ける）。
# - index.html は最後に置く。途中で失敗しても、それまでの画面が動き続ける。
#   前の版の assets/ は、前の画面を開いている人のために残す。
# - どの版を置いたかは index.html のメタデータ（commit）に残し、scripts/check-production.sh で読む。
set -euo pipefail
cd "$(dirname "$0")/.."

readonly OLDEST=4dbaa97

fail() {
  echo "$1" >&2
  exit 1
}

# バケット名にアカウントIDが入るため、エラー以外は画面に出さない
upload() {
  aws s3 cp "$@" --only-show-errors --profile raisetimeline
}

[ $# -eq 1 ] || fail "使い方: scripts/deploy-frontend.sh <コミット>"
commit=$(git rev-parse --verify --quiet --end-of-options "$1^{commit}") || fail "コミットが見つかりません: $1"
git merge-base --is-ancestor "$commit" refs/remotes/origin/main ||
  fail "origin/main に入っていないコミットは配置できません: $1（マージした直後なら git fetch origin を実行してください）"
git merge-base --is-ancestor "$OLDEST" "$commit" ||
  fail "$OLDEST より前の版は、招待コードの入力が無く登録できないため配置できません: $1"
version=${commit:0:7}

bucket=$(aws s3api list-buckets --profile raisetimeline \
  --query "Buckets[?starts_with(Name, 'raisetech-raisetimeline-frontend-')].Name" --output text) ||
  fail "S3のバケットを確かめられませんでした（AWSの認証を確かめてください）"
case "$bucket" in
  '' | None) fail "画面用のバケットがありません（先に本番を作ってください）" ;;
  *[[:space:]]*) fail "画面用のバケットが2つ以上あります" ;;
esac

work=$(mktemp -d "${TMPDIR:-/tmp}/raisetimeline-frontend.XXXXXX")
git archive --format=tar "$commit" frontend | tar -x -C "$work"

echo "$version をビルドします（${work}）"
# macOSの一時ディレクトリはシンボリックリンクで、--prefix では npm ci が失敗するため、移ってから実行する
(
  cd "$work/frontend"
  npm ci --no-audit --no-fund
  npm run build
)
dist=$work/frontend/dist
[ -s "$dist/index.html" ] && [ -d "$dist/assets" ] || fail "ビルドの結果に index.html か assets/ がありません"

echo "$version をS3に置きます"
upload "$dist/assets" "s3://$bucket/assets" --recursive --cache-control "public, max-age=31536000, immutable"
# 名前にハッシュが入らないファイル（今は無い）
upload "$dist" "s3://$bucket" --recursive --exclude index.html --exclude "assets/*" --cache-control no-cache
# 文字コードをヘッダーでも伝える。指定しないと、AWS CLIはtext/htmlだけを付ける
upload "$dist/index.html" "s3://$bucket/index.html" --cache-control no-cache --metadata "commit=$version" \
  --content-type "text/html; charset=utf-8"

echo "画面を置きました。版: $version"
