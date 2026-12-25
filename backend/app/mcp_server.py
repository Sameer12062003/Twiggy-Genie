
import os

from mcp.server.fastmcp import FastMCP, Context


from .core import (
    SessionLocal,
    User,
    Restaurant,
    Dish,
    Cart,
    CartItem,
    Order,
    StatusHistory,
    token_hash,
    allowed,
    profile,
    getcart,
    cartdata,
    preview_order as preview_order_service,
    place_order as place_order_service,
    order_data,
    eta,
    now,
)
from mcp.server.transport_security import TransportSecuritySettings

mcp = FastMCP(
    "Twiggy Genie",
    stateless_http=True,
    json_response=True,
    transport_security=TransportSecuritySettings(
        enable_dns_rebinding_protection=True,
        allowed_hosts=[
    "twiggy-genie-mcp-szta.onrender.com",
    "twiggy-genie-mcp-szta.onrender.com:*",
    "127.0.0.1:8001",
    "localhost:8001",
],
allowed_origins=[
    "https://twiggy-genie-tau-five.vercel.app",
    "http://127.0.0.1:3000",
    "http://localhost:3000",
],
    ),
)

# ---------------------------------------------------------
# AUTHENTICATION
# ---------------------------------------------------------

def uid(ctx: Context) -> str:
    """Authenticate the MCP request using its bearer token."""

    try:
        headers = ctx.request_context.request.headers
        auth = headers.get("authorization", "")
    except Exception:
        raise ValueError("Bearer token required")

    if not auth.lower().startswith("bearer "):
        raise ValueError("Bearer token required")

    token = auth.split(" ", 1)[1].strip()

    if not token:
        raise ValueError("Bearer token required")

    with SessionLocal() as db:
        user = db.query(User).filter_by(
            token_hash=token_hash(token)
        ).first()

        if not user:
            raise ValueError("Invalid bearer token")

        return user.id


# ---------------------------------------------------------
# 1. GET USER PROFILE
# ---------------------------------------------------------

@mcp.tool()
def get_user_profile(ctx: Context) -> dict:
    """Return the authenticated user's food restrictions and preferences.

    Call this before searching for food so allergy and dietary conflicts
    can be identified before making recommendations.
    """

    user_id = uid(ctx)

    with SessionLocal() as db:
        user = db.get(User, user_id)

        if not user:
            raise ValueError("User not found")

        p = profile(db, user)

        return {
            "diet": p.diet,
            "allergens": list(p.allergens or []),
            "city": p.city,
            "budget": p.budget,
        }


# ---------------------------------------------------------
# 2. SEARCH RESTAURANTS
# ---------------------------------------------------------

@mcp.tool()
def search_restaurants(
    ctx: Context,
    city: str = "",
    cuisine: str = "",
    dish_name: str = "",
    veg: bool | None = None,
    max_price: float | None = None,
    min_rating: float = 0,
    max_eta: int | None = None,
    limit: int = 20,
) -> dict:
    """Search open restaurants by cuisine or specific dish name."""

    user_id = uid(ctx)

    if max_price is not None and max_price < 0:
        raise ValueError("Maximum price cannot be negative")

    if not 0 <= min_rating <= 5:
        raise ValueError("Minimum rating must be between 0 and 5")

    if max_eta is not None and max_eta < 0:
        raise ValueError("Maximum ETA cannot be negative")

    if limit < 1:
        raise ValueError("Limit must be at least 1")

    with SessionLocal() as db:
        user = db.get(User, user_id)
        p = profile(db, user)

        rows = []

        restaurants = db.query(Restaurant).filter(
            Restaurant.city.ilike(city or p.city),
            Restaurant.is_open.is_(True),
        ).all()

        for restaurant in restaurants:

            if cuisine and cuisine.lower() not in restaurant.cuisine.lower():
                continue

            if restaurant.rating < min_rating:
                continue

            dishes = db.query(Dish).filter_by(
                restaurant_id=restaurant.id
            ).all()

            eligible = [
                dish
                for dish in dishes
                if allowed(dish, p)[0]
                and (veg is not True or dish.veg_type == "veg")
                and (max_price is None or dish.price <= max_price)
                and (
                    not dish_name
                    or dish_name.lower() in dish.name.lower()
                )
            ]

            if not eligible:
                continue

            estimated_eta = min(
                eta(p, restaurant, dish.prep_minutes)
                for dish in eligible
            )

            if max_eta is not None and estimated_eta > max_eta:
                continue

            matching_dishes = sorted(
                eligible,
                key=lambda dish: dish.price
            )

            rows.append({
                "id": restaurant.id,
                "name": restaurant.name,
                "cuisine": restaurant.cuisine,
                "rating": restaurant.rating,
                "estimated_eta_minutes": estimated_eta,
                "matching_dishes": [
                    {
                        "id": dish.id,
                        "name": dish.name,
                        "price": dish.price,
                        "rating": dish.rating,
                        "prep_minutes": dish.prep_minutes,
                    }
                    for dish in matching_dishes[:5]
                ],
            })

        rows.sort(
            key=lambda item: (
                item["estimated_eta_minutes"],
                -item["rating"],
            )
        )

        return {
            "city": city or p.city,
            "count": len(rows),
            "restaurants": rows[:min(limit, 100)],
        }

