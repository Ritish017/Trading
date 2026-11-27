"""Filesystem operator controls shared by paper workers on a host."""

import os
from pathlib import Path


def paper_entries_paused(market: str, default_directory: Path | None = None) -> bool:
    path = os.getenv("APEX_PAPER_CONTROL_DIR")
    control = Path(path) if path else default_directory
    return control is not None and any((control / flag).exists() for flag in ("pause-all", f"pause-{market}"))
