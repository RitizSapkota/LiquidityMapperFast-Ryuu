/** Whether the main chart draws the order-flow signals (signals/detect.ts): kept per browser, the map repainted on a change. */
const KEY = 'ryuu-signals-v1';
let on = ((): boolean => { try { return localStorage.getItem(KEY) === 'on'; } catch { return false; } })();
export const signalsOn = (): boolean => on;
export function setSignals(next: boolean): void {
  on = next;
  try { localStorage.setItem(KEY, next ? 'on' : 'off'); } catch { /* storage off */ }
  dispatchEvent(new Event('ryuu-heat'));
}
