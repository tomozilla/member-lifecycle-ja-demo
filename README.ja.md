# member-lifecycle-ja-demo

[English](README.md) | 日本語

**Supabaseで、会員制アプリの「入口」と「出口」を試した学習用のサンプル**です（架空のオンライン教室：事務局1人・講師2人・授業レポート5件）。

- **パスワードなしのログイン**：メールに届くコードと、パスキー（ローカルのSupabase CLI環境で、Chromeの仮想認証器を使って試しました）。
- **辞めた人をすぐ止める**：「Ban user」は新しいログインとトークン更新を断りますが、Ban前に受け取った通行証（アクセストークン）は期限まで読めました。ここのRLSは「今、止められていないか」も見ます。
- **再開したときの古いセッション**：Banはセッションを消さないので、解除すると古いログインが戻ってきます。会員ごとの線引きの時刻（`sessions_valid_after`）で防ぎます。
- **書いた記録を残す**：`on delete restrict / cascade / set null` で、辞めた人のレポートがどうなるか（すべてロールバック）。
- **アドレスの引き継ぎ**：先に辞めた人のアドレスを変えてから、新しい人を作る。
- 事務局用の小さな **会員管理コンソール**（`app/`）：停止・再開・メール変更を、理由と履歴つきで。変更はすべてEdge Function（`member-admin`）経由。

> **個人の学習記録です。** どの会社の公式ツールでもありません。プランの条件・料金・機能（パスキーは実験的機能）は変わります。内容は2026-12-11に確かめたものです。

Qiitaの日本語記事2本（手順編と、会員管理コンソールのアプリ編）のコードです。

ルートのファイルは、画面の文言もコードのコメントも英語です。日本語のコメント・日本語の画面は [`ja/`](ja/) にあります。データはすべて架空です（名前は日本語、メールは `@example.com`）。

## ファイル

| ファイル | 内容 |
|---|---|
| `sql/01-schema.sql` | 表 `lc_members`（`sessions_valid_after` つき）・`lc_reports`・`lc_history`（外部キーは `on delete restrict`）、スキーマ `lc_private` の `is_active_member()`（会員である＋今Banされていない＋線引きの時刻より後のセッション）と `is_office()`、`public.lc_email_in_use()`（サーバーのみ）、RLSのポリシー、revoke。何度実行してもよい |
| `sql/02-seed.sql` | デモ用の3人を会員にして（事務局・講師・講師）、レポートを5件入れる |
| `sql/cleanup.sql` | このデモで作ったものを消す |
| `sql/howto/01-naive-policies.sql` | 実験用：「ログインしていれば読める」ポリシー（問題を見るため） |
| `sql/howto/02-sessions-after-ban.sql` | デモ用ユーザーごとのセッションと、有効なリフレッシュトークンの数 |
| `sql/howto/03-fk-modes.sql` | restrict / cascade / set null で辞めた人を消すとどうなるか（ロールバック） |
| `sql/howto/04-cutoff-after-dashboard-ban.sql` | ダッシュボードでBanしたときに一緒に入れる線引き |
| `sql/howto/05-new-member.sql` | 空いたアドレスで作った新しい人を会員にして、レポートの持ち主を確かめる |
| `scripts/token-check.mjs` | 一度ログインしてトークンを `.tokens/`（gitに入れない）に保存し、あとで `read` / `refresh` / `whoami` |
| `scripts/call-member-admin.mjs` | 保存したセッションで、または利用者なし（`none`）で関数を呼ぶ |
| `scripts/otp-check.mjs` | ローカル環境：メールのコードを最後まで（違うコード・使用済み・再送・古いコード） |
| `scripts/passkey-check.mjs` | ローカル環境：パスキーを登録 → ログイン → Ban → もう一度（Playwright＋Chromeの仮想認証器） |
| `supabase/functions/member-admin/index.ts` | Edge Function：`list`・`suspend`・`resume`・`change_email`。変更ごとに履歴を1行 |
| `local/config-snippet.toml`、`local/supabase/templates/magic_link.html` | ローカル環境：`{{ .Token }}` 入りのメール文面、`localhost` 用のパスキー設定（日本語の文面は `ja/local/`） |
| `local/passkey/` | ローカル環境：`passkey-check.mjs` が開く試験ページ（`config.example.js` → `config.js`。日本語の画面は `ja/local/passkey/`） |
| `app/` | 会員管理コンソール（素のHTML/JS、supabase-jsはCDNから） |
| `ja/` | 同じファイルの日本語コメント版・日本語画面版 |

## 準備

