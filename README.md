# Aeri AI

A personal AI chat assistant with a responsive web interface, PostgreSQL-backed conversation history, and an OpenAI-compatible model-provider adapter.

## Features

- Flask backend and responsive HTML/CSS/JavaScript frontend
- PostgreSQL conversation and message storage (Neon compatible)
- Multiple conversations, rename, delete, and history list
- Stop-generation support in the browser
- Markdown rendering with code blocks and copy buttons
- Configurable OpenAI-compatible provider
- Server-side API key; provider credentials are never sent to the browser
- Optional password gate for a publicly deployed instance

## Important provider note

"Aeri" is the assistant's name, not a promise that any provider is unrestricted. Model behavior and provider policies vary. Choose a model whose terms and usage rules fit your needs.

## Local setup

Python 3.10+ is recommended.

```bash
python -m venv .venv
```

Activate it, then install dependencies:

```bash
pip install -r requirements.txt
```

Copy `.env.example` to `.env` and set the environment variables described below. You need a PostgreSQL database; Neon offers a hosted PostgreSQL option.

Run:

```bash
python run.py
```

Open `http://127.0.0.1:5000`.

## Deploying to Render with Neon

1. Create a Neon project and database.
2. In Neon, copy the PostgreSQL connection string. Use the pooled connection string if Neon recommends it for your deployment.
3. Create a Render **Web Service** connected to this GitHub repository.
4. Build command: `pip install -r requirements.txt`
5. Start command: `gunicorn run:app`
6. In Render Environment, add the variables below. Set `DATABASE_URL` to the Neon connection string. Do not add quotation marks around the value.
7. Set a long random `FLASK_SECRET_KEY` and a strong `APP_PASSWORD`.
8. Deploy. On startup, Aeri creates its required tables automatically if they do not already exist.

No Render persistent disk is required. Conversation history is stored in Neon PostgreSQL.

## Environment variables

| Variable | Purpose |
|---|---|
| `AI_API_KEY` | Provider API key |
| `AI_BASE_URL` | OpenAI-compatible API base URL |
| `AI_MODEL` | Model identifier supported by your provider |
| `DATABASE_URL` | Neon/PostgreSQL connection string |
| `FLASK_SECRET_KEY` | Stable random secret used to sign session cookies |
| `APP_PASSWORD` | Optional shared password gate; strongly recommended for public hosting |
| `COOKIE_SECURE` | Set to `true` when serving over HTTPS (Render uses HTTPS) |
| `PORT` | Server port (Render sets this automatically) |
| `MAX_HISTORY_MESSAGES` | Number of recent messages sent to the model |

Example provider settings (replace with values from your provider dashboard):

```env
AI_API_KEY=your_secret_key
AI_BASE_URL=https://your-provider.example/v1
AI_MODEL=your-model-id
APP_PASSWORD=choose-a-long-private-password
FLASK_SECRET_KEY=use-a-long-random-secret
DATABASE_URL=postgresql://user:password@host/database?sslmode=require
COOKIE_SECURE=true
```

Never commit `.env` or paste API keys/database credentials into chat, GitHub, or screenshots. Keep the real Neon connection string only in Render's environment settings (and your private local `.env`).

## API

- `GET /api/health`
- `POST /api/login`
- `GET /api/conversations`
- `POST /api/conversations`
- `PATCH /api/conversations/<id>`
- `DELETE /api/conversations/<id>`
- `GET /api/conversations/<id>/messages`
- `POST /api/chat`

## 18+ Mode

Aeri includes an optional 18+ mode, disabled by default. The user must actively confirm they are at least 18 before the setting can be enabled. The setting is stored in the signed Flask session cookie and applies to new AI replies while enabled. It does not disable the AI provider's policies or safety systems. This is an age-attestation gate, not identity or age verification.
