"""Comms Rack Planner - shared web UI for the team.

Serves the planner page and stores the team's rack plans, one folder each in data/plans/.
Every save also keeps a numbered copy in that plan's history/ folder (last 200).

Run:  RackPlanner.exe, src/run.bat, or:  python src/app.py
Then open http://<this-laptop-name>:8080 from any machine on the network.
"""
import json
import mimetypes
import os
import re
import secrets
import shutil
import socket
import sys
import threading
import time
import webbrowser
from pathlib import Path

from flask import Flask, abort, jsonify, request, send_file, send_from_directory

try:
    import ai  # the AI helpers (src/ai.py)
except ImportError:  # run from another folder
    from src import ai

# Windows can map .js to text/plain in the registry, and browsers refuse to load JavaScript modules served that way
# (the 3D view is one), so say what .js files are.
mimetypes.add_type("text/javascript", ".js")
mimetypes.add_type("text/javascript", ".mjs")
mimetypes.add_type("text/css", ".css")

FROZEN = getattr(sys, "frozen", False)
# When built as RackPlanner.exe, data lives next to the exe and the page is bundled inside it.
HERE = Path(__file__).resolve().parent
# From source, data lives at the top of the repo, next to src/.
BASE = Path(sys.executable).resolve().parent if FROZEN else HERE.parent
STATIC = Path(getattr(sys, "_MEIPASS", HERE)) / "static"
DATA = BASE / "data"
PLANS = DATA / "plans"      # one folder per plan: plan.json, layout.json, history/, photo.jpg
AI_CFG = DATA / "ai.json"  # the AI provider, model and API key (never sent to the page)
DELETED = DATA / "deleted"  # deleted plans are moved here, so they can be put back by hand
VERSION = "2.11.1"  # shown in the page's status bar; bump it with each release
MAX_PHOTO = 6 * 1024 * 1024
KEEP_HISTORY = 200
MAX_PLANS = 200
PORT = int(os.environ.get("RACK_PORT", "8080"))
PID = re.compile(r"^[a-z0-9]{1,24}$")

app = Flask(__name__, static_folder=None)
app.config["MAX_CONTENT_LENGTH"] = 8 * 1024 * 1024  # a layout is small; a photo is shrunk by the page first
lock = threading.Lock()


def read_json(path, default):
    try:
        return json.loads(path.read_text("utf-8"))
    except (OSError, ValueError):
        return default


def write_json(path, obj):
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(obj), "utf-8")
    os.replace(tmp, path)


def clean_name(v, fallback="Rack plan"):
    return (str(v or "").strip()[:60]) or fallback


def new_plan_dir(name):
    pid = format(int(time.time() * 1000), "x") + secrets.token_hex(2)
    d = PLANS / pid
    (d / "history").mkdir(parents=True)
    write_json(d / "plan.json", {"name": clean_name(name), "created": time.strftime("%Y-%m-%d %H:%M:%S")})
    return pid, d


def migrate():
    """v1 kept one layout in data/; move it into the first plan folder."""
    PLANS.mkdir(parents=True, exist_ok=True)
    if any(p.is_dir() for p in PLANS.iterdir()):
        return
    old = DATA / "layout.json"
    doc = read_json(old, {}) if old.exists() else {}
    racks = ((doc.get("data") or {}).get("racks") or [{}]) if isinstance(doc, dict) else [{}]
    name = racks[0].get("name") if racks and isinstance(racks[0], dict) else None
    pid, d = new_plan_dir(name or "Rack plan")
    if old.exists():
        os.replace(old, d / "layout.json")
    hist = DATA / "history"
    if hist.is_dir():
        for f in hist.glob("layout-*.json"):
            os.replace(f, d / "history" / f.name)
        try:
            hist.rmdir()
        except OSError:
            pass
    if (DATA / "photo.jpg").exists():
        os.replace(DATA / "photo.jpg", d / "photo.jpg")


def plan_dir(pid):
    if not PID.match(pid) or not (PLANS / pid / "plan.json").exists():
        abort(404)
    return PLANS / pid


def read_doc(d):
    doc = read_json(d / "layout.json", None)
    if isinstance(doc, dict) and "version" in doc:
        return doc
    return {"version": 0, "data": None, "saved_by": "", "saved_at": ""}


def write_doc(d, doc):
    write_json(d / "layout.json", doc)
    hist = d / "history"
    hist.mkdir(exist_ok=True)
    (hist / f"layout-{doc['version']:06d}.json").write_text(json.dumps(doc), "utf-8")
    for f in sorted(hist.glob("layout-*.json"))[:-KEEP_HISTORY]:
        try:
            f.unlink()
        except OSError:
            pass


