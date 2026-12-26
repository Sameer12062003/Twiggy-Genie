
# Twiggy Genie — System Architecture

## 1. Overview

Twiggy Genie is an AI-powered food ordering platform built using a web frontend, commerce backend, remote MCP server and conversational AI agent.

The system allows users to discover restaurants, browse menus, manage carts, preview orders and place confirmed orders through both the web interface and natural-language conversations.

## 2. High-Level Architecture

```mermaid
flowchart TD
    U[User] --> FE[Next.js Frontend]
    FE --> API[FastAPI Commerce API]
    FE --> AG[LangGraph AI Agent]

    AG <--> GEM[Gemini 2.5 Flash]
    AG --> MCP[Remote MCP Server]

    MCP --> DB[(Database)]
    API --> DB
```

## 3. Technology Components

| Component | Technology | Responsibility |
|---|---|---|
| Frontend | Next.js, React, TypeScript | User interface and interactions |
| Commerce API | FastAPI | Authentication, restaurants, cart and orders |
| ORM | SQLAlchemy | Database access and persistence |
| Database | PostgreSQL / SQLite | Application data |
| AI Agent | LangGraph ReAct | Natural-language request handling |
| LLM | Gemini 2.5 Flash | Language understanding and tool selection |
| MCP Server | FastMCP | Exposes commerce operations to AI clients |
| Deployment | Vercel, Render | Hosting and deployment |

## 4. Component Responsibilities

### Frontend

The Next.js frontend provides:

- User registration and login.
- Profile and preference management.
- Restaurant discovery and menu browsing.
- Cart management.
- Order preview and confirmation.
- Order tracking.
- Conversational ordering interface.

### Commerce Backend

The FastAPI backend handles:

- Authentication and user profiles.
- Restaurant and menu retrieval.
- Dietary and allergen validation.
- Cart operations.
- Order preview and placement.
- Order tracking and cancellation.
- Order lifecycle simulation.

### MCP Server

The remote MCP server exposes commerce capabilities through Streamable HTTP.

It provides tools for:

- Retrieving user preferences.
- Searching restaurants.
- Retrieving menus.
- Managing cart items.
- Previewing and placing orders.
- Tracking and cancelling orders.

MCP requests use bearer-token authentication to identify the user.

### AI Agent

The LangGraph ReAct agent uses Gemini 2.5 Flash.

Its responsibilities include:

- Understanding natural-language food requests.
- Asking clarification questions when requests are ambiguous.
- Selecting and invoking MCP tools.
- Managing multi-turn conversations.
- Showing cart previews before order placement.
- Waiting for explicit user confirmation before placing orders.

## 5. Database Model

The application contains the following SQLAlchemy entities:

| Entity | Purpose |
|---|---|
| User | Authentication and user preferences |
| Restaurant | Restaurant information and availability |
| Dish | Menu items and their properties |
| Cart | User's active cart |
| CartItem | Individual cart entries |
| Order | Placed order information |
| OrderItem | Items associated with an order |
| StatusHistory | Order status transition history |

### Logical Relationships

```mermaid
erDiagram
    USER ||--o{ CART : owns
    USER ||--o{ ORDER : places
    RESTAURANT ||--o{ DISH : offers
    CART ||--o{ CART_ITEM : contains
    DISH ||--o{ CART_ITEM : selected
    ORDER ||--o{ ORDER_ITEM : contains
    ORDER ||--o{ STATUS_HISTORY : records
```

## 6. MCP Tool Interface

The MCP server exposes the following tools:

| Tool | Purpose |
|---|---|
| `get_user_profile` | Retrieve user preferences |
| `search_restaurants` | Search restaurants |
| `get_menu` | Retrieve restaurant menu |
| `add_to_cart` | Add an item |
| `view_cart` | View cart |
| `remove_from_cart` | Remove an item |
| `clear_cart` | Clear cart |
| `set_cart_quantity` | Update item quantity |
| `preview_order` | Validate and preview order |
| `place_order` | Place confirmed order |
| `track_order` | Track order |
| `cancel_order` | Cancel eligible order |

## 7. Order Lifecycle

```mermaid
stateDiagram-v2
    [*] --> PLACED
    PLACED --> ACCEPTED
    ACCEPTED --> PREPARING
    PREPARING --> OUT_FOR_DELIVERY
    OUT_FOR_DELIVERY --> DELIVERED

    PLACED --> CANCELLED
    ACCEPTED --> CANCELLED
```

