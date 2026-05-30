# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

**Katsudou Bot** is a Firebase Cloud Functions application that serves as a LINE messaging bot. It processes files and images sent via LINE, analyzes them using Google's Gemini AI, and automatically saves analysis results to Google Drive (for Obsidian integration).

### Architecture

The application consists of a single Cloud Function (`lineWebhook`) that:

1. Receives messages from LINE via webhook
2. Detects file/image attachments
3. Downloads the content from LINE's blob storage
4. Analyzes the document/image using Google Gemini 3.5 Flash model
5. Generates Markdown output with metadata (deadlines, event dates)
6. Uploads the analysis to Google Drive in a specified folder for Obsidian

**Key integrations:**
- **LINE Messaging API** - Webhook endpoint for receiving/sending messages
- **Google Gemini API** - Document analysis and Markdown generation
- **Google Drive API** - Storage for analysis results
- **Firebase Cloud Functions** - Serverless hosting

## Development Setup

### Prerequisites
- Node.js 22 (specified in `functions/package.json`)
- Firebase CLI (`npm install -g firebase-tools`)
- Valid credentials for LINE, Gemini, Google Drive, and Firebase

### Installation
```bash
cd functions
npm install
```

## Common Commands

### Linting
```bash
cd functions
npm run lint
```

Lints using ESLint with Google style guide. Rules are configured in `.eslintrc.js`.

### Local Development

**Start the Firebase emulator:**
```bash
cd functions
npm run serve
```

This starts the emulator for Cloud Functions on `localhost:5001`. The `lineWebhook` function will be accessible at the emulator's endpoint.

**Interactive shell (test functions locally):**
```bash
cd functions
npm run shell
```

Or use the alias:
```bash
cd functions
npm start
```

### Deployment
```bash
cd functions
npm run deploy
```

Deploys only the Cloud Functions to Firebase. Uses the project configured in `.firebaserc` (default: `katsudou-bot`).

### View Logs
```bash
cd functions
npm run logs
```

Streams Cloud Function logs for debugging.

## Configuration

### Current Config Structure
All configuration is in `functions/index.js` (lines 37-42) and loaded from environment variables via Firebase Secret Manager:
- `LINE_CHANNEL_ACCESS_TOKEN` - LINE Messaging API channel token
- `LINE_CHANNEL_SECRET` - LINE Messaging API channel secret (used for webhook signature verification)
- `GEMINI_API_KEY` - Google Generative AI API key
- `GOOGLE_DRIVE_FOLDER_ID` - Target Google Drive folder for analysis results

Credentials are stored in Firebase Secret Manager and injected as environment variables at runtime. The Google Drive authentication uses `functions/service-account-key.json` (Git-ignored) with scopes: `https://www.googleapis.com/auth/drive`

### Pre-Deployment Setup
1. Create a Firebase project and service account in Google Cloud Console
2. Download the service account key JSON and save as `functions/service-account-key.json` (Git-ignored)
3. Create a Google Drive folder for analysis results and note its folder ID
4. Add secrets to Firebase Secret Manager:
   ```bash
   gcloud secrets create LINE_CHANNEL_ACCESS_TOKEN --replication-policy="automatic" --data-file=- <<< "YOUR_TOKEN"
   gcloud secrets create LINE_CHANNEL_SECRET --replication-policy="automatic" --data-file=- <<< "YOUR_SECRET"
   gcloud secrets create GEMINI_API_KEY --replication-policy="automatic" --data-file=- <<< "YOUR_API_KEY"
   gcloud secrets create GOOGLE_DRIVE_FOLDER_ID --replication-policy="automatic" --data-file=- <<< "YOUR_FOLDER_ID"
   ```
5. Grant Cloud Functions service account permission to access secrets
6. Configure environment variables in `functions/.env.local` for local development (Git-ignored)

## Main Function: lineWebhook

Located in `functions/index.js` (lines 29-199):

- **Trigger:** HTTPS webhook (line 29)
- **Webhook signature verification:** Validates `X-Line-Signature` header using `verifyLineSignature()` (lines 13-19, 44-54). Rejects unsigned or invalid requests with 401.
- **Supported message types:** Files and images (lines 75-76); other message types are silently ignored
- **AI Model:** Gemini 3.5 Flash (line 115)
- **Workflow:**
  1. Validates LINE webhook signature (lines 44-54)
  2. Retrieves content from LINE blob storage with error handling (lines 79-98)
  3. Sends to Gemini 3.5 Flash for analysis with categorization prompt (lines 100-140)
  4. Saves Markdown result to Google Drive in specified folder (lines 142-191)
  5. Replies to user on LINE with confirmation (lines 169-175)

### Error Handling

- **Comprehensive try-catch**: The event handler wraps the entire workflow in nested try-catch blocks (lines 74-195)
- **Blob download failures** (lines 79-98): Caught and user notified with error reply
- **Gemini analysis failures** (lines 100-140): Caught and user notified with error reply
- **Google Drive/LINE reply failures** (lines 142-191): Caught with nested try-catch to prevent silent failures
- **Unexpected errors** (lines 193-195): Outer catch logs any unexpected errors in event processing
- All user-facing errors trigger a reply message on LINE

### Concurrency Behavior

- Uses `Promise.all()` on webhook events (line 73), meaning all file/image messages in a single webhook request are processed concurrently.
- This can lead to parallel Gemini and Drive API calls. Be aware of rate limits if receiving many messages simultaneously.
- No retry logic for transient failures. Failed messages fail independently without affecting other messages in the batch.

