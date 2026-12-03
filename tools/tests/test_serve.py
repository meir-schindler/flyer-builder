"""Sample-input test for tools/serve.py: serves a temp folder and checks the file, its type and the no-store header.
Run: python3 -I tools/tests/test_serve.py"""
import os, sys, tempfile, threading, unittest, urllib.request

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
import serve  # noqa: E402


class ServeTest(unittest.TestCase):
    def test_serves_module_with_no_store(self):
        with tempfile.TemporaryDirectory() as d:
            with open(os.path.join(d, "a.mjs"), "w") as f:
                f.write("export const x = 1;")
            srv = serve.make_server(d, 0)
            threading.Thread(target=srv.serve_forever, daemon=True).start()
            try:
                r = urllib.request.urlopen(f"http://127.0.0.1:{srv.server_address[1]}/a.mjs")
                self.assertEqual(r.read(), b"export const x = 1;")
                self.assertEqual(r.headers["Content-Type"], "text/javascript")
                self.assertEqual(r.headers["Cache-Control"], "no-store")
            finally:
                srv.shutdown()
                srv.server_close()


if __name__ == "__main__":
    unittest.main()
