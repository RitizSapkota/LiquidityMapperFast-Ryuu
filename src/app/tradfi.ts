import { tradfiKind } from '../shared/coins.ts';
import { t } from './i18n.ts';

/**
 * Ryuu (2026-12-20, owner: "Build TradFi next"): the words for the stock, index and commodity perpetuals on Hyperliquid (trade[XYZ]'s,
 * `SINGLE_MARKETS`). Every place that names one says it is a Hyperliquid perp, never the exchange's, the index's or the futures' price.
 */

/** What a single market follows ("NVIDIA shares", "S&P 500 index"), or null for a coin. */
export function followsName(coin: string): string | null {
  switch (coin) {
    case 'SP500': return t('S&P 500 index');
    case 'XYZ100': return t('US 100 index');
    case 'NVDA': return t('NVIDIA shares');
    case 'AAPL': return t('Apple shares');
    case 'TSLA': return t('Tesla shares');
    case 'GOLD': return t('Gold');
    case 'SILVER': return t('Silver');
    case 'CL': return t('WTI crude oil');
    case 'BRENTOIL': return t('Brent crude oil');
    default: return tradfiKind(coin) ? coin : null;
  }
}

/** The sentence that says what a single market's price is, or null for a coin. */
export function perpSentence(coin: string): string | null {
  const kind = tradfiKind(coin), name = followsName(coin);
  if (!kind || !name) return null;
  return kind === 'index' ? t("{coin} is a perpetual contract on Hyperliquid that follows the {name}. Its price is Hyperliquid's, not the index's.", { coin, name })
    : kind === 'stock' ? t("{coin} is a perpetual contract on Hyperliquid that follows {name}. Its price is Hyperliquid's, not the stock exchange's.", { coin, name })
    : t("{coin} is a perpetual contract on Hyperliquid that follows {name}. Its price is Hyperliquid's, not the futures market's.", { coin, name });
}
