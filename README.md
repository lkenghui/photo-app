# Photo App

FastAPI app for local photo search. It indexes supported image files with OpenAI vision descriptions, then searches those descriptions locally.

## Setup

```bash
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
cp .env.example .env
```

Set `OPENAI_API_KEY` in `.env` before indexing photos. The app can open and search its local database without a key, but new AI image indexing requires one.

## Run

```bash
.venv/bin/python run.py
```

The app starts at `http://127.0.0.1:8001/`.

## Without An API Key

The app can load and search any photos already indexed in `data/photos.db`. Adding a new folder for AI indexing requires `OPENAI_API_KEY`; without it, the app will show a clear setup message instead of starting an indexing job.

## Test

```bash
.venv/bin/python -m unittest discover
```

## Deploy

This app is primarily designed for local use because it indexes image files from your Mac and can open Finder. A hosted deployment can load the web UI and database, but it will not be able to browse or reveal files on your local machine.

Required environment variables for AI indexing:

```bash
OPENAI_API_KEY=...
OPENAI_VISION_MODEL=gpt-5.2
```

Recommended local start command:

```bash
python run.py
```

The app stores indexed descriptions in local SQLite (`data/photos.db`). Keep that database local unless you intentionally want to migrate indexed photo metadata.

Do not commit `.env`, local databases, virtual environments, bytecode caches, or `.DS_Store`.
