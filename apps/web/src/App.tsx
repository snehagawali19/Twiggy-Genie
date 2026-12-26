import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowRight, ArrowUp, Check, CheckCheck, ChevronDown, CircleHelp, Clock3, Code2, Compass, Flame, Leaf, LoaderCircle, LogOut, MapPin, Minus, Package, Plus, Search, Settings2, ShieldCheck, ShoppingBag, Sparkles, Sprout, Star, Trash2, X } from 'lucide-react';
import { allergens, centers, cities, statuses } from '@twiggy/config';
import { type Cart, type ChatEvent, type Dish, type Order, type Preview, type Profile, type Restaurant, type ToolEvent } from '@twiggy/types';
import { api, callTool, money } from './api';
import { FoodArt } from './FoodArt';

type RestaurantHit = Restaurant & { eta: number; fromPrice: number; dishes: number };
type DishHit = Dish & { eta: number; totalForOne: number; restaurant: Restaurant };
type ChatMessage = { id: number; role: 'user' | 'assistant'; text: string; trace?: ToolEvent[]; preview?: Preview; order?: Order };
const prompts = ['Something spicy under ₹300', 'A healthy bowl, please', 'South Indian in 25 minutes'];
const cuisineFilters = ['All cravings', 'North Indian', 'South Indian', 'Healthy', 'Asian', 'Italian', 'Hyderabadi'];
const cuisineIcons = ['✦', '♨', '◒', '❋', '≋', '◕', '♧'];

