import os
import secrets
import uuid
import logging
from pathlib import Path

from dotenv import load_dotenv

load_dotenv()

from flask import Flask, jsonify, request, send_from_directory, session
from openai import APIConnectionError, APIStatusError, RateLimitError

from .database import connection, init_db
from .ai_brain import generate_response

PROJECT_ROOT = Path(__file__).resolve().parent.parent
FRONTEND_DIR = PROJECT_ROOT / "frontend"

app = Flask(__name__, static_folder=str(FRONTEND_DIR), static_url_path="")
app.secret_key = os.getenv("FLASK_SECRET_KEY") or secrets.token_hex(32)
app.config.update(
    SESSION_COOKIE_HTTPONLY=True,
    SESSION_COOKIE_SAMESITE="Lax",
    SESSION_COOKIE_SECURE=os.getenv("COOKIE_SECURE", "false").lower() == "true",
    MAX_CONTENT_LENGTH=1 * 1024 * 1024,
)
app.logger.setLevel(logging.INFO)

init_db()


def login_required():
    configured_password = os.getenv("APP_PASSWORD", "")
    if not configured_password:
        return True
    return session.get("aeri_authenticated") is True


def unauthorized():
    return jsonify({"error": "Please unlock Aeri first."}), 401


@app.get("/")
def index():
    return send_from_directory(FRONTEND_DIR, "index.html")


@app.get("/api/health")
def health():
    return jsonify({"status": "online", "name": "Aeri"})


@app.post("/api/login")
def login():
    configured_password = os.getenv("APP_PASSWORD", "")
    if not configured_password:
        session["aeri_authenticated"] = True
        return jsonify({"ok": True})

    data = request.get_json(silent=True) or {}
    supplied = data.get("password", "")
    if not isinstance(supplied, str) or not secrets.compare_digest(supplied, configured_password):
        return jsonify({"error": "Incorrect password."}), 401

    session["aeri_authenticated"] = True
    return jsonify({"ok": True})


@app.post("/api/logout")
def logout():
    session.clear()
    return jsonify({"ok": True})



@app.get("/api/adult-mode")
def get_adult_mode():
    if not login_required():
        return unauthorized()
    return jsonify({"enabled": session.get("aeri_adult_mode") is True})


@app.post("/api/adult-mode")
def set_adult_mode():
    if not login_required():
        return unauthorized()
    data = request.get_json(silent=True) or {}
    enabled = data.get("enabled")
    if enabled is True and data.get("confirmed") is not True:
        return jsonify({"error": "Confirm that you are 18 or older to enable this mode."}), 400
    session["aeri_adult_mode"] = enabled is True
    return jsonify({"enabled": session["aeri_adult_mode"]})

@app.get("/api/conversations")
def list_conversations():
    if not login_required():
        return unauthorized()
    with connection() as conn:
        rows = conn.execute("""
            SELECT c.id, c.title, c.created_at, c.updated_at,
                   (SELECT content FROM messages m
                    WHERE m.conversation_id = c.id
                    ORDER BY m.id DESC LIMIT 1) AS last_message
            FROM conversations c
            ORDER BY c.updated_at DESC
        """).fetchall()
    return jsonify({"conversations": [dict(row) for row in rows]})


@app.post("/api/conversations")
def create_conversation():
    if not login_required():
        return unauthorized()
    conversation_id = str(uuid.uuid4())
    data = request.get_json(silent=True) or {}
    title = data.get("title", "New chat")
    if not isinstance(title, str):
        title = "New chat"
    title = title.strip()[:100] or "New chat"

    with connection() as conn:
        conn.execute(
            "INSERT INTO conversations (id, title) VALUES (%s, %s)",
            (conversation_id, title),
        )
    return jsonify({"id": conversation_id, "title": title}), 201


@app.patch("/api/conversations/<conversation_id>")
def rename_conversation(conversation_id):
    if not login_required():
        return unauthorized()
    data = request.get_json(silent=True) or {}
    title = data.get("title")
    if not isinstance(title, str) or not title.strip():
        return jsonify({"error": "A non-empty title is required."}), 400
    with connection() as conn:
        result = conn.execute(
            "UPDATE conversations SET title = %s, updated_at = CURRENT_TIMESTAMP WHERE id = %s",
            (title.strip()[:100], conversation_id),
        )
    if result.rowcount == 0:
        return jsonify({"error": "Conversation not found."}), 404
    return jsonify({"ok": True})


