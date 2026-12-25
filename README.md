# BIPLORA AI

**A browser-based AI assistant for secure coding, responsible public-source research, and defensive cybersecurity learning.**

## Overview

BIPLORA AI provides a browser chat interface backed by an OpenRouter-compatible chat-completions API. The frontend is served as static files; a small Express server supports local development, while a Vercel serverless function handles the same-origin API route in deployment. Provider credentials are read by the server and are not sent to the browser.

The project is intended to support secure scripting, lawful public-source research, and learning in systems the user owns or is authorized to assess. It is not a substitute for professional security review or independent verification.

## Objectives

- Make a focused assistant available for defensive cybersecurity learning.
- Keep provider credentials in server-side environment configuration.
- Stream provider responses through a same-origin API.
- Keep conversation history in the user's browser rather than a project database.

## Implemented features

- Streaming replies, stop and retry controls, and user-facing provider error messages.
- Workspaces for scripting, responsible OSINT, and authorized-lab learning.
- Browser-local conversations with session selection, rename, delete, and export controls.
- Image attachments and optional browser voice input.
- Markdown rendering with DOMPurify sanitization and code-block highlighting/copy controls.
- A local Express API and a Vercel serverless adapter for `POST /api/ai`.
- Request validation, bounded request sizes, provider timeouts, and a limited retry for temporary provider failures.

Conversation history is stored in the browser's `localStorage`; it is not synchronized across browsers or devices and is not stored by a BIPLORA database.

## Technology and architecture

- **Frontend:** HTML, CSS, and browser JavaScript; no frontend framework or build step.
- **Local backend:** Node.js and Express.
- **AI provider:** OpenRouter by default, using an OpenAI-compatible chat-completions endpoint.
- **Production routing:** Vercel static hosting and a serverless function.
- **Persistence:** Browser `localStorage` only; no application database.

```text
Browser (static UI)
  └── same-origin POST /api/ai (SSE stream)
        ├── Local: Express -> backend/ai-http.cjs
        └── Vercel: api/ai.js -> backend/ai-http.cjs
              └── OpenRouter-compatible provider
```

The server reads `AI_API_KEY` from its environment and adds it to the provider request. The key is not embedded in frontend code or returned in API responses.

## Project structure

```text
.
├── .gitignore
├── LICENSE
├── README.md
├── SECURITY.md
├── package.json
├── api/
│   └── ai.js                    # Vercel function adapter
├── assets/                      # Project logo assets
├── backend/
│   ├── .gitignore
│   ├── .env.example             # Safe local environment template
│   ├── ai-http.cjs              # Request validation and HTTP/SSE handling
│   ├── ai-service.cjs           # Provider configuration and chat requests
│   ├── package-lock.json
│   ├── package.json
│   ├── server.js                # Local Express server
│   └── test/
│       └── ai-service.test.cjs  # Backend tests
├── index.html                   # Frontend entry point
├── script.js                    # Frontend behavior
├── style.css                    # Frontend styles
└── vercel.json                  # API rewrite and response headers
```

## Requirements

- Node.js 18.11 or newer.
- An OpenRouter API key, or credentials for another supported OpenAI-compatible provider, to receive AI-generated replies. The UI can load without a key; the API returns a configuration error until one is set.

## Install and run locally

From the project root:

```sh
npm install --prefix backend
```

To configure a local provider key, copy the example file and edit `backend/.env`:

```powershell
Copy-Item backend/.env.example backend/.env
```

Set `AI_API_KEY` in `backend/.env` and keep that file private. Then start the app:

```sh
npm run dev
```

