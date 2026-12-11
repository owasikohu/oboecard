# OboeCard v2

端末内だけで複数のCSV辞書を管理できる、ローカルファーストの単語カードPWAです。辞書を選んだら、復習期限と習熟度に応じて自動で出題されます。

## 開発

```bash
npm ci
npm run dev
```

品質確認:

```bash
npm run typecheck
npm test
npm run build
```

`npm run build` の後に `npm run preview` で本番ビルドを確認できます。Service Workerは本番ビルド時だけ登録されます。Chromiumが使える場合、previewを起動したまま別の端末から `npm run test:browser` で操作とオフライン再読込を確認できます。任意の実行ファイルを `OBOECARD_CHROMIUM` で指定できます。

## 学習

- カードをタップして表裏を切り替え、正解か不正解を選びます。
- 「元に戻す」は直前の採点を取り消します。スキップ・辞書変更・リセット・再読み込みで取り消しは終了します。
- スキップしたカードはこのセッションで30秒間だけ出題を控えます。出題できるカードがなくなったら、次に出題できる時刻を表示します。
- 辞書ごとの出題方向は辞書管理の「編集」から変更できます。方向を変更すると、その辞書の学習状態がリセットされます。

**実機での読み上げ確認：** Android Chromeとインストール済みPWAで、最初の読み上げ、連続した反転、手動再生、表裏の方向変更、自動読み上げの表・裏指定を試してください。音声の冒頭が途切れないかはOS、音声エンジン、音声の読み込みに依存します。

## データ

- 辞書、学習状態、設定はブラウザの `localStorage`（`oboecard.appData.v2`）に保存されます。
- CSVは `表,裏` の2列で、辞書の共有に使います。
- JSONは全辞書、学習状態、設定を含むv2専用バックアップです。v1の保存データは消去しませんが、自動移行されません。v1の辞書を移すには、v1でCSV出力してv2で読み込んでください。学習状態は引き継がれません。
- アカウント、バックエンド、クラウド同期、外部AI APIは使用しません。

ブラウザデータの消去で保存内容も失われるため、必要に応じて設定画面からJSONバックアップを保存してください。

## Cloudflare Pagesへ静的デプロイ

このプロジェクトはPages Functions、Workers、SSRを使用しません。Cloudflare Pagesでは次の設定で、`dist` 内の静的ファイルだけを公開します。

- プロダクト: Cloudflare Pages（WorkersのGit連携ではない）
- Framework preset: React (Vite)
- Production branch: `main`
- Build command: `npm run build`
- Build output directory: `dist`
- Root directory: 空欄（リポジトリルート）
- Environment variables: なし

Cloudflare Dashboardの「Workers & Pages」から「Pages」→「Gitに接続」を選び、GitHubの `owasikohu/oboecard` リポジトリを接続します。FunctionsディレクトリやCloudflare Workers用プラグインは追加しないでください。
