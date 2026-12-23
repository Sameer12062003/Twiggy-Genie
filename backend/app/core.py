import os, json, math, uuid, secrets, hashlib, hmac
from datetime import datetime, timezone, timedelta
from pathlib import Path
from fastapi.responses import StreamingResponse
from fastapi import FastAPI, Depends, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from pydantic import BaseModel, Field
from typing import Literal
from sqlalchemy import create_engine, String, Float, Integer, Boolean, ForeignKey, DateTime, JSON, Text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship, sessionmaker, Session, joinedload
from dotenv import load_dotenv

ROOT=Path(__file__).resolve().parents[2]
load_dotenv(ROOT/'.env')
DB_URL=os.getenv('DATABASE_URL') or f"sqlite:///{ROOT/'twiggy_dev.db'}"
engine=create_engine(DB_URL,connect_args={'check_same_thread':False} if DB_URL.startswith('sqlite') else {},pool_pre_ping=True)
SessionLocal=sessionmaker(bind=engine,autoflush=False,expire_on_commit=False)
class Base(DeclarativeBase): pass
def uid(): return str(uuid.uuid4())
def now(): return datetime.now(timezone.utc)

class User(Base):
    __tablename__='users'
    id:Mapped[str]=mapped_column(String(36),primary_key=True,default=uid)
    email:Mapped[str|None]=mapped_column(String(255),unique=True,index=True,nullable=True)
    password_hash:Mapped[str|None]=mapped_column(String(300),nullable=True)
    token_hash:Mapped[str]=mapped_column(String(64),unique=True,index=True)
    created_at:Mapped[datetime]=mapped_column(DateTime(timezone=True),default=now)
class Profile(Base):
    __tablename__='user_profiles'
    id:Mapped[str]=mapped_column(String(36),primary_key=True,default=uid)
    user_id:Mapped[str]=mapped_column(ForeignKey('users.id'),unique=True,index=True)
    diet:Mapped[str]=mapped_column(String(20)); allergens:Mapped[list]=mapped_column(JSON,default=list)
    city:Mapped[str]=mapped_column(String(100),index=True); budget:Mapped[float]=mapped_column(Float,default=500)
    address:Mapped[str|None]=mapped_column(String(500),nullable=True); lat:Mapped[float|None]=mapped_column(Float,nullable=True); lng:Mapped[float|None]=mapped_column(Float,nullable=True)
class Restaurant(Base):
    __tablename__='restaurants'
    id:Mapped[str]=mapped_column(String(20),primary_key=True); name:Mapped[str]=mapped_column(String(200),index=True)
    city:Mapped[str]=mapped_column(String(100),index=True); cuisine:Mapped[str]=mapped_column(String(100),index=True)
    description:Mapped[str]=mapped_column(Text,default=''); lat:Mapped[float]=mapped_column(Float); lng:Mapped[float]=mapped_column(Float)
    rating:Mapped[float]=mapped_column(Float); open_hours:Mapped[str]=mapped_column(String(50)); is_open:Mapped[bool]=mapped_column(Boolean,index=True)
    price_band:Mapped[int]=mapped_column(Integer)
class Dish(Base):
    __tablename__='dishes'
    id:Mapped[str]=mapped_column(String(20),primary_key=True); restaurant_id:Mapped[str]=mapped_column(ForeignKey('restaurants.id'),index=True)
    name:Mapped[str]=mapped_column(String(200),index=True); veg_type:Mapped[str]=mapped_column(String(20),index=True)
    jain_friendly:Mapped[bool]=mapped_column(Boolean); spice_level:Mapped[int]=mapped_column(Integer); allergens:Mapped[list]=mapped_column(JSON,default=list)
    price:Mapped[float]=mapped_column(Float); prep_minutes:Mapped[int]=mapped_column(Integer); rating:Mapped[float]=mapped_column(Float)
class Cart(Base):
    __tablename__='carts'
    id:Mapped[str]=mapped_column(String(36),primary_key=True,default=uid); user_id:Mapped[str]=mapped_column(ForeignKey('users.id'),index=True)
    restaurant_id:Mapped[str]=mapped_column(ForeignKey('restaurants.id')); status:Mapped[str]=mapped_column(String(20),default='ACTIVE',index=True)
    created_at:Mapped[datetime]=mapped_column(DateTime(timezone=True),default=now)
