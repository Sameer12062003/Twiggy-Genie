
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
  estimated_eta_minutes?: number;
};

const orderStages = [
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
];

const foodCategories = [
  {
    name: 'South Indian',
    note: 'Comforting classics',
    prompt: 'Find highly rated South Indian vegetarian food near me',
    image: 'https://images.unsplash.com/photo-1630383249896-424e482df921?auto=format&fit=crop&w=720&q=85',
  },
  {
    name: 'North Indian',
    note: 'Rich & flavourful',
    prompt: 'Find North Indian food near me under my budget',
    image: 'https://images.unsplash.com/photo-1585937421612-70a008356fbe?auto=format&fit=crop&w=720&q=85',
  },
  {
    name: 'Biryani',
    note: 'Aromatic favourites',
    prompt: 'Show me the best biryani options available near me',
    image: 'https://images.unsplash.com/photo-1633945274405-b6c8069047b0?auto=format&fit=crop&w=720&q=85',
  },
  {
    name: 'Healthy bowls',
    note: 'Fresh & balanced',
    prompt: 'Find healthy vegetarian bowls and meals near me',
    image: 'https://images.unsplash.com/photo-1512621776951-a57141f2eefd?auto=format&fit=crop&w=720&q=85',
  },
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
  const [additionalConfirmed, setAdditionalConfirmed] = useState(false);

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

  useEffect(() => {
    const checkApi = () => {
      api('/health')
        .then(() => setApiStatus('online'))
        .catch(() => setApiStatus('offline'));
    };

    window.addEventListener('focus', checkApi);
    return () => window.removeEventListener('focus', checkApi);
  }, []);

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

    // If the user asks to track their latest order, pass its exact ID to the agent.
    // This avoids relying solely on model memory for order identification.
    const trackingIntent = /\b(track|status|where is|update on)\b.*\b(order|delivery|it)\b|^track\s*(my\s*)?(order|it)?\s*$/i.test(clean);
    const messageForAgent =
      trackingIntent && order?.id
        ? `${clean} (My latest order ID is ${order.id}. Please call track_order for this exact order.)`
        : clean;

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
            message: messageForAgent,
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
        await api(`/api/cart/items/${dishId}`, token, {
          method: 'PATCH',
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
      setAdditionalConfirmed(false);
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
            high_value_confirmed: preview.requires_additional_confirmation
              ? additionalConfirmed
              : false,
          }),
        },
      );

      setOrder({
        id: data.id || data.order_id,
        status: data.status || 'PLACED',
        total: data.total ?? preview.cart.total,
        estimated_eta_minutes: preview.estimated_eta_minutes,
      });

      setAdditionalConfirmed(false);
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

  const currentOrderStage = orderStages.indexOf(
    (order?.status || 'PLACED').toUpperCase(),
  );

  function renderMessage(content: string) {
    return content.split('\n').map((line, index) => {
      const trimmed = line.trim();
      if (!trimmed) return <div className="message-spacer" key={index} />;

      const isBullet = /^[-•]\s+/.test(trimmed);
      const isNumbered = /^\d+[.)]\s+/.test(trimmed);
      const isHeading = /^\*\*[^*].*\*\*$/.test(trimmed) && trimmed.length < 90;
      const cleanLine = isBullet
        ? trimmed.replace(/^[-•]\s+/, '')
        : isNumbered
          ? trimmed.replace(/^\d+[.)]\s+/, '')
          : isHeading
            ? trimmed.slice(2, -2)
            : line;

      const parts = cleanLine.split(/(\*\*.*?\*\*)/g);
      const formatted = parts.map((part, partIndex) => {
        if (part.startsWith('**') && part.endsWith('**')) {
          return <strong key={partIndex}>{part.slice(2, -2)}</strong>;
        }
        return part;
      });

      if (isHeading) {
        return <h3 className="message-heading" key={index}>{formatted}</h3>;
      }

      return (
        <p
          key={index}
          className={[
            isBullet ? 'message-bullet' : '',
            isNumbered ? 'message-numbered' : '',
          ].filter(Boolean).join(' ')}
        >
          {isBullet && <span className="bullet-mark">•</span>}
          {isNumbered && <span className="number-mark">{trimmed.match(/^\d+/)?.[0]}.</span>}
          <span>{formatted}</span>
        </p>
      );
    });
  }

  function trackLatestOrder() {
    if (!order?.id) return;
    void sendMessage(`Track my order ${order.id}`);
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

          {order?.id && (
            <section className="order-status-card" aria-label="Latest order status">
              <div className="order-status-top">
                <div>
                  <div className="eyebrow">YOUR LATEST ORDER</div>
                  <strong>{order.id}</strong>
                  <span className="order-status-sub">
                    {order.status || 'PLACED'}
                    {order.estimated_eta_minutes
                      ? ` · Estimated ${order.estimated_eta_minutes} min`
                      : ''}
                  </span>
                </div>
                <button
                  className="track-order-btn"
                  onClick={trackLatestOrder}
                  disabled={busy}
                >
                  <MapPin size={14} />
                  Track order
                </button>
              </div>
              <div className="order-timeline">
                {orderStages.map((stage, index) => {
                  const done = currentOrderStage >= index;
                  const active = currentOrderStage === index;
                  return (
                    <div
                      className={`order-stage ${done ? 'done' : ''} ${active ? 'current' : ''}`}
                      key={stage}
                    >
                      <span className="stage-dot">
                        {done ? <Check size={11} /> : index + 1}
                      </span>
                      <span>{stage.replaceAll('_', ' ')}</span>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          <section
            className={`discover-panel ${messages.length > 1 ? 'discover-panel-compact' : ''}`}
            aria-label="Food discovery"
          >
              <div className="discover-hero">
                <div className="discover-hero-copy">
                  <span className="discover-kicker"><Sparkles size={12} /> A little inspiration for today</span>
                  <h2>Good food.<br /><em>Good mood.</em></h2>
                  <p>Tell Genie what sounds delicious. We’ll help you find a meal that fits your taste and budget.</p>
                  <button type="button" className="discover-cta" onClick={() => sendMessage('Help me discover something delicious to eat today')}>
                    Discover my next meal <ArrowUp size={14} />
                  </button>
                </div>
                <div className="discover-hero-art" role="img" aria-label="A colourful spread of fresh food">
                  <span className="hero-art-tag"><Leaf size={12} /> Made around you</span>
                </div>
              </div>

              <div className="discover-section-head">
                <div>
                  <span className="discover-kicker">EXPLORE THE CRAVINGS</span>
                  <h2>What are you in the mood for?</h2>
                </div>
                <span className="discover-side-note">Tap a cuisine to ask Genie</span>
              </div>
              <div className="food-category-grid">
                {foodCategories.map((category) => (
                  <button
                    type="button"
                    className="food-category-card"
                    key={category.name}
                    onClick={() => sendMessage(category.prompt)}
                    disabled={!ready}
                  >
                    <img src={category.image} alt="" loading="lazy" />
                    <span className="food-category-shade" />
                    <span className="food-category-copy">
                      <b>{category.name}</b>
                      <small>{category.note}</small>
                    </span>
                    <span className="food-category-arrow"><ArrowUp size={13} /></span>
                  </button>
                ))}
              </div>
            </section>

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
                        Used: {Array.from(new Set(message.tools))
                          .map((tool) => toolLabels[tool] || tool)
                          .join(' · ')}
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

          {/* Persistent order context and quick actions */}
          {cart && cart.items.length > 0 && (
            <button
              type="button"
              className="chat-cart-strip"
              onClick={() => setCartOpen(true)}
            >
              <span className="chat-cart-icon"><ShoppingBag size={15} /></span>
              <span className="chat-cart-copy">
                <b>{itemCount} {itemCount === 1 ? 'item' : 'items'} in your cart</b>
                <small>Review your selection · {formatted(cart.total)}</small>
              </span>
              <span className="chat-cart-action">View cart <ArrowUp size={12} /></span>
            </button>
          )}

          <div className="chat-quick-actions" aria-label="Quick prompts">
            <span>TRY</span>
            <button type="button" disabled={!ready || busy} onClick={() => sendMessage('Show me the menu')}>View menu</button>
            <button type="button" disabled={!ready || busy} onClick={() => sendMessage('Find something under ₹300')}>Under ₹300</button>
            <button type="button" disabled={!ready || busy} onClick={() => sendMessage('Show vegetarian options')}>Vegetarian</button>
          </div>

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
                    <p className="preview-note">
                      Nothing is ordered until you select “Confirm and place order”.
                    </p>

                    {preview.requires_additional_confirmation && (
                      <label className="high-value-confirm">
                        <input
                          type="checkbox"
                          checked={additionalConfirmed}
                          onChange={(e) => setAdditionalConfirmed(e.target.checked)}
                        />
                        I explicitly approve this high-value order.
                      </label>
                    )}

                    <button
                      className="primary-btn"
                      onClick={placeOrder}
                      disabled={
                        busy ||
                        (preview.requires_additional_confirmation && !additionalConfirmed)
                      }
                    >
                      {busy
                        ? 'Placing order...'
                        : 'Confirm and place order'}
                      <Check size={16} />
                    </button>

                    <button
                      className="text-btn"
                      onClick={() => {
                        setPreview(null);
                        setAdditionalConfirmed(false);
                      }}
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
