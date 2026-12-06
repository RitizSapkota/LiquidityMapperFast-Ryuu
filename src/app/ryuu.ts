/**
 * Ryuu Capital's owner switches, read at build time from the project's `.env` (Vite's `VITE_*` variables).
 *
 * `VITE_RYUU_PLUS_DATA`: the Plus layers (stops, take profits, the +PnL and −PnL trader groups, and the liquidation levels' history older than
 * a week) come from liquiditymapper.com's servers, whose terms allow them for one's own reading and not in a service. Off (the default in
 * every build, and whenever the variable is missing): the page never asks for them, and their choices keep a lock that says they are coming.
 * Set it to `true` only with the data owner's permission or a source of your own, then rebuild.
 *
 * Outside a Vite build (the Node test suite) there is no `import.meta.env`, and the page runs as the original does, so the suite keeps testing
 * the original behaviour; `setRyuuPlusDataForTests` runs it with the switch off.
 */
const env = (import.meta as { env?: Record<string, string | boolean | undefined> }).env;
const fromEnv = (): boolean => env ? String(env.VITE_RYUU_PLUS_DATA ?? 'false').toLowerCase() === 'true' : true;

let override: boolean | null = null;
/** Whether the Plus layers may be read and drawn. */
export const ryuuPlusData = (): boolean => override ?? fromEnv();
/** For tests: false runs the page with the switch off, null goes back to the build's value. */
export function setRyuuPlusDataForTests(on: boolean | null): void { override = on; }