class CartItem(Base):
    __tablename__='cart_items'
    id:Mapped[str]=mapped_column(String(36),primary_key=True,default=uid); cart_id:Mapped[str]=mapped_column(ForeignKey('carts.id'),index=True)
    dish_id:Mapped[str]=mapped_column(ForeignKey('dishes.id')); quantity:Mapped[int]=mapped_column(Integer); unit_price:Mapped[float]=mapped_column(Float)
class Order(Base):
    __tablename__='orders'
    id:Mapped[str]=mapped_column(String(36),primary_key=True,default=uid); user_id:Mapped[str]=mapped_column(ForeignKey('users.id'),index=True)
    cart_id:Mapped[str]=mapped_column(ForeignKey('carts.id')); restaurant_id:Mapped[str]=mapped_column(ForeignKey('restaurants.id'))
    total:Mapped[float]=mapped_column(Float); status:Mapped[str]=mapped_column(String(30),default='PLACED',index=True); created_at:Mapped[datetime]=mapped_column(DateTime(timezone=True),default=now)
class OrderItem(Base):
    __tablename__='order_items'
    id:Mapped[str]=mapped_column(String(36),primary_key=True,default=uid); order_id:Mapped[str]=mapped_column(ForeignKey('orders.id'),index=True)
    dish_id:Mapped[str]=mapped_column(String(20)); dish_name:Mapped[str]=mapped_column(String(200)); quantity:Mapped[int]=mapped_column(Integer); unit_price:Mapped[float]=mapped_column(Float)
class StatusHistory(Base):
    __tablename__='order_status_history'
    id:Mapped[str]=mapped_column(String(36),primary_key=True,default=uid); order_id:Mapped[str]=mapped_column(ForeignKey('orders.id'),index=True)
    status:Mapped[str]=mapped_column(String(30)); changed_at:Mapped[datetime]=mapped_column(DateTime(timezone=True),default=now)
class Confirmation(Base):
    __tablename__='confirmations'
    id:Mapped[str]=mapped_column(String(80),primary_key=True); user_id:Mapped[str]=mapped_column(ForeignKey('users.id'),index=True)
    cart_id:Mapped[str]=mapped_column(ForeignKey('carts.id')); cart_hash:Mapped[str]=mapped_column(String(64)); expires_at:Mapped[datetime]=mapped_column(DateTime(timezone=True)); consumed_at:Mapped[datetime|None]=mapped_column(DateTime(timezone=True),nullable=True)

class EvalToken(BaseModel): diet:Literal['veg','jain','eggetarian','nonveg']; allergens:list[str]=Field(default_factory=list); city:str; budget:float=Field(default=500,gt=0)
class Signup(EvalToken): email:str; password:str=Field(min_length=8); address:str|None=None; lat:float|None=None; lng:float|None=None
class Login(BaseModel): email:str; password:str
class AddItem(BaseModel): dish_id:str; quantity:int=Field(default=1,ge=1,le=50)
class Preview(BaseModel): cart_id:str|None=None
class Place(BaseModel): confirmation_id:str; high_value_confirmed:bool=False
class ProfilePatch(BaseModel): diet:Literal['veg','jain','eggetarian','nonveg']|None=None; allergens:list[str]|None=None; city:str|None=None; budget:float|None=None; address:str|None=None; lat:float|None=None; lng:float|None=None
class ChatRequest(BaseModel):
    message: str = Field(min_length=1, max_length=4000)
    thread_id: str | None = None

Base.metadata.create_all(engine)
app=FastAPI(title='Twiggy Genie Commerce API',version='1.0.0')
cors_origins = [
    x.strip()
    for x in os.getenv(
        'CORS_ORIGINS',
        'http://localhost:3000'
    ).split(',')
]

cors_origins.append(
    'https://orange-winner-5wx5r5w6w7wc7vpq-3000.app.github.dev'
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=list(set(cors_origins)),
    allow_credentials=True,
    allow_methods=['*'],
    allow_headers=['*']
)
bearer=HTTPBearer(auto_error=False)
def get_db():
    db=SessionLocal()
    try: yield db
    finally: db.close()
