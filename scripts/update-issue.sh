#!/usr/bin/env bash
# Issueの更新をまとめて行う。本文は標準入力で gh に渡す。
#
# 使い方（リポジトリのルートで実行）:
#   scripts/update-issue.sh check    <Issue番号> <項目の文言> [見出し（既定: 進み具合）]
#       見出し「## <見出し>」の範囲で、「- [ ] <文言>」と完全一致する行にチェックを付ける
#   scripts/update-issue.sh add-item <Issue番号> <項目の文言> [見出し（既定: 作業の順番）]
#       見出し「## <見出し>」の範囲の最後のチェックリスト項目の次に「- [ ] <文言>」を追記する
#   scripts/update-issue.sh comment  <Issue番号> <本文のファイル | ->
#       コメントを追加する（- は標準入力）
#   scripts/update-issue.sh comment-check <Issue番号> <本文のファイル> <項目の文言> [見出し（既定: 進み具合）]
#       項目が見つかることを確かめてから、コメントを追加し、その項目にチェックを付ける
#   scripts/update-issue.sh move-item <元のIssue番号> <項目の文言> <移す先のIssue番号>
#       引き継ぎの未完了の項目を、元のIssueへのリンクを付けて移す。移す先に書けたことを確かめてから
#       元の欄から消し、元のIssueに移した先をコメントする。既にリンクが付いた項目は、最初のリンクを保つ。
#       見出しは「## 引き継ぎ」、無ければ「## 次のIssueへの引き継ぎ」を使う
set -euo pipefail

usage() {
  sed -n '2,16p' "$0" >&2
  exit 64
}

[ "$#" -ge 3 ] && [ "$#" -le 5 ] || usage
action=$1
issue=$2
text=$3
case "$issue" in
  ''|*[!0-9]*) echo "Issue番号は数字で指定します: $issue" >&2; exit 64 ;;
esac
case "$text" in
  *$'\n'*|*$'\r'*) echo "文言に改行は使えません" >&2; exit 64 ;;
esac

# 本文を読み、見出しの範囲で処理した結果を out に入れる。
# mode=check: 完全一致する未チェック項目にチェックを付ける / mode=add: 範囲の最後の項目の次に追記する
edit_body() {
  local mode=$1 heading=$2
  local body line in_section=0 found=0 last=-1 i=0 j
  local lines=()
  body=$(gh issue view "$issue" --json body --jq .body)
  while IFS= read -r line || [ -n "$line" ]; do
    line=${line%$'\r'}
    if [[ "$line" == "## "* ]]; then
      if [ "$line" == "## $heading" ]; then in_section=1; else in_section=0; fi
    fi
    if [ "$in_section" -eq 1 ]; then
      if [ "$mode" = check ] && [ "$found" -eq 0 ] && [ "$line" == "- [ ] $text" ]; then
        line="- [x] $text"
        found=1
      fi
      if [[ "$line" == "- ["[\ x]"] "* ]]; then
        last=$i
      fi
    fi
    lines+=("$line")
    i=$((i + 1))
  done <<< "$body"

  if [ "$mode" = check ] && [ "$found" -eq 0 ]; then
    echo "「## ${heading}」に未チェックの項目が見つかりません: - [ ] $text" >&2
    exit 1
  fi
  if [ "$mode" = add ] && [ "$last" -lt 0 ]; then
    echo "「## ${heading}」にチェックリストがありません" >&2
    exit 1
  fi
  out=""
  for j in "${!lines[@]}"; do
    out+="${lines[$j]}"$'\n'
    if [ "$mode" = add ] && [ "$j" -eq "$last" ]; then
      out+="- [ ] $text"$'\n'
    fi
  done
}

# 本文から引き継ぎの見出しを探して出力する。無ければ失敗する。
handover_heading() {
  local body=$1 name line
  for name in "引き継ぎ" "次のIssueへの引き継ぎ"; do
    while IFS= read -r line || [ -n "$line" ]; do
      if [ "${line%$'\r'}" == "## $name" ]; then
        printf '%s' "$name"
        return 0
      fi
    done <<< "$body"
  done
  return 1
}

# 本文（$1）の見出し（$2）の範囲に、行（$3）がそのままあるかを調べる。
has_line() {
  local body=$1 heading=$2 want=$3 line in_section=0
  while IFS= read -r line || [ -n "$line" ]; do
    line=${line%$'\r'}
    if [[ "$line" == "## "* ]]; then
      if [ "$line" == "## $heading" ]; then in_section=1; else in_section=0; fi
    fi
    if [ "$in_section" -eq 1 ] && [ "$line" == "$want" ]; then return 0; fi
  done <<< "$body"
  return 1
}

