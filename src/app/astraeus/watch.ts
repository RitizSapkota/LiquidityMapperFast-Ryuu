import { siteAnswer } from '../guide/shared-calls.ts';
import type { Store } from '../store.ts';
import type { Liquidation } from '../../shared/liquidations.ts';
import type { AlertPanel } from '../sound/alerts.ts';
import { currentCoin, scaledUsd } from '../coin.ts';
import { usd } from '../format.ts';
import { instrumentShown } from '../cvd/ids.ts';
import { replaying } from '../replay/clock.ts';
import { toast } from '../toast.ts';
import { CASCADE_PARAMS, Cascades, MarketState, stateText, type SignalType } from './state.ts';

/**
 * Ryuu Capital (2026-12-06): Astraeus Alerts. While it is on, the terminal's alert rules run whether or not their sounds are (sound/alerts.ts
 * asks `on()` and hands each finding to `seen`), liquidation cascades are added up here, and everything lands in one feed (the Alerts panel,
 * guide/alerts-panel.ts). When several different kinds pile up on the coin within a short while, the rare "abnormal market state" alert goes
 * off: a sound under the page's Sounds switch, a message through Notify when it is set up, and a note at the foot of the page.
 *
 * Who may switch it on is the owner's choice in the back office (members, or everyone): /api/site says which, /api/ai whether this visitor is
 * a member. The check is a courtesy in the page, not a lock: the alerts are worked out in the visitor's own browser from data it already has.
 */

export interface FeedItem { at: number; type: SignalType | 'state'; side: 'buy' | 'sell' | null; text: string; coin: string }
export type Access = 'ok' | 'members' | 'checking';

const WANT_KEY = 'hlm-ryuu-alerts', FEED_KEY = 'hlm-ryuu-alerts-feed', MAX_FEED = 60;
/** A liquidation older than this when it arrives is history (a tab catching up): it is not counted. */
const LIQ_FRESH_MS = 30_000;

const TYPE_OF: Partial<Record<AlertPanel, SignalType>> = { flow: 'flow', book: 'wall', bars: 'bars', oi: 'oi', depth: 'depth', depthPane: 'depth' };

export class AstraeusWatch {
  readonly feed: FeedItem[] = (() => { try { return (JSON.parse(localStorage.getItem(FEED_KEY) ?? '[]') as FeedItem[]).slice(-MAX_FEED); } catch { return []; } })();
  unread = 0;
  access: Access = 'checking';
  #want = (() => { try { return localStorage.getItem(WANT_KEY) === 'on'; } catch { return false; } })();
  #state = new MarketState();
  #cascades = new Cascades();
  #coin = '';
  #listeners = new Set<() => void>();
  /** Plays and sends the market-state alert (main.ts: the page's Alerts). */
  fire: (now: number, text: string) => void = () => {};

  constructor(private store: Store, private clock: () => number = Date.now) {}

  /** Whether the person switched it on (whatever the access). */
  get wanted(): boolean { return this.#want; }
  /** Whether it is watching now. */
  on(): boolean { return this.#want && this.access === 'ok' && !replaying(); }

  listen(f: () => void): () => void { this.#listeners.add(f); return () => this.#listeners.delete(f); }
  #changed(): void { for (const f of this.#listeners) f(); }

  /** Asks the site who may use it; with no answer (a page served without the site's functions) it is allowed. */
  async check(): Promise<Access> {
    try {
      const site = await siteAnswer<{ alerts?: string }>().catch(() => null);
      if (!site || site.alerts === 'everyone') this.access = 'ok';
      else {
        const me = await fetch('/api/ai', { credentials: 'same-origin' }).then(r => r.ok ? r.json() as Promise<{ member?: boolean }> : null);
        this.access = !me || me.member ? 'ok' : 'members';
      }
    } catch { this.access = 'ok'; }
    this.#changed();
    return this.access;
  }

  setWanted(v: boolean): void {
    this.#want = v;
    try { localStorage.setItem(WANT_KEY, v ? 'on' : 'off'); } catch { /* for this view */ }
    if (!v) { this.#state.reset(); this.#cascades.reset(); }
    this.#changed();
  }

  markRead(): void { if (this.unread) { this.unread = 0; this.#changed(); } }
  clear(): void { this.feed.length = 0; this.unread = 0; this.#save(); this.#changed(); }

  /** A finding of one of the terminal's rules (sound/alerts.ts `#fire`). */
  seen(at: number, panel: AlertPanel, side: 'buy' | 'sell' | null, text: string): void {
    const type = TYPE_OF[panel];
    if (type && this.on()) this.#add({ at, type, side, text, coin: currentCoin().coin });
  }

  /** Fresh liquidations from the live stream (main.ts). */
  liquidations(items: readonly Liquidation[]): void {
    if (!this.on()) return;
    const now = this.clock(), shown = instrumentShown(this.store.state), min = scaledUsd(CASCADE_PARAMS.usd);
    for (const l of items) {
      if (now - l.t > LIQ_FRESH_MS || !shown(l.id)) continue;
      const c = this.#cascades.add(now, l.side, l.usd, min);
      if (!c) continue;
      this.#add({ at: now, type: 'liq', side: c.side === 'long' ? 'sell' : 'buy', coin: currentCoin().coin,
        text: `${c.side === 'long' ? 'Longs' : 'Shorts'} liquidated: $${usd(c.usd)} in ${Math.round(CASCADE_PARAMS.windowMs / 1000)} s (${c.n} fills)` });
    }
  }

  #add(item: FeedItem): void {
    if (item.coin !== this.#coin) { this.#coin = item.coin; this.#state.reset(); }
    this.#push(item);
    if (item.type === 'state') return;
    const st = this.#state.add({ at: item.at, type: item.type, side: item.side, text: item.text });
    if (!st) return;
    const text = stateText(item.coin, st);
    this.#push({ at: item.at, type: 'state', side: st.lean === 'mixed' ? null : st.lean, text, coin: item.coin });
    this.fire(item.at, text);
    toast(`✦ Astraeus: ${text}`, { ms: 15_000, action: { label: 'Open alerts', run: () => { void import('../guide/alerts-panel.ts').then(m => m.toggleAlerts(this, this.store, true)); } } });
  }

  #push(item: FeedItem): void {
    this.feed.push(item);
    if (this.feed.length > MAX_FEED) this.feed.splice(0, this.feed.length - MAX_FEED);
    this.unread++;
    this.#save();
    this.#changed();
  }
  #save(): void { try { localStorage.setItem(FEED_KEY, JSON.stringify(this.feed.slice(-40))); } catch { /* kept for this view */ } }
}
