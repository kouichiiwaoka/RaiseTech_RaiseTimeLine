# 対応しない課題

見つかっているが、直さないと決めた課題の一覧です。起きる条件と、直さない理由を書きます。

RaiseTechの課題として作るアプリのため、まれな条件でだけ起きる細かい不具合まで、すべて直すことは目指しません。直すかどうかの線引きは[plan-and-make](../.claude/skills/plan-and-make/SKILL.md)の「見つかった課題を今回直すか聞く」にあります。利用者に見えるものは、[画面](../frontend/README.md#利用上の制限)と[バックエンド](../backend/README.md#利用上の制限)のREADMEの「利用上の制限」にも書きます。

作らないと決めた機能は[要件定義書](design/requirements.md)、取り入れていないテストの手法は[テスト計画書](testing/test-plan.md)にあります。

## 画面の動き

| 課題 | 起きる条件と影響 | 直さない理由 | 元のIssue |
|---|---|---|---|
| コメントの一覧と数が合わない | コメントの送信や削除の応答を待つ間にほかの画面へ移り、すぐに同じ投稿を開き直す。コードを読んで見つけたもので、再現は確かめていない | もう一度開き直すと合う | [#100](https://github.com/kouichiiwaoka/RaiseTech_RaiseTimeLine/issues/100) |
| 同じコメントを2回送れる | コメントの送信の応答を待つ間に別の投稿へ移って戻り、自分でもう一度送る。再現は確かめていない | 自分で送り直したときだけ起き、自分で消せる | [#100](https://github.com/kouichiiwaoka/RaiseTech_RaiseTimeLine/issues/100) |
| 大きすぎる投稿で待ち続ける | 25MBを超えるリクエストをChromeから送ると、413の応答を受け取れない | 画面が画像を1枚5MB、4枚までに限るため、画面の操作では起きない | [#116](https://github.com/kouichiiwaoka/RaiseTech_RaiseTimeLine/issues/116) |
| 古いタブのログアウトで、別の人のログインも切れる | 同じブラウザの別のタブで別の人がログインした後、5分以内に古いタブでログアウトする。タブで共用するCookieが消え、新しい人は次にトークンを取り直すときにログイン画面へ移る | ログインし直せば直り、名義の取り違えは起きない | [#147](https://github.com/kouichiiwaoka/RaiseTech_RaiseTimeLine/issues/147) |
| ログインした直後に、もう一度ログインが要ることがある | トークンの取り直しの応答が、ログアウトと次のログインの応答より遅れて届く。前の人のCookieで上書きされる。コードを読んで見つけたもので、再現は確かめていない | ログインし直せば直り、前の人の名義では送られない | [#147](https://github.com/kouichiiwaoka/RaiseTech_RaiseTimeLine/issues/147) |
| 本番で「ページが見つかりません」が出ないURLがある | `/abc.html`のように、最後の区切りに`.`があるURLを開く。CloudFrontがファイルとみなしてS3へ渡すため、S3の403が出る | 画面のURLに`.`は入らず、画面の中のリンクからは開かない | [#145](https://github.com/kouichiiwaoka/RaiseTech_RaiseTimeLine/issues/145) |
| コンソールに403が出る | `favicon.ico`が無い | 動作に影響しない | [#116](https://github.com/kouichiiwaoka/RaiseTech_RaiseTimeLine/issues/116) |

## セキュリティ

URLと招待コードを知っている人だけが使い、必要なときだけ動かす前提で判断しています。知らない人にも公開するときは、見直します。

| 課題 | 影響 | 直さない理由 | 元のIssue |
|---|---|---|---|
| 投稿、画像、検索に、利用者ごとの回数の制限が無い | ログインした人が大量に送ると、ほかの人の動きが遅くなり、保存の費用が増える | 招待した人だけが使い、使い終わったら環境ごと消す。費用が月5ドルを超えるとメールが届く | [#145](https://github.com/kouichiiwaoka/RaiseTech_RaiseTimeLine/issues/145) |
| 全部の端末のログインをまとめて切れない | 端末を無くしたとき、その端末のログインが、最後の操作から7日間残る | 招待した人だけが使い、環境を消すとすべてのログインが切れる | [#145](https://github.com/kouichiiwaoka/RaiseTech_RaiseTimeLine/issues/145) |
| メールアドレスを変えながらのログインの試行を止めない | 失敗の回数はメールアドレスごとに数えるため、1つのパスワードを多くの人に試す攻撃は止まらない | URLを配る相手が限られ、使うときだけ動かす | [#138](https://github.com/kouichiiwaoka/RaiseTech_RaiseTimeLine/issues/138) |
| アプリがDBの管理ユーザーで接続する | アプリが乗っ取られると、表の定義も変えられる | DBはこのアプリ専用で、SQLはすべて値を分けて渡している | [#138](https://github.com/kouichiiwaoka/RaiseTech_RaiseTimeLine/issues/138) |

## 開発の道具

| 課題 | 起きる条件と影響 | 直さない理由 | 元のIssue |
|---|---|---|---|
| E2EのM-2が失敗することがある | 時計を59秒進めるまでに、実際の時間で1秒を超える | アプリの不具合ではない。作業の邪魔になったら直す | [#96](https://github.com/kouichiiwaoka/RaiseTech_RaiseTimeLine/issues/96) |
| E2EのM-10bを繰り返すと失敗することがある | `--repeat-each`を付けて`m10-layout-keyboard`を繰り返す。M-10aの投稿がたまり、Tabキー60回では目的の部品に届かない | アプリの不具合ではない。繰り返しを付けなければ、投稿がたまらず成功する | [#158](https://github.com/kouichiiwaoka/RaiseTech_RaiseTimeLine/issues/158) |
| `minimatch`に中程度の脆弱性が残る | ミューテーションテストのStrykerが使っている | Strykerが、直した版をまだ使っていない。本番には入らない | [#138](https://github.com/kouichiiwaoka/RaiseTech_RaiseTimeLine/issues/138) |