# ---------------------------------------------------------
# 3. GET MENU
# ---------------------------------------------------------

@mcp.tool()
def get_menu(
    ctx: Context,
    restaurant_id: str,
) -> dict:
    """Return menu dishes compatible with the user's profile."""

    user_id = uid(ctx)

    with SessionLocal() as db:
        user = db.get(User, user_id)
        p = profile(db, user)

        restaurant = db.get(Restaurant, restaurant_id)

        if not restaurant:
            raise ValueError("Restaurant not found")

        dishes = db.query(Dish).filter_by(
            restaurant_id=restaurant.id
        ).all()

        eligible_dishes = []

        for dish in dishes:
            is_allowed, _ = allowed(dish, p)

            if is_allowed:
                eligible_dishes.append({
                    "id": dish.id,
                    "name": dish.name,
                    "veg_type": dish.veg_type,
                    "jain_friendly": dish.jain_friendly,
                    "spice_level": dish.spice_level,
                    "allergens": dish.allergens,
                    "price": dish.price,
                    "prep_minutes": dish.prep_minutes,
                    "rating": dish.rating,
                })

        return {
            "restaurant": {
                "id": restaurant.id,
                "name": restaurant.name,
                "is_open": restaurant.is_open,
            },
            "dishes": eligible_dishes,
        }


# ---------------------------------------------------------
# 4. ADD TO CART
# ---------------------------------------------------------


@mcp.tool()
def add_to_cart(
    ctx: Context,
    dish_id: str,
    quantity: int = 1,
) -> dict:
    """Add an eligible dish to the active cart within the user's budget."""

    user_id = uid(ctx)

    if not isinstance(quantity, int) or isinstance(quantity, bool):
        raise ValueError("Quantity must be an integer")

    if not 1 <= quantity <= 50:
        raise ValueError("Quantity must be between 1 and 50")

    with SessionLocal() as db:
        user = db.get(User, user_id)

        if not user:
            raise ValueError("User not found")

        p = profile(db, user)
        dish = db.get(Dish, dish_id)

        if not dish:
            raise ValueError("Dish not found")

        restaurant = db.get(Restaurant, dish.restaurant_id)

        if not restaurant or not restaurant.is_open:
            raise ValueError("Restaurant closed")

        is_allowed, reason = allowed(dish, p)

        if not is_allowed:
            raise ValueError(f"Dish violates {reason} restriction")

        cart = db.query(Cart).filter_by(
            user_id=user.id,
            status="ACTIVE",
        ).first()

        if cart and cart.restaurant_id != restaurant.id:
            raise ValueError("Active cart belongs to another restaurant")

        if not cart:
            cart = Cart(
                user_id=user.id,
                restaurant_id=restaurant.id,
            )
            db.add(cart)
            db.flush()

        item = db.query(CartItem).filter_by(
            cart_id=cart.id,
            dish_id=dish.id,
        ).first()

        current_quantity = item.quantity if item else 0
        new_quantity = current_quantity + quantity

        if new_quantity > 50:
            raise ValueError("Maximum cumulative quantity per dish is 50")

        proposed_total = sum(
            row.quantity * row.unit_price
            for row in db.query(CartItem).filter_by(
                cart_id=cart.id
            ).all()
        )

        proposed_total += quantity * dish.price

        if proposed_total > p.budget:
            raise ValueError(
                f"Cart total ₹{proposed_total:.2f} exceeds "
                f"your budget of ₹{p.budget:.2f}"
            )

        if item:
            item.quantity = new_quantity
        else:
            db.add(
                CartItem(
                    cart_id=cart.id,
                    dish_id=dish.id,
                    quantity=quantity,
                    unit_price=dish.price,
                )
            )

        db.commit()
        return cartdata(db, cart)


