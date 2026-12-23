
'use client';

import {
  FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import {
  ArrowUp,
  Check,
  ChefHat,
  CircleHelp,
  Leaf,
  LoaderCircle,
  MapPin,
  Minus,
  Plus,
  Send,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Utensils,
  X,
} from 'lucide-react';

import { API_BASE, api, Cart, readSSE } from '@/lib/api';

type Profile = {
  diet: 'veg' | 'jain' | 'eggetarian' | 'nonveg';
  allergens: string[];
  city: string;
  budget: number;
};

type Message = {
  id: string;
  role: 'assistant' | 'user';
  content: string;
  tools?: string[];
  streaming?: boolean;
};

type Preview = {
  confirmation_id: string;
  expires_in_seconds: number;
  cart: Cart;
  estimated_eta_minutes: number;
  requires_additional_confirmation: boolean;
};

type OrderResponse = {
  id?: string;
  order_id?: string;
  status?: string;
  total?: number;
};

const starterPrompts = [
  'Find vegetarian food near me',
  'Show me Jain-friendly options',
  'I want something under ₹300',
  'Help me order a quick dinner',
];

const toolLabels: Record<string, string> = {
  search_restaurants: 'Finding restaurants',
  get_menu: 'Checking the menu',
  add_to_cart: 'Adding to your cart',
  view_cart: 'Reviewing your cart',
  preview_order: 'Preparing order summary',
  place_order: 'Placing your order',
  track_order: 'Tracking your order',
  cancel_order: 'Cancelling your order',
};

export default function Home() {
  const [token, setToken] = useState('');

  const [profile, setProfile] = useState<Profile>({
    diet: 'veg',
    allergens: [],
    city: 'Bengaluru',
    budget: 500,
  });

  const [ready, setReady] = useState(false);

  const [messages, setMessages] = useState<Message[]>([
    {
      id: 'welcome',
      role: 'assistant',
      content:
        'Hey there! I’m Genie, your food companion. Tell me what you’re craving, and I’ll find the right meal for you. ✨',
    },
  ]);

  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [activeTool, setActiveTool] = useState('');

  const [cart, setCart] = useState<Cart | null>(null);
  const [cartOpen, setCartOpen] = useState(false);

  const [preview, setPreview] = useState<Preview | null>(null);
  const [order, setOrder] = useState<OrderResponse | null>(null);

  const [error, setError] = useState('');
  const [setupOpen, setSetupOpen] = useState(false);
  const [allergenText, setAllergenText] = useState('');

  const [apiStatus, setApiStatus] = useState<
    'checking' | 'online' | 'offline'
  >('checking');

  const threadId = useRef(`genie-${Date.now()}`);
  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const refreshCart = useCallback(async (auth: string) => {
    try {
      const data = await api<Cart>('/api/cart', auth);
      setCart(data);
    } catch {
      setCart(null);
    }
  }, []);

  useEffect(() => {
    let saved = '';

    try {
      saved = localStorage.getItem('twiggy_token') || '';
    } catch {
      // Local storage may be unavailable.
    }

    if (saved) {
      setToken(saved);

      api<Profile>('/api/profile', saved)
        .then((p) => {
          setProfile({
            diet: p.diet || 'veg',
            allergens: p.allergens || [],
            city: p.city || 'Bengaluru',
            budget: p.budget || 500,
          });

          setReady(true);
          refreshCart(saved);
        })
        .catch(() => {
          setToken('');
          setSetupOpen(true);
        });
    } else {
      setSetupOpen(true);
    }

    api('/health')
      .then(() => setApiStatus('online'))
      .catch(() => setApiStatus('offline'));
  }, [refreshCart]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({
      behavior: 'smooth',
    });
  }, [messages, activeTool]);

  async function createSession(e: FormEvent) {
    e.preventDefault();
    setError('');

    try {
      const nextProfile = {
        ...profile,
        allergens: allergenText
          .split(',')
          .map((x) => x.trim())
          .filter(Boolean),
      };

      const data = await api<{ token: string }>(
        '/api/eval/token',
        undefined,
        {
          method: 'POST',
          body: JSON.stringify(nextProfile),
        },
      );

      setProfile(nextProfile);
      setToken(data.token);

      try {
        localStorage.setItem('twiggy_token', data.token);
      } catch {
        // Session remains usable without local storage.
      }

      setReady(true);
      setSetupOpen(false);

      await refreshCart(data.token);

      setMessages([
        {
          id: 'welcome',
          role: 'assistant',
          content: `Welcome to Twiggy Genie! Your ${nextProfile.diet} preferences are set for ${nextProfile.city}. What would you like to eat today? 🌿`,
        },
      ]);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not start your session.',
      );
    }
  }

  async function sendMessage(text = input) {
    const clean = text.trim();

    if (!clean || busy || !token) return;

    setInput('');
    setError('');
    setBusy(true);
    setActiveTool('');

    const userMsg: Message = {
      id: crypto.randomUUID(),
      role: 'user',
      content: clean,
    };

    const assistantId = crypto.randomUUID();

    setMessages((prev) => [
      ...prev,
      userMsg,
      {
        id: assistantId,
        role: 'assistant',
        content: '',
        tools: [],
        streaming: true,
      },
    ]);

    try {
      const response = await fetch(
        `${API_BASE}/api/chat/stream`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            message: clean,
            thread_id: threadId.current,
          }),
        },
      );

      await readSSE(response, (event) => {
        if (event.type === 'tool_start') {
          const name = String(event.tool || 'tool');

          setActiveTool(toolLabels[name] || name);

          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? {
                    ...m,
                    tools: [...(m.tools || []), name],
                  }
                : m,
            ),
          );
        }

        if (event.type === 'tool_end') {
          setActiveTool('');
        }

        if (event.type === 'token') {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? {
                    ...m,
                    content:
                      m.content + String(event.content || ''),
                  }
                : m,
            ),
          );
        }

        if (event.type === 'error') {
          throw new Error(
            String(event.message || 'Assistant error'),
          );
        }

        if (event.type === 'done') {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? { ...m, streaming: false }
                : m,
            ),
          );
        }
      });

      await refreshCart(token);
    } catch (err) {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? {
                ...m,
                content:
                  m.content ||
                  'I ran into a connection issue. Please try again.',
                streaming: false,
              }
            : m,
        ),
      );

      setError(
        err instanceof Error
          ? err.message
          : 'Something went wrong.',
      );
    } finally {
      setBusy(false);
      setActiveTool('');
      inputRef.current?.focus();
    }
  }

  async function changeQuantity(
    dishId: string,
    quantity: number,
  ) {
    if (!token) return;

    try {
      if (quantity <= 0) {
        await api(
          `/api/cart/items/${dishId}`,
          token,
          { method: 'DELETE' },
        );
      } else {
        await api('/api/cart/items', token, {
          method: 'POST',
          body: JSON.stringify({
            dish_id: dishId,
            quantity,
          }),
        });
      }

      await refreshCart(token);
      setPreview(null);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not update cart.',
      );
    }
  }

  async function checkout() {
    if (!token) return;

    setError('');

    try {
      const data = await api<Preview>(
        '/api/orders/preview',
        token,
        {
          method: 'POST',
          body: JSON.stringify({}),
        },
      );

      setPreview(data);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not preview order.',
      );
    }
  }

  async function placeOrder() {
    if (!token || !preview) return;

    setBusy(true);
    setError('');

    try {
      const data = await api<OrderResponse>(
        '/api/orders',
        token,
        {
          method: 'POST',
          body: JSON.stringify({
            confirmation_id: preview.confirmation_id,
            high_value_confirmed: true,
          }),
        },
      );

      setOrder({
        id: data.id || data.order_id,
        status: data.status,
        total: data.total,
      });

      setPreview(null);
      setCart(null);
      setCartOpen(false);

      setMessages((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          role: 'assistant',
          content: `Your order is placed! 🎉\n\nOrder **${data.id || data.order_id || ''}** is now **${data.status || 'PLACED'}**. Your estimated delivery time is ${preview.estimated_eta_minutes} minutes. You can ask me to track it anytime.`,
        },
      ]);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not place order.',
      );
    } finally {
      setBusy(false);
    }
  }

  const itemCount = useMemo(
    () =>
      cart?.items.reduce(
        (n, i) => n + i.quantity,
        0,
      ) || 0,
    [cart],
  );

  const formatted = (n: number) =>
    `₹${Math.round(n).toLocaleString('en-IN')}`;

  function renderMessage(content: string) {
    return content.split('\n').map((line, index) => {
      const parts = line.split(/(\*\*.*?\*\*)/g);

      return (
        <p key={index}>
          {parts.map((part, partIndex) => {
            if (
              part.startsWith('**') &&
              part.endsWith('**')
            ) {
              return (
                <strong key={partIndex}>
                  {part.slice(2, -2)}
                </strong>
              );
            }

            return part;
          })}
        </p>
      );
    });
  }

  return (
    <main className="app-shell">

      {/* Sidebar */}

      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">
            <Sparkles size={21} />
          </div>

          <div>
            <div className="brand-name">
              twiggy<span>genie</span>
            </div>

            <div className="brand-sub">
              YOUR FOOD COMPANION
            </div>
          </div>
        </div>

        <div className="side-label">YOUR SPACE</div>

        <button className="side-link active">
          <Sparkles size={17} />
          Genie chat
          <span className="live-dot" />
        </button>

        <button
          className="side-link"
          onClick={() => setCartOpen(true)}
        >
          <ShoppingBag size={17} />
          Your cart

          {itemCount > 0 && (
            <span className="count-pill">
              {itemCount}
            </span>
          )}
        </button>

        <div className="sidebar-spacer" />

        <div className="diet-card">
          <div className="diet-icon">
            <Leaf size={17} />
          </div>

          <div>
            <div className="diet-title">
              Your food profile
            </div>

            <div className="diet-meta">
              {profile.diet} · {profile.city}
            </div>

            <div className="diet-budget">
              Budget {formatted(profile.budget)}
            </div>
          </div>

          <button
            className="icon-btn"
            aria-label="Edit profile"
            onClick={() => setSetupOpen(true)}
          >
            <CircleHelp size={16} />
          </button>
        </div>

        <div className="side-footer">
          <span className={`status-dot ${apiStatus}`} />

          {apiStatus === 'online'
            ? 'Commerce API connected'
            : apiStatus === 'offline'
              ? 'API connection unavailable'
              : 'Checking API connection'}

          <span className="version">BETA</span>
        </div>
      </aside>

      {/* Main application */}

      <section className="main-panel">

        {/* Top navigation */}

        <header className="topbar">
          <div className="mobile-brand">
            <div className="brand-mark">
              <Sparkles size={17} />
            </div>
            twiggy<span>genie</span>
          </div>

          <div className="top-location">
            <MapPin size={15} />
            {profile.city}
            <span className="location-chevron">⌄</span>
          </div>

          <button
            className="cart-top"
            onClick={() => setCartOpen(true)}
          >
            <ShoppingBag size={16} />
            <span>Your cart</span>
            <b>{itemCount}</b>
          </button>
        </header>

        {/* Chat interface */}

        <div className="chat-wrap">

          <div className="chat-heading">
            <div className="genie-avatar">
              <Sparkles size={23} />
            </div>

            <div>
              <h1>
                Meet <em>Genie</em>
              </h1>

              <p>
                Your personal AI food companion
              </p>
            </div>

            <div className="secure-chip">
              <ShieldCheck size={13} />
              AI powered
            </div>
          </div>

          <div className="messages">

            <div className="date-divider">
              YOUR CONVERSATION
            </div>

            {messages.map((message) => (
              <div
                key={message.id}
                className={`message-row ${message.role}`}
              >
                {message.role === 'assistant' && (
                  <div className="message-avatar">
                    <Sparkles size={15} />
                  </div>
                )}

                <div
                  className={`message-bubble ${message.role}`}
                >
                  {message.tools &&
                    message.tools.length > 0 && (
                      <div className="tool-trace">
                        <Check size={12} />
                        Used: {message.tools
                          .map(
                            (tool) =>
                              toolLabels[tool] || tool,
                          )
                          .join(', ')}
                      </div>
                    )}

                  <div className="message-text">
                    {renderMessage(message.content)}

                    {message.streaming && (
                      <span className="typing-cursor" />
                    )}
                  </div>
                </div>
              </div>
            ))}

            {activeTool && (
              <div className="activity-line">
                <span className="activity-spinner" />
                {activeTool}...
              </div>
            )}

            <div ref={bottomRef} />
          </div>

          {/* Starter suggestions */}

          {messages.length === 1 && !busy && (
            <div className="suggestions">
              <div className="suggestion-caption">
                TRY ASKING GENIE
              </div>

              <div className="suggestion-grid">
                {starterPrompts.map((prompt) => (
                  <button
                    key={prompt}
                    onClick={() => sendMessage(prompt)}
                    disabled={!ready}
                  >
                    <Sparkles size={13} />
                    {prompt}
                    <ArrowUp size={12} />
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Errors */}

          {error && (
            <div className="error-banner">
              {error}

              <button
                onClick={() => setError('')}
                aria-label="Dismiss error"
              >
                <X size={14} />
              </button>
            </div>
          )}

          {/* Message composer */}

          <div className="composer-wrap">
            <form
              className="composer"
              onSubmit={(e) => {
                e.preventDefault();
                sendMessage();
              }}
            >
              <Sparkles
                size={17}
                className="composer-sparkle"
              />

              <input
                ref={inputRef}
                value={input}
                onChange={(e) =>
                  setInput(e.target.value)
                }
                placeholder="Tell Genie what you're craving..."
                disabled={!ready || busy}
              />

              <button
                type="submit"
                disabled={!ready || busy || !input.trim()}
                aria-label="Send message"
              >
                {busy ? (
                  <LoaderCircle
                    size={18}
                    className="spin"
                  />
                ) : (
                  <Send size={17} />
                )}
              </button>
            </form>

            <div className="composer-hint">
              <span>Genie</span> can help you discover,
              customise and order your next meal.
            </div>
          </div>
        </div>
      </section>

      {/* Cart drawer */}

      {cartOpen && (
        <div
          className="drawer-backdrop"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) {
              setCartOpen(false);
            }
          }}
        >
          <aside className="cart-drawer">
            <div className="drawer-head">
              <div>
                <div className="eyebrow">
                  YOUR SELECTION
                </div>

                <h2>
                  Your cart{' '}
                  <span>({itemCount} items)</span>
                </h2>
              </div>

              <button
                className="close-btn"
                onClick={() => {
                  setCartOpen(false);
                  setPreview(null);
                }}
                aria-label="Close cart"
              >
                <X size={18} />
              </button>
            </div>

            {!cart || cart.items.length === 0 ? (
              <div className="empty-cart">
                <div className="empty-icon">
                  <ShoppingBag size={27} />
                </div>

                <h3>Your cart is waiting</h3>

                <p>
                  Your next delicious meal is just a
                  conversation away. Ask Genie to find
                  something you will love.
                </p>

                <button
                  onClick={() => setCartOpen(false)}
                >
                  Explore with Genie
                </button>
              </div>
            ) : (
              <>
                <div className="cart-restaurant">
                  <ChefHat size={16} />
                  Restaurant: {cart.restaurant_id}
                </div>

                <div className="cart-items">
                  {cart.items.map((item) => (
                    <div
                      className="cart-item"
                      key={item.dish_id}
                    >
                      <div className="dish-symbol">
                        <Utensils size={17} />
                      </div>

                      <div className="cart-item-info">
                        <b>{item.name}</b>

                        <small>
                          {formatted(item.unit_price)} each
                        </small>

                        <div className="quantity-control">
                          <button
                            onClick={() =>
                              changeQuantity(
                                item.dish_id,
                                item.quantity - 1,
                              )
                            }
                            aria-label="Decrease quantity"
                          >
                            <Minus size={12} />
                          </button>

                          <span>{item.quantity}</span>

                          <button
                            onClick={() =>
                              changeQuantity(
                                item.dish_id,
                                item.quantity + 1,
                              )
                            }
                            aria-label="Increase quantity"
                          >
                            <Plus size={12} />
                          </button>
                        </div>
                      </div>

                      <strong>
                        {formatted(item.line_total)}
                      </strong>
                    </div>
                  ))}
                </div>

                <div className="bill">
                  <div>
                    <span>Item total</span>
                    <b>{formatted(cart.total)}</b>
                  </div>

                  <div>
                    <span>Delivery charges</span>
                    <b>Calculated at checkout</b>
                  </div>

                  <div className="bill-total">
                    <span>Subtotal</span>
                    <b>{formatted(cart.total)}</b>
                  </div>
                </div>

                {!preview ? (
                  <button
                    className="primary-btn checkout-btn"
                    onClick={checkout}
                    disabled={busy}
                  >
                    Review your order
                    <ArrowUp size={16} />
                  </button>
                ) : (
                  <div className="preview-card">
                    <div className="preview-title">
                      <ShieldCheck size={16} />
                      Order preview
                    </div>

                    <p>
                      Estimated delivery:{' '}
                      <b>
                        {preview.estimated_eta_minutes} minutes
                      </b>
                    </p>

                    <p>
                      Order total:{' '}
                      <b>
                        {formatted(
                          preview.cart.total,
                        )}
                      </b>
                    </p>

                    {preview.requires_additional_confirmation && (
                      <p className="warning">
                        Additional confirmation is required
                        for this order.
                      </p>
                    )}

                    <button
                      className="primary-btn"
                      onClick={placeOrder}
                      disabled={busy}
                    >
                      {busy
                        ? 'Placing order...'
                        : 'Confirm and place order'}
                      <Check size={16} />
                    </button>

                    <button
                      className="text-btn"
                      onClick={() => setPreview(null)}
                    >
                      Go back to cart
                    </button>
                  </div>
                )}
              </>
            )}
          </aside>
        </div>
      )}

      {/* Profile setup modal */}

      {setupOpen && (
        <div className="modal-backdrop">
          <form
            className="setup-modal"
            onSubmit={createSession}
          >
            <div className="modal-brand">
              <div className="brand-mark">
                <Sparkles size={20} />
              </div>

              <div>
                twiggy<em>genie</em>
              </div>
            </div>

            <div className="modal-copy">
              Let&apos;s personalise your food experience.
              Tell Genie what works best for you.
            </div>

            <label>
              FOOD PREFERENCE

              <select
                value={profile.diet}
                onChange={(e) =>
                  setProfile({
                    ...profile,
                    diet: e.target.value as Profile['diet'],
                  })
                }
              >
                <option value="veg">
                  Vegetarian
                </option>

                <option value="jain">
                  Jain
                </option>

                <option value="eggetarian">
                  Eggetarian
                </option>

                <option value="nonveg">
                  Non-vegetarian
                </option>
              </select>
            </label>

            <label>
              YOUR CITY

              <select
                value={profile.city}
                onChange={(e) =>
                  setProfile({
                    ...profile,
                    city: e.target.value,
                  })
                }
              >
                <option>Bengaluru</option>
                <option>Mumbai</option>
                <option>Delhi</option>
                <option>Hyderabad</option>
                <option>Chennai</option>
                <option>Pune</option>
              </select>
            </label>

            <label>
              YOUR FOOD BUDGET

              <div className="budget-input">
                <span>₹</span>

                <input
                  type="number"
                  min="1"
                  value={profile.budget}
                  onChange={(e) =>
                    setProfile({
                      ...profile,
                      budget: Number(e.target.value),
                    })
                  }
                  required
                />
              </div>
            </label>

            <label>
              ALLERGIES
              <span className="optional">
                {' '}
                (optional, comma separated)
              </span>

              <input
                type="text"
                value={allergenText}
                onChange={(e) =>
                  setAllergenText(e.target.value)
                }
                placeholder="e.g. peanuts, dairy"
              />
            </label>

            {error && (
              <div className="modal-error">
                {error}
              </div>
            )}

            <button
              className="primary-btn"
              type="submit"
              disabled={busy}
            >
              {busy
                ? 'Setting up your Genie...'
                : 'Start my food journey'}
              <ArrowUp size={16} />
            </button>

            <div className="privacy-note">
              <ShieldCheck size={13} />
              Your food preferences help Genie
              personalise recommendations.
            </div>
          </form>
        </div>
      )}

      {/* Order confirmation toast */}

      {order && (
        <div className="order-toast">
          <div className="order-check">
            <Check size={18} />
          </div>

          <div>
            <b>Order placed successfully!</b>

            <span>
              {order.id || 'Order'} · {order.status || 'PLACED'}
            </span>
          </div>

          <button
            onClick={() => setOrder(null)}
            aria-label="Dismiss notification"
          >
            <X size={15} />
          </button>
        </div>
      )}

    </main>
  );
}
