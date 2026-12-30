import os
from openai import OpenAI
from .personality import SYSTEM_PERSONALITY


def _client():
    api_key = os.getenv("AI_API_KEY", "").strip()
    base_url = os.getenv("AI_BASE_URL", "").strip()

    if not api_key:
        raise RuntimeError("AI_API_KEY is missing. Add your provider API key to the server environment.")
    if not base_url:
        raise RuntimeError("AI_BASE_URL is missing. Add your provider's OpenAI-compatible API URL.")

    return OpenAI(api_key=api_key, base_url=base_url)


def generate_response(message, history=None, adult_mode=False):
    if not isinstance(message, str) or not message.strip():
        raise ValueError("The message cannot be empty.")

    model = os.getenv("AI_MODEL", "").strip()
    if not model:
        raise RuntimeError("AI_MODEL is missing. Add a model ID supported by your provider.")

    adult_instructions = """
Adult mode is enabled after the user has confirmed they are 18 or older.
You may engage with mature language, adult topics, and consensual fictional roleplay
between adults. Keep all participants clearly adult and consenting. Do not sexualize
minors or ambiguous-age characters, and do not assist coercion, exploitation, or abuse.
This setting does not override the model provider's policies or applicable safety limits.
""" if adult_mode else ""
    messages = [{"role": "system", "content": SYSTEM_PERSONALITY + adult_instructions}]

    for item in history or []:
        if (
            isinstance(item, dict)
            and item.get("role") in ("user", "assistant")
            and isinstance(item.get("content"), str)
        ):
            messages.append({
                "role": item["role"],
                "content": item["content"]
            })

    messages.append({"role": "user", "content": message.strip()})

    client = _client()
    response = client.chat.completions.create(
        model=model,
        messages=messages,
        temperature=0.7,
        max_tokens=3000,
    )

    answer = response.choices[0].message.content
    if not answer or not answer.strip():
        raise RuntimeError("The model returned an empty response.")
    return answer.strip()