@app.delete("/api/conversations/<conversation_id>")
def delete_conversation(conversation_id):
    if not login_required():
        return unauthorized()
    with connection() as conn:
        result = conn.execute("DELETE FROM conversations WHERE id = %s", (conversation_id,))
    if result.rowcount == 0:
        return jsonify({"error": "Conversation not found."}), 404
    return jsonify({"ok": True})


@app.get("/api/conversations/<conversation_id>/messages")
def get_messages(conversation_id):
    if not login_required():
        return unauthorized()
    with connection() as conn:
        exists = conn.execute(
            "SELECT id FROM conversations WHERE id = %s", (conversation_id,)
        ).fetchone()
        if not exists:
            return jsonify({"error": "Conversation not found."}), 404
        rows = conn.execute(
            "SELECT role, content, created_at FROM messages WHERE conversation_id = %s ORDER BY id",
            (conversation_id,),
        ).fetchall()
    return jsonify({"messages": [dict(row) for row in rows]})


@app.post("/api/chat")
def chat():
    if not login_required():
        return unauthorized()

    data = request.get_json(silent=True) or {}
    conversation_id = data.get("conversation_id")
    message = data.get("message")

    if not isinstance(conversation_id, str) or not conversation_id:
        return jsonify({"error": "A conversation ID is required."}), 400
    if not isinstance(message, str) or not message.strip():
        return jsonify({"error": "Please enter a message."}), 400

    with connection() as conn:
        exists = conn.execute(
            "SELECT id FROM conversations WHERE id = %s", (conversation_id,)
        ).fetchone()
        if not exists:
            return jsonify({"error": "Conversation not found."}), 404

        previous = conn.execute(
            "SELECT role, content FROM messages WHERE conversation_id = %s ORDER BY id DESC LIMIT %s",
            (conversation_id, max(2, min(100, int(os.getenv("MAX_HISTORY_MESSAGES", "40"))))),
        ).fetchall()
        history = [dict(row) for row in reversed(previous)]

        conn.execute(
            "INSERT INTO messages (conversation_id, role, content) VALUES (%s, 'user', %s)",
            (conversation_id, message.strip()),
        )
        conn.execute(
            "UPDATE conversations SET updated_at = CURRENT_TIMESTAMP WHERE id = %s",
            (conversation_id,),
        )
        count = conn.execute(
            "SELECT COUNT(*) AS count FROM messages WHERE conversation_id = %s",
            (conversation_id,),
        ).fetchone()["count"]
        if count == 1:
            title = message.strip().replace("\n", " ")[:48]
            conn.execute(
                "UPDATE conversations SET title = %s, updated_at = CURRENT_TIMESTAMP WHERE id = %s",
                (title or "New chat", conversation_id),
            )

    # Do not include the just-inserted user message twice.
    try:
        answer = generate_response(message.strip(), history=history, adult_mode=session.get("aeri_adult_mode") is True)
    except RateLimitError:
        return jsonify({"error": "The provider rate limit or quota was reached. Check your provider plan."}), 429
    except APIConnectionError:
        app.logger.exception("AI provider connection failed")
        return jsonify({"error": "Could not connect to the AI provider. Check the provider URL and network."}), 502
    except APIStatusError as exc:
        app.logger.exception("AI provider returned an error")
        return jsonify({"error": f"Provider error (HTTP {exc.status_code}). Check the model ID and provider settings."}), 502
    except (RuntimeError, ValueError) as exc:
        return jsonify({"error": str(exc)}), 503
    except Exception:
        app.logger.exception("Unexpected chat error")
        return jsonify({"error": "Aeri hit an unexpected server error. Check the Render logs."}), 500

    with connection() as conn:
        conn.execute(
            "INSERT INTO messages (conversation_id, role, content) VALUES (%s, 'assistant', %s)",
            (conversation_id, answer),
        )
        conn.execute(
            "UPDATE conversations SET updated_at = CURRENT_TIMESTAMP WHERE id = %s",
            (conversation_id,),
        )

    return jsonify({"response": answer})


@app.errorhandler(413)
def too_large(_error):
    return jsonify({"error": "Request is too large."}), 413


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.getenv("PORT", "5000")), debug=False)
