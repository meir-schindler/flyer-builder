"""Local web server for the Flyer Builder app (started by "Start Flyer Builder.command" and by .claude/launch.json).
Does: serves the app/ folder on http://127.0.0.1:8020 with no-store caching (edited scripts load fresh) and correct
      types for .mjs, .woff2 and .wasm. Read-only: exports are browser downloads, so there is no upload endpoint.
Reads: app/ (or the folder given). Writes: nothing.
Assumes: Python 3.9+. Run: python3 -I tools/serve.py [folder] [port]. Test: python3 -I tools/tests/test_serve.py"""
import functools, http.server, os, sys

TYPES = {".mjs": "text/javascript", ".js": "text/javascript", ".woff2": "font/woff2", ".woff": "font/woff",
         ".wasm": "application/wasm", ".json": "application/json", ".glb": "model/gltf-binary"}


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, **TYPES}

    def end_headers(self):  # never reuse an old copy of a script: a changed file counts at the next load
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, *args):  # keep the Terminal window quiet
        pass


def make_server(folder, port):
    return http.server.ThreadingHTTPServer(("127.0.0.1", port), functools.partial(Handler, directory=folder))


def main():
    here = os.path.dirname(os.path.abspath(__file__))
    folder = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else os.path.join(here, "..", "app"))
    port = int(sys.argv[2]) if len(sys.argv) > 2 else 8020
    make_server(folder, port).serve_forever()


if __name__ == "__main__":
    main()
