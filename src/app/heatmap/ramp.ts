/**
 * Pure sequential colour ramps for the heatmap's `'size'` style: zero DOM, theme, or i18n dependencies.
 * `'size'`: one log-scaled ramp; `'sides'`: two hues by side on a linear window.
 */
export type HeatStyleId = 'size' | 'sides';
export type Stop = [number, string];
/** Which ramp a theme paints the size heatmap with: the original thermal one (`classic`), or one of Ryuu Capital's own. */
export type HeatRampId = 'classic' | 'ryuu' | 'amber' | 'thermal' | 'bands';
/** The person's pick of colours (the Heatmap deck's Palette list): the theme's own, or one of the ramps whatever the theme. */
export type HeatRampChoice = 'theme' | 'ryuu' | 'thermal' | 'classic';
export const HEAT_RAMP_CHOICES: readonly HeatRampChoice[] = ['theme', 'ryuu', 'thermal', 'classic'];
export function readHeatRamp(raw: unknown): HeatRampChoice { return HEAT_RAMP_CHOICES.includes(raw as HeatRampChoice) ? raw as HeatRampChoice : 'theme'; }
/** The ramp a choice paints with on a theme whose own ramp is `own`. */
export const rampFor = (choice: HeatRampChoice, own: HeatRampId | undefined): HeatRampId => choice === 'theme' ? own ?? 'classic' : choice;

const DARK: Stop[] = [[0, '#050f1f'], [0.22, '#0a3a66'], [0.42, '#1479b8'], [0.6, '#7fd0f0'], [0.7, '#f4fbff'], [0.8, '#ffe14a'], [0.9, '#ff8a00'], [1, '#e8281c']];
const LIGHT: Stop[] = [[0, '#ffffff'], [0.18, '#d6e6f7'], [0.38, '#7db6e6'], [0.58, '#2a78c4'], [0.74, '#f6c244'], [0.88, '#f0701f'], [1, '#b0102a']];
/** Light ramp with warm stops aligned to the dark ramp (0.8 yellow, 0.9 orange, 1 red), used with Walls on a light theme. */
const LIGHT_WALLS: Stop[] = [[0, '#ffffff'], [0.2, '#d6e6f7'], [0.45, '#7db6e6'], [0.7, '#2a78c4'], [0.8, '#f6c244'], [0.9, '#f0701f'], [1, '#b0102a']];

// Ryuu Capital (2026-12-14, the owner's design system sheet): navy for thin depth, teal for moderate, emerald for a thick wall, gold for a
// heavy cluster, white-hot for the very largest. It replaces the thermal rainbow on the Ryuu themes.
const RYUU: Stop[] = [[0, '#050913'], [0.34, '#0a1a33'], [0.56, '#0d3848'], [0.72, '#0f6a5e'], [0.85, '#14f195'], [0.95, '#ffd166'], [1, '#ffffff']];
// Thermal (2026-12-14, members' feedback: a map that is dark where little rests reads more easily): the lower half of the range stays near the
// canvas, so only real walls light up, from a teal edge through gold and coral to a white core.
const THERMAL: Stop[] = [[0, '#040a14'], [0.62, '#071729'], [0.78, '#0c2f44'], [0.87, '#12766f'], [0.93, '#e9c44a'], [0.97, '#ff6a3d'], [1, '#fff2ea']];
// The Wall St desk's amber phosphor ramp: dark umber up through amber to a pale glow.
const AMBER: Stop[] = [[0, '#0a0805'], [0.25, '#2e1b04'], [0.48, '#7a4300'], [0.68, '#ff9900'], [0.86, '#ffd27a'], [1, '#fff6e0']];

// Key bands (Ryuu, 2026-12-15, owner's design): drawn only above the band threshold, from slate-cobalt (a moderate level) through cyan and
// emerald (strong resting depth) to amber-gold (the heaviest key levels). The start is already a colour: below it nothing is drawn.
const BANDS: Stop[] = [[0, '#1b3a7a'], [0.25, '#2563c9'], [0.48, '#3ad8ff'], [0.7, '#2bffb0'], [0.84, '#14f195'], [0.93, '#ffd166'], [1, '#f5b041']];

const hex = (value: string): [number, number, number] => { const n = parseInt(value.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; };

export function stopsFor(dark: boolean, shifted = false, ramp: HeatRampId = 'classic'): Stop[] {
  if (ramp === 'bands') return BANDS;
  if (dark && ramp === 'ryuu') return RYUU;
  if (dark && ramp === 'amber') return AMBER;
  if (dark && ramp === 'thermal') return THERMAL;
  return dark ? DARK : shifted ? LIGHT_WALLS : LIGHT;
}

/** 256×1 RGBA8 lookup table for the `'size'` style. */
export function buildLut(dark: boolean, shifted = false, ramp: HeatRampId = 'classic'): Uint8Array {
  const stops = stopsFor(dark, shifted, ramp), out = new Uint8Array(256 * 4);
  for (let i = 0; i < 256; i++) {
    const t = i / 255;
    let k = 1; while (k < stops.length - 1 && stops[k]![0] < t) k++;
    const [t0, c0] = stops[k - 1]!, [t1, c1] = stops[k]!;
    const f = Math.min(1, Math.max(0, (t - t0) / (t1 - t0))), a = hex(c0), b = hex(c1);
    for (let c = 0; c < 3; c++) out[i * 4 + c] = Math.round(a[c]! + (b[c]! - a[c]!) * f);
    out[i * 4 + 3] = 255;
  }
  return out;
}
