# Oboe Card

端末内だけで複数のCSV辞書を管理できる、ローカルファーストの単語カードPWAです。

## 開発

```bash
npm install
npm run dev
```

品質確認:

```bash
npm run typecheck
npm test
npm run build
```

`npm run build` の後に `npm run preview` で本番ビルドを確認できます。Service Workerは本番ビルド時だけ登録されます。

## データ

- 辞書、学習履歴、設定はブラウザの `localStorage` に保存されます。
- CSVは `表,裏` の2列で、辞書の共有に使います。
- JSONは全辞書、履歴、ブックマーク、設定を含む完全バックアップです。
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
