"""Comms Rack Planner - shared web UI for the team.

Serves the planner page and stores one shared layout in data/layout.json.
Every save also keeps a numbered copy in data/history/ (last 200).

Run:  RackPlanner.exe, src/run.bat, or:  python src/app.py
Then open http://<this-laptop-name>:8080 from any machine on the network.
"""
import json
import os
import socket
import sys
import threading
import time
import webbrowser
from pathlib import Path

from flask import Flask, abort, jsonify, request, send_file, send_from_directory

FROZEN = getattr(sys, "frozen", False)
# When built as RackPlanner.exe, data lives next to the exe and the page is bundled inside it.
HERE = Path(__file__).resolve().parent
# From source, data lives at the top of the repo, next to src/.
BASE = Path(sys.executable).resolve().parent if FROZEN else HERE.parent
STATIC = Path(getattr(sys, "_MEIPASS", HERE)) / "static"
DATA = BASE / "data"
HIST = DATA / "history"
FILE = DATA / "layout.json"
PHOTO = DATA / "photo.jpg"
MAX_PHOTO = 6 * 1024 * 1024
KEEP_HISTORY = 200
PORT = int(os.environ.get("RACK_PORT", "8080"))

DATA.mkdir(exist_ok=True)
HIST.mkdir(exist_ok=True)

app = Flask(__name__, static_folder=None)
app.config["MAX_CONTENT_LENGTH"] = 8 * 1024 * 1024  # a layout is small; a photo is shrunk by the page first
lock = threading.Lock()


def read_doc():
    if FILE.exists():
        try:
            return json.loads(FILE.read_text("utf-8"))
        except (OSError, ValueError):
            pass
    return {"version": 0, "data": None, "saved_by": "", "saved_at": ""}


def write_doc(doc):
    tmp = FILE.with_suffix(".tmp")
    tmp.write_text(json.dumps(doc), "utf-8")
    os.replace(tmp, FILE)
    (HIST / f"layout-{doc['version']:06d}.json").write_text(json.dumps(doc), "utf-8")
    old = sorted(HIST.glob("layout-*.json"))[:-KEEP_HISTORY]
    for f in old:
        try:
            f.unlink()
        except OSError:
            pass


@app.get("/api/layout")
def get_layout():
    with lock:
        doc = read_doc()
    since = request.args.get("since", type=int)
    if since is not None and since >= doc["version"]:
        return "", 204
    resp = jsonify(doc)
    resp.headers["Cache-Control"] = "no-store"
    return resp


@app.put("/api/layout")
def put_layout():
    body = request.get_json(silent=True) or {}
    data = body.get("data")
    if not isinstance(data, dict) or not isinstance(data.get("devices"), list):
        abort(400)
    with lock:
        doc = read_doc()
        base = body.get("version")
        if base is not None and base != doc["version"]:
            return jsonify(doc), 409  # someone else saved first
        new = {
            "version": doc["version"] + 1,
            "data": data,
            "saved_by": str(body.get("name", ""))[:40],
            "saved_at": time.strftime("%Y-%m-%d %H:%M:%S"),
        }
        write_doc(new)
    return jsonify({k: new[k] for k in ("version", "saved_by", "saved_at")})


@app.get("/api/photo")
def get_photo():
    if not PHOTO.exists():
        abort(404)
    resp = send_file(PHOTO, mimetype="image/jpeg")
    resp.headers["Cache-Control"] = "no-cache"
    return resp


@app.put("/api/photo")
def put_photo():
    body = request.get_data(cache=False)
    if len(body) > MAX_PHOTO or not body.startswith(b"\xff\xd8\xff"):
        abort(400)  # the page always sends a JPEG
    with lock:
        tmp = PHOTO.with_suffix(".tmp")
        tmp.write_bytes(body)
        os.replace(tmp, PHOTO)
    return jsonify({"id": format(int(time.time() * 1000), "x")})


@app.delete("/api/photo")
def delete_photo():
    with lock:
        try:
            PHOTO.unlink()
        except FileNotFoundError:
            pass
    return "", 204


@app.get("/")
def index():
    resp = send_from_directory(STATIC, "index.html")
    resp.headers["Cache-Control"] = "no-cache"
    return resp


@app.get("/<path:name>")
def static_files(name):
    return send_from_directory(STATIC, name)


def lan_addresses():
    names = {socket.gethostname()}
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            ip = info[4][0]
            if not ip.startswith("127."):
                names.add(ip)
    except OSError:
        pass
    return sorted(names)


if __name__ == "__main__":
    from waitress import serve

    host = os.environ.get("RACK_HOST", "0.0.0.0")
    print("Comms Rack Planner")
    print(f"  This machine:  http://localhost:{PORT}")
    for name in lan_addresses():
        print(f"  Your team:     http://{name}:{PORT}")
    print(f"  Data folder:   {DATA}")
    print("Leave this window open. Close it or press Ctrl+C to stop.")
    if not os.environ.get("RACK_NO_BROWSER"):
        threading.Timer(1.5, webbrowser.open, [f"http://localhost:{PORT}"]).start()
    serve(app, host=host, port=PORT)