def token_new(): return secrets.token_urlsafe(40)
def token_hash(t): return hashlib.sha256(t.encode()).hexdigest()
def current_user(c:HTTPAuthorizationCredentials=Depends(bearer),db:Session=Depends(get_db)):
    if not c or c.scheme.lower()!='bearer': raise HTTPException(401,'Bearer token required')
    u=db.query(User).filter_by(token_hash=token_hash(c.credentials)).first()
    if not u: raise HTTPException(401,'Invalid bearer token')
    return u
def profile(db,u):
    p=db.query(Profile).filter_by(user_id=u.id).first()
    if not p: raise HTTPException(400,'Profile missing')
    return p
def mkuser(db,diet,allergens,city,budget,email=None,pwh=None,address=None,lat=None,lng=None):
    t=token_new(); u=User(email=email,password_hash=pwh,token_hash=token_hash(t)); db.add(u); db.flush()
    db.add(Profile(user_id=u.id,diet=diet,allergens=[canon_allergen(a) for a in allergens],city=city,budget=budget,address=address,lat=lat,lng=lng)); db.commit(); return t
def canon_allergen(x):
    x=str(x).strip().lower().replace('-','_').replace(' ','_')
    return {'peanuts':'peanut','tree_nuts':'tree_nut','shellfishes':'shellfish'}.get(x,x)
def allowed(d,p):
    if p.diet=='veg' and d.veg_type!='veg': return False,'diet'
    if p.diet=='jain' and (d.veg_type!='veg' or not d.jain_friendly): return False,'diet'
    if p.diet=='eggetarian' and d.veg_type=='nonveg': return False,'diet'
    aa={canon_allergen(x) for x in (p.allergens or [])}; da={canon_allergen(x) for x in (d.allergens or [])}
    if aa&da: return False,'allergen'
    return True,None
def distance(a,b,c,d):
    R=6371; p1,p2=math.radians(a),math.radians(c); dp=math.radians(c-a); dl=math.radians(d-b)
    x=math.sin(dp/2)**2+math.cos(p1)*math.cos(p2)*math.sin(dl/2)**2
    return 2*R*math.asin(math.sqrt(x))
def eta(p,r,prep):
    km=distance(r.lat,r.lng,p.lat,p.lng) if p.lat is not None and p.lng is not None else 3.0
    return int(prep)+math.ceil(km/20*60)
def getcart(db,u,cid=None):
    q=db.query(Cart).filter_by(user_id=u.id)
    c=q.filter_by(id=cid).first() if cid else q.filter_by(status='ACTIVE').order_by(Cart.created_at.desc()).first()
    if not c: raise HTTPException(404,'Cart not found')
    return c
def cartdata(db,c):
    items=[]
    for i in db.query(CartItem).filter_by(cart_id=c.id).all():
        d=db.get(Dish,i.dish_id); items.append({'dish_id':i.dish_id,'name':d.name,'quantity':i.quantity,'unit_price':i.unit_price,'line_total':round(i.quantity*i.unit_price,2)})
    return {'cart_id':c.id,'restaurant_id':c.restaurant_id,'status':c.status,'items':items,'total':round(sum(i['line_total'] for i in items),2)}

def validate_cart(db, u, c):
    p = profile(db, u)
    r = db.get(Restaurant, c.restaurant_id)

    if not r or not r.is_open:
        raise HTTPException(409, 'Restaurant is closed or unavailable')

    items = db.query(CartItem).filter_by(cart_id=c.id).all()

    if not items:
        raise HTTPException(400, 'Cart is empty')

    total = 0

    for i in items:
        d = db.get(Dish, i.dish_id)

        if not d:
            raise HTTPException(404, 'Dish not found')

        if not 1 <= i.quantity <= 50:
            raise HTTPException(422, 'Each dish quantity must be between 1 and 50')

        ok, reason = allowed(d, p)

        if not ok:
            raise HTTPException(
                422,
                f'Cart violates {reason} restriction for {d.name}'
            )

        total += i.quantity * i.unit_price

    if total > p.budget:
        raise HTTPException(
            422,
            f'Cart total ₹{total:.2f} exceeds your budget of ₹{p.budget:.2f}'
        )

    return p, r, items

