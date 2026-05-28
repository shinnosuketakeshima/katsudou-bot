# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

**Katsudou Bot** is a Firebase Cloud Functions application that serves as a LINE messaging bot. It processes files and images sent via LINE, analyzes them using Google's Gemini AI, and automatically saves analysis results to Google Drive (for Obsidian integration).

### Architecture

The application consists of a single Cloud Function (`lineWebhook`) that:

1. Receives messages from LINE via webhook
2. Detects file/image attachments
3. Downloads the content from LINE's blob storage
4. Analyzes the document/image using Google Gemini 2.5 Flash model
5. Generates Markdown output with metadata (deadlines, event dates)
6. Uploads the analysis to Google Drive in a specified folder for Obsidian

**Key integrations:**
- **LINE Messaging API** - Webhook endpoint for receiving/sending messages
- **Google Gemini API** - Document analysis and Markdown generation
- **Google Drive API** - Storage for analysis results
- **Firebase Cloud Functions** - Serverless hosting

## Development Setup

### Prerequisites
- Node.js 24 (specified in `functions/package.json`)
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

⚠️ **CRITICAL SECURITY ISSUE**: API credentials are currently hardcoded in `functions/index.js` (lines 8-14). These **must** be moved to Firebase Secrets or environment variables before deploying or sharing this repository. Exposed credentials can be abused to run up API costs or access unauthorized data.

### Current Config Structure
All configuration is in `functions/index.js` in the `config` object:
- `channelAccessToken` - LINE Messaging API channel token
- `channelSecret` - LINE Messaging API channel secret (not currently used for webhook signature verification)
- `geminiApiKey` - Google Generative AI API key
- `googleDriveFolderId` - Target Google Drive folder for analysis results

The Google Drive authentication uses `functions/service-account-key.json` with scopes: `https://www.googleapis.com/auth/drive.file`

### Pre-Deployment Setup
1. Create a Firebase project and service account in Google Cloud Console
2. Download the service account key JSON and save as `functions/service-account-key.json` (Git-ignored)
3. Create a Google Drive folder for analysis results and note its folder ID
4. Obtain LINE Channel Access Token and Secret from LINE Developer Console
5. Obtain a Google Generative AI API key from Google AI Studio
6. Move all secrets to Firebase Secrets Manager or environment variables before deploying

## Main Function: lineWebhook

Located in `functions/index.js` (lines 28-104):

- **Trigger:** HTTPS webhook (line 28)
- **Request handling:** Processes LINE webhook events (line 30)
- **Supported message types:** Files and images (line 37); other message types are silently ignored
- **AI Model:** Gemini 2.5 Flash (line 49)
- **Workflow:**
  1. Retrieves content from LINE blob storage (lines 40-46)
  2. Sends to Gemini 2.5 Flash for analysis with categorization prompt (lines 49-57)
  3. Saves Markdown result to Google Drive in specified folder (lines 63-79)
  4. Replies to user on LINE with confirmation (lines 82-88)

### Error Handling

- **Uncaught errors:** File download and Gemini calls are not wrapped in try-catch. If either fails, the webhook responds with 200 OK but never replies to the user.
- **Caught errors:** Google Drive and LINE reply operations have try-catch; failures trigger an error reply to the user.
- **Improvement needed:** Wrap the entire event handler in try-catch to prevent silent failures.

### Concurrency Behavior

- Uses `Promise.all()` on webhook events (line 36), meaning all file/image messages in a single webhook request are processed concurrently.
- This can lead to parallel Gemini and Drive API calls. Be aware of rate limits if receiving many messages simultaneously.
- No retry logic for transient failures.

## Testing

Currently, there are no test files. When adding tests, prioritize:

1. **Webhook validation**: Verify LINE webhook signature verification (currently missing—`channelSecret` is unused)
2. **Message type handling**: Test file/image message processing vs. other message types (currently only file/image are handled)
3. **Error scenarios**: 
   - Gemini API failures (network error, rate limit, invalid request)
   - Google Drive failures (quota exceeded, permission denied, folder not found)
   - LINE blob download failures
   - Reply message failures
4. **Integration**: Mock external API responses to test the full flow without calling real APIs

The `firebase-functions-test` package is available as a dev dependency. Use the Firebase emulator (`npm run serve`) for local testing before deploying.

## Common Modifications

### Changing the Gemini Analysis Prompt
Edit the `prompt` variable (lines 50-52). The current prompt:
- Categorizes documents as reports/schedules/notifications
- Extracts deadline and event dates as YAML frontmatter
- Outputs in Markdown format for Obsidian

### Adding Support for New Message Types
Edit the condition on line 37 to include additional message types (e.g., `event.message.type === 'video'`). Note: You'll need to handle MIME type detection and Gemini's supported input formats for each type.

### Updating the Gemini Model
The model is specified on line 49 as `"gemini-2.5-flash"`. Update this string to use a different model (e.g., `"gemini-2.5-pro"` for higher quality). Check [Google's documentation](https://ai.google.dev/models) for available models and their capabilities.

### Changing Google Drive folder
Update `googleDriveFolderId` in the config object (line 13).

### Modifying USER messages
Edit the Japanese messages on lines 85 and 95 to change what users see in response to successful or failed analysis.

## Dependencies

**Production:**
- `firebase-functions@^7.0.0` - Cloud Functions SDK
- `firebase-admin@^13.6.0` - Firebase Admin SDK
- `@line/bot-sdk@^11.0.1` - LINE Messaging API client
- `@google/generative-ai@^0.24.1` - Google Gemini API client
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

- **⚠️ Webhook signature verification is missing**: The `channelSecret` is defined but never used. LINE recommends verifying the `X-Line-Signature` header to prevent spoofed webhook requests. This should be implemented before production use.
- **Service account permissions**: Ensure the service account (from `service-account-key.json`) has write access to the target Google Drive folder. Overly permissive scopes should be reviewed.
- **Rate limiting**: No exponential backoff or rate limiting for Gemini or Drive API calls. High message volume could trigger API quota limits.

## Implementation Notes

- **Message types**: Only `file` and `image` message types trigger analysis. Other types (text, sticker, video, etc.) are ignored without user notification.
- **File names in Google Drive**: Generated using `LINE_Report_${Date.now()}.md`. This ensures uniqueness but doesn't preserve original file names or provide user-friendly naming.
- **Gemini categorization**: The prompt instructs analysis to categorize content as: 報告書（reports）、日程・スケジュール（schedules）、連絡事項（notifications）
- **YAML metadata**: The Gemini prompt asks for `deadline: YYYY-MM-DD` and `event_date: YYYY-MM-DD` fields in the Markdown, which Obsidian uses for frontmatter metadata.
- **Japanese responses**: User-facing messages are hardcoded in Japanese (lines 85, 95).
- **Obsidian sync**: Google Drive folder is the integration point; Obsidian syncs this folder to the local vault via a third-party sync tool (e.g., rclone, sync.com).
