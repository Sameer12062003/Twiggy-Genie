from pathlib import Path
import sys
ROOT=Path(__file__).resolve().parents[1]; sys.path.insert(0,str(ROOT/'backend'))
from app.core import Base,engine,SessionLocal
from app.seed import seed
Base.metadata.create_all(engine)
with SessionLocal() as db: print(seed(db,ROOT/'data'))
