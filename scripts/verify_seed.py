from pathlib import Path
import sys
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'backend'))
from app.core import SessionLocal, Restaurant, Dish
with SessionLocal() as db:
    nr=db.query(Restaurant).count(); nd=db.query(Dish).count()
    print({'restaurants':nr,'dishes':nd,'restaurant_ids_preserved':db.get(Restaurant,'R001') is not None,'dish_ids_preserved':db.get(Dish,'D0001') is not None})
    if nr != 120 or nd != 3000: raise SystemExit('Dataset count mismatch; run python scripts/seed_database.py')
