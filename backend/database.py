import sqlite3
from datetime import datetime
from config import DATABASE_PATH
import os


def get_conn():
    os.makedirs(os.path.dirname(DATABASE_PATH), exist_ok=True)
    conn = sqlite3.connect(DATABASE_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def init_db():
    conn = get_conn()
    conn.executescript("""
        CREATE TABLE IF NOT EXISTS photos (
            id          INTEGER PRIMARY KEY AUTOINCREMENT,
            path        TEXT UNIQUE NOT NULL,
            filename    TEXT NOT NULL,
            directory   TEXT NOT NULL,
            description TEXT,
            indexed_at  TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_photos_directory ON photos(directory);
    """)
    conn.commit()
    conn.close()


def upsert_photo(path: str, description: str):
    conn = get_conn()
    conn.execute("""
        INSERT INTO photos (path, filename, directory, description, indexed_at)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(path) DO UPDATE SET
            description=excluded.description,
            indexed_at=excluded.indexed_at
    """, (
        path,
        os.path.basename(path),
        os.path.dirname(path),
        description,
        datetime.utcnow().isoformat()
    ))
    conn.commit()
    conn.close()


def is_indexed(path: str) -> bool:
    conn = get_conn()
    row = conn.execute(
        "SELECT id FROM photos WHERE path = ? AND description IS NOT NULL", (path,)
    ).fetchone()
    conn.close()
    return row is not None


def search_photos(query: str, directory: str = None, limit: int = 200) -> list[dict]:
    conn = get_conn()
    terms = query.lower().split()
    conditions = " AND ".join(["(LOWER(description) LIKE ? OR LOWER(filename) LIKE ?)"] * len(terms))
    params = []
    for term in terms:
        params += [f"%{term}%", f"%{term}%"]
    sql = f"SELECT * FROM photos WHERE description IS NOT NULL AND ({conditions})"
    if directory:
        sql += " AND (directory = ? OR directory LIKE ?)"
        params += [directory, directory.rstrip("/") + "/%"]
    sql += " ORDER BY indexed_at DESC LIMIT ?"
    params.append(limit)
    rows = [dict(r) for r in conn.execute(sql, params).fetchall()]
    conn.close()
    return rows


def get_index_stats(directory: str) -> dict:
    conn = get_conn()
    total = conn.execute(
        "SELECT COUNT(*) FROM photos WHERE directory = ? OR directory LIKE ?",
        (directory, directory.rstrip("/") + "/%")
    ).fetchone()[0]
    indexed = conn.execute(
        "SELECT COUNT(*) FROM photos WHERE description IS NOT NULL AND (directory = ? OR directory LIKE ?)",
        (directory, directory.rstrip("/") + "/%")
    ).fetchone()[0]
    conn.close()
    return {"total": total, "indexed": indexed}
