# PDF AI Organizer

PDF AI Organizer is a small local-first web app that helps you categorize, rename, and move PDF documents using a locally hosted LLM (LM Studio).

High-level flow
- The client (`src/App.tsx`) runs in your browser, reads PDF files using the File System Access API, extracts text (with `pdfjs-dist`) and falls back to OCR (`tesseract.js`) for scans.
- The client sends the extracted text to a local server endpoint `/api/analyze-pdf`.
- The server (`server.ts`) forwards the request to LM Studio (OpenAI-compatible endpoint) at `http://127.0.0.1:1234/v1/chat/completions` and returns structured JSON that contains: `documentType`, `issuer`, `documentDate`, `suggestedFilename`, and `suggestedFolderName`.

Requirements
- Node.js (recent LTS)
- LM Studio running locally with an OpenAI-style `/v1/chat/completions` endpoint (example: `http://127.0.0.1:1234`)

Quick start
1. Install dependencies:

```bash
npm install
```

2. Copy environment example and configure locally (do NOT commit your real `.env`):

```bash
cp .env.example .env.local
# edit .env.local as needed
```

3. Start LM Studio locally and ensure the base URL is reachable.

4. Start the development server:

```bash
npm run dev
```

5. Open your browser at `http://localhost:3000`, pick a source directory and a destination directory, then click "Start Organizing".

Production
- Build with `npm run build` and serve the `dist/` output using your node server or static host.

Security notes (important before publishing to GitHub)
- Never commit `.env` or files containing API keys or credentials. This repo includes `.gitignore` and an `.env.example` placeholder file.
- If you accidentally pushed secrets to a remote, you must remove them from the git history (tools: BFG or `git filter-repo`) and rotate the exposed keys.

Troubleshooting
- If you see TypeScript JSX errors locally, install the React types: `npm i -D @types/react @types/react-dom`.
- If LM Studio returns non-JSON text, check the model prompt/config and consult `server.ts` which strips markdown fences before parsing JSON.

Important files
- `src/App.tsx` — client UI and filesystem interactions.
- `src/types.ts` — TypeScript types used across the app.
- `server.ts` — local server proxy that forwards text to LM Studio.
- `.env.example` — environment variable placeholders.

If you'd like, I can add a GitHub Actions workflow that builds the app and optionally deploys a static bundle, or help you configure LM Studio locally.

