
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
