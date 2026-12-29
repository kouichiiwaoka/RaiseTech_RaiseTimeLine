---
name: merge-and-start-next
description: RaiseTimeLine（RaiseTech_RaiseTimeLine）で、オーナーが「マージして、次の作業は〇〇です」と依頼したときに使う。今の作業のコミット・push・PRの作成を行い、CIが通ったらマージして、手元を最新のmainにしてから、次の作業を新しいセッションで始める。「マージして」と次の作業の両方がそろわない依頼と、他プロジェクトには適用しない。
---

# マージして、次の作業を新しいセッションで始める

この依頼で許可される操作と禁止操作の正本は [Git運用](../../../operations/git-workflow.md)。先に読んで従う。

worktreeは使わないため、新しいセッションも同じフォルダを使う。2つのセッションが同時にファイルやブランチを触らないよう、マージと後片付けをすべて終えてから新しいセッションを始め、始めた後はこのセッションでファイルとブランチを触らない。

## 1. PRを作る

始める前に、テスト・確認の未完了や失敗が無いことを確かめる。あれば、PRを作らずに報告して止まる。全件のテストはCIが実行するため、ローカルでは実行しない。

コミットやPRが既にあれば、それを使って次へ進む。

1. ステージ対象と秘密情報を確認してコミットし、`git push -u origin <作業ブランチ>`でpushする。
2. mainを統合先とするPRを作る。
3. `gh pr checks <PR番号>`でチェックが登録されたことを確かめる。作った直後の`no checks reported`は、少し待ってから確かめ直す。
4. `gh pr checks <PR番号> --watch`で終わるまで待つ。Bashの`timeout`は600000にし、裏では動かさない。裏の完了の通知で始まったターンでは、アプリが新しいセッションの開始を断るため。

## 2. CIが通ったらマージする

1. `gh pr view <PR番号> --json headRefOid,mergeStateStatus`で、先頭のコミットと状態を控える。

   | 状態 | 次にすること |
   |---|---|
   | `CLEAN` | 2へ進む |
   | `UNKNOWN` | 少し待って取り直す |
   | `BEHIND` | 下の「mainが先に進んだとき」 |
   | `DIRTY` | 下の「競合したとき」 |
   | それ以外 | 2でチェックを確かめ、原因がチェックでなければ（未解決の会話など）、マージせずに報告する |

2. `gh pr checks <PR番号> --json name,bucket`で、次の両方を確かめる。見張りは、ジョブが登録される前に終わることがあるため。
   - `changes`が`pass`
   - `backend-lint`、`backend-test`、`frontend-lint`、`frontend-test`、`e2e`の5つがすべてあり、どれも`pass`。文書だけのPRでは、5つとも`skipping`

   `pending`か、足りないジョブがあれば見張り直す。`fail`か`cancel`があれば「CIが失敗したとき」へ進む。
3. `gh pr merge <PR番号> --merge --match-head-commit <1で控えたコミット>`でマージする。squashとrebaseは使わない。

## 3. 手元を最新のmainにする

1. `git switch main`の後、`git fetch --prune origin`を単独で実行し、`git pull --ff-only origin main`を行う。
2. 作業ブランチを、[Git運用](../../../operations/git-workflow.md#マージとブランチの整理)の条件を確かめてから`git branch -d`で消す。
3. 親Issueがある場合は、`scripts/update-issue.sh check <親Issueの番号> '<マージしたIssueの項目>' 作業の順番`でチェックを付ける。
4. `git status`で、ブランチが`main`で`origin/main`と同じこと、未コミットの変更と未追跡のファイルが無いことを確かめる。1つでも満たさなければ、新しいセッションを始めずに、内容をオーナーに報告する。

## 4. 次の作業を新しいセッションで始める

1. 〇〇のIssueを用意する。目的が一致する未完了Issueがあれば使い、無ければ作る。親Issueがある場合は、〇〇のIssue番号を書き足し、「次のIssueへの引き継ぎ」のうち〇〇に関わるものを繰り越す。[scripts/update-issue.sh](../../../scripts/update-issue.sh) の`add-item`（見出し「作業の順番」）と`move-item`を使う。作業ブランチは新しいセッションが作る。
2. `mcp__ccd_session__start_session`を`initiation: "user_asked"`、`context: "fresh"`、`use_worktree: false`で呼ぶ。`prompt`と`background`には、この会話を知らない相手に分かるように次を書く。
   - 対象のIssueの番号と、従うスキル・文書
   - この会話で決まったことと、その理由
   - 残っている確認。Issueの「引き継ぎ」にあるものは、Issueを指すだけでよい
   - オーナーが出した許可の範囲。オーナーの言葉をそのまま引用し、範囲を広げない。許可が無ければ「無し」と書く
   - 作業の中で分かった注意（確認プロンプトを避ける書き方、触ってはいけないリソースなど）

   秘密の値、アカウントID、個人情報は書かない。
3. 開始できたことを結果で確かめてから、マージしたことと新しいセッションをオーナーに短く報告して、このセッションの作業を終える。

セッションを始める道具が無いか、開始を断られた場合は、同じセッションで続けず、2の内容をオーナーに示して新しいセッションで始めてもらう。

## うまく進まないとき

### CIが失敗したとき

1. マージしない。
2. `gh run view <実行の番号> --log-failed`でログを読み、[テスト運用ルール](../../../operations/testing-rules.md)第8章に従って原因を分ける。原因と直し方をオーナーに報告し、直してコミット・pushしてよいかを聞く。
3. 了承を得たら、`git pull --ff-only origin <作業ブランチ>`で`update-branch`の取り込みを手元にも入れる。
4. 直して、関係するテストを実行し、コミット・pushして、1章の3から見張り直す。

### mainが先に進んだとき

ほかの変更が先にmainへ入ると、取り込むまでマージできない。`gh pr update-branch <PR番号>`でGitHub側の作業ブランチにmainを取り込む。`--rebase`は使わない。

取り込んだ直後は、古いコミットの結果が見えることがある。`gh pr view <PR番号> --json headRefOid`で先頭のコミットが変わったことを確かめてから、1章の3から見張り直す。

### 競合したとき

`update-branch`は使えず、CIも動かない。競合したファイルと直し方をオーナーに報告し、直してコミット・pushしてよいかを聞く。了承を得たら、`git fetch origin`と`git merge origin/main`を行って競合を解消し、「CIが失敗したとき」の4と同じ流れで進む。
