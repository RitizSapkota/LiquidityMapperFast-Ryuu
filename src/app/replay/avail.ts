import { t } from '../i18n.ts';

/** The heatmap at a moment (Hub.depthAt) and the footprint and CVD there (ReplayFiles.flowAt, or the page's own recording). */
export type HeatAt = 'yes' | 'before' | 'gap' | null;
export type FlowAt = 'recorded' | 'files' | 'some' | 'reading' | 'none' | null;
export type Chip = { text: string; state: 'ok' | 'warn' | 'off' };
/**
 * Ryuu (2026-12-20, owner: "make sure users know when using the replay feature the details"): what each part of the chart shows at the
 * replay's moment, as chips.
 */
export function availChips(heat: HeatAt, flow: FlowAt): Chip[] {
  const chips: Chip[] = [{ text: `${t('Candles')} ✓`, state: 'ok' }];
  const map = t('Heatmap');
  chips.push(heat === 'yes' ? { text: `${map} ✓`, state: 'ok' }
    : heat === 'before' ? { text: `${map}: ${t('not recorded this far back')}`, state: 'off' }
    : heat === 'gap' ? { text: `${map}: ${t('gap in the recording')}`, state: 'off' }
    : { text: `${map}: ${t('checking…')}`, state: 'warn' });
  const fp = t('Footprint/CVD');
  chips.push(flow === 'recorded' ? { text: `${fp} ✓`, state: 'ok' }
    : flow === 'files' ? { text: `${fp} ✓ (${t('Binance trades')})`, state: 'ok' }
    : flow === 'some' ? { text: `${fp}: ${t('Binance only')}`, state: 'warn' }
    : flow === 'reading' ? { text: `${fp}: ${t('reading…')}`, state: 'warn' }
    : flow === 'none' ? { text: `${fp}: ${t('none for this time')}`, state: 'off' }
    : { text: `${fp}: ${t('checking…')}`, state: 'warn' });
  chips.push({ text: `${t('DOM')}: ${t('not in replay')}`, state: 'off' });
  return chips;
}
/** The words on the map where a part of it is blank at the replay's moment. */
export function gapLines(heat: HeatAt, flow: FlowAt): string[] {
  const lines: string[] = [];
  if (heat === 'before' || heat === 'gap') lines.push(t('No heatmap recorded for this time'));
  if (flow === 'none') lines.push(t('No footprint or CVD for this time'));
  else if (flow === 'some') lines.push(t('Footprint and CVD here: Binance markets only'));
  return lines;
}
