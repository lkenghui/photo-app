import sys
import os
sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

import threading
import subprocess
from fastapi import FastAPI, Query
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse, Response
from backend.database import init_db, search_photos, get_index_stats
from backend.indexer import run_indexing, get_index_state, scan_images, stop_indexing
from config import OPENAI_API_KEY

app = FastAPI(title="Photo App")

init_db()

frontend_path = os.path.join(os.path.dirname(os.path.dirname(__file__)), "frontend")
app.mount("/static", StaticFiles(directory=frontend_path), name="static")


@app.get("/")
def index():
    return FileResponse(os.path.join(frontend_path, "index.html"))


@app.get("/api/browse")
def browse_directory():
    """Open a native macOS folder picker and return the selected path."""
    result = subprocess.run(
        ["osascript", "-e", "POSIX path of (choose folder)"],
        capture_output=True, text=True
    )
    if result.returncode != 0:
        return {"error": "No folder selected"}
    path = result.stdout.strip().rstrip("/")
    return {"path": path}


@app.post("/api/reveal")
def reveal_in_finder(body: dict):
    """Reveal a file in macOS Finder."""
    path = body.get("path", "")
    if not os.path.isfile(path):
        return {"error": "File not found"}
    subprocess.run(["open", "-R", path])
    return {"status": "ok"}


@app.post("/api/index")
def start_index(body: dict):
    directory = body.get("directory", "").strip()
    if not directory or not os.path.isdir(directory):
        return {"error": "Invalid directory path"}
    if not OPENAI_API_KEY:
        return {
            "error": "missing_openai_api_key",
            "message": "OpenAI API key is not configured. Add OPENAI_API_KEY to .env before indexing photos.",
        }
    threading.Thread(target=run_indexing, args=(directory,), daemon=True).start()
    return {"status": "indexing started", "directory": directory}


@app.get("/api/index/status")
def index_status():
    return get_index_state()


@app.post("/api/index/stop")
def stop_index():
    stop_indexing()
    return {"status": "stop requested"}


@app.get("/api/index/scan")
def scan_dir(directory: str = Query(...)):
    """Return total image count in directory without indexing."""
    if not os.path.isdir(directory):
        return {"error": "Invalid directory"}
    paths = scan_images(directory)
    stats = get_index_stats(directory)
    return {"total_images": len(paths), "indexed": stats["indexed"]}


@app.get("/api/search")
def search(q: str = Query(...), directory: str = Query(None), limit: int = Query(200)):
    if not q.strip():
        return []
    results = search_photos(q.strip(), directory=directory, limit=limit)
    for r in results:
        try:
            r["size"] = os.path.getsize(r["path"])
        except OSError:
            r["size"] = 0
    return results


@app.get("/api/image")
def serve_image(path: str = Query(...)):
    """Serve an image file from the local filesystem."""
    if not os.path.isfile(path):
        return Response(status_code=404)
    ext = os.path.splitext(path.lower())[1]
    media_map = {
        ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
        ".png": "image/png", ".gif": "image/gif",
        ".webp": "image/webp", ".heic": "image/jpeg", ".heif": "image/jpeg",
    }
    media_type = media_map.get(ext, "image/jpeg")
    with open(path, "rb") as f:
        data = f.read()
    return Response(content=data, media_type=media_type)