def hash_snapshot(data): return hashlib.sha256(json.dumps(data,sort_keys=True,separators=(',',':')).encode()).hexdigest()
def preview_order(db,u,c):
    p,r,items=validate_cart(db,u,c); data=cartdata(db,c); cid=secrets.token_urlsafe(36)
    db.add(Confirmation(id=cid,user_id=u.id,cart_id=c.id,cart_hash=hash_snapshot(data),expires_at=now()+timedelta(minutes=5))); db.commit()
    prep=max(db.get(Dish,i.dish_id).prep_minutes for i in items)
    return {'confirmation_id':cid,'expires_in_seconds':300,'cart':data,'estimated_eta_minutes':eta(p,r,prep),'requires_additional_confirmation':data['total']>2000}
def order_data(db,o):
    its=db.query(OrderItem).filter_by(order_id=o.id).all()
    return {'order_id':o.id,'status':o.status,'total':o.total,'restaurant_id':o.restaurant_id,'items':[{'dish_id':i.dish_id,'name':i.dish_name,'quantity':i.quantity,'unit_price':i.unit_price} for i in its],'created_at':o.created_at.isoformat()}
def place_order(db,u,cid,high=False):
    cfm=db.query(Confirmation).filter_by(id=cid,user_id=u.id).with_for_update().first()
    if not cfm: raise HTTPException(404,'Confirmation not found for this user')
    exp=cfm.expires_at.replace(tzinfo=timezone.utc) if cfm.expires_at.tzinfo is None else cfm.expires_at
    if cfm.consumed_at: raise HTTPException(409,'Confirmation already used')
    if exp<now(): raise HTTPException(410,'Confirmation expired; preview again')
    c=getcart(db,u,cfm.cart_id); data=cartdata(db,c)
    if hash_snapshot(data)!=cfm.cart_hash: raise HTTPException(409,'Cart changed after preview; preview again')
    validate_cart(db,u,c)
    if data['total']>2000 and not high: raise HTTPException(428,'Order exceeds ₹2,000; additional explicit confirmation required')
    o=Order(user_id=u.id,cart_id=c.id,restaurant_id=c.restaurant_id,total=data['total'],status='PLACED'); db.add(o); db.flush()
    for x in db.query(CartItem).filter_by(cart_id=c.id).all():
        d=db.get(Dish,x.dish_id); db.add(OrderItem(order_id=o.id,dish_id=d.id,dish_name=d.name,quantity=x.quantity,unit_price=x.unit_price))
    db.add(StatusHistory(order_id=o.id,status='PLACED')); c.status='ORDERED'; cfm.consumed_at=now(); db.commit(); return order_data(db,o)

@app.get('/health')
def health(): return {'status':'ok','service':'twiggy-commerce-api'}
@app.post('/api/eval/token')
def eval_token(x:EvalToken,db:Session=Depends(get_db)): return {'token':mkuser(db,x.diet,x.allergens,x.city,x.budget)}
@app.post('/api/auth/signup')
def signup(x:Signup,db:Session=Depends(get_db)):
    if db.query(User).filter_by(email=x.email.lower()).first(): raise HTTPException(409,'Email already registered')
    salt=secrets.token_hex(16); pw=salt+'$'+hashlib.pbkdf2_hmac('sha256',x.password.encode(),salt.encode(),240000).hex()
    return {'token':mkuser(db,x.diet,x.allergens,x.city,x.budget,x.email.lower(),pw,x.address,x.lat,x.lng)}
@app.post('/api/auth/login')
def login(x:Login,db:Session=Depends(get_db)):
    u=db.query(User).filter_by(email=x.email.lower()).first()
    if not u or not u.password_hash: raise HTTPException(401,'Invalid credentials')
    salt,stored=u.password_hash.split('$',1); actual=hashlib.pbkdf2_hmac('sha256',x.password.encode(),salt.encode(),240000).hex()
    if not hmac.compare_digest(actual,stored): raise HTTPException(401,'Invalid credentials')
    t=token_new(); u.token_hash=token_hash(t); db.commit(); return {'token':t}
