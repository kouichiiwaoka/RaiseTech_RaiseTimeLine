#!/usr/bin/env bash
# 本番で使うライブラリに、既知の脆弱性が無いかを検査する。CIのdependency-scanでも動く。
#
# 使い方（リポジトリのルートで実行。扱いは operations/testing-rules.md「依存ライブラリの検査」）:
#   scripts/check-dependencies.sh
#
# - 今のファイルからAPIのjarを作り、中のライブラリをTrivyで検査する。画面は本番用の依存だけをnpm auditで検査する。
# - 重大（CRITICAL）か高（HIGH）があれば、終了コード1で終わる。それより低いものは表示だけにする。
# - 検査できなかったときも終了コード1で終わる。「すべて検査しました」と出たときだけ、検査が済んでいる。
set -euo pipefail
cd "$(dirname "$0")/.."

fail() {
  echo "$1" >&2
  exit 1
}

[ $# -eq 0 ] || fail "使い方: scripts/check-dependencies.sh（引数はありません）"
for tool in trivy jq npm; do
  command -v "$tool" >/dev/null || fail "$tool が入っていません"
done
# 実行する人の環境変数で、検査の範囲が変わらないようにする
for name in $(compgen -e TRIVY_ || true); do
  unset "$name"
done
failed=0

echo "APIのjarを作ります"
backend/gradlew -p backend bootJar --console=plain -q || fail "jarを作れなかったため、検査していません"
# 依存の入らない -plain.jar は、この形に当たらない
jars=(backend/build/libs/*-SNAPSHOT.jar)
[ "${#jars[@]}" -eq 1 ] && [ -f "${jars[0]}" ] || fail "検査するjarを1つに決められません: ${jars[*]}"

# jarの中を調べるのはrootfsだけ。fsでは何も調べずに成功する。
# 空の--configと--ignorefileは、指摘を外す設定ファイルを読ませないため
report=$(trivy rootfs --quiet --config '' --ignorefile '' --scanners vuln --list-all-pkgs --format json "${jars[0]}") ||
  fail "Trivyが失敗したため、APIのライブラリを検査していません"
packages=$(jq '[.Results[]?.Packages[]?] | length' <<<"$report")
[ "$packages" -gt 0 ] || fail "Trivyがjarの中のライブラリを読めなかったため、検査していません"
echo "APIのライブラリを検査しました: ${packages}件。見つかった脆弱性:"
jq -r '[.Results[]?.Vulnerabilities[]?] | if length == 0 then "  なし" else .[] |
  "  \(.Severity) \(.VulnerabilityID) \(.PkgName) \(.InstalledVersion)（直した版: \(.FixedVersion // "なし")）" end' <<<"$report"
high=$(jq '[.Results[]?.Vulnerabilities[]? | select(.Severity == "CRITICAL" or .Severity == "HIGH")] | length' <<<"$report")
[ "$high" -eq 0 ] || failed=1

echo "画面の本番用のライブラリを検査します"
# 通信の失敗でも0以外で終わる
npm audit --prefix frontend --omit=dev --audit-level=high || failed=1

[ "$failed" -eq 0 ] || fail "重大か高の脆弱性があるか、検査できていないものがあります"
echo "すべて検査しました。重大と高の脆弱性はありません"