def plan_info(d):
    meta = read_json(d / "plan.json", {})
    doc = read_doc(d)
    return {"id": d.name, "name": clean_name(meta.get("name")), "created": meta.get("created", ""),
            "version": doc["version"], "saved_by": doc.get("saved_by", ""), "saved_at": doc.get("saved_at", "")}


def all_plans():
    return sorted((plan_info(p) for p in PLANS.iterdir() if (p / "plan.json").exists()),
                  key=lambda x: (x["created"], x["id"]))


@app.get("/api/info")
def info():
    resp = jsonify({"app": "RackPlanner", "version": VERSION})
    resp.headers["Cache-Control"] = "no-store"
    return resp


@app.get("/api/plans")
def list_plans():
    with lock:
        plans = all_plans()
        if not plans:
            new_plan_dir("Rack plan")
            plans = all_plans()
    resp = jsonify(plans)
    resp.headers["Cache-Control"] = "no-store"
    return resp


@app.post("/api/plans")
def create_plan():
    body = request.get_json(silent=True) or {}
    data = body.get("data")
    if data is not None and (not isinstance(data, dict) or not isinstance(data.get("devices"), list)):
        abort(400)
    src = body.get("photo_from")
    with lock:
        if len(all_plans()) >= MAX_PLANS:
            abort(409)
        pid, d = new_plan_dir(body.get("name"))
        if data is not None:
            write_doc(d, {"version": 1, "data": data, "saved_by": str(body.get("by", ""))[:40],
                          "saved_at": time.strftime("%Y-%m-%d %H:%M:%S")})
        if isinstance(src, str) and PID.match(src) and (PLANS / src / "photo.jpg").exists():
            shutil.copyfile(PLANS / src / "photo.jpg", d / "photo.jpg")
        info = plan_info(d)
    return jsonify(info), 201


@app.patch("/api/plans/<pid>")
def rename_plan(pid):
    body = request.get_json(silent=True) or {}
    with lock:
        d = plan_dir(pid)
        meta = read_json(d / "plan.json", {})
        meta["name"] = clean_name(body.get("name"), meta.get("name") or "Rack plan")
        write_json(d / "plan.json", meta)
        info = plan_info(d)
    return jsonify(info)


@app.delete("/api/plans/<pid>")
def delete_plan(pid):
    with lock:
        d = plan_dir(pid)
        if len(all_plans()) < 2:
            abort(409)  # always keep one plan
        DELETED.mkdir(exist_ok=True)
        os.replace(d, DELETED / f"{pid}-{time.strftime('%Y%m%d-%H%M%S')}")
    return "", 204


@app.get("/api/plans/<pid>/layout")
def get_layout(pid):
    with lock:
        doc = read_doc(plan_dir(pid))
    since = request.args.get("since", type=int)
    if since is not None and since >= doc["version"]:
        return "", 204
    resp = jsonify(doc)
    resp.headers["Cache-Control"] = "no-store"
    return resp


@app.put("/api/plans/<pid>/layout")
def put_layout(pid):
    body = request.get_json(silent=True) or {}
    data = body.get("data")
    if not isinstance(data, dict) or not isinstance(data.get("devices"), list):
        abort(400)
    with lock:
        d = plan_dir(pid)
        doc = read_doc(d)
        base = body.get("version")
        if base is not None and base != doc["version"]:
            return jsonify(doc), 409  # someone else saved first
        new = {
            "version": doc["version"] + 1,
            "data": data,
            "saved_by": str(body.get("name", ""))[:40],
            "saved_at": time.strftime("%Y-%m-%d %H:%M:%S"),
        }
        write_doc(d, new)
    return jsonify({k: new[k] for k in ("version", "saved_by", "saved_at")})


@app.get("/api/plans/<pid>/photo")
def get_photo(pid):
    photo = plan_dir(pid) / "photo.jpg"
    if not photo.exists():
        abort(404)
    resp = send_file(photo, mimetype="image/jpeg")
    resp.headers["Cache-Control"] = "no-cache"
    return resp


@app.put("/api/plans/<pid>/photo")
def put_photo(pid):
    body = request.get_data(cache=False)
    if len(body) > MAX_PHOTO or not body.startswith(b"\xff\xd8\xff"):
        abort(400)  # the page always sends a JPEG
    with lock:
        photo = plan_dir(pid) / "photo.jpg"
        tmp = photo.with_suffix(".tmp")
        tmp.write_bytes(body)
        os.replace(tmp, photo)
    return jsonify({"id": format(int(time.time() * 1000), "x")})


@app.delete("/api/plans/<pid>/photo")
def delete_photo(pid):
    with lock:
        try:
            (plan_dir(pid) / "photo.jpg").unlink()
        except FileNotFoundError:
            pass
    return "", 204


