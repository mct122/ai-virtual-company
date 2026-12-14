"""Board meeting CLI: python -X utf8 main.py (needs ANTHROPIC_API_KEY, or LLM_PROVIDER=ollama for a free local model; see agents/board_meeting.py)."""
from agents.board_meeting import run_company

if __name__ == "__main__":
    run_company()
