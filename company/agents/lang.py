"""Language switch for the company backend.

English is the default. Set the environment variable COMPANY_LANG=ja to run the
staff with their original Japanese personas (roster_ja.py). Everything else
(log output, task prompts) is English either way.
"""
import os

SUPPORTED_LANGS = ("en", "ja")
DEFAULT_LANG = "en"


def current_lang() -> str:
    """The active language: "ja" only when COMPANY_LANG says so, otherwise "en"."""
    value = os.environ.get("COMPANY_LANG", DEFAULT_LANG).strip().lower()
    return value if value in SUPPORTED_LANGS else DEFAULT_LANG


def is_ja() -> bool:
    return current_lang() == "ja"