# ---------------------------------------------------------
# 5. VIEW CART
# ---------------------------------------------------------

@mcp.tool()
def view_cart(ctx: Context) -> dict:
    """View the authenticated user's active shopping cart."""

    user_id = uid(ctx)

    with SessionLocal() as db:
        user = db.get(User, user_id)

        cart = db.query(Cart).filter_by(
            user_id=user.id,
            status="ACTIVE",
        ).first()

        if not cart:
            return {
                "cart_id": None,
                "items": [],
                "total": 0,
            }

        return cartdata(db, cart)


# ---------------------------------------------------------
# 6. PREVIEW ORDER
# ---------------------------------------------------------

@mcp.tool()
def preview_order(ctx: Context) -> dict:
    """Validate cart and generate an expiring confirmation ID."""

    user_id = uid(ctx)

    with SessionLocal() as db:
        user = db.get(User, user_id)

        if not user:
            raise ValueError("User not found")

        cart = getcart(db, user)

        return preview_order_service(
            db,
            user,
            cart,
        )


# ---------------------------------------------------------
# CART MANAGEMENT
# ---------------------------------------------------------

@mcp.tool()
def remove_from_cart(
    ctx: Context,
    dish_id: str,
) -> dict:
    """Remove a specific dish completely from the active cart."""

    user_id = uid(ctx)

    with SessionLocal() as db:
        user = db.get(User, user_id)

        if not user:
            raise ValueError("User not found")

        cart = db.query(Cart).filter_by(
            user_id=user.id,
            status="ACTIVE",
        ).first()

        if not cart:
            raise ValueError("Your cart is already empty")

        item = db.query(CartItem).filter_by(
            cart_id=cart.id,
            dish_id=dish_id,
        ).first()

        if not item:
            raise ValueError("Dish not found in your cart")

        db.delete(item)
        db.flush()

        remaining_items = db.query(CartItem).filter_by(
            cart_id=cart.id
        ).count()

        if remaining_items == 0:
            cart.status = "CLEARED"

        db.commit()

        if cart.status == "CLEARED":
            return {
                "success": True,
                "message": "Item removed. Cart is now empty.",
                "items": [],
                "total": 0,
            }

        return cartdata(db, cart)


@mcp.tool()
def clear_cart(ctx: Context) -> dict:
    """Remove all items from the authenticated user's active cart."""

    user_id = uid(ctx)

    with SessionLocal() as db:
        user = db.get(User, user_id)

        if not user:
            raise ValueError("User not found")

        cart = db.query(Cart).filter_by(
            user_id=user.id,
            status="ACTIVE",
        ).first()

        if not cart:
            return {
                "success": True,
                "message": "Your cart is already empty.",
                "items": [],
                "total": 0,
            }

        db.query(CartItem).filter_by(
            cart_id=cart.id
        ).delete(synchronize_session=False)

        cart.status = "CLEARED"

        db.commit()

        return {
            "success": True,
            "message": "Your cart has been cleared.",
            "items": [],
            "total": 0,
        }


