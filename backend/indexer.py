"""
Scans a directory for images and uses OpenAI vision to describe each one.
"""
import os
import base64
import threading
from openai import OpenAI
from config import OPENAI_API_KEY, OPENAI_VISION_MODEL, SUPPORTED_EXTENSIONS
from backend.database import upsert_photo, is_indexed

_client = None

_index_lock = threading.Lock()
index_state = {"running": False, "processed": 0, "total": 0, "current": "", "errors": 0}
_stop_requested = False


def get_client() -> OpenAI:
    global _client
    if not OPENAI_API_KEY:
        raise RuntimeError("OPENAI_API_KEY is not configured. Add it to .env before indexing photos.")
    if _client is None:
        _client = OpenAI()
    return _client


def stop_indexing():
    global _stop_requested
    _stop_requested = True


def get_index_state():
    return dict(index_state)


def scan_images(directory: str) -> list[str]:
    """Recursively find all supported image files in directory."""
    paths = []
    for root, _, files in os.walk(directory):
        for f in files:
            if os.path.splitext(f.lower())[1] in SUPPORTED_EXTENSIONS:
                paths.append(os.path.join(root, f))
    return sorted(paths)


def describe_image(path: str) -> str:
    """Use OpenAI vision to describe the image."""
    ext = os.path.splitext(path.lower())[1]
    media_map = {
        ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
        ".png": "image/png", ".gif": "image/gif",
        ".webp": "image/webp", ".heic": "image/jpeg", ".heif": "image/jpeg",
    }
    media_type = media_map.get(ext, "image/jpeg")

    with open(path, "rb") as f:
        image_data = base64.standard_b64encode(f.read()).decode("utf-8")

    response = get_client().responses.create(
        model=OPENAI_VISION_MODEL,
        input=[
            {
                "role": "user",
                "content": [
                    {
                        "type": "input_text",
                        "text": (
                            "Describe this photo in 2-4 sentences. Include: "
                            "what is happening, who or what is in it, including people, objects, and scenes; "
                            "the setting or location if identifiable; and any notable details. "
                            "Be specific and descriptive so this image can be found by search."
                        ),
                    },
                    {
                        "type": "input_image",
                        "image_url": f"data:{media_type};base64,{image_data}",
                        "detail": "auto",
                    },
                ],
            }
        ],
        max_output_tokens=300,
    )
    return response.output_text.strip()


def run_indexing(directory: str):
    global _stop_requested
    if not _index_lock.acquire(blocking=False):
        return
    _stop_requested = False
    index_state.update({"running": True, "processed": 0, "total": 0, "current": "", "errors": 0})
    try:
        _run_indexing(directory)
    finally:
        index_state.update({"running": False, "current": ""})
        _index_lock.release()


def _run_indexing(directory: str):
    print(f"[indexer] Scanning {directory}...")
    paths = scan_images(directory)
    # Filter to only unindexed images
    to_index = [p for p in paths if not is_indexed(p)]
    index_state.update({"total": len(to_index), "processed": 0})
    print(f"[indexer] {len(paths)} images found, {len(to_index)} need indexing")

    if to_index and not OPENAI_API_KEY:
        index_state["errors"] += len(to_index)
        index_state["current"] = "OpenAI API key missing"
        print("[indexer] OPENAI_API_KEY is not configured; indexing skipped.")
        return

    for path in to_index:
        if _stop_requested:
            print("[indexer] Stop requested — halting.")
            break
        index_state["current"] = os.path.basename(path)
        try:
            description = describe_image(path)
            upsert_photo(path, description)
            print(f"[indexer] Indexed: {os.path.basename(path)}")
        except Exception as e:
            print(f"[indexer] Failed {path}: {e}")
            index_state["errors"] += 1
            # Store a placeholder so we don't retry on every run
            upsert_photo(path, f"[error: {str(e)[:100]}]")
        index_state["processed"] += 1

    print(f"[indexer] Done. {index_state['processed']} processed, {index_state['errors']} errors.")
