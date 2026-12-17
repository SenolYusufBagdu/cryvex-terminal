"""Backend'i başlatır: python run.py  (yalnızca 127.0.0.1)"""
import uvicorn

from app.config import Settings
from app.main import create_app

if __name__ == "__main__":
    s = Settings.from_env()
    uvicorn.run(create_app(s), host=s.host, port=s.port, log_level=s.log_level.lower())