- 捨ててよいSupabaseのプロジェクト。私はProプラン（Micro）で試しました。Proでなければできないことは使っていないので無料プランでも同じはずですが、無料プランでは試していません。
- Node.js 18以上（スクリプトは標準機能だけ。`passkey-check.mjs` だけは `npm i playwright` とGoogle Chromeが必要）。
- ローカル環境の部分：Supabase CLIとDocker（`supabase init`、`supabase start`）、`psql`。
- **Authentication → Users → Add user → Create new user**（Auto confirm user をオン）でデモ用の3人：`demo-office@example.com`、`demo-tutor03@example.com`、`demo-tutor04@example.com`。パスワードは自分だけが知っている形で（`token-check.mjs` 用に1人1ファイル、gitの外に）。

## 手順（手順編）

ホスティングのプロジェクトで：

1. デモ用の3人を作り、SQLエディタで `sql/01-schema.sql` と `sql/02-seed.sql` を実行。
2. 関数をデプロイ（アプリとスクリプトからの停止に使います）：`supabase functions deploy member-admin`。**Verify JWTはオン**（初期値）のまま。または **Edge Functions → Deploy a new function** に `index.ts` を貼る。
3. 「ログインしていれば読める」ポリシーでBanを試す：
   ```bash
   export SUPABASE_URL=https://<PROJECT_REF>.supabase.co SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
   PASSWORD_FILE=<講師のパスワードのファイル> node scripts/token-check.mjs login demo-tutor03@example.com
   node scripts/token-check.mjs read demo-tutor03@example.com      # 5件
   ```
   `sql/howto/01-naive-policies.sql` を実行 → 講師をBan（**Authentication → Users → 行 → Ban user**）→ `read`（まだ5件）、`whoami`（403 `user_banned`）、`refresh`（400 `Invalid Refresh Token: User Banned`）。`sql/01-schema.sql` をもう一度実行すると `read` は0件。
4. `sql/howto/02-sessions-after-ban.sql`：Banした講師のセッションは残っている。
5. 再開：ダッシュボードでUnban。線引きがないと、古いリフレッシュトークンがまた使えます。ダッシュボードでBanしたときは `sql/howto/04-cutoff-after-dashboard-ban.sql` も実行（関数はこれを自動でやります）。再開後、古いセッションは0件、ログインし直すと5件。
6. `sql/howto/03-fk-modes.sql`：restrictは削除を断る（`violates foreign key constraint`）、cascadeはレポートが5件中2件に、set nullは5件残るが3件は書き手が空欄。
7. 引き継ぎ：辞めた人のアドレスを変える（アプリ、または `call-member-admin.mjs` で `change_email`）→ 空いたアドレスで新しい人を作る → `sql/howto/05-new-member.sql`。

ローカル環境で（空のフォルダで `supabase init`）：

8. `local/config-snippet.toml`（日本語の文面なら `ja/local/` のほう）を `supabase/config.toml` に足し、`local/supabase/templates/` を `supabase/templates/` にコピーして `supabase start`。`eval "$(supabase status -o env)"` で `API_URL`・`PUBLISHABLE_KEY`・`MAILPIT_URL`・`DB_URL` が入ります（名前はCLIのバージョンで違うことがあります）。
9. `node scripts/otp-check.mjs`（メールはローカルの受信画面 Mailpit から読みます）。
10. `local/` をポート8732で配信（`local/` で `python3 -m http.server 8732 --bind 127.0.0.1`）、`local/passkey/config.js` を用意して `node scripts/passkey-check.mjs`。

## アプリ（`app/`、日本語の画面は `ja/app/`）

1. 上の手順1〜2をやる。
2. `cp app/config.example.js app/config.js` で、URLとpublishable keyを入れる。
3. `cd app && python3 -m http.server 8732 --bind 127.0.0.1` で `http://127.0.0.1:8732/` を開き、`demo-office@example.com` でログイン。

できること：会員の一覧（役割・メール・利用中／停止中「解除するまで」・RLS越しに数えたレポート数・最終ログイン）、理由（2文字以上）つきの停止・再開、理由つきのメール変更、履歴の表示。事務局は自分自身を停止できません。講師がログインすると「この画面は事務局だけが使えます」と出てログアウトされます。停止中の人は「このアカウントは停止されています」。古い一覧のまま別のタブで操作すると409で、一覧を読み込み直します。別のアカウントが使っているアドレスに変えようとすると「このアドレスは別のアカウントがもう使っています」。

