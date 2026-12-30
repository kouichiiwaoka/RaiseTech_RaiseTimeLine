#!/usr/bin/env bash
# 本番に配置した後、URLを配ってよい状態かを確かめる。本番のデータと設定は変えない。
#
# 使い方（リポジトリのルートで実行。手順は docs/deployment.md）:
#   scripts/check-production.sh [動いているはずのAPIのタグ]
#     省略すると、最後に terraform apply で指定したタグと比べる
#
# - 招待コードの無い架空の登録を1回送り、断られることを確かめる。招待コードを確かめない版だと
#   ユーザーができてしまうため、動いているタグが 4dbaa97 以降と分かったときだけ送る。
# - 1つでも違えば、残りも確かめてから終了コード1で終わる。URLは出さない。
set -euo pipefail
cd "$(dirname "$0")/.."

readonly OLDEST=4dbaa97
readonly CLUSTER=raisetech-raisetimeline
failed=0

fail() {
  echo "$1" >&2
  exit 1
}

ok() {
  echo "OK  $1"
}

ng() {
  echo "NG  $1"
  failed=1
}

ecs() {
  aws ecs "$@" --cluster "$CLUSTER" --profile raisetimeline --region ap-northeast-1 --output text
}

output() {
  terraform -chdir=infra/terraform output -no-color "$1" | tr -d '"'
}

fetch() {
  curl -sS --max-time 30 "$@"
}

[ $# -le 1 ] || fail "使い方: scripts/check-production.sh [動いているはずのAPIのタグ]"
url=$(output app_url) || fail "URLを読めませんでした（本番を作ってあるかを確かめてください）"
expected=${1:-$(output api_image_tag)}
case "$url" in
  https://*) ;;
  *) fail "URLを読めませんでした（本番を作ってあるかを確かめてください）" ;;
esac

# APIのタスク。入れ替えの途中は新旧の両方があるため、全部のタスクのタグを見る
# apply が終わっても、古いタスクの片付けの間は入れ替えの途中になるため、最大90秒待つ
for attempt in 1 2 3 4 5 6 7 8 9 10; do
  state=$(ecs describe-services --services api \
    --query 'services[0].[desiredCount, runningCount, length(deployments), deployments[0].rolloutState]')
  read -r desired running deployments rollout <<<"$state"
  [ "$rollout" = IN_PROGRESS ] || [ "$deployments" != 1 ] || break
  [ "$attempt" = 10 ] || sleep 10
done
if [ "$desired" -ge 1 ] && [ "$desired" = "$running" ] && [ "$deployments" = 1 ] && [ "$rollout" = COMPLETED ]; then
  ok "APIのタスク: ${running}個、入れ替えは完了"
else
  ng "APIのタスク: 指定${desired}個、動作${running}個、デプロイ${deployments}件、状態${rollout}"
fi

tags=""
tasks=$(ecs list-tasks --service-name api --desired-status RUNNING --query 'taskArns[]')
if [ -n "$tasks" ] && [ "$tasks" != None ]; then
  # タスクのARNは空白で区切られるため、引用符を付けずに分ける
  # shellcheck disable=SC2086
  tags=$(ecs describe-tasks --tasks $tasks --query 'tasks[].containers[].image' | tr '\t' '\n' | sed 's/.*://' | sort -u)
fi
if [ "$tags" = "$expected" ]; then
  ok "APIのタグ: $tags"
else
  ng "APIのタグ: 動いているのは「$(echo $tags)」、期待は「${expected}」"
fi

health=$(fetch -o /dev/null -w '%{http_code}' "$url/api/health" || true)
if [ "$health" = 200 ]; then ok "/api/health: 200"; else ng "/api/health: $health"; fi

invite_checked=true
for tag in $tags; do
  git merge-base --is-ancestor "$OLDEST" "$tag" 2>/dev/null || invite_checked=false
done
if [ -z "$tags" ] || [ "$invite_checked" = false ]; then
  ng "招待コード: 動いているタグが $OLDEST 以降と確かめられないため、登録を試していません"
else
  signup=$(fetch -w '\n%{http_code}' -H 'Content-Type: application/json' "$url/api/auth/signup" \
    -d '{"email":"check-production@example.com","password":"dummy-password","handle":"check_prod","displayName":"check"}' || true)
  if [ "${signup##*$'\n'}" = 400 ] && [[ "$signup" == *'"field":"inviteCode"'* ]]; then
    ok "招待コードの無い登録: 400で断られた"
  else
    ng "招待コードの無い登録: 状態コード${signup##*$'\n'}。URLを配らないでください"
  fi
fi

# 画面。index.html が読むファイルまで開けるかを見る
page=$(fetch -f "$url/" || true)
assets=$(grep -oE '/assets/[A-Za-z0-9_.-]+' <<<"$page" | sort -u || true)
if [ -z "$assets" ]; then
  ng "画面: index.html が開けないか、assets/ を読んでいません"
else
  broken=""
  for path in $assets; do
    code=$(fetch -o /dev/null -w '%{http_code}' "$url$path" || true)
    [ "$code" = 200 ] || broken="$broken $path($code)"
  done
  if [ -z "$broken" ]; then ok "画面: index.html と assets/ が開ける"; else ng "画面: 開けないファイル$broken"; fi
fi
content_type=$(fetch -o /dev/null -w '%{content_type}' "$url/" || true)
if [ "$content_type" = "text/html; charset=utf-8" ]; then
  ok "画面の文字コード: utf-8"
else
  # 中身が同じまま置き直しても、CloudFrontは古いヘッダーを返し続ける
  ng "画面の文字コード: ヘッダーが「${content_type}」（scripts/deploy-frontend.sh で置き直し、変わらなければCloudFrontのキャッシュの無効化が要ります）"
fi
# 中身が同じ index.html を置き直すと、CloudFrontは古いヘッダーを返し続けるため、S3から読む
bucket=$(output frontend_bucket)
version=$(aws s3api head-object --bucket "$bucket" --key index.html --profile raisetimeline \
  --query 'Metadata.commit' --output text 2>/dev/null || true)
case "$version" in
  '' | None) ng "画面の版: 分からない（scripts/deploy-frontend.sh で置いてください）" ;;
  *) ok "画面の版: $version" ;;
esac

[ "$failed" = 0 ] || fail "確認できなかった項目があります。原因が分かるまでURLを配らないでください"
echo "すべて確かめました"
