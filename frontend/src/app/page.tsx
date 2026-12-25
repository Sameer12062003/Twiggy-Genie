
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
  ArrowLeft,
  LogOut,
  UserRound,
  Save,
  Check,
  ChefHat,
  CalendarDays,
  ChevronRight,
  Search,
  Star,
  SlidersHorizontal,
  RefreshCw,
  PackageCheck,
  Clock3,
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

import { API_BASE, api, Cart, readSSE, registerUser, loginUser } from '@/lib/api';

type Profile = {
  diet: 'veg' | 'jain' | 'eggetarian' | 'nonveg';
  allergens: string[];
  city: string;
  budget: number;
  address?: string;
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

type HistoryFilter = 'all' | 'active' | 'delivered' | 'cancelled';

type Restaurant = {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  rating: number;
  price_band: string;
  estimated_eta_minutes: number;
  matching_dish_count: number;
  description: string;
};

type Dish = {
  id: string;
  name: string;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: string;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
  eligible: boolean;
  restriction: string | null;
};

type ChatRestaurantCard = Restaurant & { previewDishes: Array<{ id: string; name: string; price: number }> };

type RestaurantMenu = {
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
    rating: number;
    is_open: boolean;
  };
  dishes: Dish[];
};

type HistoryOrder = {
  order_id: string;
  status: string;
  total: number;
  restaurant_id: string;
  restaurant_name?: string;
  created_at: string;
  items: Array<{
    dish_id: string;
    name: string;
    quantity: number;
    unit_price: number;
  }>;
};

type HistoryResponse = {
  orders: HistoryOrder[];
  total: number;
  limit: number;
  offset: number;
};

