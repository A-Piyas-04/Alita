"""Prints the API contract. `pnpm gen:api` turns it into the TypeScript client."""

from __future__ import annotations

import json
import sys

from .main import app

if __name__ == "__main__":
    json.dump(app.openapi(), sys.stdout, indent=2, sort_keys=True)