export default function App() {
  const [profile, setProfile] = useState<Profile | null>(null), [loading, setLoading] = useState(true);
  const [cart, setCart] = useState<Cart | null>(null), [restaurants, setRestaurants] = useState<RestaurantHit[]>([]), [orders, setOrders] = useState<Order[]>([]);
  const [view, setView] = useState<'discover' | 'orders'>('discover'), [filter, setFilter] = useState('All cravings'), [search, setSearch] = useState('');
  const [menu, setMenu] = useState<{ restaurant: Restaurant; dishes: DishHit[] } | null>(null), [profileOpen, setProfileOpen] = useState(false);
  const [toast, setToast] = useState(''), [busy, setBusy] = useState(false), [actionBusy, setActionBusy] = useState(false), [mobileTab, setMobileTab] = useState<'discover' | 'genie'>('discover');
  const [messages, setMessages] = useState<ChatMessage[]>([]), [input, setInput] = useState('');
  const [health, setHealth] = useState<{ catalog: string; agentMode: string; restaurants: number; dishes: number } | null>(null);
  const chatEnd = useRef<HTMLDivElement>(null), chatInput = useRef<HTMLInputElement>(null), nextId = useRef(0);
  const previousStatuses = useRef(new Map<string, string>());
  useEffect(() => {
    if (!menu && !profileOpen) return;
    const previous = document.activeElement as HTMLElement | null;
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
    const focusable = () => [...(dialog?.querySelectorAll<HTMLElement>('button:not(:disabled), input, select, textarea, summary, [tabindex="0"]') ?? [])].filter(el => el.getClientRects().length);
    focusable()[0]?.focus();
    const handle = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setMenu(null); setProfileOpen(false); }
      if (event.key === 'Tab') {
        const nodes = focusable(), first = nodes[0], last = nodes.at(-1);
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
      }
    };
    document.addEventListener('keydown', handle);
    return () => { document.removeEventListener('keydown', handle); previous?.focus(); };
  }, [!!menu, profileOpen]);
  const error = (e: unknown) => setToast(e instanceof Error ? e.message : 'Something went wrong.');
  async function refresh() { const [c, r, o] = await Promise.all([api<Cart>('/cart'), api<RestaurantHit[]>('/restaurants'), api<Order[]>('/orders')]); setCart(c); setRestaurants(r); setOrders(o); }
  useEffect(() => { void api<{ profile: Profile }>('/me').then(r => setProfile(r.profile)).catch(() => {}).finally(() => setLoading(false)); void api<NonNullable<typeof health>>('/health').then(setHealth).catch(error); }, []);
  useEffect(() => { if (!profile) return; void refresh().catch(error); }, [profile]);
  useEffect(() => { if (!toast) return; const timer = setTimeout(() => setToast(''), 6000); return () => clearTimeout(timer); }, [toast]);
  useEffect(() => { chatEnd.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }, [messages, busy]);
  useEffect(() => {
    if (!profile) return;
    const source = new EventSource('/api/events');
    source.addEventListener('orders', event => {
      const updated: Order[] = JSON.parse(event.data); setOrders(updated);
      for (const order of updated) {
        const previous = previousStatuses.current.get(order.id);
        if (previous && previous !== order.status) setMessages(m => [...m, { id: ++nextId.current, role: 'assistant', text: `Order update: ${statusLabel(order.status)}${order.status === 'DELIVERED' ? '. Enjoy every bite!' : '.'}`, order }]);
        previousStatuses.current.set(order.id, order.status);
      }
    });
    return () => source.close();
  }, [profile?.name]);

  async function send(message: string) {
    if (!message.trim() || busy) return;
    setBusy(true); setInput(''); setMobileTab('genie');
    const assistantId = ++nextId.current;
    setMessages(m => [...m, { id: ++nextId.current, role: 'user', text: message }, { id: assistantId, role: 'assistant', text: '', trace: [] }]);
    try {
      const response = await fetch('/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message }) });
      if (!response.ok) { const data = await response.json(); throw new Error(data.error); }
      if (!response.body) throw new Error('Streaming is unavailable.');
      const reader = response.body.getReader(), decoder = new TextDecoder(); let buffer = '';
      const receive = (event: ChatEvent) => {
        setMessages(all => all.map(m => m.id !== assistantId ? m : {
          ...m,
          text: event.type === 'text' ? m.text + event.text : m.text,
          trace: event.type === 'tool_start' || event.type === 'tool_end' ? [...(m.trace ?? []), event] : m.trace,
          preview: event.type === 'preview' ? event.preview : m.preview,
          order: event.type === 'order' ? event.order : m.order,
        }));
      };
      while (true) {
        const { done, value } = await reader.read(); if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let boundary: number;
        while ((boundary = buffer.indexOf('\n\n')) !== -1) {
          const frame = buffer.slice(0, boundary); buffer = buffer.slice(boundary + 2);
          if (frame.startsWith('data: ')) receive(JSON.parse(frame.slice(6)) as ChatEvent);
        }
      }
      await refresh();
    } catch (e) { error(e); setMessages(m => m.map(item => item.id === assistantId ? { ...item, text: item.text || 'I couldn’t connect. Please try again.' } : item)); }
    finally { setBusy(false); }
  }
  async function cartAction(name: string, args: Record<string, unknown>) {
    if (actionBusy || busy) return;
    setActionBusy(true);
    try { setCart(await callTool<Cart>(name, args)); } catch (e) { error(e); } finally { setActionBusy(false); }
  }
  async function openMenu(restaurant: RestaurantHit) { try { setMenu(await api(`/restaurants/${encodeURIComponent(restaurant.id)}/menu`)); } catch (e) { error(e); } }
  async function logout() { try { await api('/auth/logout', { method: 'POST' }); setProfile(null); setMessages([]); setCart(null); setOrders([]); setProfileOpen(false); previousStatuses.current.clear(); } catch (e) { error(e); } }
  const filtered = restaurants.filter(r => (filter === 'All cravings' || r.cuisine === filter) && `${r.name} ${r.cuisine}`.toLowerCase().includes(search.toLowerCase()));
  const activeOrder = orders.find(o => o.status !== 'DELIVERED');

  if (loading) return <div className="loading-page"><Sprout size={42}/><span>Something good is on its way.</span></div>;
  if (!profile) return <><AuthScreen onAuth={setProfile}/>{toast && <Toast text={toast} close={() => setToast('')}/>}</>;
  return <div className="app-shell">
    <aside className="rail">
      <a className="brand-mark" href="#" aria-label="Twiggy home" onClick={e => { e.preventDefault(); setView('discover'); }}><Sprout size={29}/></a>
      <div className="rail-links"><button className={view === 'discover' ? 'active' : ''} aria-label="Discover food" onClick={() => setView('discover')}><Compass size={22}/><span>Discover</span></button><button className={view === 'orders' ? 'active' : ''} aria-label="Your orders" onClick={() => setView('orders')}><ShoppingBag size={21}/><span>Orders</span>{activeOrder && <i/>}</button></div>
      <div className="rail-bottom"><button aria-label="Preferences" onClick={() => setProfileOpen(true)}><Settings2 size={21}/></button><button className="avatar" aria-label="Your account" onClick={() => setProfileOpen(true)}>{profile.name.charAt(0).toUpperCase()}</button></div>
    </aside>
    <div className="workspace">
      <header className="topbar"><a className="wordmark" href="#" onClick={e => { e.preventDefault(); setView('discover'); }}>twiggy<span>●</span></a><div className="header-divider"/><button className="location" onClick={() => setProfileOpen(true)}><MapPin size={17}/><span><small>DELIVERING TO</small><strong>{profile.city}<ChevronDown size={13}/></strong></span></button><div className="topbar-right"><span className="tiny-badge"><span className="status-dot"/>{health?.catalog === 'synthetic-demo' ? 'Demo kitchen' : 'Kitchen is open'}</span><button className="preferences-button" onClick={() => setProfileOpen(true)}><Leaf size={16}/>{profile.diet === 'non-veg' ? 'All food' : profile.diet === 'jain' ? 'Jain' : 'Vegetarian'}<ChevronDown size={12}/></button></div></header>
      <div className="mobile-tabs"><button className={mobileTab === 'discover' ? 'selected' : ''} onClick={() => setMobileTab('discover')}><Compass size={16}/>Discover</button><button className={mobileTab === 'genie' ? 'selected' : ''} onClick={() => setMobileTab('genie')}><Sparkles size={16}/>Genie & cart {cart?.items.length ? <b>{cart.items.length}</b> : null}</button></div>
      <div className="content-grid">
        <main className={`discovery ${mobileTab === 'genie' ? 'mobile-hidden' : ''}`}>
          {view === 'discover' ? <>
            <div className="greeting-line"><span>A LITTLE HUNGRY, {profile.name.split(' ')[0].toUpperCase()}?</span><span>LET’S MAKE IT A GOOD MEAL <Sprout size={13}/></span></div>
            <section className="hero"><div className="hero-copy"><div className="eyebrow"><span/>GOOD MOOD FOOD</div><h1>Good food.<br/><em>Zero overthinking.</em></h1><p>Your cravings, your preferences.<br/>A little Genie to bring it all together.</p><button className="dark-button" onClick={() => { setMobileTab('genie'); chatInput.current?.focus(); }}><Sparkles size={16}/>Find my next favourite<ArrowRight size={16}/></button><div className="hero-footnote"><ShieldCheck size={14}/>Your preferences. Always on the menu.</div></div><div className="hero-art"><div className="orbit orbit-one"/><div className="orbit orbit-two"/><span className="art-label label-top"><Leaf size={13}/>Made for your mood</span><FoodArt kind={0} large/><span className="art-label label-bottom"><Star size={13} fill="currentColor"/>A little bowl of happy</span><span className="hero-spark">✳</span></div></section>
            <section className="cravings-section"><div className="section-heading"><div><h2>What sounds good?</h2><p>Follow your craving. We’ll handle the rest.</p></div></div><div className="cuisine-list">{cuisineFilters.map((c, i) => <button key={c} className={`cuisine ${filter === c ? 'selected' : ''}`} onClick={() => setFilter(c)}><span>{cuisineIcons[i]}</span>{c === 'All cravings' ? 'For you' : c}</button>)}</div></section>
            <section className="restaurants-section"><div className="section-heading"><div><h2>{filter === 'All cravings' ? 'Good things, close by' : `${filter} favourites`}<span className="count-badge">{filtered.length}</span></h2><p>Local kitchens. Big comfort. Picked around you.</p></div><label className="search-box"><Search size={16}/><input aria-label="Search restaurants" placeholder="Find a kitchen" value={search} onChange={e => setSearch(e.target.value)}/></label></div>
              <div className="restaurant-grid">{filtered.map(r => <button key={r.id} className="restaurant-card" onClick={() => void openMenu(r)}><div className="restaurant-art" style={{ background: r.accent }}><span className="card-tag"><Leaf size={10}/>{profile.diet === 'non-veg' ? 'Picked for you' : 'Veg-friendly'}</span><FoodArt kind={Math.max(0, cuisineFilters.indexOf(r.cuisine) - 1)}/><span className="delivery-tag"><Clock3 size={11}/>{r.eta} min</span></div><div className="restaurant-info"><div className="restaurant-title"><h3>{r.name}</h3><span className="rating"><Star size={11} fill="currentColor"/>{r.rating.toFixed(1)}</span></div><p>{r.cuisine}<span>•</span>Comfort, freshly made</p><div className="restaurant-bottom"><span>From <strong>{money(r.fromPrice)}</strong></span><span className="menu-link">Explore menu<ArrowRight size={13}/></span></div></div></button>)}</div>
              {!filtered.length && <div className="empty-state"><Search/><h3>No kitchens match just yet</h3><p>Try another cuisine, search, or delivery city.</p><button onClick={() => { setFilter('All cravings'); setSearch(''); }}>Reset filters</button></div>}
            </section>
            <div className="thoughtful-banner"><div className="shield-circle"><ShieldCheck size={23}/></div><div><strong>A little care in every order.</strong><p>Your diet and allergens are checked before anything reaches your cart.</p></div><Leaf size={37} strokeWidth={1}/></div>
            <footer className="page-footer"><span>Thoughtfully hungry. Always twiggy.</span><span>6 cities. Countless cravings.<Sprout size={14}/></span></footer>
          </> : <section className="orders-page"><div className="eyebrow">YOUR LITTLE FOOD DIARY</div><h1>Good meals,<br/><em>on the record.</em></h1><p className="muted">Follow your delivery or rediscover a favourite.</p>{orders.length ? orders.map(order => <OrderCard key={order.id} order={order}/>) : <div className="empty-state"><ShoppingBag size={38}/><h3>Your first favourite is waiting</h3><p>Once you place an order, its journey will appear here.</p><button className="dark-button" onClick={() => setView('discover')}>Find something good<ArrowRight size={16}/></button></div>}</section>}
        </main>
        <aside className={`companion ${mobileTab === 'discover' ? 'mobile-hidden' : ''}`}>
          <section className="genie-panel"><div className="genie-heading"><div className="genie-icon"><Sparkles size={23}/></div><div><h2>Meet Genie<span>YOUR FOOD COMPANION</span></h2></div><span className="online-indicator" title="Ready to help"/></div>
            <div className="chat-scroll" role="log" aria-live="polite" aria-label="Conversation with Genie"><div className="welcome-message"><span className="little-label">A LITTLE MAGIC, A GREAT MEAL</span><h3>Hey {profile.name.split(' ')[0]} <span className="wave">✳</span><br/>What are you craving?</h3><p>Tell me your mood, budget, or that oddly specific craving. I’ll find your kind of good.</p><div className="preference-pills"><span><Leaf size={12}/>{profile.diet === 'non-veg' ? 'All diets' : profile.diet === 'jain' ? 'Jain-friendly' : 'Vegetarian'}</span><span><ShieldCheck size={12}/>{profile.allergens.length ? `${profile.allergens.length} allergen${profile.allergens.length > 1 ? 's' : ''} excluded` : 'Preferences checked'}</span></div></div>
              {!messages.length && <div className="starter-prompts"><span>NEED A LITTLE INSPIRATION?</span>{prompts.map((p, i) => <button key={p} onClick={() => void send(p)}>{i === 0 ? <Flame size={15}/> : i === 1 ? <Leaf size={15}/> : <Clock3 size={15}/>}<span>{p}</span><ArrowUp size={13}/></button>)}</div>}
              {messages.map(m => <div key={m.id} className={`chat-message ${m.role}`}>{m.role === 'assistant' && <div className="message-label"><Sparkles size={12}/>GENIE</div>}{m.trace && m.trace.length > 0 && <ToolTrace events={m.trace}/>}<div className="message-text">{m.text || <span className="thinking"><i/><i/><i/></span>}</div>{m.preview && <div className="chat-preview"><span className="little-label">YOUR ORDER PREVIEW</span>{m.preview.cart.items.map(i => <div key={i.dishId}><span>{i.quantity} × {i.dish.name}</span><strong>{money(i.dish.price * i.quantity)}</strong></div>)}<div><span>Delivery + tax</span><span>{money(m.preview.cart.deliveryFee + m.preview.cart.tax)}</span></div><div className="preview-total"><strong>Total</strong><strong>{money(m.preview.cart.total)}</strong></div><small><MapPin size={11}/>{m.preview.address}</small><small><Clock3 size={11}/>{m.preview.cart.eta} min · Preview valid for 5 minutes</small>{m.id === messages.at(-1)?.id && <div className="confirm-actions"><button className="dark-button" disabled={busy} onClick={() => void send('yes')}>Yes, place my order<Check size={14}/></button><button className="text-button" disabled={busy} onClick={() => void send('no')}>Not yet</button></div>}</div>}{m.order && <div className="mini-tracker"><Package size={18}/><div><strong>{statusLabel(m.order.status)}</strong><span>#{m.order.id.slice(0, 8)} · {money(m.order.cart.total)}</span></div><CheckCheck size={16}/></div>}</div>)}
              <div ref={chatEnd}/>
            </div>
            <div className="chat-composer"><form onSubmit={e => { e.preventDefault(); void send(input); }}><input ref={chatInput} aria-label="Message Genie" placeholder="Tell Genie what sounds good…" value={input} onChange={e => setInput(e.target.value)} maxLength={2000} disabled={busy}/><button aria-label="Send message" disabled={busy || !input.trim()}>{busy ? <LoaderCircle size={18} className="spin"/> : <ArrowUp size={19}/>}</button></form><span><ShieldCheck size={11}/>Always asks before ordering<span className="mode-label">{health?.agentMode === 'llm' ? 'AI agent' : 'Demo agent'}</span></span></div>
          </section>
          <section className="cart-panel"><div className="cart-heading"><h2><ShoppingBag size={17}/>Your little bag<span>{cart?.items.reduce((n, i) => n + i.quantity, 0) ?? 0}</span></h2>{!!cart?.items.length && <button aria-label="Clear cart" disabled={busy || actionBusy} onClick={() => void cartAction('clear_cart', {})}><Trash2 size={14}/></button>}</div>{cart?.items.length ? <><div className="cart-items">{cart.items.map(i => <div className="cart-item" key={i.dishId}><span className={`diet-marker ${i.dish.diet === 'non-veg' ? 'non-veg' : ''}`}><i/></span><div><strong>{i.dish.name}</strong><small>{money(i.dish.price)}</small></div><div className="quantity"><button aria-label={`Remove one ${i.dish.name}`} disabled={busy || actionBusy} onClick={() => void cartAction('update_cart_item', { dishId: i.dishId, quantity: i.quantity - 1 })}><Minus size={11}/></button><span>{i.quantity}</span><button aria-label={`Add one ${i.dish.name}`} disabled={busy || actionBusy} onClick={() => void cartAction('update_cart_item', { dishId: i.dishId, quantity: i.quantity + 1 })}><Plus size={11}/></button></div></div>)}</div><div className="cart-fees"><span>Delivery {money(cart.deliveryFee)} + tax {money(cart.tax)}</span><span>{cart.eta} min</span></div><div className="cart-total"><span>Total<strong>{money(cart.total)}</strong></span><button className="dark-button" disabled={busy || actionBusy} onClick={() => void send('preview my cart')}>Review order<ArrowRight size={15}/></button></div></> : <div className="empty-cart"><div className="bag-doodle"><ShoppingBag size={25} strokeWidth={1.3}/><span>✦</span></div><div><strong>A good meal starts here</strong><p>Find a favourite or let Genie pick.</p></div></div>}</section>
          <p className="companion-footnote">Good taste. Thoughtfully delivered.<Sprout size={12}/></p>
        </aside>
      </div>
    </div>
    {menu && <div className="modal-overlay" onClick={() => setMenu(null)}><section className="modal menu-modal" role="dialog" aria-modal="true" aria-labelledby="menu-title" onClick={e => e.stopPropagation()}><button className="modal-close" aria-label="Close menu" onClick={() => setMenu(null)}><X size={20}/></button><div className="menu-hero" style={{ background: menu.restaurant.accent }}><div><span className="eyebrow">FRESH FROM THE NEIGHBOURHOOD</span><h2 id="menu-title">{menu.restaurant.name}</h2><p>{menu.restaurant.cuisine} · <Star size={12} fill="currentColor"/>{menu.restaurant.rating}</p></div><FoodArt kind={Math.max(0, cuisineFilters.indexOf(menu.restaurant.cuisine) - 1)}/></div><div className="menu-content"><p className="safe-menu"><ShieldCheck size={15}/>This menu respects your profile’s diet and allergens.</p>{menu.dishes.map(d => <div className="menu-dish" key={d.id}><div className={`diet-marker ${d.diet === 'non-veg' ? 'non-veg' : ''}`}><i/></div><div className="dish-info"><h3>{d.name}</h3><p>{d.eta} min · {d.spiceLevel >= 3 ? 'Spicy' : d.spiceLevel ? 'Mild' : 'No heat'}{d.jainFriendly && ' · Jain-friendly'}</p><small>{d.allergens.length ? `Contains ${d.allergens.map(a => a.replaceAll('_', ' ')).join(', ')}` : 'No listed allergens'}</small><strong>{money(d.price)}</strong></div><button className="add-button" disabled={actionBusy || busy} onClick={() => void cartAction('add_to_cart', { dishId: d.id, quantity: 1 })}>ADD<Plus size={13}/></button></div>)}{!menu.dishes.length && <p className="empty-state">No dishes available for your current preferences.</p>}</div></section></div>}
    {profileOpen && <ProfileModal profile={profile} onClose={() => setProfileOpen(false)} onSave={p => { setProfile(p); setProfileOpen(false); setToast('Preferences saved. Your cart has been checked again.'); }} onLogout={() => void logout()}/>}
    {toast && <Toast text={toast} close={() => setToast('')}/>}
  </div>;
}

function AuthScreen({ onAuth }: { onAuth: (profile: Profile) => void }) {
  const [signup, setSignup] = useState(true), [name, setName] = useState(''), [email, setEmail] = useState(''), [password, setPassword] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) { e.preventDefault(); setBusy(true); setError(''); try { const result = await api<{ profile: Profile }>(`/auth/${signup ? 'signup' : 'login'}`, { method: 'POST', body: JSON.stringify({ name, email, password }) }); onAuth(result.profile); } catch (e) { setError((e as Error).message); } finally { setBusy(false); } }
  return <main className="auth-page"><section className="auth-story"><a className="wordmark" href="#">twiggy<span>●</span></a><div className="auth-story-content"><span className="eyebrow">YOUR NEXT FAVOURITE IS WAITING</span><h1>Good food.<br/><em>Zero overthinking.</em></h1><p>A little hungry? Meet your kind of food,<br/>with a little help from Genie.</p><div className="auth-art"><FoodArt large/><span className="art-label"><Sparkles size={14}/>A little magic. A great meal.</span></div></div><span className="auth-footer">Thoughtfully hungry. Always twiggy.<Sprout size={18}/></span></section><section className="auth-form-side"><div className="auth-form-wrap"><div className="genie-icon"><Sprout size={28}/></div><span className="eyebrow">PULL UP A CHAIR</span><h2>{signup ? 'Good to have you here.' : 'Back for another bite?'}</h2><p>{signup ? 'Your cravings deserve a place of their own.' : 'Your favourites and little food companion are waiting.'}</p><form onSubmit={submit}>{signup && <label>Your name<input autoComplete="name" required value={name} maxLength={80} onChange={e => setName(e.target.value)} placeholder="What should we call you?"/></label>}<label>Email address<input type="email" required autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="you@example.com"/></label><label>Password<input type="password" minLength={10} maxLength={128} required autoComplete={signup ? 'new-password' : 'current-password'} value={password} onChange={e => setPassword(e.target.value)} placeholder="At least 10 characters"/></label>{error && <p className="form-error" role="alert">{error}</p>}<button className="dark-button" disabled={busy}>{busy ? <LoaderCircle className="spin" size={17}/> : signup ? 'Let’s find your kind of good' : 'Welcome back'}<ArrowRight size={17}/></button></form><p className="auth-switch">{signup ? 'Already have a seat?' : 'New around here?'}<button onClick={() => { setSignup(!signup); setError(''); }}>{signup ? 'Sign in' : 'Create an account'}</button></p><div className="auth-note"><ShieldCheck size={17}/><span>Diet and allergen checks built in.<br/>You always have the final say.</span></div></div><small className="simulation-note">Demo orders only. No payments or real deliveries.</small></section></main>;
}
function ToolTrace({ events }: { events: ToolEvent[] }) {
  const done = events.filter(e => e.type === 'tool_end');
  return <details className="tool-trace"><summary><Code2 size={12}/>{done.length} tool {done.length === 1 ? 'call' : 'calls'}<ChevronDown size={11}/></summary>{done.map((e, i) => <div className={e.error ? 'trace-error' : ''} key={i}><span>{e.error ? '!' : '✓'} {e.name.replaceAll('_', ' ')}</span><small>{Math.round(e.durationMs ?? 0)} ms</small>{e.error && <p>{e.error}</p>}</div>)}</details>;
}
function statusLabel(status: string) { return ({ PLACED: 'Order placed', ACCEPTED: 'Kitchen confirmed', PREPARING: 'Something good is cooking', OUT_FOR_DELIVERY: 'On the way to you', DELIVERED: 'Delivered with care' } as Record<string, string>)[status] ?? status; }
function OrderCard({ order }: { order: Order }) {
  const index = statuses.indexOf(order.status);
  return <article className="order-card"><div className="order-card-top"><div><span className="little-label">ORDER #{order.id.slice(0, 8)}</span><h3>{order.cart.items[0]?.restaurant.name ?? 'Your meal'}</h3><p>{new Date(order.createdAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</p></div><span className="order-status"><span className="status-dot"/>{statusLabel(order.status)}</span></div><div className="order-progress">{statuses.map((status, i) => <div key={status} className={i <= index ? 'complete' : ''}><span>{i < index ? <Check size={12}/> : i + 1}</span><small>{['Placed', 'Accepted', 'Preparing', 'On the way', 'Delivered'][i]}</small></div>)}</div><div className="order-details"><p>{order.cart.items.map(i => `${i.quantity} × ${i.dish.name}`).join(', ')}</p><strong>{money(order.cart.total)}</strong></div><p className="order-address"><MapPin size={13}/>{order.address}</p></article>;
}
function ProfileModal({ profile, onClose, onSave, onLogout }: { profile: Profile; onClose: () => void; onSave: (profile: Profile) => void; onLogout: () => void }) {
  const [draft, setDraft] = useState(profile), [error, setError] = useState(''), [saving, setSaving] = useState(false), [token, setToken] = useState('');
  async function save(e: FormEvent) { e.preventDefault(); setSaving(true); try { onSave(await api<Profile>('/profile', { method: 'PUT', body: JSON.stringify(draft) })); } catch (e) { setError((e as Error).message); } finally { setSaving(false); } }
  return <div className="modal-overlay" onClick={onClose}><section className="modal profile-modal" role="dialog" aria-modal="true" aria-labelledby="preferences-title" onClick={e => e.stopPropagation()}><button className="modal-close" aria-label="Close preferences" onClick={onClose}><X size={20}/></button><span className="eyebrow">A MEAL THAT GETS YOU</span><h2 id="preferences-title">Your kind of good.</h2><p className="muted">A few preferences. A lot more peace of mind.</p><form onSubmit={save}><div className="form-row"><label>Your name<input required value={draft.name} maxLength={80} onChange={e => setDraft({ ...draft, name: e.target.value })}/></label><label>City<select value={draft.city} onChange={e => { const city = e.target.value as Profile['city']; setDraft({ ...draft, city, location: centers[city] }); }}>{cities.map(c => <option key={c}>{c}</option>)}</select></label></div><label>Delivery address<input required minLength={5} maxLength={300} value={draft.address} onChange={e => setDraft({ ...draft, address: e.target.value })}/></label><details className="coordinates"><summary>Delivery coordinates (used for ETA)</summary><div className="form-row"><label>Latitude<input type="number" step="any" required value={draft.location.lat} onChange={e => setDraft({ ...draft, location: { ...draft.location, lat: Number(e.target.value) } })}/></label><label>Longitude<input type="number" step="any" required value={draft.location.lng} onChange={e => setDraft({ ...draft, location: { ...draft.location, lng: Number(e.target.value) } })}/></label></div><small>City changes use its centre. Set your delivery coordinates for a precise estimate.</small></details><label>How do you eat?</label><div className="diet-options">{(['veg', 'non-veg', 'jain'] as const).map(d => <button key={d} type="button" className={draft.diet === d ? 'selected' : ''} onClick={() => setDraft({ ...draft, diet: d })}>{d === 'veg' ? 'Vegetarian' : d === 'non-veg' ? 'Everything' : 'Jain'}{draft.diet === d && <Check size={14}/>}</button>)}</div><label>Allergens to keep off your plate</label><div className="allergen-options">{allergens.map(a => <button key={a} type="button" aria-pressed={draft.allergens.includes(a)} className={draft.allergens.includes(a) ? 'selected' : ''} onClick={() => setDraft({ ...draft, allergens: draft.allergens.includes(a) ? draft.allergens.filter(x => x !== a) : [...draft.allergens, a] })}>{draft.allergens.includes(a) ? <Check size={11}/> : <Plus size={11}/>} {a.replaceAll('_', ' ')}</button>)}</div><label>Usual budget, including delivery & tax (₹)<input type="number" min={50} max={50000} required value={draft.defaultBudget} onChange={e => setDraft({ ...draft, defaultBudget: Number(e.target.value) })}/></label>{error && <p className="form-error" role="alert">{error}</p>}<button className="dark-button" disabled={saving}>{saving ? 'Saving…' : 'Save my preferences'}<Check size={16}/></button></form><details className="mcp-settings"><summary><Code2 size={15}/>Connect an MCP assistant<ChevronDown size={13}/></summary><p>Create a 7-day bearer token for MCP Inspector or another client. Your token grants access to your Twiggy profile, cart, and orders.</p><code>{window.location.origin.replace(':5173', ':3001')}/mcp</code><div className="token-actions"><button onClick={() => void api<{ token: string }>('/auth/mcp-token', { method: 'POST' }).then(r => setToken(r.token)).catch(e => setError(e.message))}>Create token</button><button onClick={() => void api('/auth/mcp-token', { method: 'DELETE' }).then(() => setToken('')).catch(e => setError(e.message))}>Revoke all tokens</button></div>{token && <><textarea readOnly aria-label="MCP bearer token" value={token}/><button className="text-button" onClick={() => void navigator.clipboard.writeText(token).catch(() => setError('Select and copy the token manually.'))}>Copy token</button></>}</details><button className="logout" onClick={onLogout}><LogOut size={14}/>Sign out</button></section></div>;
}
function Toast({ text, close }: { text: string; close: () => void }) { return <div className="toast" role="alert"><CircleHelp size={18}/><span>{text}</span><button aria-label="Dismiss message" onClick={close}><X size={16}/></button></div>; }
