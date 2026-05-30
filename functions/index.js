const {onRequest} = require("firebase-functions/v2/https");
const {setGlobalOptions} = require("firebase-functions/v2");
const line = require("@line/bot-sdk");
const {GoogleGenAI} = require("@google/genai");
const {google} = require("googleapis");
const crypto = require("crypto");
const path = require("path");

// リージョンを日本（東京）に設定
setGlobalOptions({region: "asia-northeast1"});

// 設定（Firebase Secret Managerから環境変数で読み込む）
const verifyLineSignature = (body, signature, channelSecret) => {
  const hash = crypto
      .createHmac("sha256", channelSecret)
      .update(body)
      .digest("base64");
  return hash === signature;
};

// Google Drive認証用設定
const auth = new google.auth.GoogleAuth({
  keyFile: path.join(__dirname, "service-account-key.json"),
  // 'drive.file' スコープは、このアプリで作成したファイルのみにアクセス可能です。
  // 既存のフォルダに書き込む場合は 'https://www.googleapis.com/auth/drive' が確実です。
  scopes: ["https://www.googleapis.com/auth/drive"],
});

exports.lineWebhook = onRequest({
  secrets: [
    "LINE_CHANNEL_ACCESS_TOKEN",
    "LINE_CHANNEL_SECRET",
    "GEMINI_API_KEY",
    "GOOGLE_DRIVE_FOLDER_ID",
  ],
}, async (req, res) => {
  const config = {
    channelAccessToken: process.env.LINE_CHANNEL_ACCESS_TOKEN,
    channelSecret: process.env.LINE_CHANNEL_SECRET,
    geminiApiKey: process.env.GEMINI_API_KEY,
    googleDriveFolderId: process.env.GOOGLE_DRIVE_FOLDER_ID,
  };

  // LINE webhook署名を検証
  const signature = req.get("x-line-signature");
  const isSignatureValid = verifyLineSignature(
      req.rawBody,
      signature,
      config.channelSecret,
  );
  if (!signature || !isSignatureValid) {
    console.warn("Invalid LINE webhook signature");
    return res.status(401).send("Unauthorized");
  }

  // Webhookの検証などでイベントがない場合はスキップ
  if (!req.body || !req.body.events) {
    return res.status(200).send("OK");
  }

  // 最新バージョンに対応したLINEクライアントの作成
  const client = new line.messagingApi.MessagingApiClient({
    channelAccessToken: config.channelAccessToken,
  });
  const blobClient = new line.messagingApi.MessagingApiBlobClient({
    channelAccessToken: config.channelAccessToken,
  });

  const genAI = new GoogleGenAI({apiKey: config.geminiApiKey});

  const events = req.body.events;

  await Promise.all(events.map(async (event) => {
    try {
      const isFileOrImage = event.message.type === "file" ||
          event.message.type === "image";
      if (event.type === "message" && isFileOrImage) {
        // 1. LINEからファイルを取得
        let buffer;
        try {
          const messageId = event.message.id;
          const streamData = await blobClient.getMessageContent(messageId);
          const chunks = [];
          for await (const chunk of streamData) {
            chunks.push(chunk);
          }
          buffer = Buffer.concat(chunks);
        } catch (error) {
          console.error("LINE blob download error:", error);
          await client.replyMessage({
            replyToken: event.replyToken,
            messages: [{
              type: "text",
              text: "❌ ファイルのダウンロードに失敗しました。",
            }],
          });
          return;
        }

        // 2. Geminiで解析
        let analysisMarkdown;
        try {
          const prompt = `この書類（または画像）を解析し、以下の創価学会の活動` +
              `カテゴリに分類した上で、Obsidian用のMarkdown形式で出力してください。\n` +
              `【カテゴリ候補】報告書、日程・スケジュール、連絡事項\n` +
              `また、メッセージや書類内に「締め切り」や「会合日時」があれば、` +
              `冒頭に 'deadline: YYYY-MM-DD' や 'event_date: YYYY-MM-DD' という` +
              `プロパティ（YAML）を必ず付与してください。`;

          const mimeType = event.message.type === "image" ?
              "image/jpeg" : "application/pdf";

          // 最新のGemini 3.5 Flashモデルを使用
          const result = await genAI.models.generateContent({
            model: "gemini-3.5-flash",
            contents: [{
              parts: [
                {text: prompt},
                {
                  inlineData: {
                    data: buffer.toString("base64"),
                    mimeType: mimeType,
                  },
                },
              ],
            }],
          });

          analysisMarkdown = result.text;
        } catch (error) {
          console.error("Gemini analysis error:", error);
          await client.replyMessage({
            replyToken: event.replyToken,
            messages: [{
              type: "text",
              text: "❌ AIの解析に失敗しました。",
            }],
          });
          return;
        }

        // 3. Google Drive経由でObsidianへ保存
        try {
          const authClient = await auth.getClient();
          const drive = google.drive({version: "v3", auth: authClient});
          const fileName = `LINE_Report_${Date.now()}.md`;

          if (!config.googleDriveFolderId) {
            throw new Error(
                "GOOGLE_DRIVE_FOLDER_ID is not set in environment variables",
            );
          }

          const driveResponse = await drive.files.create({
            requestBody: {
              name: fileName,
              parents: [config.googleDriveFolderId],
            },
            media: {
              mimeType: "text/markdown",
              body: analysisMarkdown,
            },
            supportsAllDrives: true,
          }, {timeout: 30000});

          console.log("File created in Drive:", driveResponse.data.id);

          // 4. LINEに結果を返信する
          await client.replyMessage({
            replyToken: event.replyToken,
            messages: [{
              type: "text",
              text: "📄 データを解析し、Google Drive（Obsidian）に同期しました！",
            }],
          });
        } catch (error) {
          const errorDetail = error.response ?
              error.response.data : error.message;
          console.error("Google Drive error details:", errorDetail);
          try {
            await client.replyMessage({
              replyToken: event.replyToken,
              messages: [{
                type: "text",
                text: `❌ データの保存に失敗しました。${error.message}`,
              }],
            });
          } catch (replyError) {
            console.error("Failed to send error reply:", replyError);
          }
        }
      }
    } catch (error) {
      console.error("Unexpected error in event handler:", error);
    }
  }));

  res.status(200).send("OK");
});