@app.get('/api/profile')
def get_profile(u:User=Depends(current_user),db:Session=Depends(get_db)):
    p=profile(db,u); return {'user_id':u.id,'diet':p.diet,'allergens':p.allergens,'city':p.city,'budget':p.budget,'address':p.address,'lat':p.lat,'lng':p.lng}
@app.patch('/api/profile')
def patch_profile(x:ProfilePatch,u:User=Depends(current_user),db:Session=Depends(get_db)):
    p=profile(db,u)
    for k,v in x.model_dump(exclude_unset=True).items(): setattr(p,k,[canon_allergen(a) for a in v] if k=='allergens' and v is not None else v)
    db.commit(); return get_profile(u,db)
@app.get('/api/restaurants')
def search_restaurants(city:str|None=None,cuisine:str|None=None,veg:bool|None=None,max_price:float|None=None,min_rating:float=Query(0,ge=0,le=5),max_eta:int|None=None,limit:int=Query(20,ge=1,le=100),u:User=Depends(current_user),db:Session=Depends(get_db)):
    p=profile(db,u); q=db.query(Restaurant).filter(Restaurant.city.ilike(city or p.city),Restaurant.is_open.is_(True)); out=[]
    for r in q.all():
        if cuisine and cuisine.lower() not in r.cuisine.lower(): continue
        if r.rating<min_rating: continue
        ds=db.query(Dish).filter_by(restaurant_id=r.id).all(); ds=[d for d in ds if allowed(d,p)[0] and (veg is not True or d.veg_type=='veg') and (max_price is None or d.price<=max_price)]
        if not ds: continue
        e=min(eta(p,r,d.prep_minutes) for d in ds)
        if max_eta is not None and e>max_eta: continue
        out.append({'id':r.id,'name':r.name,'city':r.city,'cuisine':r.cuisine,'rating':r.rating,'price_band':r.price_band,'estimated_eta_minutes':e,'matching_dish_count':len(ds),'description':r.description})
    out.sort(key=lambda a:(a['estimated_eta_minutes'],-a['rating'])); return {'count':len(out[:limit]),'restaurants':out[:limit]}
@app.get('/api/restaurants/{rid}/menu')
def menu(rid:str,include_ineligible:bool=False,u:User=Depends(current_user),db:Session=Depends(get_db)):
    p=profile(db,u); r=db.get(Restaurant,rid)
    if not r: raise HTTPException(404,'Restaurant not found')
    rows=[]
    for d in db.query(Dish).filter_by(restaurant_id=rid).all():
        ok,why=allowed(d,p)
        if ok or include_ineligible: rows.append({'id':d.id,'name':d.name,'veg_type':d.veg_type,'jain_friendly':d.jain_friendly,'spice_level':d.spice_level,'allergens':d.allergens,'price':d.price,'prep_minutes':d.prep_minutes,'rating':d.rating,'eligible':ok,'restriction':why})
    return {'restaurant':{'id':r.id,'name':r.name,'city':r.city,'cuisine':r.cuisine,'rating':r.rating,'is_open':r.is_open},'dishes':rows}
@app.post('/api/cart/items')
def add_item(x:AddItem,u:User=Depends(current_user),db:Session=Depends(get_db)):
    p=profile(db,u); d=db.get(Dish,x.dish_id)
    if not d: raise HTTPException(404,'Dish not found')
    r=db.get(Restaurant,d.restaurant_id)
    if not r or not r.is_open: raise HTTPException(409,'Restaurant closed')
    ok,why=allowed(d,p)
    if not ok: raise HTTPException(422,f'Dish violates {why} restriction')
    c=db.query(Cart).filter_by(user_id=u.id,status='ACTIVE').order_by(Cart.created_at.desc()).first()
    if c and c.restaurant_id!=r.id: raise HTTPException(409,'Active cart is for another restaurant')
    if not c: c=Cart(user_id=u.id,restaurant_id=r.id); db.add(c); db.flush()
    i=db.query(CartItem).filter_by(cart_id=c.id,dish_id=d.id).first()
    new_quantity=(i.quantity if i else 0)+x.quantity
    if new_quantity>50: raise HTTPException(422,'Maximum quantity per dish is 50')
    if i: i.quantity=new_quantity
    else: db.add(CartItem(cart_id=c.id,dish_id=d.id,quantity=x.quantity,unit_price=d.price))
    db.flush()
    total=sum(row.quantity*row.unit_price for row in db.query(CartItem).filter_by(cart_id=c.id).all())
    if total>p.budget:
        db.rollback()
        raise HTTPException(422,f'Cart total ₹{total:.2f} would exceed your budget of ₹{p.budget:.2f}')
    db.commit()
    return cartdata(db,c)

