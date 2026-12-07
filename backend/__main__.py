import sys

import uvicorn
from pydantic import ValidationError

from .config.settings import Settings

if __name__ == "__main__":
    try:
        s = Settings()
    except ValidationError as e:  # Startfehler ohne Eingabewerte (keine Token in der Ausgabe)
        for err in e.errors(include_input=False, include_url=False, include_context=False):
            print(f"Konfigurationsfehler: {err['msg'].removeprefix('Value error, ')}", file=sys.stderr)
        sys.exit(2)
    uvicorn.run("backend.main:app", host=s.host, port=s.port)
