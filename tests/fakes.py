"""Test doubles for the LLM layer. No network, no API key.

FakeAnthropic mimics the small part of anthropic.Anthropic the code uses:
  client.messages.create(...)  -> obj.content[0].text
  client.messages.stream(...)  -> context manager with .text_stream
  client.messages.batches.*    -> create / retrieve / results

Replies come from `responder(kind, kwargs) -> str | Exception`, so a test can
route on prompt text. Every call is recorded in `client.calls`.
"""
from __future__ import annotations

from types import SimpleNamespace


def prompt_of(kwargs: dict) -> str:
    """Text of the last user message in a create/stream call."""
    content = kwargs["messages"][-1]["content"]
    if isinstance(content, list):  # multimodal: [image..., {"type": "text"}]
        return next((c["text"] for c in content if c.get("type") == "text"), "")
    return content


class _Stream:
    def __init__(self, text: str):
        self._text = text

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    @property
    def text_stream(self):
        # stream in two chunks so the concatenation path is exercised
        half = len(self._text) // 2
        for chunk in (self._text[:half], self._text[half:]):
            if chunk:
                yield chunk


class FakeBatches:
    def __init__(self, results_by_id: dict | None = None, polls_before_end: int = 0):
        self.results_by_id = results_by_id or {}
        self.polls_before_end = polls_before_end
        self.created = []

    def create(self, requests):
        self.created.append(requests)
        self._ids = [r["custom_id"] for r in requests]
        return SimpleNamespace(id="batch_1")

    def retrieve(self, batch_id):
        if self.polls_before_end > 0:
            self.polls_before_end -= 1
            return SimpleNamespace(id=batch_id, processing_status="in_progress",
                                   request_counts=SimpleNamespace(processing=1))
        return SimpleNamespace(id=batch_id, processing_status="ended",
                               request_counts=SimpleNamespace(processing=0))

    def results(self, batch_id):
        for cid in self._ids:
            text = self.results_by_id.get(cid, f"<{cid} batch>")
            if text is None:
                yield SimpleNamespace(custom_id=cid, result=SimpleNamespace(type="errored"))
            else:
                msg = SimpleNamespace(content=[SimpleNamespace(type="text", text=text)])
                yield SimpleNamespace(custom_id=cid, result=SimpleNamespace(type="succeeded", message=msg))


class _Messages:
    def __init__(self, client):
        self._client = client
        self.batches = client.batches

    def _reply(self, kind, kwargs):
        if "messages" in kwargs:  # snapshot: callers mutate their history list afterwards
            kwargs = dict(kwargs, messages=list(kwargs["messages"]))
        self._client.calls.append((kind, kwargs))
        out = self._client.responder(kind, kwargs)
        if isinstance(out, BaseException):
            raise out
        return out

    def create(self, **kwargs):
        text = self._reply("create", kwargs)
        content = [] if text is None else [SimpleNamespace(type="text", text=text)]
        return SimpleNamespace(content=content)

    def stream(self, **kwargs):
        return _Stream(self._reply("stream", kwargs) or "")


class FakeAnthropic:
    def __init__(self, responder=None, batches: FakeBatches | None = None, **_ignored):
        self.responder = responder or (lambda kind, kw: "ok")
        self.calls: list[tuple[str, dict]] = []
        self.batches = batches or FakeBatches()
        self.messages = _Messages(self)

    def prompts(self, kind: str | None = None) -> list[str]:
        return [prompt_of(kw) for k, kw in self.calls if kind is None or k == kind]
