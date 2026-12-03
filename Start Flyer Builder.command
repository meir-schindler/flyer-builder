#!/bin/bash
# Does: starts a small local web server for Flyer Builder and opens it in Chrome. It tells the browser not to keep copies (no-store), so edited scripts always load fresh.
# Reads: the app/ folder. Writes: nothing (exports are normal browser downloads).
# Assumes: python3 and Google Chrome are installed; port 8020 is free (if it's already running, Chrome just opens).
# Stop it by closing this Terminal window.
cd "$(dirname "$0")" || exit 1
(sleep 1; open -a "Google Chrome" "http://localhost:8020") &
exec python3 -I tools/serve.py "$(pwd)/app" 8020
