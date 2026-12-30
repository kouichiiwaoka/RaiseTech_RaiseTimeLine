#!/usr/bin/env bash
# 指定したコミットのAPIのイメージをビルドし、本番のECRにpushする。本番の入れ替えは行わない。
#
# 使い方（リポジトリのルートで実行。手順は docs/deployment.md）:
#   scripts/push-api-image.sh <コミット>（例: origin/main）
#
# - 渡せるのは、origin/main に入っていて、招待コードを確かめる版（4dbaa97）以降のコミットだけ。
# - 作業ツリーではなくコミットの中身をビルドするため、未コミットの変更は入らない。
# - タグはコミットのSHAの先頭7桁。同じタグがECRにあれば、ビルドせずに終わる。
# - ECRへのログインは行わない。ログインしていなければ、ビルドの前に止まる。
set -euo pipefail
cd "$(dirname "$0")/.."

readonly OLDEST=4dbaa97
readonly REPOSITORY=raisetech-raisetimeline-api
readonly LOCAL_IMAGE=raisetimeline-api

fail() {
  echo "$1" >&2
  exit 1
}

ecr() {
  aws ecr "$@" --profile raisetimeline --region ap-northeast-1
}

[ $# -eq 1 ] || fail "使い方: scripts/push-api-image.sh <コミット>"
commit=$(git rev-parse --verify --quiet --end-of-options "$1^{commit}") || fail "コミットが見つかりません: $1"
git merge-base --is-ancestor "$commit" refs/remotes/origin/main ||
  fail "origin/main に入っていないコミットは配置できません: $1（マージした直後なら git fetch origin を実行してください）"
git merge-base --is-ancestor "$OLDEST" "$commit" ||
  fail "$OLDEST より前の版は、招待コードを確かめずに登録できるため配置できません: $1"
tag=${commit:0:7}

docker info >/dev/null 2>&1 || fail "Docker Desktop を起動してください"

# URLにアカウントIDが入るため、画面に出さない
url=$(ecr describe-repositories --repository-names "$REPOSITORY" --query 'repositories[0].repositoryUri' --output text) ||
  fail "ECRのリポジトリを確かめられませんでした（AWSの認証と、本番を作ってあるかを確かめてください）"
pushed=$(ecr list-images --repository-name "$REPOSITORY" --query "imageIds[?imageTag=='$tag'].imageTag" --output text) ||
  fail "ECRのイメージの一覧を読めませんでした"
if [ -n "$pushed" ]; then
  echo "タグ $tag はpush済みです"
  exit 0
fi

# 無いタグを尋ね、「無い」と返ればログインできている
answer=$(docker manifest inspect "$url:login-check" 2>&1 || true)
case "$answer" in
  *"no such manifest"* | *"manifest unknown"*) ;;
  *) fail "ECRにログインしていないか、期限が切れています。docs/deployment.md「ECRへのログイン」を行ってください" ;;
esac

echo "$tag をビルドします"
# --pull で、同じ版のまま作り直された元のイメージ（OSの修正を含む）を取り込む
git archive --format=tar "$commit:backend" |
  docker buildx build --pull --platform linux/arm64 --provenance=false --load -t "$LOCAL_IMAGE:$tag" -

echo "$tag をpushします"
docker tag "$LOCAL_IMAGE:$tag" "$url:$tag"
docker push --quiet "$url:$tag" >/dev/null

echo "pushしました。タグ: $tag"
# 検査の結果は記録のために出すだけで、件数では止めない
# push の直後は検査がまだ登録されておらず、wait がすぐに失敗するため、始まるまで最大60秒待つ。
# エラーの文にアカウントIDが入るため、画面に出さない
for attempt in 1 2 3 4 5 6 7 8 9 10 11 12 13; do
  ! ecr describe-image-scan-findings --repository-name "$REPOSITORY" --image-id "imageTag=$tag" \
    >/dev/null 2>&1 || break
  [ "$attempt" = 13 ] || sleep 5
done
if ecr wait image-scan-complete --repository-name "$REPOSITORY" --image-id "imageTag=$tag" 2>/dev/null; then
  echo "脆弱性の検査の件数:"
  ecr describe-image-scan-findings --repository-name "$REPOSITORY" --image-id "imageTag=$tag" \
    --query 'imageScanFindings.findingSeverityCounts' --output json || echo "検査の結果を読めませんでした" >&2
else
  echo "検査の結果を待てませんでした（pushは終わっています）" >&2
fi
