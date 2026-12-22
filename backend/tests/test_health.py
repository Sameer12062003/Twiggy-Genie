import sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from fastapi.testclient import TestClient
from app.core import app
def test_health():
    r=TestClient(app).get('/health'); assert r.status_code==200 and r.json()['status']=='ok'
