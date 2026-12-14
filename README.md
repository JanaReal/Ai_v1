# Recall

A small React chat app with an Express API. Upload a PDF, DOCX, or TXT resume to get a short, resume-based recall quiz, or switch to **Ask about resume** to search it in plain language. Answers show the matching resume lines so you can check the source.

## Run locally

1. Install Node.js 20 or newer.
2. In this folder, run `npm install`.
3. Run `npm run dev`.
4. Open the Vite URL printed in the terminal, usually `http://localhost:5173`.

The development command starts Vite and the API together. To preview a production build locally, run `npm run build`, then `npm start` and open `http://localhost:3001`.

## Deploy on Render

The included `render.yaml` configures one Render web service. It builds the React app and serves it from the Express server, so the upload API and website share one URL.

1. Push this project to a GitHub repository.
2. In Render, choose **New → Blueprint** and connect that repository.
3. Review the `recall-app` service and choose **Apply**. Render uses the commands in `render.yaml`; when deployment succeeds, open the service's `onrender.com` URL.

## Human sounding AI coaching (optional)

Without an API key, the app stays in local mode: it matches resume terms and shows the relevant lines. To enable natural conversation and flexible answer evaluation, set an OpenAI API key on the **server** before starting the app:

```powershell
$env:OPENAI_API_KEY = "your-api-key"
npm run dev
```

For Render, add `OPENAI_API_KEY` in the service's **Environment** settings and redeploy. The app uses `gpt-6-luna` by default; set `OPENAI_MODEL` on the server if you want to choose another model. The key stays on the server and must never be added to frontend code or committed to GitHub. With AI enabled, relevant resume details and answers are sent to the OpenAI API for coaching. API usage may be billed separately.