2026-12-11にProプランのプロジェクトで、**このリポジトリのファイルだけを使って最初からやり直して**確かめました（片付け、ユーザー3人を作り直し、`01-schema.sql`、`02-seed.sql`、`index.ts` からデプロイ）：Ban前は5件。「ログインしていれば読める」ポリシーのままだと、停止後もBan前の通行証で5件（`whoami` は403 `user_banned`、`refresh` は400）。`01-schema.sql` をもう一度実行すると0件。Ban後もセッションは1件残る。再開後、古い通行証も、それを交換した通行証も0件、ログインし直すと5件。外部キーは手順6のとおり。アプリ（日本語版・英語版、きれいなコピーから）：一覧、理由つきの停止（「解除するまで」）、再開、別のアカウントがアドレスを持っている間のメール変更は `email_taken` で断られ、そのあとは成功、空いたアドレスで新しい人を作成（レポート0件、辞めた人の3件はそのまま）。講師は403 `office_only`、利用者なしは401 `not_signed_in`。Ban前の通行証は、「ログインしていれば読める」ポリシーでも期限（ログインから1時間）で401 `JWT expired`。ローカルのスクリプト（`otp-check.mjs`、`passkey-check.mjs`）も、きれいなコピーからローカル環境（Supabase CLI 2.117.0）でやり直しました。やり直しで `01-schema.sql` の不具合を1つ見つけました（`howto/01` の実験用ポリシーを消していなかったので、古い通行証で5件読めたまま）。直して確かめ直しています。

## 費用

2026-12-11時点のSupabaseの料金ページとドキュメントの数字です。使う前にもう一度確かめてください。

| 項目 | 含まれる量 | 超えた分 | このデモ |
|---|---|---|---|
| 月間アクティブユーザー（その月にログインかトークン更新をした人） | 無料 50,000 / Pro 100,000 | 1人あたり $0.00325 | 数人：$0 |
| Edge Functionの呼び出し | 無料 50万回 / Pro 200万回 | 100万回ごとに $2 | 数十回：$0 |
| 認証メール（コード） | 組み込みの送信は1時間2通、プロジェクトのチームメンバー宛のみ | 自前のSMTPサービス（料金はサービスによる、確かめていません） | ローカルで試したので $0 |
| パスキー | 料金の記載は見当たりませんでした | - | ローカルで試したので $0 |

- アプリは、開いたときに関数を1回（`list`）、操作ごとに2回（操作と、そのあとの一覧の読み直し）呼びます。一覧を読むたびに、レポート数の読み取りでデータAPIを1回。定期的な問い合わせはしません。
- Proプランそのもの（月$25〜）と、使い捨てプロジェクトの計算資源（Microで1時間あたり約$0.01）は、このデモとは別にかかります。

## セキュリティの注意

- **Verify JWTは「ログインした人」という意味ではありません**：Verify JWTがオンでも、`apikey` にpublishable keyだけを入れたリクエストが関数まで届きました。関数の中で、呼び出した人のトークンで `auth.getUser()` を呼び、事務局かどうかを確かめています。両方の確認を残してください。
- 関数は、プラットフォームが用意する環境変数 `SUPABASE_SECRET_KEYS` の **secret key** を使います。関数の外には出しません。secret / `service_role` のキーを `config.js`・スクリプト・gitに置かないでください。
- 会員と履歴はブラウザから変えられません（`01-schema.sql` の revoke）。書き込むのは関数だけです。`lc_email_in_use()` はサーバーからしか呼べないので、ブラウザからアドレスを調べることはできません。
- Banはセッションを終わらせず、発行済みのアクセストークンも取り消しません（JWTの期限、初期設定で1時間まで有効）。その場で読めなくしているのは `is_active_member()` のRLSです。トークンだけを信じる別の場所（自前のサーバーの処理や、追加したStorageのポリシーなど）にも同じ確認が必要です。
- ダッシュボードでBanしたら、線引き（`howto/04`）も入れてください。入れないと、あとでUnbanしたときに古いセッションが戻ってきます。
- ホスティング側のデモでは、事務局は **メール＋パスワード** でログインします。これはデモ用の近道です。本番ではメールのコードやパスキー（職員にはMFAも）を使ってください。
- ローカルのパスキーの試験は仮想認証器です。本物の指紋・顔認証では試していません。
- 登録のないアドレス：`shouldCreateUser: false` でコードを頼むと、アカウントのないアドレスだけ違う答え（422 `Signups not allowed for otp`）が返ります。画面ではどちらでも同じ文言を出さないと、誰が会員かが外から分かってしまいます。

## 確かめていないこと

- スマホ・PCの本物のパスキー、SMS、ソーシャルログイン、MFA。
- ホスティングのプロジェクトで、本物のSMTPを使ったコードの送信（組み込みの送信は1時間2通・チームメンバー宛のみ）。
- 大人数の会員、3人以上が同時にコンソールを使う場合。
- 無料プラン。

## 片付け

1. SQLエディタで `sql/cleanup.sql`。
2. **Authentication → Users** でデモ用のユーザーを削除（レポートが消えたので、今度は消せます）。
3. Edge Function `member-admin` を削除。メールの文面を変えたなら元に戻す。
4. ローカル環境は `supabase stop`。`.tokens/` とパスワードのファイルを消す。

## ライセンス

MIT（[LICENSE](LICENSE) を参照）。
