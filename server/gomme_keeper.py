#!/usr/bin/env python3
"""Keeps the backups of Gomme, the Chrome extension, on a home server.

It stores scrambled text and never sees the password or the list inside.
Python 3.9 or later, nothing to install.

    gomme_keeper.py [--port 8377] [--folder /var/lib/gomme] [--keep 30]

The first browser that sets up a backup leaves a signing key here. After that,
every request must be signed with it. To start over, stop the program, delete
the folder's owner.json, and start it again.
"""
import argparse
import base64
import hashlib
import hmac
import json
import os
import re
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

LIMIT = 1_000_000  # bytes; a list of a thousand things is about a tenth of that
DRIFT = 10 * 60 * 1000  # a signature is refused when the clocks differ by more
NAME = re.compile(r"^\d{13}$")
B64 = re.compile(r"^[A-Za-z0-9+/]+={0,2}$")


class Keeper:
    def __init__(self, folder, keep):
        self.folder = Path(folder)
        self.folder.mkdir(parents=True, exist_ok=True)
        self.keep = keep
        self.lock = threading.Lock()
        self.last_time = 0

    def write(self, name, data):
        """Whole file or nothing, even if the power goes out."""
        fd, temp = tempfile.mkstemp(dir=self.folder, prefix=".new-")
        try:
            with os.fdopen(fd, "w") as f:
                json.dump(data, f)
                f.flush()
                os.fsync(f.fileno())
            os.replace(temp, self.folder / name)
        except BaseException:
            Path(temp).unlink(missing_ok=True)
            raise

    def owner(self):
        try:
            return json.loads((self.folder / "owner.json").read_text())
        except FileNotFoundError:
            return None

    def backups(self):
        names = [p.stem for p in self.folder.glob("*.json") if NAME.match(p.stem)]
        return sorted(names, reverse=True)

    def save(self, backup):
        with self.lock:
            newest = self.backups()
            name = str(max(int(time.time() * 1000), int(newest[0]) + 1 if newest else 0))
            self.write(f"{name}.json", backup)
            for old in self.backups()[self.keep:]:
                (self.folder / f"{old}.json").unlink(missing_ok=True)
            return name


def is_text(value, most):
    return isinstance(value, str) and 0 < len(value) <= most and B64.match(value)


class Handler(BaseHTTPRequestHandler):
    server_version = "gomme"
    sys_version = ""
    protocol_version = "HTTP/1.1"
    timeout = 20
    keeper = None

    def log_message(self, *args):
        pass  # no trace of who asked what

    def answer(self, code, **data):
        body = json.dumps({"app": "gomme", **data}).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        if code >= 400:
            self.send_header("Connection", "close")
            self.close_connection = True
        self.end_headers()
        self.wfile.write(body)

    def signed(self, body):
        owner = self.keeper.owner()
        if not owner:
            return False
        sent = self.headers.get("X-Gomme-Time", "")
        if not re.match(r"^\d{13}$", sent) or abs(int(sent) - time.time() * 1000) > DRIFT:
            return False
        text = "\n".join([self.command, self.path, sent, hashlib.sha256(body).hexdigest()])
        good = hmac.new(bytes.fromhex(owner["key"]), text.encode(), hashlib.sha256).hexdigest()
        if not hmac.compare_digest(good, self.headers.get("X-Gomme-Sign", "")):
            return False
        if self.command == "PUT":  # an old message cannot be sent again
            with self.keeper.lock:
                if int(sent) <= self.keeper.last_time:
                    return False
                self.keeper.last_time = int(sent)
        return True

    def handle_one(self):
        # A web page cannot add this header without permission, so no site
        # opened at home can talk to this program behind your back.
        if self.headers.get("X-Gomme") != "1":
            return self.answer(400, error="not gomme")
        try:
            size = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            return self.answer(400, error="size")
        if size < 0 or size > LIMIT:
            return self.answer(413, error="too big")
        body = self.rfile.read(size)
        keeper = self.keeper
        ask = (self.command, self.path)

        if ask == ("GET", "/hello"):
            owner = keeper.owner()
            return self.answer(200, salt=owner["salt"] if owner else None)

        if ask == ("POST", "/claim"):
            data = self.parse(body)
            if not data or not is_text(data.get("salt"), 64) or not is_text(data.get("key"), 64):
                return self.answer(400, error="claim")
            try:
                key = base64.b64decode(data["key"], validate=True)
            except ValueError:
                key = b""
            if len(key) != 32:
                return self.answer(400, error="claim")
            with keeper.lock:
                if keeper.owner():
                    return self.answer(409, error="claimed")
                keeper.write("owner.json", {"salt": data["salt"], "key": key.hex()})
            return self.answer(200)

        if not self.signed(body):
            return self.answer(403, error="signature")

        if ask == ("PUT", "/backup"):
            data = self.parse(body)
            if not data or not is_text(data.get("iv"), 32) or not is_text(data.get("box"), LIMIT):
                return self.answer(400, error="backup")
            return self.answer(200, id=keeper.save({"iv": data["iv"], "box": data["box"]}))

        if ask == ("GET", "/backups"):
            return self.answer(200, backups=[{"id": n, "at": int(n)} for n in keeper.backups()])

        found = re.match(r"^/backup/(\d{13})$", self.path)
        if self.command == "GET" and found and found[1] in keeper.backups():
            return self.answer(200, backup=json.loads((keeper.folder / f"{found[1]}.json").read_text()))
        return self.answer(404, error="nothing here")

    @staticmethod
    def parse(body):
        try:
            data = json.loads(body)
            return data if isinstance(data, dict) else None
        except ValueError:
            return None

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
    print(f"Gomme's keeper listens on port {chosen.port}", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
