"""Model provider choice for the board meeting: Claude (default) or a free local model via Ollama.

Also used by the staff agent runner (company/agents/agent_runner.py) when STAFF_LOCAL_DEPTS opts
one department into the local model for text-only tasks.

Environment:
    LLM_PROVIDER     "claude" (default) or "ollama"
    OLLAMA_BASE_URL  OpenAI-compatible endpoint, default http://localhost:11434/v1
    OLLAMA_MODEL     model tag, default qwen2.5:7b-instruct
    OLLAMA_TIMEOUT   seconds per request, default 600 (a 7B model on a CPU is slow)
    OLLAMA_MAX_TOKENS  cap on output tokens per call, default 700

The Ollama path uses only the standard library (urllib): one POST to /chat/completions
with the persona as the system message and the instruction as the user message.
Nothing is sent anywhere except OLLAMA_BASE_URL, and no API key is needed.
"""
from __future__ import annotations

import json
import os
import socket
import time
import urllib.error
import urllib.request
from dataclasses import dataclass

PROVIDERS = ("claude", "ollama")
DEFAULT_BASE_URL = "http://localhost:11434/v1"
DEFAULT_MODEL = "qwen2.5:7b-instruct"
DEFAULT_TIMEOUT_S = 600.0
DEFAULT_MAX_TOKENS = 700


class LocalModelError(RuntimeError):
    """The local model server could not answer. The message says what to do next."""


@dataclass
class ChatResult:
    text: str
    model: str
    prompt_tokens: int | None
    completion_tokens: int | None
    duration_s: float


def provider() -> str:
    name = os.environ.get("LLM_PROVIDER", "claude").strip().lower() or "claude"
    if name not in PROVIDERS:
        raise ValueError(f"LLM_PROVIDER={name!r} is not supported; use one of {', '.join(PROVIDERS)}")
    return name


def max_tokens() -> int:
    return int(os.environ.get("OLLAMA_MAX_TOKENS") or DEFAULT_MAX_TOKENS)


def ollama_settings() -> tuple[str, str, float]:
    """(base_url, model, timeout_s) from the environment, with defaults."""
    base = (os.environ.get("OLLAMA_BASE_URL") or DEFAULT_BASE_URL).strip().rstrip("/")
    model = (os.environ.get("OLLAMA_MODEL") or DEFAULT_MODEL).strip()
    timeout = float(os.environ.get("OLLAMA_TIMEOUT") or DEFAULT_TIMEOUT_S)
    return base, model, timeout


def _hint(model: str) -> str:
    return f"Start Ollama and pull the model: ollama pull {model}"


def _request(url: str, model: str, timeout: float, body: dict | None = None) -> dict:
    data = json.dumps(body).encode("utf-8") if body is not None else None
    req = urllib.request.Request(url, data=data, method="POST" if data else "GET",
                                 headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read()
    except urllib.error.HTTPError as e:
        detail = e.read().decode("utf-8", "replace")[:200]
        if e.code == 404:
            raise LocalModelError(f"{url} returned 404 ({detail.strip() or 'not found'}). "
                                  f"The model may not be pulled. {_hint(model)}") from e
        raise LocalModelError(f"{url} returned HTTP {e.code}: {detail}") from e
    except (TimeoutError, socket.timeout) as e:
        raise LocalModelError(f"{url} did not answer within {timeout:g}s. A large model on a CPU can be "
                              f"slow: raise OLLAMA_TIMEOUT or use a smaller model.") from e
    except urllib.error.URLError as e:
        if isinstance(e.reason, (TimeoutError, socket.timeout)):
            raise LocalModelError(f"{url} did not answer within {timeout:g}s.") from e
        raise LocalModelError(f"Cannot reach the local model server at {url} ({e.reason}). {_hint(model)}") from e
    try:
        return json.loads(raw)
    except ValueError as e:
        raise LocalModelError(f"{url} did not return valid JSON: {raw[:120]!r}") from e


def ollama_chat(system: str, user: str, *, base_url: str | None = None, model: str | None = None,
                timeout: float | None = None, max_tokens_out: int | None = None,
                history: list[dict] | None = None) -> ChatResult:
    """One chat completion against an OpenAI-compatible server (Ollama). Blocking.

    `history` (optional) is a list of earlier {"role", "content"} turns sent between the system
    message and `user`, e.g. the model's previous reply when it is asked to fix it.
    """
    env_base, env_model, env_timeout = ollama_settings()
    base = (base_url or env_base).rstrip("/")
    model = model or env_model
    timeout = timeout if timeout is not None else env_timeout
    t0 = time.perf_counter()
    payload = _request(f"{base}/chat/completions", model, timeout, {
        "model": model,
        "messages": [{"role": "system", "content": system}, *(history or []),
                     {"role": "user", "content": user}],
        "stream": False,
        "max_tokens": max_tokens_out or max_tokens(),
    })
    try:
        text = payload["choices"][0]["message"]["content"]
    except (KeyError, IndexError, TypeError) as e:
        raise LocalModelError(f"Unexpected response shape from {base}/chat/completions: "
                              f"{json.dumps(payload)[:160]}") from e
    usage = payload.get("usage") or {}
    return ChatResult(text=text or "", model=payload.get("model") or model,
                      prompt_tokens=usage.get("prompt_tokens"), completion_tokens=usage.get("completion_tokens"),
                      duration_s=time.perf_counter() - t0)


def check_server(base_url: str | None = None, model: str | None = None, timeout: float = 5.0) -> None:
    """Fail early, with a clear message, if the server is down or the model is not pulled."""
    env_base, env_model, _ = ollama_settings()
    base = (base_url or env_base).rstrip("/")
    model = model or env_model
    listing = _request(f"{base}/models", model, timeout)
    ids = {m.get("id") for m in listing.get("data", []) if isinstance(m, dict)}
    if model not in ids:
        raise LocalModelError(f"Model {model!r} is not available on {base} (found: {', '.join(sorted(map(str, ids))) or 'none'}). "
                              f"{_hint(model)}")
