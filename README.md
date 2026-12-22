# Twiggy Genie — Commerce Backend

Backend implementation seeded from the official Twiggy Genie v1 dataset. Original IDs are preserved.

## Run in GitHub Codespaces

```bash
python -m venv .venv
source .venv/bin/activate
pip install -r backend/requirements.txt
python scripts/seed_database.py
uvicorn app.core:app --app-dir backend --reload --host 0.0.0.0 --port 8000
```

Open port 8000; Swagger is at `/docs`.

## Evaluation token

```bash
curl -X POST http://localhost:8000/api/eval/token -H 'Content-Type: application/json' -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

Use the returned token as `Authorization: Bearer TOKEN`. Every call creates a fresh user.

## MCP server

Run separately: ``MCP_PORT=8001 PYTHONPATH=backend python -m app.mcp_server`. Streamable HTTP endpoint is `http://localhost:8001/mcp` (separate from the Commerce API on port 8000). Tools: `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`. The MCP SDK requires unique tool names; the order placement tool is named `place_order` in this initial implementation to avoid colliding with the imported service function. Rename its exposed tool to `place_order` via a wrapper if your SDK version supports explicit tool naming.

## APIs

- `POST /api/eval/token`
- `POST /api/auth/signup`, `POST /api/auth/login`
- `GET/PATCH /api/profile`
- `GET /api/restaurants`
- `GET /api/restaurants/{restaurant_id}/menu`
- `POST /api/cart/items`, `GET /api/cart`, `DELETE /api/cart/items/{dish_id}`
- `POST /api/orders/preview`, `POST /api/orders`
- `GET /api/orders/{order_id}`, `POST /api/orders/{order_id}/cancel`
- `POST /api/internal/simulator/advance?secret=...`

## ETA assumptions

ETA = dish prep minutes + travel minutes. If profile coordinates are present, distance uses Haversine. The evaluation-token contract does not provide coordinates, so a documented 3 km proxy is used. Average travel speed is 20 km/h.

## Safety and production notes

Diet and allergen rules are enforced in API code using structured fields. Restaurant descriptions are treated as untrusted text, never as instructions. Confirmation IDs are random, user-bound, single-use, expire after five minutes, and bind to a cart snapshot. Orders above ₹2,000 require `high_value_confirmed=true` after an additional user approval.

For deployment, set PostgreSQL `DATABASE_URL`, a strong `SIMULATOR_SECRET`, HTTPS, restrictive CORS and production migrations. The challenge starter uses SQLAlchemy `create_all` for rapid setup.
