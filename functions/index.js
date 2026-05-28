const functions = require("firebase-functions");
const line = require("@line/bot-sdk");
const {GoogleGenerativeAI} = require("@google/generative-ai");
const {google} = require("googleapis");
const crypto = require("crypto");
const path = require("path");

// 設定（環境変数または直接入力）
const config = {
  channelAccessToken: "+RWBLy65dMCRw/ojPPU8l5g2FtXG6Vrvaoz++Th0fC5F0g/" +
      "aUoqELCObHIGB28ipeKqDnmmw90cUlIuS/0LD4mqCBdW3TObA1hXFCNrivDODCq" +
      "ASOqjocy8uZGbHwVtYURI91a0q38o72WPBfXNtoQdB04t89/1O/w1cDnyilFU=",
  channelSecret: "U47b5173587d2d8cae4038b7c5311c6c2",
  geminiApiKey: "AIzaSyApP1-trvtqvkaqraWAT9MSO7u60puPlhY",
  googleDriveFolderId: "1QFBrbBqGRdTdgsyCpum-g4TIaK3SQfmz",
};

const verifyLineSignature = (body, signature) => {
  const hash = crypto
      .createHmac("sha256", config.channelSecret)
      .update(body)
      .digest("base64");
  return hash === signature;
};
// 最新バージョンに対応したLINEクライアントの作成
const client = new line.messagingApi.MessagingApiClient({
  channelAccessToken: config.channelAccessToken,
});

const genAI = new GoogleGenerativeAI(config.geminiApiKey);

// Google Drive認証用設定（JSONファイルを指定）
const auth = new google.auth.GoogleAuth({
  keyFile: path.join(__dirname, "service-account-key.json"),
  scopes: ["https://www.googleapis.com/auth/drive.file"],
});

exports.lineWebhook = functions.https.onRequest(async (req, res) => {
  // LINE webhook署名を検証
  const signature = req.get("x-line-signature");
  if (!signature || !verifyLineSignature(JSON.stringify(req.body), signature)) {
    console.warn("Invalid LINE webhook signature");
    return res.status(401).send("Unauthorized");
  }

  // Webhookの検証などでイベントがない場合はスキップ
  if (!req.body || !req.body.events) {
    return res.status(200).send("OK");
  }

  const events = req.body.events;

  await Promise.all(events.map(async (event) => {
    try {
      const isFileOrImage = event.message.type === "file" ||
          event.message.type === "image";
      if (event.type === "message" && isFileOrImage) {
        // 1. LINEからファイルを取得
        let buffer;
        try {
          const blobClient = new line.messagingApi.MessagingApiBlobClient({
            channelAccessToken: config.channelAccessToken,
          });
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
          const model = genAI.getGenerativeModel(
              {model: "gemini-2.5-flash"});
          const prompt = `この書類（または画像）を解析し、以下の創価学会の活動` +
              `カテゴリに分類した上で、Obsidian用のMarkdown形式で出力してください。\n` +
              `【カテゴリ候補】報告書、日程・スケジュール、連絡事項\n` +
              `また、メッセージや書類内に「締め切り」や「会合日時」があれば、` +
              `冒頭に 'deadline: YYYY-MM-DD' や 'event_date: YYYY-MM-DD' という` +
              `プロパティ（YAML）を必ず付与してください。`;

          const mimeType = event.message.type === "image" ?
              "image/jpeg" : "application/pdf";
          const result = await model.generateContent([
            prompt,
            {
              inlineData: {
                data: buffer.toString("base64"),
                mimeType: mimeType,
              },
            },
          ]);

          analysisMarkdown = result.response.text();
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
          const drive = google.drive({version: "v3", auth});
          const fileName = `LINE_Report_${Date.now()}.md`;

          await drive.files.create({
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

          // 4. LINEに結果を返信する
          await client.replyMessage({
            replyToken: event.replyToken,
            messages: [{
              type: "text",
              text: "📄 データを解析し、Google Drive（Obsidian）に同期しました！",
            }],
          });
        } catch (error) {
          console.error("Google Drive or LINE reply error:", error);
          try {
            await client.replyMessage({
              replyToken: event.replyToken,
              messages: [{
                type: "text",
                text: "❌ データの保存に失敗しました。",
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

