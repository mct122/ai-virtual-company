"""Thin helpers around the Anthropic Messages API used by every command."""
import json

import config
from context import build_agent_system
from roster import AGENTS, DEPT_EMOJI, dept_label


def response_text(resp) -> str:
    """Stripped text of the first content block ('' when there is none)."""
    block = resp.content[0] if resp.content else None
    return block.text.strip() if block is not None and hasattr(block, "text") else ""


def extract_json(text: str) -> dict | None:
    """The first JSON object in a model reply, or None when there is no '{'.

    Raises ValueError (json.JSONDecodeError) when the object is malformed, so
    callers can tell "no answer" from "broken answer".
    """
    start = text.find("{")
    if start == -1:
        return None
    result, _ = json.JSONDecoder().raw_decode(text, start)
    return result


def ask_json(client, prompt: str, max_tokens: int) -> dict | None:
    """One-shot prompt whose reply should be a JSON object (see extract_json)."""
    resp = client.messages.create(
        model=config.MODEL, max_tokens=max_tokens,
        messages=[{"role": "user", "content": prompt}]
    )
    return extract_json(response_text(resp))


def stream_text(client, system: str, prompt: str, max_tokens: int) -> str:
    """Stream a reply without printing it (raises on API errors)."""
    text = ""
    with client.messages.stream(
        model=config.MODEL, max_tokens=max_tokens,
        system=system,
        messages=[{"role": "user", "content": prompt}]
    ) as stream:
        for chunk in stream.text_stream:
            text += chunk
    return text


def call_agent(client, agent_key: str, user_prompt: str,
               extra_system: str = "", max_tokens: int = 512,
               images: list = None) -> str:
    """Ask one staff member, streaming the reply to stdout. Returns '' on API errors."""
    agent = AGENTS[agent_key]
    dept = agent["department"]
    emoji = DEPT_EMOJI.get(dept, "🏢")
    system = build_agent_system(agent_key, extra=extra_system)

    # Multimodal content: images first, then the text.
    if images:
        user_content = []
        for img in images:
            user_content.append({
                "type": "image",
                "source": {"type": "base64", "media_type": img["media_type"], "data": img["data"]},
            })
        user_content.append({"type": "text", "text": user_prompt})
    else:
        user_content = user_prompt

    print(f"\n{emoji} {agent_key} ({dept_label(dept)}):", flush=True)
    text = ""
    try:
        with client.messages.stream(
            model=config.MODEL, max_tokens=max_tokens,
            system=system,
            messages=[{"role": "user", "content": user_content}]
        ) as stream:
            for chunk in stream.text_stream:
                print(chunk, end="", flush=True)
                text += chunk
        print()
    except Exception as e:
        print(f"\n[Error: {e}]")
    return text