# 見出しの範囲の行を差し替え、結果を out に入れる。
# mode=insert: 最後のチェック項目の次に入れる。項目が無ければ空欄（「- [ ]」「-」「なし」）と置き換えるか、範囲の最後に足す
# mode=take:   最初に一致した行を除く。項目が1つも残らなければ、その位置に「なし」と書く
edit_handover() {
  local mode=$1 body=$2 heading=$3 target=$4
  local line in_section=0 i=0 j items=0 last_item=-1 blank=-1 last_text=-1 hit=-1
  local lines=()
  while IFS= read -r line || [ -n "$line" ]; do
    line=${line%$'\r'}
    if [[ "$line" == "## "* ]]; then
      if [ "$line" == "## $heading" ]; then in_section=1; else in_section=0; fi
    fi
    if [ "$in_section" -eq 1 ]; then
      if [ "$hit" -lt 0 ] && [ "$line" == "$target" ]; then hit=$i; fi
      case "$line" in
        "- [ ]"|"- [ ] "|"-"|"- "|"なし"|"なし。") blank=$i ;;
        "- [ ] "*|"- [x] "*) last_item=$i; items=$((items + 1)) ;;
      esac
      # 「親Issue: #番号」の行は見出しの外の情報なので、その後ろには足さない
      if [ -n "$line" ] && [[ "$line" != "親Issue"* ]]; then last_text=$i; fi
    fi
    lines+=("$line")
    i=$((i + 1))
  done <<< "$body"

  out=""
  for j in "${!lines[@]}"; do
    if [ "$mode" = take ] && [ "$j" -eq "$hit" ]; then
      if [ "$items" -eq 1 ]; then out+="なし"$'\n'; fi
    elif [ "$mode" = insert ] && [ "$last_item" -lt 0 ] && [ "$j" -eq "$blank" ]; then
      out+="$target"$'\n'
    else
      out+="${lines[$j]}"$'\n'
      if [ "$mode" = insert ]; then
        if [ "$j" -eq "$last_item" ]; then
          out+="$target"$'\n'
        elif [ "$last_item" -lt 0 ] && [ "$blank" -lt 0 ] && [ "$j" -eq "$last_text" ]; then
          out+=$'\n'"$target"$'\n'
        fi
      fi
    fi
  done
}

move_item() {
  local to=$1 from_body to_body from_heading to_heading from_url moved
  case "$to" in
    ''|*[!0-9]*) echo "移す先のIssue番号は数字で指定します: $to" >&2; exit 64 ;;
  esac
  if [ "$to" -eq "$issue" ]; then
    echo "元と移す先が同じIssueです: #$to" >&2
    exit 64
  fi

  from_body=$(gh issue view "$issue" --json body --jq .body)
  if ! from_heading=$(handover_heading "$from_body"); then
    echo "#$issue に引き継ぎの見出しがありません" >&2
    exit 1
  fi
  if ! has_line "$from_body" "$from_heading" "- [ ] $text"; then
    echo "#$issue の「## ${from_heading}」に未完了の項目が見つかりません: - [ ] $text" >&2
    exit 1
  fi
  if [ "$(gh issue view "$to" --json state --jq .state)" != "OPEN" ]; then
    echo "移す先の #$to が開いていません" >&2
    exit 1
  fi
  to_body=$(gh issue view "$to" --json body --jq .body)
  if ! to_heading=$(handover_heading "$to_body"); then
    echo "#$to に引き継ぎの見出しがありません" >&2
    exit 1
  fi

  moved=$text
  if [[ "$text" != *"（引き継ぎ元："* ]]; then
    from_url=$(gh issue view "$issue" --json url --jq .url)
    moved="${text}（引き継ぎ元：[#${issue}](${from_url})）"
  fi

  # 前回の途中で止まり、移す先に書き終えている場合は二重に書かない
  if ! has_line "$to_body" "$to_heading" "- [ ] $moved"; then
    edit_handover insert "$to_body" "$to_heading" "- [ ] $moved"
    printf '%s' "$out" | gh issue edit "$to" --body-file -
    to_body=$(gh issue view "$to" --json body --jq .body)
    if ! has_line "$to_body" "$to_heading" "- [ ] $moved"; then
      echo "#$to に書けたことを確かめられないため、#$issue の項目は残しました" >&2
      exit 1
    fi
  fi

  edit_handover take "$from_body" "$from_heading" "- [ ] $text"
  printf '%s' "$out" | gh issue edit "$issue" --body-file -
  printf '引き継ぎの項目を #%s へ移しました。\n\n- %s\n' "$to" "$text" | gh issue comment "$issue" --body-file -
  echo "#$issue の「${text}」を #$to へ移しました"
}

case "$action" in
  move-item)
    [ "$#" -eq 4 ] || usage
    move_item "$4"
    ;;
  comment-check)
    [ "$#" -ge 4 ] || usage
    file=$text
    if [ ! -f "$file" ]; then
      echo "ファイルがありません: $file" >&2
      exit 64
    fi
    text=$4
    case "$text" in
      *$'\n'*|*$'\r'*) echo "文言に改行は使えません" >&2; exit 64 ;;
    esac
    # 先に項目を探す（見つからなければコメントも送らない）
    edit_body check "${5:-進み具合}"
    gh issue comment "$issue" --body-file "$file"
    printf '%s' "$out" | gh issue edit "$issue" --body-file -
    echo "#$issue の「${text}」にチェックを付けました"
    ;;
  check)
    [ "$#" -le 4 ] || usage
    edit_body check "${4:-進み具合}"
    printf '%s' "$out" | gh issue edit "$issue" --body-file -
    echo "#$issue の「${text}」にチェックを付けました"
    ;;
  add-item)
    [ "$#" -le 4 ] || usage
    edit_body add "${4:-作業の順番}"
    printf '%s' "$out" | gh issue edit "$issue" --body-file -
    echo "#$issue に「${text}」を追記しました"
    ;;
  comment)
    [ "$#" -eq 3 ] || usage
    if [ "$text" != "-" ] && [ ! -f "$text" ]; then
      echo "ファイルがありません: $text" >&2
      exit 64
    fi
    gh issue comment "$issue" --body-file "$text"
    ;;
  *)
    usage
    ;;
esac
