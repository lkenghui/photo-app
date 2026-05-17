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