# ---- AI assistant: the key stays here; the page only learns whether one is set ----

def ai_reply(fn):
    try:
        return jsonify(fn())
    except ai.AIError as e:
        return jsonify({"error": str(e)}), e.status


@app.get("/api/ai")
def ai_get():
    resp = jsonify(ai.public(ai.load(AI_CFG)))
    resp.headers["Cache-Control"] = "no-store"
    return resp


@app.put("/api/ai")
def ai_put():
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        abort(400)
    with lock:
        return ai_reply(lambda: ai.public(ai.update(AI_CFG, body, ai.load(AI_CFG))))


@app.post("/api/ai/device")
def ai_device():
    body = request.get_json(silent=True) or {}
    return ai_reply(lambda: {"device": ai.device(ai.load(AI_CFG), body.get("q"))})


@app.post("/api/ai/rack")
def ai_rack():
    body = request.get_json(silent=True) or {}
    return ai_reply(lambda: ai.rack(ai.load(AI_CFG), body.get("image"), body.get("hint")))


@app.get("/")
def index():
    resp = send_from_directory(STATIC, "index.html")
    resp.headers["Cache-Control"] = "no-cache"
    return resp


@app.get("/<path:name>")
def static_files(name):
    resp = send_from_directory(STATIC, name)
    resp.headers["Cache-Control"] = "no-cache"  # so a new exe's equipment catalogue is picked up straight away
    return resp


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


def running_copy(port):
    """If something already answers on this PC's port, say what: its version, '' for a RackPlanner too old to say,
    or None if nothing is there. Windows lets a second server share a port, so an old copy left running would
    otherwise keep answering and the new one would look like it hadn't changed anything."""
    try:
        socket.create_connection(("127.0.0.1", port), timeout=1).close()
    except OSError:
        return None
    try:
        from urllib.request import urlopen
        with urlopen(f"http://127.0.0.1:{port}/api/info", timeout=2) as r:
            return str(json.loads(r.read().decode("utf-8")).get("version") or "")
    except Exception:
        return ""


def listen_socket(host, port, exclusive=True):
    """A listening socket. exclusive: no other program can share it (Windows would otherwise let two servers use one
    port); without it, the port can be reused straight after a restart, as waitress does by default."""
    infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM, flags=socket.AI_PASSIVE)
    family, kind, proto, _, addr = next((i for i in infos if i[0] == socket.AF_INET), infos[0])  # IPv4 if there is one
    s = socket.socket(family, kind, proto)
    try:
        if exclusive and hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
            s.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        elif not exclusive:
            s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        s.bind(addr)
    except OSError:
        s.close()
        raise
    return s


def open_port(host, port):
    """Bind the server's port, or explain why not and stop."""
    try:
        return listen_socket(host, port)
    except OSError:
        pass
    other = running_copy(port)
    if other is not None:
        already_running(other)
    # Nothing answers: most likely connections from a copy that has just closed are still winding down, which an
    # exclusive socket won't share. The check above already ruled out a live copy, so bind the usual way.
    try:
        return listen_socket(host, port, exclusive=False)
    except OSError as e:
        print(f"Can't use port {port} on {host}: {e}")
        print("Another program may be using it. Close it, or set RACK_PORT to a different port.")
        wait_to_close()
        sys.exit(1)


def wait_to_close():
    if sys.stdin and sys.stdin.isatty():
        try:
            input("Press Enter to close this window.")
        except (EOFError, KeyboardInterrupt):
            pass


def already_running(other):
    what = f"RackPlanner {other}" if other else "An older RackPlanner (or another program)"
    print(f"{what} is already running on this PC at http://localhost:{PORT}")
    print("This copy can't start until that one is closed. Close its window, or end RackPlanner in Task Manager,")
    print("then start this copy again. Your plans are kept either way.")
    wait_to_close()
    sys.exit(1)


if __name__ == "__main__":
    from waitress import serve

    host = os.environ.get("RACK_HOST", "0.0.0.0")
    print(f"Comms Rack Planner {VERSION}")
    other = running_copy(PORT)
    if other is not None:
        already_running(other)
    sock = open_port(host, PORT)
    print(f"  This machine:  http://localhost:{PORT}")
    for name in lan_addresses():
        print(f"  Your team:     http://{name}:{PORT}")
    migrate()
    print(f"  Data folder:   {DATA}")
    print("Leave this window open. Close it or press Ctrl+C to stop.")
    if not os.environ.get("RACK_NO_BROWSER"):
        threading.Timer(1.5, webbrowser.open, [f"http://localhost:{PORT}"]).start()
    serve(app, sockets=[sock])
