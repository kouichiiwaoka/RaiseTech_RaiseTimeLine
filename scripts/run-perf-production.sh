#!/usr/bin/env bash
# 本番に、想定した人数（20人）の負荷を約7分かけ、目標の速さと比べる。招待コードを入力するため、オーナーが自分の端末で実行する。
#
# 使い方（リポジトリのルートで実行。引数は無い。読み方は operations/testing-rules.md「本番での測定」）:
#   scripts/run-perf-production.sh
#
# - 本番のDBに、架空の利用者25人と投稿などを作る。消す機能が無く、terraform destroy で本番ごと消すまで残る。
#   使う人にURLを配った後は実行しない。
# - 招待コードは画面に出さず、ファイルにも書かない。架空の利用者のパスワードは実行のたびに作り、どこにも残さない。
# - 結果は perf/results/（Gitの対象外）に書く。本番のURLは、画面にも結果にも出さない。
# 終了コード: 0は目標どおり、99は目標を外れたか失敗が多くて止めた、1は送る前の確認の失敗、64は使い方の誤り。
#   ほかはk6の終了コード（架空のデータを作れなかったときなど）
set -uo pipefail
cd "$(dirname "$0")/.."

fail() {
  echo "$1" >&2
  exit 1
}

if [ $# -ne 0 ]; then
  sed -n '4,5p' "$0" >&2
  exit 64
fi
[ -t 0 ] || fail "招待コードを入力するため、自分の端末で実行してください"
command -v k6 >/dev/null || fail "k6 がありません（brew install k6 で入れる）"

echo "== 本番の状態を確かめます"
scripts/check-production.sh || fail "本番が期待どおりに動いていないため、測りません"
alarms=$(aws cloudwatch describe-alarms --profile raisetimeline --region ap-northeast-1 \
  --alarm-name-prefix raisetech-raisetimeline- --state-value ALARM --query 'MetricAlarms[].AlarmName' --output text) ||
  fail "アラームの状態を読めませんでした"
[ -z "$alarms" ] || fail "異常のアラームがあるため、測りません: $alarms"
url=$(terraform -chdir=infra/terraform output -no-color app_url | tr -d '"')
version=$(terraform -chdir=infra/terraform output -no-color api_image_tag | tr -d '"')
case "$url" in https://*) ;; *) fail "URLを読めませんでした" ;; esac

echo
echo "本番に、架空の利用者25人、投稿約300件、いいね900件などを作り、20人分の操作を約7分送ります。"
echo "作ったものは、terraform destroy で本番ごと消すまで残ります。やめるときは Ctrl+C を押してください。"
read -rsp "招待コード（入力しても表示されません）: " invite
echo
[[ "$invite" =~ ^[A-Za-z0-9]{16,}$ ]] || fail "招待コードは半角の英数字で16文字以上です。何も送っていません"

tmp_dir=$(mktemp -d "${TMPDIR:-/tmp}/raisetimeline-perf-production.XXXXXX") || fail "一時ディレクトリを作れませんでした"
java perf/MakeImage.java "$tmp_dir/perf.jpg" || fail "測定用の画像を作れませんでした"
mkdir -p perf/results
name="$(date +%Y%m%d-%H%M%S)-production"
result="perf/results/$name.md"
# 環境変数にあるk6の設定で、外へ送ったり結果が変わったりしないようにする
for var in $(compgen -e K6_); do unset "$var"; done

started=$(date '+%Y-%m-%d %H:%M:%S')
echo "== 測ります（架空のデータの作成に1、2分、その後に約7分）"
# k6のログには失敗したURLが出るため、画面に出さずファイルに書く
K6_AUTO_EXTENSION_RESOLUTION=false PERF_BASE_URL=$url PERF_INVITE_CODE=$invite PERF_PASSWORD=$(openssl rand -hex 16) \
  PERF_RUN=$(openssl rand -hex 3) PERF_MAIN_SECONDS=300 PERF_IMAGE_SECONDS=90 PERF_IMAGE="$tmp_dir/perf.jpg" \
  PERF_SUMMARY="$tmp_dir/summary.md" PERF_JSON="$PWD/perf/results/$name.json" \
  k6 run --no-usage-report --quiet --log-output="file=$tmp_dir/k6.log" perf/production.ts
status=$?
unset invite

{
  echo "# 本番の測定の結果"
  echo
  echo "- 始めた時刻と終えた時刻: ${started}、$(date '+%Y-%m-%d %H:%M:%S')"
  echo "- 動いているAPIの版: $version"
  echo "- 段: 慣らし30秒、20人で300秒（目標と比べる）、20人と画像の投稿1件ずつで90秒"
  echo "- データ: ユーザー25、投稿303（画像付き3）、いいね900、コメント300、フォロー125（準備が最後まで終わったときの、測り始めの件数）"
  echo "- 終了コード: $status"
  echo
  if [ -f "$tmp_dir/summary.md" ]; then cat "$tmp_dir/summary.md"; else echo "測定が途中で失敗したため、結果の表は無い。"; fi
  if [ -s "$tmp_dir/k6.log" ]; then
    echo
    echo "k6のログの最後（URLは伏せた）:"
    echo
    tail -n 20 "$tmp_dir/k6.log" | sed "s#${url#https://}#<本番>#g; s/^/    /"
  fi
} >"$result"
[ "$status" = 0 ] || tail -n 5 "$result"
echo "== 結果: ${result}（終了コード ${status}）"
exit "$status"
