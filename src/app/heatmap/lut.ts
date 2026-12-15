import type { Palette } from '../theme.ts';
import { t } from '../i18n.ts';
import { buildLut, stopsFor, type HeatRampId, type HeatStyleId, type Stop } from './ramp.ts';

export { buildLut, stopsFor, type HeatRampId, type HeatStyleId, type Stop };
export { HEAT_RAMP_CHOICES, rampFor, readHeatRamp, type HeatRampChoice } from './ramp.ts';

export const HEAT_STYLES: { id: HeatStyleId; label: string; title: string }[] = [
  { id: 'size', label: t('Size'), title: t('One colour ramp for size; log scale') },
  { id: 'sides', label: t('Sides'), title: t('Two hues: bids and asks; linear scale') },
];

/** CSS for the legend bar under the toolbar's contrast slider. */
export function legendBackground(style: HeatStyleId, palette: Palette, shifted = false, ramp: HeatRampId = palette.heat ?? 'classic'): string {
  if (style === 'sides') return `linear-gradient(to right, ${palette.askSoft}, ${palette.ask}) top / 100% 50% no-repeat, linear-gradient(to right, ${palette.bidSoft}, ${palette.bid}) bottom / 100% 50% no-repeat`;
  return `linear-gradient(to right, ${stopsFor(palette.dark, shifted, ramp).map(([t, c]) => `${c} ${Math.round(t * 100)}%`).join(', ')})`;
}
