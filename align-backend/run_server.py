"""Entry point for running the EchoArchive Align Backend with uvicorn."""

from __future__ import annotations

import os
import sys
from pathlib import Path

import uvicorn

ROOT = Path(__file__).resolve().parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))


def main() -> None:
    default_host = "127.0.0.1" if os.name == "nt" else "0.0.0.0"
    host = os.environ.get("ALIGN_HOST", default_host)
    port = int(os.environ.get("ALIGN_PORT", "8765"))
    uvicorn.run("server.app:app", host=host, port=port, reload=False, log_level="info")


if __name__ == "__main__":
    main()