@app.patch('/api/cart/items/{dish_id}')
def update_item_quantity(dish_id:str,x:AddItem,u:User=Depends(current_user),db:Session=Depends(get_db)):
    c=getcart(db,u)
    item=db.query(CartItem).filter_by(cart_id=c.id,dish_id=dish_id).first()
    if not item: raise HTTPException(404,'Cart item not found')
    p=profile(db,u)
    old_quantity=item.quantity
    item.quantity=x.quantity
    total=sum(row.quantity*row.unit_price for row in db.query(CartItem).filter_by(cart_id=c.id).all())
    if total>p.budget:
        db.rollback()
        raise HTTPException(422,f'Cart total ₹{total:.2f} would exceed your budget of ₹{p.budget:.2f}')
    db.commit()
    return cartdata(db,c)

@app.delete('/api/cart')
def clear_cart(u:User=Depends(current_user),db:Session=Depends(get_db)):
    c=db.query(Cart).filter_by(user_id=u.id,status='ACTIVE').order_by(Cart.created_at.desc()).first()
    if not c:
        return {'cart_id':None,'items':[],'total':0}
    db.query(CartItem).filter_by(cart_id=c.id).delete(synchronize_session=False)
    db.commit()
    return cartdata(db,c)
@app.get('/api/cart')
def view_cart(u:User=Depends(current_user),db:Session=Depends(get_db)):
    c=db.query(Cart).filter_by(user_id=u.id,status='ACTIVE').order_by(Cart.created_at.desc()).first(); return {'cart_id':None,'items':[],'total':0} if not c else cartdata(db,c)
@app.delete('/api/cart/items/{dish_id}')
def remove_item(dish_id:str,u:User=Depends(current_user),db:Session=Depends(get_db)):
    c=getcart(db,u); i=db.query(CartItem).filter_by(cart_id=c.id,dish_id=dish_id).first()
    if not i: raise HTTPException(404,'Cart item not found')
    db.delete(i); db.commit(); return cartdata(db,c)
@app.post('/api/orders/preview')
def preview(x:Preview,u:User=Depends(current_user),db:Session=Depends(get_db)): return preview_order(db,u,getcart(db,u,x.cart_id))
@app.post('/api/orders')
def create_order(x:Place,u:User=Depends(current_user),db:Session=Depends(get_db)): return place_order(db,u,x.confirmation_id,x.high_value_confirmed)


