# Twiggy Genie frontend

Next.js app for the Twiggy Genie AI food-ordering assistant.

## Setup

1. Extract this folder into the root of the `Twiggy-Genie` repository. The result should be `Twiggy-Genie/frontend/`.
2. In the frontend folder, copy `.env.example` to `.env.local` and set `NEXT_PUBLIC_API_URL` to the FastAPI backend URL.
3. Install and run:

```bash
npm install
npm run dev
```

Open port 3000.

## Backend requirements

The FastAPI service should be running and expose:
- `POST /api/eval/token`
- `GET /api/profile`
- `GET /api/cart`
- `POST /api/cart/items`
- `DELETE /api/cart/items/{dish_id}`
- `POST /api/orders/preview`
- `POST /api/orders`
- `POST /api/chat/stream`
- `GET /health`

The backend CORS allowlist must include the frontend origin. In Codespaces, set `CORS_ORIGINS` to the forwarded port 3000 URL (or a comma-separated list including it), then restart the backend.

## Notes

- The app creates a guest evaluation token using the selected food profile.
- The bearer token is stored in browser localStorage for the current browser session.
- Chat uses Server-Sent Events from `/api/chat/stream` and displays MCP tool activity.
- The backend remains authoritative for dietary, allergy, budget, confirmation, and order guardrails.