type OrderStatusDetail = {
  status: string;
  changed_at: string;
};
type TrackedOrder = HistoryOrder & { history: OrderStatusDetail[] };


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
    address: '',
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
  const [activeView, setActiveView] = useState<'chat' | 'history' | 'discover'>('chat');
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [restaurantsLoading, setRestaurantsLoading] = useState(false);
  const [restaurantsError, setRestaurantsError] = useState('');
  const [restaurantSearch, setRestaurantSearch] = useState('');
  const [cuisineFilter, setCuisineFilter] = useState('all');
  const [vegOnly, setVegOnly] = useState(false);
  const [minimumRating, setMinimumRating] = useState('0');
  const [selectedRestaurant, setSelectedRestaurant] = useState<RestaurantMenu | null>(null);
  const [menuLoading, setMenuLoading] = useState(false);
  const [menuError, setMenuError] = useState('');
  const [dishSearch, setDishSearch] = useState('');
  const [dishCategory, setDishCategory] = useState('All');
  const [selectedDish, setSelectedDish] = useState<Dish | null>(null);
  const [chatRestaurantCards, setChatRestaurantCards] = useState<Record<string, ChatRestaurantCard[]>>({});
  const [addingDishId, setAddingDishId] = useState('');
  const [updatingDishId, setUpdatingDishId] = useState('');
  const [historyOrders, setHistoryOrders] = useState<HistoryOrder[]>([]);
  const [historyFilter, setHistoryFilter] = useState<HistoryFilter>('all');
  const [historySearch, setHistorySearch] = useState('');
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState('');
  const [expandedOrderId, setExpandedOrderId] = useState<string | null>(null);
  const [historyTotal, setHistoryTotal] = useState(0);
  const [trackingOrderId, setTrackingOrderId] = useState<string | null>(null);
  const [trackedOrder, setTrackedOrder] = useState<TrackedOrder | null>(null);
  const [trackingLoading, setTrackingLoading] = useState(false);
  const [trackingError, setTrackingError] = useState('');
  const [cancellingOrder, setCancellingOrder] = useState(false);

  const [preview, setPreview] = useState<Preview | null>(null);
  const [order, setOrder] = useState<OrderResponse | null>(null);
  const [additionalConfirmed, setAdditionalConfirmed] = useState(false);

  const [error, setError] = useState('');
  const [setupOpen, setSetupOpen] = useState(false);
  const [allergenText, setAllergenText] = useState('');
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [profileOpen, setProfileOpen] = useState(false);
  const [profileDraft, setProfileDraft] = useState<Profile>(profile);
  const [profileAllergenText, setProfileAllergenText] = useState('');
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileError, setProfileError] = useState('');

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
            address: p.address || '',
          });

          setReady(true);
          refreshCart(saved);
        })
        .catch(() => {
          setToken('');
          setReady(false);
          try {
            localStorage.removeItem('twiggy_token');
          } catch {
            // Local storage may be unavailable.
          }
          setSetupOpen(true);
        });
    } else {
      setAuthMode('login');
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
  }, [messages, activeTool, chatRestaurantCards]);

  useEffect(() => {
    const checkApi = () => {
      api('/health')
        .then(() => setApiStatus('online'))
        .catch(() => setApiStatus('offline'));
    };

    window.addEventListener('focus', checkApi);
    return () => window.removeEventListener('focus', checkApi);
  }, []);

  const loadOrderHistory = useCallback(async (
    auth: string,
    filter: HistoryFilter,
    search: string,
  ) => {
    setHistoryLoading(true);
    setHistoryError('');
    try {
      const params = new URLSearchParams({ status: filter, search, limit: '100', offset: '0' });
      const data = await api<HistoryResponse>(`/api/orders?${params.toString()}`, auth);
      setHistoryOrders(data.orders || []);
      setHistoryTotal(data.total || 0);
    } catch (err) {
      setHistoryError(err instanceof Error ? err.message : 'Could not load your orders.');
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activeView === 'history' && token) {
      void loadOrderHistory(token, historyFilter, historySearch);
    }
  }, [activeView, token, historyFilter, historySearch, loadOrderHistory]);

  function openOrderHistory() {
    setActiveView('history');
    setExpandedOrderId(null);
  }

  const loadTrackedOrder = useCallback(async (auth: string, orderId: string, quiet = false) => {
    if (!quiet) setTrackingLoading(true);
    setTrackingError('');
    try {
      const data = await api<TrackedOrder>(`/api/orders/${encodeURIComponent(orderId)}`, auth);
      setTrackedOrder(data);
      setHistoryOrders((previous) => previous.map((item) => item.order_id === orderId ? { ...item, status: data.status } : item));
    } catch (err) {
      setTrackingError(err instanceof Error ? err.message : 'Could not refresh order tracking.');
    } finally {
      if (!quiet) setTrackingLoading(false);
    }
  }, []);

  function openTracking(orderId: string) {
    setTrackingOrderId(orderId);
    void loadTrackedOrder(token, orderId);
  }

  useEffect(() => {
    if (!trackingOrderId || !token || activeView !== 'history') return;
    const timer = window.setInterval(() => {
      void loadTrackedOrder(token, trackingOrderId, true);
    }, 10000);
    return () => window.clearInterval(timer);
  }, [trackingOrderId, token, activeView, loadTrackedOrder]);

  async function cancelTrackedOrder() {
    if (!trackingOrderId || !token || cancellingOrder) return;
    const confirmed = window.confirm('Cancel this order? This action cannot be undone.');
    if (!confirmed) return;
    setCancellingOrder(true);
    setTrackingError('');
    try {
      const data = await api<TrackedOrder>(`/api/orders/${encodeURIComponent(trackingOrderId)}/cancel`, token, { method: 'POST' });
      setTrackedOrder(data);
      setHistoryOrders((previous) => previous.map((item) => item.order_id === trackingOrderId ? { ...item, status: data.status } : item));
    } catch (err) {
      setTrackingError(err instanceof Error ? err.message : 'Could not cancel this order.');
    } finally {
      setCancellingOrder(false);
    }
  }

  function formatOrderDate(value: string) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return 'Date unavailable';
    return date.toLocaleString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  }

  function orderStatusLabel(status: string) {
    return status.replaceAll('_', ' ').toLowerCase().replace(/\\b\\w/g, (letter) => letter.toUpperCase());
  }

  const loadRestaurants = useCallback(async (auth: string) => {
    setRestaurantsLoading(true);
    setRestaurantsError('');
    try {
      const params = new URLSearchParams({
        city: profile.city,
        min_rating: minimumRating,
        limit: '100',
      });
      if (cuisineFilter !== 'all') params.set('cuisine', cuisineFilter);
      if (vegOnly || profile.diet === 'veg' || profile.diet === 'jain') params.set('veg', 'true');
      const data = await api<{ count: number; restaurants: Restaurant[] }>(
        `/api/restaurants?${params.toString()}`,
        auth,
      );
      setRestaurants(data.restaurants || []);
    } catch (err) {
      setRestaurantsError(err instanceof Error ? err.message : 'Could not load restaurants.');
    } finally {
      setRestaurantsLoading(false);
    }
  }, [profile.city, profile.diet, cuisineFilter, minimumRating]);

  useEffect(() => {
    if (activeView === 'discover' && token) void loadRestaurants(token);
  }, [activeView, token, loadRestaurants]);

  async function openRestaurant(restaurant: Restaurant) {
    if (!token) return;
    setSelectedRestaurant(null);
    setDishSearch('');
    setDishCategory('All');
    setSelectedDish(null);
    setMenuLoading(true);
    setMenuError('');
    try {
      const data = await api<RestaurantMenu>(
        `/api/restaurants/${encodeURIComponent(restaurant.id)}/menu`,
        token,
      );
      setSelectedRestaurant(data);
    } catch (err) {
      setMenuError(err instanceof Error ? err.message : 'Could not load this menu.');
    } finally {
      setMenuLoading(false);
    }
  }

  async function addDishToCart(dish: Dish) {
    if (!token || !dish.eligible || addingDishId) return;
    setAddingDishId(dish.id);
    setMenuError('');
    try {
      await api<Cart>('/api/cart/items', token, {
        method: 'POST',
        body: JSON.stringify({ dish_id: dish.id, quantity: 1 }),
      });
      await refreshCart(token);
      setCartOpen(true);
    } catch (err) {
      setMenuError(err instanceof Error ? err.message : 'Could not add this dish to your cart.');
    } finally {
      setAddingDishId('');
    }
  }

  const visibleRestaurants = restaurants.filter((restaurant) => {
    const term = restaurantSearch.trim().toLowerCase();
    return !term || restaurant.name.toLowerCase().includes(term) || restaurant.cuisine.toLowerCase().includes(term);
  });

  const categories = ['All', 'Recommended', 'Starters', 'Main Course', 'Rice', 'Desserts'];
  function categoryForDish(dish: Dish): string {
    const name = dish.name.toLowerCase();
    if (/dessert|gulab|rasmalai|kheer|ice cream|halwa|cake|brownie|payasam|sweet/.test(name)) return 'Desserts';
    if (/rice|biryani|pulao|fried rice|jeera rice|lemon rice|curd rice/.test(name)) return 'Rice';
    if (/starter|tikka|kebab|65|manchurian|spring roll|pakora|soup|fries|cutlet|chilli paneer/.test(name)) return 'Starters';
    if (/paneer|dal|chicken|mutton|roti|naan|paratha|thali|masala dosa|uttapam|curry|kofta|chole|rajma/.test(name)) return 'Main Course';
    return 'Main Course';
  }
  function dishImage(name: string): string {
    const n = name.toLowerCase();
    if (/masala dosa|mysore dosa|dosa/.test(n)) return 'https://images.unsplash.com/photo-1630383249896-424e482df921?auto=format&fit=crop&w=900&q=85';
    if (/idli|vada|uttapam/.test(n)) return 'https://images.unsplash.com/photo-1589301760014-d929f3979dcc?auto=format&fit=crop&w=900&q=85';
    if (/biryani/.test(n)) return 'https://images.unsplash.com/photo-1633945274405-b6c8069047b0?auto=format&fit=crop&w=900&q=85';
    if (/pulao|jeera rice|fried rice|lemon rice|curd rice/.test(n)) return 'https://images.unsplash.com/photo-1512058564366-18510be2db19?auto=format&fit=crop&w=900&q=85';
    if (/paneer butter|shahi paneer|kadai paneer|palak paneer/.test(n)) return 'https://images.unsplash.com/photo-1631452180519-c014fe946bc7?auto=format&fit=crop&w=900&q=85';
    if (/butter chicken|chicken tikka|chicken curry|chettinad chicken|rogan josh|mutton/.test(n)) return 'https://images.unsplash.com/photo-1603894584373-5ac82b2ae398?auto=format&fit=crop&w=900&q=85';
    if (/dal makhani|dal tadka|chole|rajma|curry|kofta/.test(n)) return 'https://images.unsplash.com/photo-1585937421612-70a008356fbe?auto=format&fit=crop&w=900&q=85';
    if (/naan|roti|paratha|kulcha/.test(n)) return 'https://images.unsplash.com/photo-1601050690597-df0568f70950?auto=format&fit=crop&w=900&q=85';
    if (/noodle|manchurian|spring roll|chilli/.test(n)) return 'https://images.unsplash.com/photo-1563245372-f21724e3856d?auto=format&fit=crop&w=900&q=85';
    if (/dessert|gulab|rasmalai|kheer|halwa|cake|brownie|sweet|payasam/.test(n)) return 'https://images.unsplash.com/photo-1563805042-7684c019e1cb?auto=format&fit=crop&w=900&q=85';
    return 'https://images.unsplash.com/photo-1547592180-85f173990554?auto=format&fit=crop&w=900&q=85';
  }

  // Approximate nutrition guidance only; actual calories vary by portion and recipe.
  function estimatedCalories(dish: Dish): number {
    const n = dish.name.toLowerCase();
    if (/biryani/.test(n)) return 550;
    if (/butter chicken|paneer butter|shahi paneer|rogan josh/.test(n)) return 480;
    if (/masala dosa|mysore dosa/.test(n)) return 390;
    if (/plain dosa|idli|vada|uttapam/.test(n)) return 300;
    if (/dal makhani|chole|rajma/.test(n)) return 360;
    if (/jeera rice|fried rice|pulao/.test(n)) return 330;
    if (/naan|paratha|kulcha/.test(n)) return 280;
    if (/salad|healthy bowl/.test(n)) return 260;
    if (/gulab|rasmalai|kheer|halwa|cake|brownie|payasam/.test(n)) return 320;
    if (/chicken|mutton|fish|prawn/.test(n)) return 420;
    return 350;
  }
  function restaurantImage(restaurant: Restaurant): string {
    const label = `${restaurant.name} ${restaurant.cuisine}`.toLowerCase();
    if (/biryani/.test(label)) return 'https://images.unsplash.com/photo-1633945274405-b6c8069047b0?auto=format&fit=crop&w=1200&q=85';
    if (/south|dosa|idli|udupi/.test(label)) return 'https://images.unsplash.com/photo-1630383249896-424e482df921?auto=format&fit=crop&w=1200&q=85';
    if (/chinese|asian|noodle/.test(label)) return 'https://images.unsplash.com/photo-1563245372-f21724e3856d?auto=format&fit=crop&w=1200&q=85';
    if (/dessert|sweet|bakery|cafe/.test(label)) return 'https://images.unsplash.com/photo-1554118811-1e0d58224f24?auto=format&fit=crop&w=1200&q=85';
    if (/continental|pizza|italian/.test(label)) return 'https://images.unsplash.com/photo-1513104890138-7c749659a591?auto=format&fit=crop&w=1200&q=85';
    if (/north|punjabi|mughlai/.test(label)) return 'https://images.unsplash.com/photo-1585937421612-70a008356fbe?auto=format&fit=crop&w=1200&q=85';
    return 'https://images.unsplash.com/photo-1547592180-85f173990554?auto=format&fit=crop&w=1200&q=85';
  }
  const visibleDishes = (selectedRestaurant?.dishes || []).filter((dish) => {
    const matchesSearch = dish.name.toLowerCase().includes(dishSearch.trim().toLowerCase());
    const category = categoryForDish(dish);
    const matchesCategory = dishCategory === 'All' || (dishCategory === 'Recommended' ? dish.rating >= 4.5 : category === dishCategory);
    return matchesSearch && matchesCategory;
  });
  const cartQuantity = (dishId: string) => cart?.items.find((item) => item.dish_id === dishId)?.quantity || 0;

  async function changeDishQuantity(dish: Dish, delta: number) {
    if (!token || updatingDishId) return;
    const current = cartQuantity(dish.id);
    if (current + delta < 0) return;
    setUpdatingDishId(dish.id);
    setMenuError('');
    try {
      if (delta > 0) {
        await api<Cart>('/api/cart/items', token, { method: 'POST', body: JSON.stringify({ dish_id: dish.id, quantity: 1 }) });
      } else if (current === 1) {
        await api<Cart>(`/api/cart/items/${encodeURIComponent(dish.id)}`, token, { method: 'DELETE' });
      } else {
        await api<Cart>(`/api/cart/items/${encodeURIComponent(dish.id)}`, token, { method: 'DELETE' });
        await api<Cart>('/api/cart/items', token, { method: 'POST', body: JSON.stringify({ dish_id: dish.id, quantity: current - 1 }) });
      }
      await refreshCart(token);
    } catch (err) {
      setMenuError(err instanceof Error ? err.message : 'Could not update the cart.');
      await refreshCart(token);
    } finally {
      setUpdatingDishId('');
    }
  }


  async function createSession(e: FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);

    try {
      const email = authEmail.trim().toLowerCase();
      let authToken = '';
      let welcomeDiet = profile.diet;

      if (authMode === 'register') {
        const nextProfile = {
          ...profile,
          allergens: allergenText
            .split(',')
            .map((item) => item.trim())
            .filter(Boolean),
        };

        const result = await registerUser({
          ...nextProfile,
          email,
          password: authPassword,
        });
        authToken = result.token;
        welcomeDiet = nextProfile.diet;
        setProfile(nextProfile);
      } else {
        const result = await loginUser({
          email,
          password: authPassword,
        });
        authToken = result.token;

        const savedProfile = await api<Profile>('/api/profile', authToken);
        welcomeDiet = savedProfile.diet || 'veg';
        setProfile({
          diet: savedProfile.diet || 'veg',
          allergens: savedProfile.allergens || [],
          city: savedProfile.city || 'Bengaluru',
          budget: savedProfile.budget || 500,
          address: savedProfile.address || '',
        });
        setAllergenText((savedProfile.allergens || []).join(', '));
      }

      setToken(authToken);
      try {
        localStorage.setItem('twiggy_token', authToken);
      } catch {
        // The current session remains usable if local storage is unavailable.
      }

      setReady(true);
      setSetupOpen(false);
      setAuthPassword('');
      setActiveView('chat');
      setPreview(null);
      setOrder(null);
      setError('');
      threadId.current = `genie-${Date.now()}`;

      await refreshCart(authToken);
      setMessages([
        {
          id: 'welcome',
          role: 'assistant',
          content: `Welcome to Twiggy Genie! Your ${welcomeDiet} preferences are ready. What would you like to eat today? 🌿`,
        },
      ]);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : authMode === 'register'
            ? 'Could not create your account.'
            : 'Could not sign in. Please check your credentials.',
      );
    } finally {
      setBusy(false);
    }
  }

  function openProfile() {
    setProfileDraft({ ...profile, address: profile.address || '' });
    setProfileAllergenText(profile.allergens.join(', '));
    setProfileError('');
    setProfileOpen(true);
  }

  async function saveProfile(e: FormEvent) {
    e.preventDefault();
    if (!token || profileSaving) return;
    setProfileSaving(true);
    setProfileError('');
    const payload = {
      diet: profileDraft.diet,
      city: profileDraft.city.trim(),
      budget: profileDraft.budget,
      address: (profileDraft.address || '').trim() || null,
      allergens: profileAllergenText.split(',').map((item) => item.trim()).filter(Boolean),
    };
    try {
      const saved = await api<Profile>('/api/profile', token, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      const nextProfile: Profile = {
        diet: saved.diet || payload.diet,
        city: saved.city || payload.city,
        budget: saved.budget || payload.budget,
        allergens: saved.allergens || payload.allergens,
        address: saved.address || '',
      };
      setProfile(nextProfile);
      setAllergenText(nextProfile.allergens.join(', '));
      setProfileDraft(nextProfile);
      setProfileOpen(false);
      // Refresh restaurant discovery if it is currently visible, using the saved preferences.
      setRestaurants([]);
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : 'Could not save your profile. Please try again.');
    } finally {
      setProfileSaving(false);
    }
  }

  function logout() {
    try {
      localStorage.removeItem('twiggy_token');
    } catch {
      // Continue with local logout if storage is unavailable.
    }

    setToken('');
    setReady(false);
    setBusy(false);
    setCart(null);
    setCartOpen(false);
    setPreview(null);
    setOrder(null);
    setAdditionalConfirmed(false);
    setHistoryOrders([]);
    setHistoryTotal(0);
    setTrackingOrderId(null);
    setTrackedOrder(null);
    setSelectedRestaurant(null);
    setSelectedDish(null);
    setChatRestaurantCards({});
    setMessages([
      {
        id: 'welcome',
        role: 'assistant',
        content: 'Hey there! I’m Genie, your food companion. Sign in or create an account to start ordering. ✨',
      },
    ]);
    setAuthMode('login');
    setAuthPassword('');
    setError('');
    setSetupOpen(true);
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

      let assistantResponseText = '';
      let restaurantSearchUsed = false;
      let menuLookupUsed = false;
      await readSSE(response, (event) => {
        if (event.type === 'tool_start') {
          const name = String(event.tool || 'tool');
          if (name === 'search_restaurants') restaurantSearchUsed = true;
          if (name === 'get_menu') menuLookupUsed = true;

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
          assistantResponseText += String(event.content || '');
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
      // Render restaurant cards for both restaurant searches and direct menu lookups.
      // A direct dish/menu request can mention a restaurant without calling search_restaurants.
      if (restaurantSearchUsed || menuLookupUsed || /restaurants serving|restaurants matching|here are the restaurants|menu for|menu at|available at/i.test(assistantResponseText)) {
        try {
          const found = await api<{ restaurants?: Restaurant[] } | Restaurant[]>(
            `/api/restaurants?city=${encodeURIComponent(profile.city)}&limit=100`,
            token,
          );
          const restaurantList = Array.isArray(found) ? found : (found.restaurants || []);
          const responseText = assistantResponseText.toLowerCase();
          const exactMatches = restaurantList.filter((restaurant) =>
            responseText.includes(restaurant.name.toLowerCase()),
          );
          // Menu tools sometimes return the restaurant name in a separate tool result,
          // not in the assistant's final text. In that case still show useful restaurant
          // cards rather than silently rendering none.
          const selected = exactMatches.length
            ? exactMatches.slice(0, 4)
            : (menuLookupUsed ? restaurantList.slice(0, 4) : []);
          if (selected.length) {
            const cards = await Promise.all(selected.map(async (restaurant): Promise<ChatRestaurantCard> => {
              try {
                const menu = await api<RestaurantMenu>(
                  `/api/restaurants/${encodeURIComponent(restaurant.id)}/menu`,
                  token,
                );
                const mentionedDishes = menu.dishes
                  .filter((dish) => responseText.includes(dish.name.toLowerCase()))
                  .slice(0, 4)
                  .map((dish) => ({ id: dish.id, name: dish.name, price: dish.price }));
                const fallbackDishes = menu.dishes.slice(0, 3).map((dish) => ({
                  id: dish.id, name: dish.name, price: dish.price,
                }));
                return {
                  ...restaurant,
                  previewDishes: mentionedDishes.length ? mentionedDishes : fallbackDishes,
                };
              } catch {
                return { ...restaurant, previewDishes: [] };
              }
            }));
            setChatRestaurantCards((previous) => ({ ...previous, [assistantId]: cards }));
          }
        } catch (cardError) {
          console.error('Could not build restaurant cards:', cardError);
        }
      }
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

        <button className={`side-link ${activeView === 'chat' ? 'active' : ''}`} onClick={() => setActiveView('chat')}>
          <Sparkles size={17} />
          Genie chat
          {activeView === 'chat' && <span className="live-dot" />}
        </button>

        <button className={`side-link ${activeView === 'discover' ? 'active' : ''}`} onClick={() => { setActiveView('discover'); setSelectedRestaurant(null); }}>
          <Search size={17} />
          Discover food
          {activeView === 'discover' && <span className="live-dot" />}
        </button>

        <button className={`side-link ${activeView === 'history' ? 'active' : ''}`} onClick={openOrderHistory}>
          <CalendarDays size={17} />
          Order history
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

          <div className="diet-card-actions">
            <button
              className="icon-btn profile-open-btn"
              aria-label="View and edit profile"
              title="View and edit profile"
              onClick={openProfile}
            >
              <UserRound size={16} />
            </button>
            <button
              className="icon-btn"
              aria-label="Log out"
              title="Log out"
              onClick={logout}
            >
              <LogOut size={16} />
            </button>
          </div>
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
                {activeView === 'history' ? <>Your <em>orders</em></> : activeView === 'discover' ? <>Discover <em>food</em></> : <>Meet <em>Genie</em></>}
              </h1>

              <p>
                {activeView === 'history' ? 'Every craving, all in one place' : activeView === 'discover' ? 'Find a restaurant and explore its menu' : 'Your personal AI food companion'}
              </p>
            </div>

            <div className="secure-chip">
              <ShieldCheck size={13} />
              AI powered
            </div>
          </div>

          {activeView === 'history' && (
            <section className="order-history-page" aria-label="Order history">
              <div className="history-intro">
                <div>
                  <span className="history-kicker"><PackageCheck size={13} /> YOUR FOOD JOURNEY</span>
                  <h2>Order history</h2>
                  <p>Review past meals and keep an eye on orders in progress.</p>
                </div>
                <button
                  type="button"
                  className="history-refresh"
                  onClick={() => void loadOrderHistory(token, historyFilter, historySearch)}
                  disabled={historyLoading || !token}
                >
                  <RefreshCw size={14} className={historyLoading ? 'spin' : ''} />
                  Refresh
                </button>
              </div>

              <div className="history-summary">
                <div><span>Total orders</span><strong>{historyTotal}</strong></div>
                <div><span>Showing</span><strong>{historyOrders.length}</strong></div>
                <div><span>Account</span><strong>My orders</strong></div>
              </div>

              <div className="history-toolbar">
                <div className="history-search">
                  <Search size={16} />
                  <input
                    value={historySearch}
                    onChange={(event) => setHistorySearch(event.target.value)}
                    placeholder="Search restaurant, dish or order ID"
                    aria-label="Search orders"
                  />
                  {historySearch && (
                    <button type="button" onClick={() => setHistorySearch('')} aria-label="Clear search"><X size={14} /></button>
                  )}
                </div>
                <div className="history-filters" aria-label="Filter orders">
                  {(['all', 'active', 'delivered', 'cancelled'] as HistoryFilter[]).map((filter) => (
                    <button
                      type="button"
                      key={filter}
                      className={historyFilter === filter ? 'selected' : ''}
                      onClick={() => setHistoryFilter(filter)}
                    >
                      {filter === 'all' ? 'All orders' : orderStatusLabel(filter)}
                    </button>
                  ))}
                </div>
              </div>

              {historyError && <div className="history-error">{historyError}</div>}

              {historyLoading ? (
                <div className="history-state"><span className="history-loader" />Loading your orders...</div>
              ) : historyOrders.length === 0 ? (
                <div className="history-empty">
                  <div className="history-empty-icon"><ShoppingBag size={25} /></div>
                  <h3>{historySearch || historyFilter !== 'all' ? 'No matching orders' : 'Your story starts with a good meal'}</h3>
                  <p>{historySearch || historyFilter !== 'all' ? 'Try another search or switch the filter to see more orders.' : 'Once you place an order with Genie, it will appear here.'}</p>
                  <button type="button" onClick={() => setActiveView('chat')}>Explore with Genie <ChevronRight size={14} /></button>
                </div>
              ) : (
                <div className="history-order-list">
                  {historyOrders.map((historyOrder) => {
                    const expanded = expandedOrderId === historyOrder.order_id;
                    const active = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY'].includes(historyOrder.status.toUpperCase());
                    return (
                      <article className={`history-order-card ${expanded ? 'expanded' : ''}`} key={historyOrder.order_id}>
                        <div className="history-card-main">
                          <div className="history-restaurant-icon"><ChefHat size={18} /></div>
                          <div className="history-card-info">
                            <h3>{historyOrder.restaurant_name || historyOrder.restaurant_id || 'Restaurant'}</h3>
                            <p>{formatOrderDate(historyOrder.created_at)}</p>
                            <span>{historyOrder.items.length} {historyOrder.items.length === 1 ? 'item' : 'items'} · {historyOrder.items.slice(0, 2).map((item) => item.name).join(', ')}{historyOrder.items.length > 2 ? ` +${historyOrder.items.length - 2} more` : ''}</span>
                          </div>
                          <div className="history-card-total">
                            <strong>{formatted(historyOrder.total)}</strong>
                            <span className={`history-status ${historyOrder.status.toLowerCase()}`}>{orderStatusLabel(historyOrder.status)}</span>
                          </div>
                        </div>
                        {expanded && (
                          <div className="history-order-details">
                            <div className="history-detail-heading">
                              <span>ORDER DETAILS</span>
                              <b>#{historyOrder.order_id}</b>
                            </div>
                            {historyOrder.items.map((item) => (
                              <div className="history-detail-item" key={`${historyOrder.order_id}-${item.dish_id}`}>
                                <span>{item.quantity} × {item.name}</span>
                                <strong>{formatted(item.unit_price * item.quantity)}</strong>
                              </div>
                            ))}
                            <div className="history-detail-total"><span>Order total</span><strong>{formatted(historyOrder.total)}</strong></div>
                            {active && (
                              <button
                                type="button"
                                className="history-track-button"
                                onClick={() => openTracking(historyOrder.order_id)}
                              >
                                <MapPin size={14} /> {trackingOrderId === historyOrder.order_id ? 'Refresh tracking' : 'Track this order'}
                              </button>
                            )}
                            {trackingOrderId === historyOrder.order_id && (
                              <div className="tracking-panel">
                                <div className="tracking-panel-head">
                                  <div><span className="history-kicker"><MapPin size={12} /> ORDER TRACKING</span><strong>{trackedOrder?.status ? orderStatusLabel(trackedOrder.status) : 'Loading status...'}</strong></div>
                                  <button type="button" onClick={() => void loadTrackedOrder(token, historyOrder.order_id)} disabled={trackingLoading} aria-label="Refresh tracking"><RefreshCw size={14} className={trackingLoading ? 'spin' : ''} /></button>
                                </div>
                                {trackingError && <div className="history-error">{trackingError}</div>}
                                <div className="tracking-timeline">
                                  {orderStages.map((stage, index) => {
                                    const current = orderStages.indexOf((trackedOrder?.status || historyOrder.status).toUpperCase());
                                    const done = current >= index;
                                    const event = trackedOrder?.history?.find((entry) => entry.status === stage);
                                    return <div className={`tracking-step ${done ? 'done' : ''} ${current === index ? 'current' : ''}`} key={stage}>
                                      <span className="tracking-step-dot">{done ? <Check size={11} /> : index + 1}</span>
                                      <div><b>{orderStatusLabel(stage)}</b><small>{event ? formatOrderDate(event.changed_at) : (done ? 'Completed' : 'Waiting')}</small></div>
                                    </div>;
                                  })}
                                  {(trackedOrder?.status || historyOrder.status).toUpperCase() === 'CANCELLED' && <div className="tracking-cancelled">Order cancelled</div>}
                                </div>
                                <p className="tracking-disclaimer">Status updates are simulated in this demo; GPS delivery location is not available.</p>
                                {['PLACED', 'ACCEPTED'].includes((trackedOrder?.status || historyOrder.status).toUpperCase()) && (
                                  <button type="button" className="history-cancel-button" onClick={() => void cancelTrackedOrder()} disabled={cancellingOrder}>
                                    {cancellingOrder ? 'Cancelling...' : 'Cancel order'}
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        )}
                        <button
                          type="button"
                          className="history-card-toggle"
                          onClick={() => setExpandedOrderId(expanded ? null : historyOrder.order_id)}
                          aria-expanded={expanded}
                        >
                          {expanded ? 'Hide details' : 'View details'}
                          <ChevronRight size={14} />
                        </button>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {activeView === 'discover' && (
            <section className="restaurant-discovery" aria-label="Restaurant discovery">
              {selectedRestaurant ? (
                <>
                  <button type="button" className="discovery-back" onClick={() => { setSelectedRestaurant(null); setMenuError(''); }}>
                    <ArrowLeft size={15} /> Back to restaurants
                  </button>
                  <div className="discovery-intro">
                    <span className="history-kicker"><ChefHat size={13} /> RESTAURANT MENU</span>
                    <h2>{selectedRestaurant.restaurant.name}</h2>
                    <p>{selectedRestaurant.restaurant.cuisine} · {selectedRestaurant.restaurant.city}</p>
                    <div className="restaurant-meta">
                      <span><Star size={13} /> {selectedRestaurant.restaurant.rating.toFixed(1)}</span>
                      <span>{selectedRestaurant.dishes.length} menu items</span>
                      <span className={selectedRestaurant.restaurant.is_open ? 'open-label' : 'closed-label'}>
                        {selectedRestaurant.restaurant.is_open ? 'Open now' : 'Currently closed'}
                      </span>
                    </div>
                  </div>
                  <div className="discovery-search">
                    <Search size={16} />
                    <input value={dishSearch} onChange={(event) => setDishSearch(event.target.value)} placeholder="Search dishes in this menu..." aria-label="Search dishes" />
                  </div>
                  <div className="dish-category-tabs" aria-label="Menu categories">
                    {categories.map((category) => <button key={category} type="button" className={dishCategory === category ? 'active' : ''} onClick={() => setDishCategory(category)}>{category}</button>)}
                  </div>
                  {menuError && <div className="history-error">{menuError}</div>}
                  {menuLoading ? (
                    <div className="history-state"><span className="history-loader" />Loading menu...</div>
                  ) : visibleDishes.length === 0 ? (
                    <div className="history-empty"><h3>No dishes found</h3><p>Try another search term.</p></div>
                  ) : (
                    <div className="dish-grid">
                      {visibleDishes.map((dish) => (
                        <article className={`dish-card ${!dish.eligible ? 'dish-unavailable' : ''}`} key={dish.id}>
                          <button type="button" className="dish-image-button" onClick={() => setSelectedDish(dish)} aria-label={`View ${dish.name} details`}>
                            <img className="dish-photo" src={dishImage(dish.name)} alt={dish.name} loading="lazy" />
                            <span className={`food-mark ${dish.veg_type.toLowerCase() === 'veg' ? 'veg' : 'nonveg'}`} aria-label={dish.veg_type}><span /></span>
                            <span className="dish-photo-hint">View details</span>
                          </button>
                          <div className="dish-card-content">
                            <div className="dish-card-top"><span className="dish-category-label">{dish.jain_friendly ? 'Jain friendly' : categoryForDish(dish)}</span><span className="dish-rating"><Star size={12} /> {dish.rating.toFixed(1)}</span></div>
                            <button type="button" className="dish-name-button" onClick={() => setSelectedDish(dish)}><h3>{dish.name}</h3></button>
                            <p>{dish.spice_level ? `${dish.spice_level} spice` : 'Made fresh'} · {dish.prep_minutes} min prep · ~{estimatedCalories(dish)} kcal</p>
                            {dish.allergens?.length > 0 && <small className="dish-allergens">Contains: {dish.allergens.join(', ')}</small>}
                            {!dish.eligible && <small className="dish-restriction">{dish.restriction || 'Not available for your food profile'}</small>}
                            <div className="dish-card-bottom">
                              <strong>{formatted(dish.price)}</strong>
                              {cartQuantity(dish.id) > 0 ? <div className="dish-quantity"><button type="button" aria-label={`Decrease ${dish.name} quantity`} disabled={updatingDishId === dish.id} onClick={() => void changeDishQuantity(dish, -1)}><Minus size={13}/></button><b>{cartQuantity(dish.id)}</b><button type="button" aria-label={`Increase ${dish.name} quantity`} disabled={updatingDishId === dish.id} onClick={() => void changeDishQuantity(dish, 1)}><Plus size={13}/></button></div> : <button type="button" disabled={!dish.eligible || addingDishId === dish.id} onClick={() => void addDishToCart(dish)}>{addingDishId === dish.id ? <LoaderCircle size={14} className="spin" /> : <Plus size={14} />}{dish.eligible ? 'Add' : 'Unavailable'}</button>}
                            </div>
                          </div>
                        </article>
                      ))}
                    </div>
                  )}
                </>
              ) : (
                <>
                  <div className="discovery-intro">
                    <span className="history-kicker"><Sparkles size={13} /> CURATED FOR YOUR CRAVINGS</span>
                    <h2>Find your next favourite.</h2>
                    <p>Restaurants in {profile.city}, matched to your food preferences.</p>
                  </div>
                  <div className="discovery-controls">
                    <div className="discovery-search">
                      <Search size={16} />
                      <input value={restaurantSearch} onChange={(event) => setRestaurantSearch(event.target.value)} placeholder="Search restaurants or cuisines..." aria-label="Search restaurants" />
                    </div>
                    <div className="discovery-filter-row">
                      <label><SlidersHorizontal size={14} /> Cuisine
                        <select value={cuisineFilter} onChange={(event) => setCuisineFilter(event.target.value)}>
                          <option value="all">All cuisines</option>
                          <option value="south">South Indian</option>
                          <option value="north">North Indian</option>
                          <option value="chinese">Chinese</option>
                          <option value="continental">Continental</option>
                          <option value="biryani">Biryani</option>
                        </select>
                      </label>
                      <label>Rating
                        <select value={minimumRating} onChange={(event) => setMinimumRating(event.target.value)}>
                          <option value="0">Any rating</option>
                          <option value="3.5">3.5+</option>
                          <option value="4">4.0+</option>
                          <option value="4.5">4.5+</option>
                        </select>
                      </label>
                      <label className="veg-filter"><input type="checkbox" checked={vegOnly} onChange={(event) => setVegOnly(event.target.checked)} /> Vegetarian only</label>
                    </div>
                  </div>
                  {restaurantsError && <div className="history-error">{restaurantsError}</div>}
                  {menuError && <div className="history-error">{menuError}</div>}
                  {menuLoading && <div className="history-state"><span className="history-loader" />Opening restaurant menu...</div>}
                  {restaurantsLoading ? (
                    <div className="history-state"><span className="history-loader" />Finding restaurants for you...</div>
                  ) : visibleRestaurants.length === 0 ? (
                    <div className="history-empty"><h3>No restaurants found</h3><p>Try changing your search or filters.</p></div>
                  ) : (
                    <>
                      <div className="discovery-results-head"><b>{visibleRestaurants.length} restaurants</b><span>Sorted by estimated delivery time</span></div>
                      <div className="restaurant-grid">
                        {visibleRestaurants.map((restaurant) => (
                          <button type="button" className="restaurant-card" key={restaurant.id} onClick={() => void openRestaurant(restaurant)}>
                            <div className="restaurant-card-art">
                              <img src={restaurantImage(restaurant)} alt={`${restaurant.cuisine} food`} loading="lazy" />
                              <span><ChefHat size={12} /> {restaurant.cuisine}</span>
                            </div>
                            <div className="restaurant-card-body">
                              <div className="restaurant-card-title"><h3>{restaurant.name}</h3><span><Star size={12} /> {restaurant.rating.toFixed(1)}</span></div>
                              <p>{restaurant.description || restaurant.cuisine}</p>
                              <div className="restaurant-card-foot"><span><Clock3 size={12} /> {restaurant.estimated_eta_minutes} min</span><span>{restaurant.matching_dish_count} dishes</span><span>{restaurant.price_band}</span></div>
                            </div>
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                </>
              )}
            </section>
          )}

          {activeView === 'chat' && (
          <>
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
                {message.role === 'assistant' && chatRestaurantCards[message.id]?.length > 0 && (
                  <div className="chat-restaurant-cards">
                    {chatRestaurantCards[message.id].map((restaurant) => (
                      <article className="chat-restaurant-card" key={restaurant.id}>
                        <div
                          className="chat-restaurant-card-background"
                          style={{ backgroundImage: `url("${restaurantImage(restaurant)}")` }}
                          role="img"
                          aria-label={`${restaurant.cuisine} food at ${restaurant.name}`}
                        />
                        <div className="chat-restaurant-card-content">
                          <div className="chat-restaurant-card-heading">
                            <h3>{restaurant.name}</h3>
                            <button type="button" className="chat-restaurant-card-action" onClick={() => { setActiveView('discover'); void openRestaurant(restaurant); }}>View menu <ChevronRight size={13}/></button>
                          </div>
                          <div className="chat-restaurant-card-meta"><span>{restaurant.cuisine}</span><span><Star size={11}/> {restaurant.rating.toFixed(1)}</span><span><Clock3 size={11}/> {restaurant.estimated_eta_minutes} min</span></div>
                          <div className="chat-restaurant-dish-list">
                            <b>Matching dishes</b>
                            {restaurant.previewDishes.length ? restaurant.previewDishes.map((dish) => <div className="chat-restaurant-dish" key={dish.id}><img className="chat-restaurant-dish-thumb" src={dishImage(dish.name)} alt={dish.name} loading="lazy"/><span className="chat-restaurant-dish-name">{dish.name}</span><strong>₹{Math.round(dish.price).toLocaleString('en-IN')}</strong></div>) : <span>Explore the full menu</span>}
                          </div>
                        </div>
                      </article>
                    ))}
                  </div>
                )}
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
          </>
          )}
        </div>
      </section>

      {selectedDish && selectedRestaurant && (
        <div className="dish-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setSelectedDish(null); }}>
          <section className="dish-modal" role="dialog" aria-modal="true" aria-label={`${selectedDish.name} details`}>
            <button type="button" className="dish-modal-close" onClick={() => setSelectedDish(null)} aria-label="Close dish details"><X size={18}/></button>
            <img src={dishImage(selectedDish.name)} alt={selectedDish.name} className="dish-modal-photo" />
            <div className="dish-modal-content">
              <span className="dish-category-label">{categoryForDish(selectedDish)}</span>
              <h2>{selectedDish.name}</h2>
              <div className="dish-modal-meta"><span><Star size={13}/> {selectedDish.rating.toFixed(1)}</span><span><Clock3 size={13}/> {selectedDish.prep_minutes} min</span><span>~{estimatedCalories(selectedDish)} kcal*</span></div>
              <p className="dish-modal-note">Estimated calories per serving. Actual nutrition depends on portion size and preparation.</p>
              <div className="dish-modal-facts"><span>{selectedDish.veg_type === 'veg' ? 'Vegetarian' : 'Non-vegetarian'}</span><span>{selectedDish.jain_friendly ? 'Jain friendly' : 'Standard preparation'}</span><span>{selectedDish.spice_level} spice</span></div>
              {selectedDish.allergens?.length > 0 && <p><b>Contains:</b> {selectedDish.allergens.join(', ')}</p>}
              <div className="dish-modal-bottom"><strong>{formatted(selectedDish.price)}</strong><button type="button" disabled={!selectedDish.eligible || addingDishId === selectedDish.id} onClick={() => void addDishToCart(selectedDish)}>{addingDishId === selectedDish.id ? 'Adding…' : 'Add to cart'}</button></div>
            </div>
          </section>
        </div>
      )}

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

      {/* Account authentication modal */}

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
              {authMode === 'register'
                ? 'Create your account and personalise your food experience.'
                : 'Welcome back. Sign in to continue your food journey.'}
            </div>

            <label>
              EMAIL ADDRESS
              <input
                type="email"
                value={authEmail}
                onChange={(event) => setAuthEmail(event.target.value)}
                placeholder="you@example.com"
                autoComplete="email"
                required
              />
            </label>

            <label>
              PASSWORD
              <input
                type="password"
                value={authPassword}
                onChange={(event) => setAuthPassword(event.target.value)}
                placeholder={authMode === 'register' ? 'At least 8 characters' : 'Enter your password'}
                autoComplete={authMode === 'register' ? 'new-password' : 'current-password'}
                minLength={authMode === 'register' ? 8 : 1}
                required
              />
            </label>

            {authMode === 'register' && (
              <>
                <label>
                  FOOD PREFERENCE
                  <select
                    value={profile.diet}
                    onChange={(event) => setProfile({ ...profile, diet: event.target.value as Profile['diet'] })}
                  >
                    <option value="veg">Vegetarian</option>
                    <option value="jain">Jain</option>
                    <option value="eggetarian">Eggetarian</option>
                    <option value="nonveg">Non-vegetarian</option>
                  </select>
                </label>

                <label>
                  YOUR CITY
                  <select
                    value={profile.city}
                    onChange={(event) => setProfile({ ...profile, city: event.target.value })}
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
                      onChange={(event) => setProfile({ ...profile, budget: Number(event.target.value) })}
                      required
                    />
                  </div>
                </label>

                <label>
                  ALLERGIES
                  <span className="optional"> (optional, comma separated)</span>
                  <input
                    type="text"
                    value={allergenText}
                    onChange={(event) => setAllergenText(event.target.value)}
                    placeholder="e.g. peanuts, dairy"
                  />
                </label>
              </>
            )}

            {error && <div className="modal-error">{error}</div>}

            <button className="primary-btn" type="submit" disabled={busy}>
              {busy
                ? (authMode === 'register' ? 'Creating account...' : 'Signing in...')
                : (authMode === 'register' ? 'Create my account' : 'Sign in')}
              <ArrowUp size={16} />
            </button>

            <button
              className="text-btn"
              type="button"
              disabled={busy}
              onClick={() => {
                setAuthMode(authMode === 'login' ? 'register' : 'login');
                setError('');
              }}
            >
              {authMode === 'login'
                ? 'New to Twiggy Genie? Create an account'
                : 'Already have an account? Sign in'}
            </button>

            <div className="privacy-note">
              <ShieldCheck size={13} />
              Your account and food preferences are used to personalise your experience.
            </div>
          </form>
        </div>
      )}

      {/* View and edit account profile */}
      {profileOpen && (
        <div className="modal-backdrop profile-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !profileSaving) setProfileOpen(false); }}>
          <form className="setup-modal profile-modal" onSubmit={saveProfile}>
            <div className="profile-modal-heading">
              <div>
                <div className="modal-brand">
                  <div className="brand-mark"><UserRound size={19} /></div>
                  <div>Your <em>profile</em></div>
                </div>
                <div className="modal-copy">Manage the preferences Genie uses to personalise your food discovery.</div>
              </div>
              <button type="button" className="close-btn" onClick={() => setProfileOpen(false)} disabled={profileSaving} aria-label="Close profile"><X size={17} /></button>
            </div>

            <label>
              FOOD PREFERENCE
              <select value={profileDraft.diet} onChange={(event) => setProfileDraft({ ...profileDraft, diet: event.target.value as Profile['diet'] })}>
                <option value="veg">Vegetarian</option>
                <option value="jain">Jain</option>
                <option value="eggetarian">Eggetarian</option>
                <option value="nonveg">Non-vegetarian</option>
              </select>
            </label>

            <label>
              YOUR CITY
              <input type="text" value={profileDraft.city} onChange={(event) => setProfileDraft({ ...profileDraft, city: event.target.value })} placeholder="Enter your city" required />
            </label>

            <label>
              FOOD BUDGET
              <div className="budget-input">
                <span>₹</span>
                <input type="number" min="1" step="1" value={profileDraft.budget} onChange={(event) => setProfileDraft({ ...profileDraft, budget: Number(event.target.value) })} required />
              </div>
            </label>

            <label>
              ALLERGIES <span className="optional">(comma separated)</span>
              <input type="text" value={profileAllergenText} onChange={(event) => setProfileAllergenText(event.target.value)} placeholder="e.g. peanuts, dairy, soy" />
            </label>

            <label>
              DELIVERY ADDRESS <span className="optional">(optional)</span>
              <input type="text" value={profileDraft.address || ''} onChange={(event) => setProfileDraft({ ...profileDraft, address: event.target.value })} placeholder="Enter your delivery address" />
            </label>

            {profileError && <div className="modal-error">{profileError}</div>}
            <button className="primary-btn" type="submit" disabled={profileSaving || !profileDraft.city.trim() || profileDraft.budget <= 0}>
              {profileSaving ? 'Saving changes...' : 'Save profile'}
              {profileSaving ? <LoaderCircle size={16} className="spin" /> : <Save size={16} />}
            </button>
            <button className="text-btn" type="button" onClick={() => setProfileOpen(false)} disabled={profileSaving}>Cancel</button>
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
