#!/usr/bin/env python3
"""Keeps the backups of Gomme, the Chrome extension, on a home server.

No password: anyone on the home network can read or add a copy. Never open its
port to the internet. Python 3.9 or later, nothing to install.

    gomme_keeper.py [--port 8377] [--folder /var/lib/gomme] [--keep 30]
"""
import argparse
import json
import os
import re
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

VERSION = 2
LIMIT = 1_000_000  # bytes; a list of a thousand things is about a tenth of that
NAME = re.compile(r"^\d{13}$")
# Addresses that only exist at home. A website on the internet could otherwise
# point its own name at this server and read it from a browser at home.
HOME = re.compile(
    r"^(\d{1,3}(\.\d{1,3}){3}|\[[0-9a-f:]+\]|[a-z0-9-]+(\.(local|lan|home|internal|box|home\.arpa))?)(:\d+)?$", re.I
)


class Keeper:
    def __init__(self, folder, keep):
        self.folder = Path(folder)
        self.folder.mkdir(parents=True, exist_ok=True)
        self.keep = keep
        self.lock = threading.Lock()

    def names(self):
        return sorted((p.stem for p in self.folder.glob("*.json") if NAME.match(p.stem)), reverse=True)

    def read(self, name):
        return json.loads((self.folder / f"{name}.json").read_text())

    def list(self):
        found = []
        for name in self.names():
            try:
                # Copies from version 1 were locked with a password.
                found.append({"id": name, "at": int(name), "locked": "box" in self.read(name)})
            except (OSError, ValueError):
                continue
        return found

    def save(self, backup):
        """Whole file or nothing, even if the power goes out."""
        with self.lock:
            names = self.names()
            name = str(max(int(time.time() * 1000), int(names[0]) + 1 if names else 0))
            fd, temp = tempfile.mkstemp(dir=self.folder, prefix=".new-")
            try:
                with os.fdopen(fd, "w") as f:
                    json.dump(backup, f)
                    f.flush()
                    os.fsync(f.fileno())
                os.replace(temp, self.folder / f"{name}.json")
            except BaseException:
                Path(temp).unlink(missing_ok=True)
                raise
            for old in self.names()[self.keep:]:
                (self.folder / f"{old}.json").unlink(missing_ok=True)
            return name


class Handler(BaseHTTPRequestHandler):
    server_version = "gomme"
    sys_version = ""
    protocol_version = "HTTP/1.1"
    timeout = 20
    keeper = None

    def log_message(self, *args):
        pass  # no trace of who asked what

    def answer(self, code, **data):
        body = json.dumps({"app": "gomme", "v": VERSION, **data}).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        if code >= 400:
            self.send_header("Connection", "close")
            self.close_connection = True
        self.end_headers()
        self.wfile.write(body)

    def handle_one(self):
        # A web page cannot add this header without permission, so no site
        # opened at home can talk to this program behind your back.
        if self.headers.get("X-Gomme") != "1" or not HOME.match(self.headers.get("Host", "")):
            return self.answer(400, error="not gomme")
        try:
            size = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            return self.answer(400, error="size")
        if size < 0 or size > LIMIT:
            return self.answer(413, error="too big")
        body = self.rfile.read(size)
        ask = (self.command, self.path)

        if ask == ("GET", "/hello"):
            return self.answer(200)
        if ask == ("GET", "/backups"):
            return self.answer(200, backups=self.keeper.list())
        if ask == ("PUT", "/backup"):
            try:
                data = json.loads(body)
            except ValueError:
                data = None
            if not isinstance(data, dict) or data.get("v") != 1 or not isinstance(data.get("sites"), dict):
                return self.answer(400, error="backup")
            return self.answer(200, id=self.keeper.save({"v": 1, "sites": data["sites"]}))
        found = re.match(r"^/backup/(\d{13})$", self.path)
        if self.command == "GET" and found and found[1] in self.keeper.names():
            return self.answer(200, backup=self.keeper.read(found[1]))
        return self.answer(404, error="nothing here")

    do_GET = do_POST = do_PUT = handle_one


def main():
    options = argparse.ArgumentParser(description="Keeps Gomme's backups.")
    options.add_argument("--port", type=int, default=8377)
    options.add_argument("--host", default="0.0.0.0")
    options.add_argument("--folder", default=os.environ.get("STATE_DIRECTORY", "/var/lib/gomme"))
    options.add_argument("--keep", type=int, default=30)
    chosen = options.parse_args()
    os.umask(0o077)
    Handler.keeper = Keeper(chosen.folder, max(1, chosen.keep))
    server = ThreadingHTTPServer((chosen.host, chosen.port), Handler)
    server.daemon_threads = True
    print(f"Gomme's keeper {VERSION} listens on port {chosen.port}", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
