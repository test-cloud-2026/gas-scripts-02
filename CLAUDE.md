# gas-scripts

Google Apps Script (GAS) プロジェクト管理用リポジトリ。

## プロジェクト概要

このリポジトリはGoogle Apps Scriptのスクリプトを管理するためのプロジェクトです。

## ディレクトリ構成

```
gas-scripts/
├── CLAUDE.md       # このファイル
└── scripts/        # GASスクリプト格納ディレクトリ（随時追加）
```

## 開発環境

- Google Apps Script (clasp またはGASエディタ)
- Node.js（必要に応じて）

## Git運用ルール

### 基本方針

**コードを変更するたびに必ずGitHubへプッシュすること。**

### リモートリポジトリ

- URL: `https://github.com/test-cloud-2026/gas-scripts-02.git`
- ブランチ: `main`

### コミット・プッシュ手順

コードを変更・追加するたびに以下を実行する：

```bash
git add <変更ファイル>
git commit -m "変更内容を簡潔に記述"
git push origin main
```

### コミットメッセージ規則

- 日本語・英語どちらでも可
- 変更内容が明確にわかるよう記述する
- 例: `add: 請求書自動送信スクリプト追加`, `fix: スプレッドシート読み込みエラー修正`

### ブランチ戦略

- `main`: 常に動作する状態を保つ
- 機能追加時は必要に応じてfeatureブランチを作成してよい

### 重要事項

- `.clasp.json` などの認証情報を含むファイルはコミットしない
- `node_modules/` はコミットしない
- APIキーや個人情報はコードに直接記述しない

## Claudeへの指示

- コードを変更・作成した後は **必ず** `git add`, `git commit`, `git push` を実行すること
- プッシュ先は `https://github.com/test-cloud-2026/gas-scripts-02.git` の `main` ブランチ
- コミットメッセージは変更内容を端的に表す日本語または英語で記述する
