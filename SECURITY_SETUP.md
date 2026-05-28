# セキュリティ設定ガイド

このドキュメントは、APIキーとアクセストークンをFirebase Secret Managerに移動して、安全に管理する手順を説明しています。

## Firebase Secret Manager への移動手順

### 前提条件
- Firebase CLI がインストールされている（`npm install -g firebase-tools`）
- Firebase プロジェクトに対する適切な権限がある
- Google Cloud Console アクセス権限がある

### ステップ 1: Firebase CLI でログイン

```bash
firebase login
```

### ステップ 2: シークレットをFirebase Secret Managerに追加

以下のコマンドで各シークレットを登録します：

```bash
# LINE Channel Access Token
firebase functions:secrets:set LINE_CHANNEL_ACCESS_TOKEN

# LINE Channel Secret
firebase functions:secrets:set LINE_CHANNEL_SECRET

# Gemini API Key
firebase functions:secrets:set GEMINI_API_KEY

# Google Drive Folder ID
firebase functions:secrets:set GOOGLE_DRIVE_FOLDER_ID
```

各コマンド実行時に、対応する値を入力してください。

### ステップ 3: functions/package.json を確認

以下の依存関係が含まれていることを確認してください：
```json
"firebase-functions": "^7.0.0",
"firebase-admin": "^13.6.0"
```

### ステップ 4: functions/index.js の設定確認

コード内で環境変数から値を読み込むようになっていることを確認：
```javascript
const config = {
  channelAccessToken: process.env.LINE_CHANNEL_ACCESS_TOKEN,
  channelSecret: process.env.LINE_CHANNEL_SECRET,
  geminiApiKey: process.env.GEMINI_API_KEY,
  googleDriveFolderId: process.env.GOOGLE_DRIVE_FOLDER_ID,
};
```

### ステップ 5: ローカルでテスト

```bash
cd functions
npm run serve
```

エミュレータが起動します。ローカルテスト時は `.env.local` ファイルで環境変数を設定することもできます。

### ステップ 6: デプロイ

```bash
cd functions
npm run deploy
```

デプロイ時に自動的にシークレットが Cloud Function に注入されます。

## セキュリティ上のベストプラクティス

1. **リポジトリに認証情報を含めない**
   - `.gitignore` に `service-account-key.json` を含める（既に設定済み）
   - 本番用 API キーをコードに含めない

2. **アクセス権限の最小化**
   - LINE Channel Secret の検証を実装する（既に実装済み）
   - Google Drive のサービスアカウントは必要最小限のスコープのみを使用

3. **ログの確認**
   - 本番環境では認証情報をログ出力しない
   - エラーログで API キーが漏れていないか定期確認

4. **シークレットのローテーション**
   - 定期的（例：90日ごと）に API キーをローテーションする
   - Webhook シグネチャの検証は必須

## 現在の実装状況

✅ **完了:**
- コード内の認証情報をすべて環境変数に変更
- LINE Webhook シグネチャ検証を実装

⚠️ **要対応:**
- Firebase Secret Manager へのシークレット登録（このドキュメントの手順に従って実施）

## トラブルシューティング

### エラー: "Cannot read property 'x' of undefined"
- Firebase Secret Manager でシークレットが正しく登録されているか確認
- `firebase functions:secrets:list` でシークレット一覧を確認

### ローカルテスト時に環境変数が見つからない
- `.env.local` ファイルを作成して以下の内容を追加：
```
LINE_CHANNEL_ACCESS_TOKEN=your_token_here
LINE_CHANNEL_SECRET=your_secret_here
GEMINI_API_KEY=your_key_here
GOOGLE_DRIVE_FOLDER_ID=your_folder_id_here
```

### デプロイ失敗時
- `firebase deploy --only functions --debug` で詳細ログを確認
- Cloud Function のログを確認：`npm run logs`
