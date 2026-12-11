#!/usr/bin/env python3
import http.server
import os
import socketserver

os.chdir(os.path.join(os.path.dirname(__file__), ".."))
port = int(os.environ.get("PORT", "8741"))
socketserver.TCPServer.allow_reuse_address = True
print(f"http://127.0.0.1:{port}/dev/harness.html", flush=True)
socketserver.TCPServer(("", port), http.server.SimpleHTTPRequestHandler).serve_forever()