Open [http://localhost:5000](http://localhost:5000). Use this server rather than a static-file extension such as VS Code Live Server; a static server does not provide `/api/ai`. Set `PORT` if port 5000 is unavailable. For a non-watch local start, run `npm start`.

Run the backend tests from the project root:

```sh
npm test
```

There is currently no frontend test, lint, or separate build script configured.

## Environment variables

Set these in `backend/.env` for local development or in the backend deployment environment:

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `AI_PROVIDER` | No | `openrouter` | Provider selection. Currently supports `openrouter`. |
| `AI_API_KEY` | Yes for provider-backed replies | None | Secret key used only by the backend. |
| `AI_API_BASE_URL` | No | `https://openrouter.ai/api/v1` | HTTPS base URL for an OpenAI-compatible chat-completions API. |
| `AI_MODEL` | No | `openai/gpt-4o-mini` | Model identifier available to the configured provider account. |
| `PORT` | No | `5000` | Local Express listening port. |

`backend/.env.example` contains placeholders only. Do not commit `.env` files or put provider keys in browser code.

## Deploy to Vercel

1. Import this repository into Vercel or deploy the project root with the Vercel CLI.
2. Set `AI_PROVIDER`, `AI_API_KEY`, and `AI_MODEL` in the Vercel project's environment variables. Set `AI_API_BASE_URL` only when using a different compatible HTTPS endpoint.
3. Apply the variables to the desired deployment environments and redeploy so the function receives them.
4. Open the deployed site and send a short prompt. The route is defined by `api/ai.js` and rewritten by `vercel.json`.

The project does not define a separate frontend build command. Verify the deployment logs and test the API route after deployment; do not treat a successful static page load as proof that provider requests work.

## Usage

Open the app through the local server or deployed site, choose a workspace if desired, and send a prompt. Conversations are kept in the current browser. You can create/select sessions, rename or delete them, export a session, attach an image, or use voice input where supported by the browser. Provider-backed responses require a valid server-side API key and a model available to that provider account.

## Screenshots

No screenshots are currently included in this repository.

## Security and privacy

- Never commit `backend/.env`, paste credentials into issues, or expose provider keys in frontend code.
- The API validates message roles, content types and sizes; local Express and Vercel set common browser security headers.
- Assistant Markdown is sanitized before it is inserted into the page.
- User messages and attached images sent to the chat API are forwarded to the configured provider. Review that provider's data practices and do not send sensitive information unless authorized.
- Session history is stored in browser `localStorage`. Anyone with access to that browser profile may be able to access it.
- The API currently has no user authentication or distributed rate limiter. Anyone who can reach the public route may consume the configured provider quota. Add suitable access controls and serverless-compatible rate limiting before exposing a live key publicly.
- User prompts can attempt to manipulate model behavior. The system instruction sets intended boundaries, but it does not guarantee that the model will always follow them; verify results independently and do not use the assistant to target systems without authorization.
- Frontend libraries and fonts are loaded from external CDNs. Availability and integrity therefore depend partly on those providers.

See [SECURITY.md](SECURITY.md) for reporting guidance and known limitations.

## Known limitations

- There are no user accounts, server-side conversation storage, or cross-device history synchronization.
- The public API has no built-in authentication or distributed rate limit.
- AI output depends on provider availability, account quota, model access, and configured credentials.
- Voice input support depends on the browser and its speech-recognition implementation.
- No automated frontend tests or linting configuration is currently included.

## Possible future work

Items below are not implemented or promised:

- Add an authentication and abuse-prevention strategy suitable for serverless hosting.
- Add automated frontend and deployment smoke tests.
- Evaluate pinned/self-hosted frontend libraries and stronger browser security policies.
- Add an explicit user-controlled option for encrypted or remote conversation backup.

## Contributions

Contributions should preserve the existing architecture and avoid committing secrets or generated files. Before opening a pull request, run `npm test`, review `git diff --check`, and describe any manual verification performed. There is no separate lint or frontend build command at present. For security issues, follow the private reporting guidance in [SECURITY.md](SECURITY.md) rather than filing a public issue with exploit details.

## License

This project is distributed under the Apache License 2.0. See [LICENSE](LICENSE). The project maintainer has confirmed permission to publish the included assets under this license.

## Author

Maintainer: [SumanMistry306](https://github.com/SumanMistry306).
