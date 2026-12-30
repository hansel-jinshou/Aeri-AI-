# Aeri AI

A personal, general-purpose AI chat assistant with a responsive web interface, permanent conversation storage, and an OpenAI-compatible model-provider adapter.

## Features

- Flask backend and responsive HTML/CSS/JavaScript frontend
- SQLite conversation and message storage
- Multiple conversations, rename, delete, and history list
- Stop-generation support in the browser
- Markdown rendering with code blocks and copy buttons
- Configurable OpenAI-compatible provider (NEAR AI, Groq, OpenRouter, or another compatible endpoint)
- Server-side API key; never expose provider credentials to the browser
- Optional password gate for a publicly deployed instance

## Important provider note

"Aeri" is the assistant's name, not a promise that any provider is unrestricted. Model behavior and provider policies vary. Choose a model whose terms and usage rules fit your needs. No hosted API should be assumed to be unlimited or completely unrestricted.

## Setup locally

Python 3.10+ is recommended.

```bash
python -m venv .venv
```

Activate it, then:

```bash
pip install -r requirements.txt
```

Copy `.env.example` to `.env` and set:

- `AI_API_KEY`
- `AI_BASE_URL`
- `AI_MODEL`

Then run:

```bash
python run.py
```

Open `http://127.0.0.1:5000`.

## Deploying to Render

1. Push this project to a private GitHub repository.
2. Create a Render **Web Service** using the repository.
3. Build command: `pip install -r requirements.txt`
4. Start command: `gunicorn run:app`
5. Add the environment variables listed in `.env.example`.
6. Set `APP_PASSWORD` to a strong password before making the service public.
7. Set `DATABASE_PATH` to a path on a Render persistent disk, for example `/var/data/aeri.sqlite3`.
8. Attach a persistent disk mounted at `/var/data`.

Without a persistent disk (or a managed database), files written by a hosted service may be lost when the instance is replaced or redeployed. SQLite data is permanent only while its database file remains on persistent storage.

## Environment variables

| Variable | Purpose |
|---|---|
| `AI_API_KEY` | Provider API key |
| `AI_BASE_URL` | OpenAI-compatible API base URL |
| `AI_MODEL` | Model identifier supported by your provider |
| `APP_PASSWORD` | Optional shared password gate; strongly recommended for public hosting |
| `DATABASE_PATH` | SQLite file location |
| `PORT` | Server port (Render sets this automatically) |
| `MAX_HISTORY_MESSAGES` | Number of recent messages sent to the model |

Example provider configuration (replace with values from the provider's current dashboard/docs):

```env
AI_API_KEY=your_secret_key
AI_BASE_URL=https://your-provider.example/v1
AI_MODEL=your-model-id
APP_PASSWORD=choose-a-long-private-password
DATABASE_PATH=./data/aeri.sqlite3
```

Do not commit `.env` or paste API keys into chat, GitHub, or screenshots.

## API

- `GET /api/health`
- `POST /api/login`
- `GET /api/conversations`
- `POST /api/conversations`
- `PATCH /api/conversations/<id>`
- `DELETE /api/conversations/<id>`
- `GET /api/conversations/<id>/messages`
- `POST /api/chat`

The browser stores only the session login cookie and conversation IDs. Provider credentials stay on the server.


## 18+ Mode

Aeri includes an optional 18+ mode, disabled by default. The user must actively
confirm they are at least 18 before the setting can be enabled. The setting is
stored in the signed Flask session cookie and applies to new AI replies while
enabled. Turning it off returns Aeri to the normal personality instructions.

18+ mode allows a more mature conversational tone, adult subject matter, and
consensual fictional roleplay between adults. It does not disable the AI
provider's policies or safety systems. Set a stable `FLASK_SECRET_KEY` in Render
so the session setting remains valid across restarts. This is an age-attestation
gate, not identity or age verification.
