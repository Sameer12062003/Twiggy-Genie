
export const API_BASE = (
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000'
).replace(/\/$/, '');

export type CartItem = {
  dish_id: string;
  name: string;
  quantity: number;
  unit_price: number;
  line_total: number;
};

export type Cart = {
  cart_id: string;
  restaurant_id: string;
  status: string;
  items: CartItem[];
  total: number;
};

// ============================================
// AUTHENTICATION TYPES
// ============================================

export type AuthProfile = {
  diet: 'veg' | 'jain' | 'eggetarian' | 'nonveg';
  allergens: string[];
  city: string;
  budget: number;
};

export type SignupPayload = AuthProfile & {
  email: string;
  password: string;
  address?: string | null;
  lat?: number | null;
  lng?: number | null;
};

export type LoginPayload = {
  email: string;
  password: string;
};

export type AuthResponse = {
  token: string;
};

// ============================================
// ORDER HISTORY TYPES
// ============================================

export type OrderStatus =
  | 'PLACED'
  | 'ACCEPTED'
  | 'PREPARING'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'CANCELLED';

export type OrderHistoryFilter =
  | 'all'
  | 'active'
  | 'delivered'
  | 'cancelled';

export type OrderHistoryItem = {
  dish_id: string;
  name: string;
  quantity: number;
  unit_price: number;
};

export type OrderHistoryOrder = {
  order_id: string;
  restaurant_id: string;
  restaurant_name: string;
  status: OrderStatus;
  total: number;
  created_at: string;
  items: OrderHistoryItem[];
};

export type OrderHistoryResponse = {
  orders: OrderHistoryOrder[];
  total: number;
  limit: number;
  offset: number;
};

// ============================================
// GENERIC API REQUEST HANDLER
// ============================================

export async function api<T>(
  path: string,
  token?: string,
  init: RequestInit = {},
): Promise<T> {
  const headers = new Headers(init.headers);

  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const response = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers,
    cache: 'no-store',
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    const detail =
      data?.detail ||
      data?.message ||
      `Request failed (${response.status})`;

    throw new Error(
      typeof detail === 'string'
        ? detail
        : JSON.stringify(detail),
    );
  }

  return data as T;
}

// ============================================
// AUTHENTICATION API
// ============================================

export async function registerUser(
  payload: SignupPayload,
): Promise<AuthResponse> {
  return api<AuthResponse>(
    '/api/auth/signup',
    undefined,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  );
}

export async function loginUser(
  payload: LoginPayload,
): Promise<AuthResponse> {
  return api<AuthResponse>(
    '/api/auth/login',
    undefined,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  );
}

// ============================================
// ORDER HISTORY API
// ============================================

export async function getOrders(
  token: string,
  options: {
    status?: OrderHistoryFilter;
    search?: string;
    limit?: number;
    offset?: number;
  } = {},
): Promise<OrderHistoryResponse> {
  const params = new URLSearchParams();

  if (options.status && options.status !== 'all') {
    params.set('status', options.status);
  }

  if (options.search?.trim()) {
    params.set('search', options.search.trim());
  }

  params.set('limit', String(options.limit ?? 20));
  params.set('offset', String(options.offset ?? 0));

  return api<OrderHistoryResponse>(
    `/api/orders?${params.toString()}`,
    token,
  );
}

// ============================================
// SERVER-SENT EVENTS (AI CHAT STREAMING)
// ============================================

export async function readSSE(
  response: Response,
  onEvent: (event: Record<string, unknown>) => void,
): Promise<void> {
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));

    throw new Error(
      body?.detail ||
      body?.message ||
      `Chat request failed (${response.status})`,
    );
  }

  if (!response.body) {
    throw new Error(
      'Streaming is not supported by this browser.',
    );
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();

  let buffer = '';

  try {
    while (true) {
      const { value, done } = await reader.read();

      if (done) {
        break;
      }

      buffer += decoder.decode(value, {
        stream: true,
      });

      const chunks = buffer.split('\n\n');

      buffer = chunks.pop() || '';

      for (const chunk of chunks) {
        const line = chunk
          .split('\n')
          .find((item) => item.startsWith('data: '));

        if (!line) {
          continue;
        }

        let parsed: Record<string, unknown>;

        try {
          parsed = JSON.parse(
            line.slice(6),
          ) as Record<string, unknown>;
        } catch {
          continue;
        }

        // Keep callback errors separate from JSON parsing errors.
        // This allows backend error events to reach the caller.
        onEvent(parsed);
      }
    }

    // Process any remaining event when the stream closes.
    if (buffer.trim()) {
      const line = buffer
        .split('\n')
        .find((item) => item.startsWith('data: '));

      if (line) {
        let parsed: Record<string, unknown>;

        try {
          parsed = JSON.parse(
            line.slice(6),
          ) as Record<string, unknown>;
        } catch {
          return;
        }

        onEvent(parsed);
      }
    }
  } finally {
    reader.releaseLock();
  }
}
