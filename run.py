import uvicorn
import os

if __name__ == "__main__":
    port = int(os.environ.get("PORT", 8001))
    print(f"\n  Photo App running at http://localhost:{port}\n")
    uvicorn.run("backend.api:app", host="127.0.0.1", port=port, reload=False)