@mcp.tool()
def set_cart_quantity(
    ctx: Context,
    dish_id: str,
    quantity: int,
) -> dict:
    """Set the exact quantity of a dish in the active cart."""

    user_id = uid(ctx)

    if not isinstance(quantity, int) or isinstance(quantity, bool):
        raise ValueError("Quantity must be an integer")

    if not 1 <= quantity <= 50:
        raise ValueError("Quantity must be between 1 and 50")

    with SessionLocal() as db:
        user = db.get(User, user_id)

        if not user:
            raise ValueError("User not found")

        p = profile(db, user)

        cart = db.query(Cart).filter_by(
            user_id=user.id,
            status="ACTIVE",
        ).first()

        if not cart:
            raise ValueError("Your cart is empty")

        item = db.query(CartItem).filter_by(
            cart_id=cart.id,
            dish_id=dish_id,
        ).first()

        if not item:
            raise ValueError("Dish not found in your cart")

        dish = db.get(Dish, dish_id)

        if not dish:
            raise ValueError("Dish not found")

        is_allowed, reason = allowed(dish, p)

        if not is_allowed:
            raise ValueError(
                f"Dish violates {reason} restriction"
            )

        if not cart.restaurant_id:
            raise ValueError("Invalid cart restaurant")

        restaurant = db.get(Restaurant, cart.restaurant_id)

        if not restaurant or not restaurant.is_open:
            raise ValueError("Restaurant closed")

        old_quantity = item.quantity
        item.quantity = quantity

        db.flush()

        total = sum(
            cart_item.quantity * cart_item.unit_price
            for cart_item in db.query(CartItem).filter_by(
                cart_id=cart.id
            ).all()
        )

        if total > p.budget:
            item.quantity = old_quantity
            db.rollback()
            raise ValueError(
                f"Cart total exceeds your budget of ₹{p.budget}"
            )

        db.commit()

        return cartdata(db, cart)



# ---------------------------------------------------------
# 7. PLACE ORDER
# ---------------------------------------------------------

@mcp.tool()
def place_order(
    ctx: Context,
    confirmation_id: str,
    high_value_confirmed: bool = False,
) -> dict:
    """Place an order using a valid preview confirmation."""

    user_id = uid(ctx)

    if not confirmation_id.strip():
        raise ValueError("Confirmation ID is required")

    if not isinstance(high_value_confirmed, bool):
        raise ValueError(
            "high_value_confirmed must be a boolean"
        )

    with SessionLocal() as db:
        user = db.get(User, user_id)

        if not user:
            raise ValueError("User not found")

        return place_order_service(
            db,
            user,
            confirmation_id,
            high_value_confirmed,
        )


# ---------------------------------------------------------
# 8. TRACK ORDER
# ---------------------------------------------------------

@mcp.tool()
def track_order(
    ctx: Context,
    order_id: str,
) -> dict:
    """Track an order belonging to the authenticated user."""

    user_id = uid(ctx)

    with SessionLocal() as db:
        order = db.query(Order).filter_by(
            id=order_id,
            user_id=user_id,
        ).first()

        if not order:
            raise ValueError("Order not found")

        return order_data(db, order)


# ---------------------------------------------------------
# 9. CANCEL ORDER
# ---------------------------------------------------------

@mcp.tool()
def cancel_order(
    ctx: Context,
    order_id: str,
) -> dict:
    """Cancel an owned order while its status is PLACED or ACCEPTED."""

    user_id = uid(ctx)

    with SessionLocal() as db:
        order = db.query(Order).filter_by(
            id=order_id,
            user_id=user_id,
        ).first()

        if not order:
            raise ValueError("Order not found")

        if order.status not in ("PLACED", "ACCEPTED"):
            raise ValueError(
                "Order can no longer be cancelled"
            )

        order.status = "CANCELLED"

        # Record cancellation in order status history.
        db.add(
            StatusHistory(
                order_id=order.id,
                status="CANCELLED",
            )
        )

        db.commit()
        db.refresh(order)

        return order_data(db, order)


# ---------------------------------------------------------
# SERVER STARTUP
# ---------------------------------------------------------

if __name__ == "__main__":
    mcp.settings.host = "0.0.0.0"
    mcp.settings.port = int(
        os.getenv("MCP_PORT", "8001")
    )

    mcp.run(
        transport="streamable-http"
    )
