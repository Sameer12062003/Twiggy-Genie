import json
from pathlib import Path
from sqlalchemy.orm import Session
from .core import Restaurant,Dish
def seed(db:Session,data_dir:Path):
    rs=json.loads((data_dir/'restaurants.json').read_text(encoding='utf-8')); ds=json.loads((data_dir/'dishes.json').read_text(encoding='utf-8'))
    for row in rs:
        obj=db.get(Restaurant,row['id'])
        if obj:
            for k,v in row.items(): setattr(obj,k,v)
        else: db.add(Restaurant(**row))
    db.flush()
    for row in ds:
        row['allergens']=[str(a).strip().lower().replace('-','_') for a in (row.get('allergens') or [])]
        obj=db.get(Dish,row['id'])
        if obj:
            for k,v in row.items(): setattr(obj,k,v)
        else: db.add(Dish(**row))
    db.commit(); return {'restaurants_loaded':len(rs),'dishes_loaded':len(ds)}