## Testing

Currently, there are no test files. When adding tests, prioritize:

1. **Webhook signature validation**: Verify that invalid/missing `X-Line-Signature` headers return 401, and valid signatures are accepted
2. **Message type handling**: Test file/image message processing vs. other message types (currently only file/image are handled; others are silently ignored)
3. **Error scenarios**: 
   - Gemini API failures (network error, rate limit, invalid request)
   - Google Drive failures (quota exceeded, permission denied, folder not found)
   - LINE blob download failures
   - Reply message failures
4. **MIME type detection**: Verify that files default to `application/pdf` and images use `image/jpeg`
5. **Integration**: Mock external API responses to test the full flow without calling real APIs

The `firebase-functions-test` package is available as a dev dependency. Use the Firebase emulator (`npm run serve`) for local testing before deploying.

## Common Modifications

### Changing the Gemini Analysis Prompt
Edit the `prompt` variable (lines 103-108). The current prompt:
- Categorizes documents as reports/schedules/notifications (in Japanese: 報告書、日程・スケジュール、連絡事項)
- Extracts deadline and event dates as YAML frontmatter (`deadline: YYYY-MM-DD`, `event_date: YYYY-MM-DD`)
- Outputs in Markdown format for Obsidian

### Adding Support for New Message Types
Edit the condition on lines 75-76 to include additional message types (e.g., `event.message.type === 'video'`). Note: You'll also need to update the MIME type detection logic (lines 110-111) to handle the new type and ensure Gemini supports it.

### Updating the Gemini Model
The model is specified on line 115 as `"gemini-3.5-flash"`. Update this string to use a different model (e.g., `"gemini-3.5-pro"` for higher quality). Check [Google's documentation](https://ai.google.dev/models) for available models and their capabilities.

### Adjusting MIME Type Detection
Files default to `application/pdf` (line 111), and images use `image/jpeg` (line 110). If supporting additional file types, update the MIME type logic based on `event.message.type`.

### Changing Google Drive folder
Update the `GOOGLE_DRIVE_FOLDER_ID` environment variable (or in `.env.local` for local development).

### Modifying User Messages
Edit the Japanese messages to change what users see:
- Line 94: Error message for blob download failure
- Line 136: Error message for Gemini analysis failure
- Line 173: Success message after analysis
- Line 185: Error message for Google Drive/reply failure

## Dependencies

**Production:**
- `firebase-functions@^7.0.0` - Cloud Functions SDK
- `firebase-admin@^13.6.0` - Firebase Admin SDK
- `@line/bot-sdk@^11.0.1` - LINE Messaging API client
- `@google/genai@^2.7.0` - Google Gemini API client
- `googleapis@^172.0.0` - Google APIs client

**Development:**
- `eslint@^8.15.0` - JavaScript linter
- `eslint-config-google@^0.14.0` - Google's ESLint config
- `firebase-functions-test@^3.4.1` - Testing utilities

## Project Structure

```
katsudou-bot/
├── functions/           # Cloud Functions source
│   ├── index.js         # Main function implementation
│   ├── package.json     # Dependencies & scripts
│   ├── .eslintrc.js     # ESLint configuration
│   └── service-account-key.json  # Google Drive auth credentials
├── firebase.json        # Firebase project configuration
├── .firebaserc          # Firebase project IDs
└── .agents/             # Firebase skill agents (documentation)
```

## Security Notes

- **Webhook signature verification** ✅: Implemented via `verifyLineSignature()` (lines 13-19). All incoming requests are validated with the `X-Line-Signature` header. Invalid signatures return 401 Unauthorized.
- **Credentials management** ✅: All API credentials are stored in Firebase Secret Manager and injected as environment variables at runtime. Never hardcoded or committed to Git.
- **Service account permissions**: Ensure the service account (from `service-account-key.json`) has write access to the target Google Drive folder. Overly permissive scopes should be reviewed. Currently uses scope: `https://www.googleapis.com/auth/drive`
- **Rate limiting**: No exponential backoff or rate limiting for Gemini or Drive API calls. High message volume could trigger API quota limits. Consider implementing retry logic with exponential backoff for production use.

## Implementation Notes

- **Message types**: Only `file` and `image` message types trigger analysis. Other types (text, sticker, video, etc.) are ignored without user notification.
- **MIME type handling**: Files use `application/pdf` by default; images use `image/jpeg`. Both are sent to Gemini for analysis (lines 110-111).
- **File names in Google Drive**: Generated using `LINE_Report_${Date.now()}.md` (line 146). This ensures uniqueness but doesn't preserve original file names or provide user-friendly naming.
- **Gemini categorization**: The prompt instructs analysis to categorize content as: 報告書（reports）、日程・スケジュール（schedules）、連絡事項（notifications）
- **YAML metadata**: The Gemini prompt asks for `deadline: YYYY-MM-DD` and `event_date: YYYY-MM-DD` fields in the Markdown frontmatter, which Obsidian uses for note metadata (lines 106-108).
- **Japanese responses**: User-facing messages are hardcoded in Japanese (lines 94, 136, 173, 185).
- **Response mechanism**: All interactions use LINE's `replyMessage()` API with the original `replyToken` from the webhook event. This ensures replies stay in the same conversation thread.
- **Obsidian sync**: Google Drive folder is the integration point; Obsidian syncs this folder to the local vault via a third-party sync tool (e.g., rclone, sync.com).