@app.get('/api/orders')
def list_orders(
    status: str | None = Query(None),
    search: str | None = Query(None, max_length=200),
    limit: int = Query(20, ge=1, le=100),
    offset: int = Query(0, ge=0),
    u: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    """
    Return the authenticated user's order history.
    Supported status filters: active, delivered, cancelled.
    """

    q = db.query(Order).filter(Order.user_id == u.id)

    status_filter = (status or '').strip().lower()

    active_statuses = [
        'PLACED',
        'ACCEPTED',
        'PREPARING',
        'OUT_FOR_DELIVERY',
    ]

    if status_filter == 'active':
        q = q.filter(Order.status.in_(active_statuses))
    elif status_filter == 'delivered':
        q = q.filter(Order.status == 'DELIVERED')
    elif status_filter == 'cancelled':
        q = q.filter(Order.status == 'CANCELLED')
    elif status_filter not in ('', 'all'):
        raise HTTPException(
            422,
            'Status must be all, active, delivered or cancelled'
        )

    orders = q.order_by(Order.created_at.desc()).all()

    # Search by order ID, restaurant name or ordered dish name.
    term = (search or '').strip().lower()

    if term:
        matched = []

        for order in orders:
            restaurant = db.get(Restaurant, order.restaurant_id)
            items = db.query(OrderItem).filter_by(
                order_id=order.id
            ).all()

            searchable = [
                order.id,
                restaurant.name if restaurant else '',
                *(item.dish_name for item in items),
            ]

            if any(term in str(value).lower() for value in searchable):
                matched.append(order)

        orders = matched

    total = len(orders)
    page_orders = orders[offset:offset + limit]

    results = []

    for order in page_orders:
        data = order_data(db, order)
        restaurant = db.get(Restaurant, order.restaurant_id)

        data['restaurant_name'] = (
            restaurant.name if restaurant else 'Unknown restaurant'
        )

        results.append(data)

    return {
        'orders': results,
        'total': total,
        'limit': limit,
        'offset': offset,
    }



@app.get('/api/orders/{oid}')
def track(oid:str,u:User=Depends(current_user),db:Session=Depends(get_db)):
    o=db.query(Order).filter_by(id=oid,user_id=u.id).first()
    if not o: raise HTTPException(404,'Order not found')
    data=order_data(db,o); data['history']=[{'status':h.status,'changed_at':h.changed_at.isoformat()} for h in db.query(StatusHistory).filter_by(order_id=oid).order_by(StatusHistory.changed_at).all()]; return data
@app.post('/api/orders/{oid}/cancel')
def cancel(oid:str,u:User=Depends(current_user),db:Session=Depends(get_db)):
    o=db.query(Order).filter_by(id=oid,user_id=u.id).first()
    if not o: raise HTTPException(404,'Order not found')
    if o.status not in ('PLACED','ACCEPTED'): raise HTTPException(409,'Order can no longer be cancelled')
    o.status='CANCELLED'; db.add(StatusHistory(order_id=oid,status='CANCELLED')); db.commit(); return order_data(db,o)
@app.post('/api/internal/simulator/advance')
def advance(secret:str=Query(...),db:Session=Depends(get_db)):
    if secret!=os.getenv('SIMULATOR_SECRET','dev-simulator-secret'): raise HTTPException(403,'Invalid simulator secret')
    states=['PLACED','ACCEPTED','PREPARING','OUT_FOR_DELIVERY','DELIVERED']; result=[]
    for o in db.query(Order).filter(Order.status.in_(states[:-1])).all():
        o.status=states[states.index(o.status)+1]; db.add(StatusHistory(order_id=o.id,status=o.status)); result.append(order_data(db,o))
    db.commit(); return {'advanced':result}
@app.get('/api/internal/stats')
def stats(db:Session=Depends(get_db)): return {'restaurants':db.query(Restaurant).count(),'dishes':db.query(Dish).count(),'users':db.query(User).count(),'orders':db.query(Order).count()}


# ============================================================
# AI CHAT ENDPOINT
# ============================================================

from app.agent import chat as agent_chat


@app.post("/api/chat")
async def chat_endpoint(
    x: ChatRequest,
    c: HTTPAuthorizationCredentials = Depends(bearer),
    u: User = Depends(current_user),
):
    """
    Authenticated Twiggy Genie conversational endpoint.
    """

    conversation_id = x.thread_id or str(uuid.uuid4())

    result = await agent_chat(
        bearer_token=c.credentials,
        message=x.message,
        thread_id=conversation_id,
    )

    return {
        "success": True,
        "response": result["response"],
        "thread_id": result["thread_id"],
        "message_count": result["message_count"],
    }



# ============================================================
# STREAMING AI CHAT ENDPOINT
# ============================================================

from app.agent import stream_chat


@app.post("/api/chat/stream")
async def stream_chat_endpoint(
    x: ChatRequest,
    c: HTTPAuthorizationCredentials = Depends(bearer),
    u: User = Depends(current_user),
):
    conversation_id = x.thread_id or str(uuid.uuid4())

    async def event_generator():
        try:
            async for event in stream_chat(
                bearer_token=c.credentials,
                message=x.message,
                thread_id=conversation_id
            ):
                yield (
                    "data: "
                    + json.dumps(event, ensure_ascii=False)
                    + "\n\n"
                )

        except Exception:
            # Avoid exposing internal credentials or stack traces.
            yield (
                "data: "
                + json.dumps({
                    "type": "error",
                    "message": "The assistant encountered an error."
                })
                + "\n\n"
            )

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no"
        }
    )
