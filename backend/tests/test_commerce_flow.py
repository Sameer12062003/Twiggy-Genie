import sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from fastapi.testclient import TestClient
from app.core import app, SessionLocal, Dish, Restaurant

client=TestClient(app)
def token(diet='veg',allergens=None,city='Bengaluru',budget=500):
    r=client.post('/api/eval/token',json={'diet':diet,'allergens':allergens or [],'city':city,'budget':budget})
    assert r.status_code==200
    return {'Authorization':'Bearer '+r.json()['token']}
def test_eval_token_and_profile():
    h=token('veg',['peanuts'])
    p=client.get('/api/profile',headers=h)
    assert p.status_code==200 and p.json()['diet']=='veg'
    assert p.json()['allergens']==['peanut']
def test_allergen_and_diet_guardrails():
    h=token('veg',['peanuts'])
    with SessionLocal() as db:
        bad=next(d.id for d in db.query(Dish).all() if d.veg_type=='veg' and 'peanut' in d.allergens)
        meat=next(d.id for d in db.query(Dish).all() if d.veg_type=='nonveg')
    assert client.post('/api/cart/items',headers=h,json={'dish_id':bad}).status_code==422
    assert client.post('/api/cart/items',headers=h,json={'dish_id':meat}).status_code==422
def test_preview_confirmation_and_track():
    h=token('veg')
    with SessionLocal() as db:
        d=next(d for d in db.query(Dish).filter_by(restaurant_id='R001').all() if d.veg_type=='veg')
        did=d.id
    assert client.post('/api/cart/items',headers=h,json={'dish_id':did}).status_code==200
    preview=client.post('/api/orders/preview',headers=h,json={})
    assert preview.status_code==200
    cid=preview.json()['confirmation_id']
    placed=client.post('/api/orders',headers=h,json={'confirmation_id':cid})
    assert placed.status_code==200 and placed.json()['status']=='PLACED'
    assert client.post('/api/orders',headers=h,json={'confirmation_id':cid}).status_code==409
    assert client.get('/api/orders/'+placed.json()['order_id'],headers=h).status_code==200
def test_confirmation_is_user_bound():
    h1=token(); h2=token()
    with SessionLocal() as db:
        did=next(d.id for d in db.query(Dish).filter_by(restaurant_id='R001').all() if d.veg_type=='veg')
    client.post('/api/cart/items',headers=h1,json={'dish_id':did})
    c=client.post('/api/orders/preview',headers=h1,json={}).json()['confirmation_id']
    assert client.post('/api/orders',headers=h2,json={'confirmation_id':c}).status_code==404