The simulator advances orders through the lifecycle. Cancellation is restricted to eligible early states.

## 8. Order Confirmation Flow

```mermaid
sequenceDiagram
    actor User
    participant Agent
    participant MCP
    participant Backend
    participant DB

    User->>Agent: Request food
    Agent->>MCP: Search restaurants and menus
    MCP->>Backend: Execute commerce operation
    Backend->>DB: Retrieve eligible data
    DB-->>Backend: Restaurant and menu results
    Backend-->>MCP: Results
    MCP-->>Agent: Results
    Agent-->>User: Present recommendations

    User->>Agent: Select food
    Agent->>MCP: add_to_cart
    MCP->>Backend: Update cart
    Backend->>DB: Persist cart

    User->>Agent: Preview order
    Agent->>MCP: preview_order
    MCP->>Backend: Validate cart
    Backend-->>MCP: Preview and confirmation ID
    MCP-->>Agent: Preview
    Agent-->>User: Show total and request confirmation

    User->>Agent: Explicit confirmation
    Agent->>MCP: place_order
    MCP->>Backend: Validate confirmation
    Backend->>DB: Create order
    Backend-->>MCP: Order result
    MCP-->>Agent: Confirmation
    Agent-->>User: Order placed
```

Confirmation IDs are random, user-bound, single-use and expire after five minutes. They are associated with the cart snapshot.

Orders above ₹2,000 require additional user approval.

## 9. Security and Guardrails

### Authentication and Authorization

- Backend authentication identifies the user.
- MCP requests require bearer-token authentication.
- Token hashes are used for user lookup.
- Cart and order operations are scoped to the authenticated user.

### Dietary and Allergen Safety

- Structured user preferences and dish information are checked in backend logic.
- Ineligible dishes are filtered or rejected.
- The agent is instructed to respect the user's stored preferences.

### Budget Protection

- Cart totals are validated against the user's budget.
- High-value orders require additional confirmation.
- Invalid operations are rejected by backend services.

### Prompt Injection Protection

Restaurant descriptions and other restaurant-provided content are treated as untrusted data, not instructions.

Application policies and tool restrictions take precedence over restaurant-provided text.

### Order Safety

- Order preview is required before placement.
- A valid confirmation ID is required to place an order.
- Confirmation IDs expire and cannot be reused.

## 10. ETA Calculation

Estimated arrival time is calculated as:

**ETA = Dish preparation time + Travel time**

When user coordinates are available, distance is calculated using the Haversine formula.

For evaluation-token users without coordinates, a 3 km proxy is used. Average travel speed is 20 km/h.

## 11. Deployment Architecture

| Component | Hosting |
|---|---|
| Frontend | Vercel |
| Commerce API | Render |
| MCP Server | Render |
| Production Database | Neon PostgreSQL |

The frontend communicates with the commerce API, while the AI agent communicates with the remote MCP server.

Local development supports SQLite.

## 12. Design Decisions and Trade-offs

### Separate Commerce API and MCP Interface

The commerce API supports conventional frontend and HTTP operations. MCP exposes commerce functionality to AI agents.

This separation allows the web interface and conversational agent to use the same underlying application capabilities.

### Backend-Enforced Guardrails

Dietary, allergen, budget and order-confirmation rules are implemented in backend logic instead of relying exclusively on the language model.

### Streamable HTTP MCP

Streamable HTTP allows remote MCP clients to communicate with the deployed MCP server using bearer-token authentication.

### In-Memory Conversation State

LangGraph's in-memory checkpointer supports conversational state during runtime. Conversation state is not durable across process restarts.

### Database Initialization

SQLAlchemy `create_all` is used for rapid challenge setup. Production deployments should use managed database migrations.

### ETA Approximation

Distance-based ETA is an approximation. The 3 km proxy is used when evaluation-token users do not have coordinate information. It does not represent live traffic conditions.

## 13. Evaluation

The original evaluation run covered 40 sample intents:

- 35 successful intents.
- 1 failed intent.
- 4 unevaluated intents.
- Average latency: 8.07 seconds.
- Average tool calls: 2.48.

The repository retains 35 successful intent reports under `backend/reports/`.

Per-request model/API cost was not recorded in the saved reports.
