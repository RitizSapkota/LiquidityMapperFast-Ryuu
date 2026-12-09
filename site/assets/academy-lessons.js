// Ryuu Academy lessons (Ryuu Capital, 2026-12-05). Original text; every number and formula here is standard and checkable, and the
// research cited is named so a member can read it. Each lesson: id, module, title, minutes, lead, body (HTML), quiz [{q, a}], terminal (what
// to open in the Ryuu Terminal to practise it).
window.RYUU_LESSONS = [
{ id: 'market', module: 'Foundations', title: 'How a crypto market works', minutes: 7,
  lead: 'Every price you see is the last trade between someone who waited and someone who did not.',
  body: `
<h3>The order book</h3>
<p>An exchange keeps two lists. <b>Bids</b> are orders to buy at a price or lower; <b>asks</b> (offers) are orders to sell at a price or higher. The highest bid and the lowest ask are the <b>best bid</b> and <b>best ask</b>; the gap between them is the <b>spread</b>. On BTC perpetuals at the big venues the spread is usually one tick, because so many orders compete at the top.</p>
<h3>Makers and takers</h3>
<p>A <b>limit order</b> that does not trade at once rests in the book: you are a <b>maker</b>, you add liquidity, and exchanges usually charge you less. A <b>market order</b> (or a limit order priced through the other side) trades at once against resting orders: you are a <b>taker</b>. Price only moves when takers use up all the resting orders at a level. That is the single most useful idea in order flow: <em>resting orders absorb, aggressive orders move price.</em></p>
<h3>Slippage and depth</h3>
<p>A large market order walks the book: it fills at the best price, then the next, and so on. The difference between the price you expected and your average fill is <b>slippage</b>. <b>Depth</b> is how much size rests within some distance of the price (say ±1%). Thin depth means a modest order can move price a long way, which is why moves are sharpest when the book is empty.</p>
<h3>Spot and derivatives</h3>
<p><b>Spot</b> markets swap the coin itself for cash. <b>Perpetual futures</b> ("perps") are contracts that track the price with no expiry and allow leverage. On BTC, perp volume is usually several times spot volume, so perps often lead short-term moves while spot buying tends to show conviction. The terminal lets you view spot, perp or both, aggregated across venues.</p>
<p class="note">Why aggregate? The same coin trades on many exchanges at almost the same price, kept in line by arbitrage. Looking at one venue shows part of the picture; adding them shows where the real size sits.</p>`,
  quiz: [
    { q: 'Price is at 60,000 with a large ask wall at 60,100. What has to happen for price to trade 60,150?', a: 'Takers must buy through the whole wall at 60,100 (or its owner cancels it). Resting orders do not move price; aggressive orders that use them up do.' },
    { q: 'You buy with a market order and fill on average 0.08% above the last price. What is that called and what causes it?', a: 'Slippage: your order walked up through the asks because the size at the best ask was smaller than your order.' },
    { q: 'Are you a maker or a taker when your limit buy rests below the price and is later filled?', a: 'A maker: your order rested in the book and someone else\'s aggressive order traded into it.' }],
  terminal: 'Open the Book and Depth panels and watch the best bid and ask change as trades print on the tape.' },

{ id: 'perps', module: 'Foundations', title: 'Perpetual futures, leverage and funding', minutes: 8,
  lead: 'Leverage changes how big a position is, not how much you should risk.',
  body: `
<h3>Margin and leverage</h3>
<p>To open a perp position you post <b>margin</b>. Leverage is position size divided by margin: $1,000 of margin controlling a $10,000 position is 10×. Leverage does not change what a 1% move is worth on a $10,000 position ($100); it changes how much of your account is tied up and how close your <b>liquidation price</b> is.</p>
<h3>Mark price</h3>
<p>Exchanges liquidate and value positions against a <b>mark price</b>, usually built from the spot index of several exchanges plus a funding-basis term, not the last trade on that one exchange. This stops a single wick on one venue from liquidating everyone.</p>
<h3>Funding</h3>
<p>A perp has no expiry, so something has to pull its price back to spot. That is <b>funding</b>: a periodic payment between longs and shorts. When the perp trades above the index, funding is positive and <b>longs pay shorts</b>; below, it is negative and shorts pay longs. The payment is <code>position notional × funding rate</code>. Binance and Bybit settle BTC funding every 8 hours (some pairs every 4 or 1); Hyperliquid settles every hour. A rate of 0.01% per 8 hours is about 11% a year.</p>
<p>Very positive funding means longs are paying heavily to stay in: the crowd is long and leveraged. That is information about positioning, not a timing signal on its own; funding can stay high for weeks in a strong trend.</p>
<h3>Open interest</h3>
<p><b>Open interest (OI)</b> is the number of contracts open. Every contract has a long and a short, so OI rising means new positions are being opened on both sides; falling means positions are closing. Read it with price and taker flow: price up with OI up and aggressive buying is commonly read as new longs opening; price up with OI down suggests shorts closing (a squeeze). The terminal's NL/NS split estimates new longs, new shorts, longs closed and shorts closed for each candle; it is an estimate and says so.</p>`,
  quiz: [
    { q: 'Funding is +0.03% per 8 hours and you hold a $20,000 long. What do you pay or receive at each settlement?', a: 'You pay $6 (20,000 × 0.0003). Positive funding: longs pay shorts.' },
    { q: 'BTC falls 3% while open interest falls sharply. What is the most likely story?', a: 'Longs closing or being liquidated, not new shorts opening. Falling OI means positions closed.' },
    { q: 'Does 20× leverage make a 1% move on a $5,000 position worth more than at 2×?', a: 'No. 1% of $5,000 is $50 either way. Higher leverage only means less margin is posted and the liquidation price is closer.' }],
  terminal: 'Turn on the OI and Funding panes; set OI bars to NL/NS and compare them with the candles.' },

{ id: 'liquidations', module: 'Foundations', title: 'Liquidations and cascades', minutes: 8,
  lead: 'A liquidation is a market order nobody chose to place.',
  body: `
<h3>Where a position is liquidated</h3>
<p>When losses eat a position's margin down to the <b>maintenance margin</b>, the exchange closes it with a market order. For an isolated, linear (USDT-margined) position, ignoring fees, a good approximation is:</p>
<p><code>Long: liq ≈ entry × (1 − 1/L + MMR)</code><br><code>Short: liq ≈ entry × (1 + 1/L − MMR)</code></p>
<p>where L is leverage and MMR the maintenance margin rate (around 0.4–0.5% for small BTC positions on the large venues; higher for bigger tiers). A 10× long from 60,000 with MMR 0.5% is liquidated near 60,000 × (1 − 0.1 + 0.005) = 54,300, about 9.5% lower. At 50× the same long dies about 1.5% lower. Cross margin uses the whole account balance, so its liquidation price depends on everything else in the account.</p>
<h3>Why cascades happen</h3>
<p>Liquidations of longs are forced <b>sells</b>; liquidations of shorts are forced <b>buys</b>. When many positions share nearby liquidation prices, the first forced orders push price into the next group, which adds more forced orders: a <b>cascade</b>. Cascades are fastest when the book is thin, which is why the sharpest wicks often come on weekends or at night for the main trading regions, and why they often reverse once the forced flow is done.</p>
<h3>What liquidation levels can and cannot tell you</h3>
<p>Most exchanges do not publish who is liquidated where. Hyperliquid positions are on-chain, so their liquidation prices can be read directly; the terminal's liquidation levels come from that data (with a credit to the provider on the chart). Elsewhere, "liquidation heatmaps" are estimates built from open interest and assumed leverage. Either way they show <em>where forced orders would start if price got there</em>, not where price will go. Price often moves toward large clusters because they are liquidity, but clusters can also sit untouched for days.</p>
<p class="note">Practical use: treat a big cluster as a place where a move could accelerate, and plan your stop so it is not inside the cluster that would fuel the move against you.</p>`,
  quiz: [
    { q: 'Approximate the liquidation price of a 20× isolated long from 50,000 with MMR 0.5%.', a: '50,000 × (1 − 0.05 + 0.005) = 47,750, about 4.5% below entry.' },
    { q: 'Short liquidations cluster just above the price. If price reaches them, what kind of orders appear?', a: 'Forced market buys, which can push price higher still (a short squeeze).' },
    { q: 'Why is a liquidation level not a price target?', a: 'It only says where forced orders would begin if price trades there. Whether price goes there depends on everyone else\'s orders.' }],
  terminal: 'Turn on Liq levels and the liquidation column; point at a band to read the dollars, positions and distance. Then open Outlook.' },

{ id: 'heatmap', module: 'Reading the terminal', title: 'The heatmap: walls, pulls and absorption', minutes: 8,
  lead: 'The heatmap is the order book with a memory.',
  body: `
<h3>What you are looking at</h3>
<p>Each column of the heatmap is a moment in time; each row is a price. The colour is how much size rested at that price at that moment. Bright horizontal lines are orders that sat there a long time: <b>walls</b>. Candles drawn on top show what price did against them.</p>
<h3>Three things a wall can do</h3>
<ul>
<li><b>Hold.</b> Price trades into it, takers hit it, and it refills or stays. Price bounces. This is <b>absorption</b>: aggressive orders are being soaked up by passive ones.</li>
<li><b>Get eaten.</b> Takers trade through it. When a large wall is consumed, the side that was relying on it is wrong, and price often moves quickly afterwards.</li>
<li><b>Get pulled.</b> The orders vanish as price approaches. A wall that disappears before it is touched was never going to be filled. Placing large orders you intend to cancel to mislead others is <b>spoofing</b>; it is illegal in regulated futures markets (for example under the US Dodd-Frank Act) and common in crypto.</li>
</ul>
<h3>How to read it without fooling yourself</h3>
<p>A wall far from the price tells you little: it can be cancelled in a millisecond. The information is in the <em>reaction</em> when price arrives. Watch the tape and the footprint at that moment: large taker volume with no progress means absorption; the wall shrinking without trades means a pull.</p>
<p>Change the contrast slider until only the largest orders stand out, and look at several venues aggregated: one exchange's wall can be a single participant, the same level stacked across venues is more meaningful.</p>
<p class="note">Rule of thumb: liquidity attracts price, and price leaves liquidity behind quickly once it is gone.</p>`,
  quiz: [
    { q: 'Price reaches a bright bid wall; the tape prints heavy selling but price does not go lower. What is happening?', a: 'Absorption: passive buyers at the wall are taking all the aggressive selling.' },
    { q: 'A large ask wall disappears when price is a few ticks away, with no trades at that price. What is the likely explanation?', a: 'The orders were pulled, possibly spoofed. They were not meant to be filled.' },
    { q: 'Why does a wall 5% away from price tell you little?', a: 'It can be cancelled instantly at no cost. Only the reaction when price arrives shows whether it is real.' }],
  terminal: 'Use the Heatmap contrast slider and the Sides colouring; open the Flow column to see the tape beside the map.' },

{ id: 'orderflow', module: 'Reading the terminal', title: 'Order flow: delta, CVD and the footprint', minutes: 9,
  lead: 'Who was in a hurry, and did it work?',
  body: `
<h3>Delta</h3>
<p>Every trade has an aggressor. <b>Delta</b> for a candle is taker buy volume minus taker sell volume. A candle that closes up on negative delta means sellers were aggressive but passive buyers absorbed them; that disagreement is often more useful than delta that matches the candle.</p>
<h3>CVD</h3>
<p><b>Cumulative volume delta (CVD)</b> adds delta up over time. Its level is arbitrary (it depends on where you start counting); its <em>slope</em> and its divergence from price are what matter:</p>
<ul>
<li>Price makes a higher high, CVD makes a lower high: the new high was reached with less aggressive buying. Buyers may be tiring, or passive sellers are absorbing.</li>
<li>Price flat, CVD rising strongly: aggressive buying is being absorbed by a seller. If the seller finishes, price can lift fast; if not, the buyers are trapped.</li>
</ul>
<h3>Spot against perp</h3>
<p>Comparing spot CVD with perp CVD separates leveraged speculation from cash buying. Rallies led by perp buying with flat spot CVD are more often reversed (and leave liquidations behind); rallies with spot CVD leading tend to hold better. This is a tendency, not a law.</p>
<h3>The footprint</h3>
<p>A <b>footprint</b> splits each candle into price levels and shows the volume bought and sold at each. Things to look for:</p>
<ul>
<li><b>Imbalances:</b> buying at one price several times larger than selling at the price below (diagonal comparison), stacked over three or more levels, shows strong initiative.</li>
<li><b>Absorption at extremes:</b> heavy volume at a candle's high or low with no follow-through.</li>
<li><b>Unfinished auctions:</b> a candle extreme with trades on both sides suggests price may return.</li>
</ul>
<p class="note">Most of the footprint is noise. Look at it only at your levels, when something unusual prints.</p>`,
  quiz: [
    { q: 'A 15-minute candle closes green but its delta is strongly negative. What does that suggest?', a: 'Aggressive sellers were absorbed by passive buyers, who won the candle.' },
    { q: 'Price makes a new high while perp CVD rises and spot CVD falls. What is the usual reading?', a: 'The move is driven by leveraged perp buying without spot support, so it is more fragile and prone to reversal.' },
    { q: 'Why is the absolute value of CVD not meaningful?', a: 'It depends on where the counting starts. Only its direction and its divergence from price carry information.' }],
  terminal: 'Turn on the Delta pane (style Candles) and the Spot and perpetual CVD script; zoom into 1-minute candles with Footprint on.' },

{ id: 'profile', module: 'Auction theory', title: 'Volume profile: value, POC and gaps', minutes: 9,
  lead: 'Where the market spent its time and volume is where it agreed on value.',
  body: `
<h3>The parts of a profile</h3>
<ul>
<li><b>Point of control (POC):</b> the price with the most volume in the range.</li>
<li><b>Value area (VA):</b> the prices around the POC that hold about 70% of the volume, a convention taken from one standard deviation of a normal distribution. Its edges are the <b>value area high (VAH)</b> and <b>low (VAL)</b>.</li>
<li><b>High-volume nodes (HVN):</b> thick parts of the profile: prices the market accepted.</li>
<li><b>Low-volume nodes (LVN):</b> thin parts: prices the market rejected or passed through quickly.</li>
</ul>
<h3>How the value area is built</h3>
<p>Start at the POC. Compare the volume of the two price rows above it with the two below; add the larger pair to the value area. Repeat until 70% of the range's volume is inside. (Some platforms add one row at a time; the result is close.)</p>
<h3>Why nodes react</h3>
<p>Price tends to <b>slow down at HVNs</b> because many participants have positions there and both sides are willing to trade. It tends to <b>move quickly through LVNs</b> because few are willing to trade there. An LVN between two HVNs is often a fast path from one to the other.</p>
<h3>Single prints and gaps</h3>
<p>A <b>single print</b> is a price traded in only one period during a range (in market profile, a single TPO letter). It marks a fast, one-sided move. Two readings exist and both are useful: in a strong trend, single prints act as support or resistance while the move is genuine; once the trend fails, price often comes back to "repair" them. Decide which regime you are in before you trade a gap.</p>
<p class="note">Profiles answer "where is value?" Price above value that is accepted (time and volume build there) is bullish; price above value that is quickly rejected back inside is not.</p>`,
  quiz: [
    { q: 'What share of volume does the value area hold by convention, and where does that number come from?', a: 'About 70%, from roughly one standard deviation either side of the mean in a normal distribution.' },
    { q: 'Price leaves an HVN and enters a thin LVN above it. What do you expect?', a: 'Fast movement through the LVN, often to the next HVN, unless it is quickly rejected back into the HVN.' },
    { q: 'Give the two readings of single prints.', a: 'While the move is genuine, they hold as support or resistance; once it fails, price often returns to fill them.' }],
  terminal: 'Turn on Volume profile (fixed range or session); compare the POC and value area with the heatmap walls.' },

{ id: 'auction', module: 'Auction theory', title: 'The auction: balance, imbalance and day types', minutes: 10,
  lead: 'Markets exist to find the price where the most business can be done.',
  body: `
<p>This framework comes from J. Peter Steidlmayer's Market Profile, developed at the Chicago Board of Trade, and James Dalton's books <i>Mind Over Markets</i> and <i>Markets in Profile</i>. It was built for exchanges with an opening bell; crypto trades all day, so use sessions or UTC days as your "day".</p>
<h3>Balance and imbalance</h3>
<p>A market in <b>balance</b> rotates between edges that both sides accept: a range. A market in <b>imbalance</b> moves directionally to find new participants: a trend. Most of the time is spent in balance; most of the money is made or lost in the transitions.</p>
<h3>Initiative and responsive activity</h3>
<p><b>Responsive</b> traders act against moves away from value: they buy below value and sell above it. <b>Initiative</b> traders act in the direction of a move away from value: they buy above value and sell below it. In balance, responsive activity wins at the edges. A breakout that keeps attracting initiative activity (and whose new prices gain time and volume) is real; one that is met by responsive activity and returns into value is a failed auction.</p>
<h3>Longer timeframe and shorter timeframe</h3>
<p>Short-timeframe traders (scalpers, market makers) create most of the volume but little of the direction. Longer-timeframe participants (funds, treasuries, larger swing traders) are fewer but move value. The skill is to notice when they are active: range extension beyond the early range, a trend day, one-timeframing.</p>
<h3>Day types, briefly</h3>
<ul>
<li><b>Normal / normal variation:</b> a wide early range, small extension; balance.</li>
<li><b>Trend day:</b> a narrow early range and steady one-direction extension, with price closing near the extreme. Do not fade it.</li>
<li><b>Double distribution:</b> balance, a fast move, balance again at a new level, with a thin area (single prints) between.</li>
<li><b>Neutral:</b> range extension on both sides, close in the middle: neither side in control.</li>
</ul>
<p><b>One-timeframing</b> means each period's low is above the previous period's low (up) or each high below the previous high (down). As long as it lasts, one side is in control.</p>
<h3>The 80% rule, with a caveat</h3>
<p>The traditional rule: if price opens outside the previous value area and then trades back inside it for two consecutive 30-minute periods, there is a high probability (the name says 80%) that it crosses the whole value area. Independent tests on modern futures data usually find a lower rate. Treat it as a reason to watch for the far edge, not a probability to bet on.</p>`,
  quiz: [
    { q: 'Price breaks above a range, and the next hours build volume and time above the old high. Initiative or responsive, and what does it mean?', a: 'Initiative buying that is being accepted: the auction is moving value higher and the breakout is genuine.' },
    { q: 'What is one-timeframing up?', a: 'Each period makes a higher low than the previous one, showing one side in control.' },
    { q: 'Why should crypto traders adapt opening-based rules?', a: 'Crypto has no opening bell. Rules built on the open need a chosen session or UTC day as their reference, and their statistics may not carry over.' }],
  terminal: 'Turn on TPO (market profile) for the UTC day; look for the early range, extensions and single prints.' },

{ id: 'vwap', module: 'Auction theory', title: 'VWAP and anchored VWAP', minutes: 6,
  lead: 'The average price everyone actually paid.',
  body: `
<h3>What VWAP is</h3>
<p><b>Volume-weighted average price</b> = Σ(price × volume) / Σ(volume), accumulated from a starting point. Most platforms use each bar's typical price (high + low + close) / 3. Session VWAP restarts each day; institutions use it as an execution benchmark (beating VWAP means you bought cheaper than the average participant), which is one reason price reacts to it.</p>
<h3>Bands</h3>
<p>Standard-deviation bands around VWAP show how stretched price is relative to the volume-weighted mean. In balance, price tends to rotate around VWAP and the ±1σ band. In a trend, price holds on one side of VWAP and pullbacks to it are bought (or sold).</p>
<h3>Anchored VWAP</h3>
<p>An <b>anchored VWAP</b> starts at a moment you choose: a major low, a high, a news event, the start of a cascade. It answers: "Are the people who bought since that moment in profit or loss on average?" Price above a VWAP anchored at a major low means the average buyer since then is in profit; a break below it puts them under water and can trigger selling. Anchoring at the high of a crash and at the low of the crash gives you the two sides' average costs.</p>
<p class="note">VWAP is a reference, not a signal. It is most useful together with where value (the profile) sits and whether the market is balanced or trending.</p>`,
  quiz: [
    { q: 'Write the VWAP formula.', a: 'Sum of (price × volume) divided by the sum of volume, from the anchor point.' },
    { q: 'You anchor a VWAP at last week\'s major low and price falls below it. What does that say about buyers since that low?', a: 'On average, they are now losing money, which can add to selling pressure.' },
    { q: 'In a strong uptrend, how does price usually behave around session VWAP?', a: 'It stays above it, and pullbacks to VWAP tend to be bought.' }],
  terminal: 'Turn on VWAP with bands; right-click a candle to anchor a VWAP at a swing low or high.' },

{ id: 'sessions', module: 'Auction theory', title: 'Sessions, weekends and time', minutes: 6,
  lead: 'Crypto never closes, but its traders sleep.',
  body: `
<h3>The three regions</h3>
<p>Liquidity follows the working day. Rough UTC windows: <b>Asia</b> 00:00–08:00, <b>Europe</b> 07:00–16:00 (London opens 08:00 local), <b>US</b> 13:00–21:00. US stocks open at 09:30 New York time, which is 14:30 UTC in winter and 13:30 UTC in summer; US economic data is released at 08:30 New York time. Overlaps (Europe and US) usually carry the most volume. Daylight-saving changes move all of these by an hour.</p>
<h3>What changes by session</h3>
<p>Ranges set in a quiet session are often tested when a busier one opens. Moves that start in thin hours can be fast but less trustworthy. Build a profile per session to see which session is building value and which is just rotating.</p>
<h3>Weekends and the CME</h3>
<p>Weekend liquidity is thinner, so the same order moves price further and liquidation cascades run further. CME Bitcoin futures trade from Sunday evening to Friday afternoon (US Central time) with a daily one-hour break; if spot moves over the weekend, the CME chart shows a <b>gap</b> between Friday's close and Sunday's open. Gaps are often, but not always, revisited; many stay open for months.</p>
<h3>Scheduled events</h3>
<p>US CPI, jobs reports and FOMC decisions move all risk assets. Spreads widen and the book thins in the minutes before; slippage on stops can be severe. Know the calendar before you trade.</p>`,
  quiz: [
    { q: 'What time is the US stock market open in UTC in January?', a: '14:30 UTC (09:30 New York, Eastern Standard Time).' },
    { q: 'Why do weekend liquidation cascades often run further?', a: 'The book is thinner, so each forced order moves price more and reaches more liquidation levels.' },
    { q: 'Does a CME gap have to be filled?', a: 'No. Many are revisited, but some stay open for a long time. It is a reference level, not a guarantee.' }],
  terminal: 'Use the Key levels layer and a session volume profile; replay a past weekend with Go to and Replay.' },

{ id: 'indicators', module: 'Indicators', title: 'RSI, divergences and exhaustion', minutes: 7,
  lead: 'Indicators describe what price did. They do not know what it will do.',
  body: `
<h3>RSI</h3>
<p>J. Welles Wilder's <b>Relative Strength Index</b> (1978) compares the average of up closes with the average of down closes over a period (14 by default), smoothed with Wilder's moving average, on a 0–100 scale: <code>RSI = 100 − 100 / (1 + avg gain / avg loss)</code>. Readings above 70 are called overbought and below 30 oversold. In strong trends RSI can stay above 70 or below 30 for a long time, so these are descriptions, not sell or buy signals.</p>
<h3>Divergences</h3>
<p>A <b>bearish divergence</b> is a higher high in price with a lower high in RSI; a <b>bullish divergence</b> is a lower low in price with a higher low in RSI. They show momentum fading. Two things to know: a divergence is only confirmed after the swing is confirmed (some candles later), and divergences often appear several times in a row before a trend actually turns. Use them with a level (a profile edge, a liquidity wall, an anchored VWAP) and a clear invalidation.</p>
<h3>Exhaustion</h3>
<p>Long runs of closes in one direction, ending at a fresh extreme, mark moves that may be running out of fuel. The terminal's <b>Exhaustion levels</b> script draws the extreme where such a run ended and keeps it until a close goes through. It is useful as a reference for where a move stopped before.</p>
<h3>Tools are not strategies</h3>
<p>An indicator becomes useful only inside a plan: where you enter, why, where you are wrong, and what you expect. Test any idea over many examples before you trust it, including the cases where it failed.</p>`,
  quiz: [
    { q: 'Price makes a lower low; RSI makes a higher low. Name it and say what it means.', a: 'A bullish divergence: downside momentum is weakening. It is not a buy signal on its own.' },
    { q: 'Why does a divergence mark appear several candles after the actual low or high?', a: 'The swing has to be confirmed by candles on both sides before the comparison can be made.' },
    { q: 'RSI has been above 70 for three days during a rally. Is that a reason to short?', a: 'No. Strong trends keep RSI overbought for long periods; it only describes momentum.' }],
  terminal: 'Scripts → Add RSI with divergences and Exhaustion levels; read their tips in the Scripts panel.' },

{ id: 'sizing', module: 'Risk and process', title: 'Position sizing and leverage', minutes: 8,
  lead: 'Decide what you can lose first. The size follows.',
  body: `
<h3>Risk per trade</h3>
<p>Choose a fixed fraction of your account to risk per trade. Professionals commonly use 0.25–1%; beginners should stay at the low end. "Risk" means the loss if your stop is hit, not the position size.</p>
<h3>The formula</h3>
<p><code>Position size (coins) = (account × risk %) / |entry − stop|</code></p>
<p>Example: a $10,000 account risking 1% ($100), long BTC at 60,000 with a stop at 59,400 (600 away): size = 100 / 600 = 0.1667 BTC, a $10,000 position. Fees and slippage add to the loss, so leave room for them.</p>
<h3>Leverage comes last</h3>
<p>That $10,000 position needs $1,000 of margin at 10× or $500 at 20×. Your risk is $100 in both cases. Leverage only decides how much margin is tied up and where liquidation sits; always check that your <b>liquidation price is well beyond your stop</b>. If it is not, reduce leverage. Never let the exchange's liquidation be your stop.</p>
<h3>Why the fraction matters</h3>
<p>Losses compound against you: after a 10% loss you need 11.1% to recover, after 25% you need 33.3%, after 50% you need 100%. With 1% risk, ten losses in a row (which will happen eventually) cost about 9.6%. With 10% risk, they cost about 65%.</p>
<p class="note">Use the calculators in Tools: put in your account, risk, entry and stop, and they give the size, the margin and the liquidation price.</p>`,
  quiz: [
    { q: 'Account $5,000, risk 0.5%, short at 62,000, stop 62,500. Position size?', a: '$25 / 500 = 0.05 BTC ($3,100 notional).' },
    { q: 'After a 40% drawdown, what gain gets you back to where you started?', a: '0.4 / 0.6 ≈ 66.7%.' },
    { q: 'Your 25× long has its liquidation price above your stop. What should you change?', a: 'Lower the leverage (post more margin) until liquidation is well beyond the stop. The risk per trade stays the same.' }],
  terminal: 'Use Tools → Position size and Liquidation price below, then mark your stop with Draw on the chart.' },

{ id: 'expectancy', module: 'Risk and process', title: 'R multiples, expectancy and win rate', minutes: 7,
  lead: 'A strategy is a distribution of outcomes, not a single trade.',
  body: `
<h3>R</h3>
<p>Call your planned risk on a trade <b>1R</b>. A trade that makes three times what you risked is +3R; a full stop-out is −1R. Measuring in R lets you compare trades of different sizes and markets.</p>
<h3>Expectancy</h3>
<p><code>Expectancy (R per trade) = win rate × average win (R) − loss rate × average loss (R)</code></p>
<p>Win 40% of the time at +2.5R and lose 60% at −1R: 0.4 × 2.5 − 0.6 × 1 = +0.4R per trade before costs. Win 70% at +0.5R and lose 30% at −1.5R: 0.35 − 0.45 = −0.1R: a high win rate that loses money.</p>
<h3>Break-even win rate</h3>
<p>For a reward-to-risk of r, you break even at a win rate of <code>1 / (1 + r)</code>: 50% at 1:1, 33% at 2:1, 25% at 3:1, before costs. Fees and slippage raise these numbers, more so on short timeframes where your average win is small compared with the costs.</p>
<h3>Variance</h3>
<p>Even a positive-expectancy system has long losing streaks. With a 40% win rate, the chance of eight losses in a row somewhere in 200 trades is high. You need a sample of dozens to hundreds of trades before your results say much about your edge. Judge the process, not the last trade.</p>`,
  quiz: [
    { q: 'Win rate 45%, average win 1.8R, average loss 1R. Expectancy?', a: '0.45 × 1.8 − 0.55 × 1 = 0.26R per trade before costs.' },
    { q: 'What win rate do you need to break even at 3:1 reward-to-risk?', a: '25%, before costs.' },
    { q: 'Why can a 70% win rate lose money?', a: 'If the average loss is large relative to the average win, the losses outweigh the frequent small wins.' }],
  terminal: 'Log every trade in the Journal below in R; check your expectancy after 30 trades, then 100.' },

{ id: 'playbook', module: 'Risk and process', title: 'Building a playbook and a routine', minutes: 8,
  lead: 'Write down the few situations you trade, and ignore the rest.',
  body: `
<h3>What a setup needs</h3>
<p>Each setup in your playbook should state: the <b>context</b> (trend or balance, which session), the <b>location</b> (which level: value edge, LVN, wall, anchored VWAP, liquidation cluster), the <b>trigger</b> (what you must see: absorption on the footprint, a reclaim, a divergence at the level), the <b>invalidation</b> (the price where the idea is wrong, which is your stop), and the <b>target</b> (the next HVN, the far side of value, the next cluster).</p>
<h3>Three examples to adapt</h3>
<ul>
<li><b>Value edge fade (balance):</b> price tests the VAH of a balanced range, the tape shows heavy buying absorbed by a resting ask, CVD diverges. The plan: a short, invalidated above the high, with the POC and then the VAL as targets.</li>
<li><b>Acceptance breakout (imbalance):</b> price breaks out of value and builds time above it; pullback to the old VAH holds with responsive buying. The plan: a long, invalidated back inside value, with the next HVN as the target.</li>
<li><b>Cascade exhaustion:</b> a liquidation cascade runs into a large resting bid wall; liquidations dry up, delta flips, price reclaims the level. The plan: a long, invalidated under the wick, with the start of the cascade or the nearest LVN above as the target.</li>
</ul>
<p class="note">These are teaching examples of how a plan is written down, not recommendations or trade signals. Test any setup yourself before you rely on it, and size it so that being wrong is affordable.</p>
<h3>A routine</h3>
<ol>
<li><b>Before:</b> mark yesterday's value area, POC and key levels; note funding, OI trend and the economic calendar; look where the big liquidation clusters and walls are (Outlook helps).</li>
<li><b>During:</b> ask two questions repeatedly. Is the market balanced or trending? Is the current move being accepted or rejected? Only trade your setups at your levels.</li>
<li><b>After:</b> journal each trade with a screenshot, R result, and whether you followed the plan.</li>
</ol>`,
  quiz: [
    { q: 'Name the five parts every setup should have.', a: 'Context, location, trigger, invalidation, target.' },
    { q: 'In an acceptance breakout, where does the stop usually go and why?', a: 'Back inside the old value area: if price returns there, the breakout has failed.' },
    { q: 'What two questions keep you oriented during a session?', a: 'Balanced or trending? Is the current move being accepted or rejected?' }],
  terminal: 'Save a Layout for each setup (the layers it needs) and use Replay to practise it on past days.' },

{ id: 'psychology', module: 'Risk and process', title: 'Psychology and journaling', minutes: 6,
  lead: 'The plan is easy. Following it after three losses is the job.',
  body: `
<h3>The common errors</h3>
<ul>
<li><b>Revenge trading:</b> taking unplanned trades to win back a loss. Set a daily loss limit (for example 2–3R) and stop when you hit it.</li>
<li><b>Moving the stop:</b> widening the stop because the trade is losing turns a −1R loss into −3R. Decide before you enter; only move a stop in the direction of profit.</li>
<li><b>Cutting winners early:</b> taking +0.5R out of fear when the plan said +2R destroys expectancy. Partial profits are fine if they are part of the plan.</li>
<li><b>Overtrading:</b> boredom trades outside your setups. Fewer, better trades usually beat more trades.</li>
<li><b>Recency bias:</b> changing the strategy after a few losses. Judge it over a large sample.</li>
</ul>
<h3>Journaling</h3>
<p>For every trade, record: date and time, market, setup, entry, stop, target, size, result in R, a screenshot before and after, and one line on whether you followed the plan. Review weekly: which setup makes money, which loses, what time of day you trade best, and which mistakes repeat. The Journal below keeps this in your browser and computes your win rate and expectancy.</p>
<p class="note">A losing trade that followed the plan is a good trade. A winning trade that broke it is a bad one, because it teaches the wrong lesson.</p>`,
  quiz: [
    { q: 'What is a daily loss limit for?', a: 'To stop trading before emotions take over after losses, capping the damage of a bad day.' },
    { q: 'When is it acceptable to move a stop?', a: 'Only in the direction of profit (to reduce risk), never further away.' },
    { q: 'Why is a winning trade that broke your rules a problem?', a: 'It rewards and reinforces behaviour that loses money over time.' }],
  terminal: 'Use the Screenshot tool (S) to capture each trade for your journal.' },

{ id: 'evidence', module: 'Risk and process', title: 'What the evidence says', minutes: 6,
  lead: 'Know the base rate before you decide how much to bet on beating it.',
  body: `
<h3>Most active traders lose</h3>
<p>Two large studies with complete trading records:</p>
<ul>
<li><b>Brazil:</b> Chague, De-Losso and Giovannetti (2019), <i>Day Trading for a Living?</i>, followed every individual who day-traded mini-index futures from 2013 to 2015. Of those who persisted for more than 300 days, 97% lost money, and only about 1% earned more than the Brazilian minimum wage.</li>
<li><b>Taiwan:</b> Barber, Lee, Liu and Odean (2014), <i>The Cross-Section of Speculator Skill</i>, found that fewer than 1% of day traders were able to predictably profit net of fees over the years studied.</li>
</ul>
<p>Crypto derivatives have higher leverage and 24/7 markets, which does not improve these odds.</p>
<h3>What tends to help</h3>
<ul>
<li>Lower costs: maker orders where possible, fewer trades, larger targets relative to fees.</li>
<li>Small, fixed risk per trade and a hard daily loss limit.</li>
<li>A narrow playbook that is tested on many past examples (Replay makes this practical) before money is risked.</li>
<li>Honest records: the journal is how you find out whether you have an edge at all.</li>
</ul>
<h3>How to test an idea</h3>
<p>Write the rules precisely enough that someone else could follow them. Go through at least 50–100 past examples, including the ones that failed, and record every outcome in R with costs. If the expectancy is not clearly positive, it is not a strategy yet. Then trade it small and compare live results with the test.</p>
<p class="note">Nothing in Ryuu Academy is financial advice. It teaches how markets work and how to manage risk; the decisions and the risk are yours.</p>`,
  quiz: [
    { q: 'In the Brazilian study, what share of persistent day traders lost money?', a: '97% of those who day-traded for more than 300 days.' },
    { q: 'Name two habits that improve the odds.', a: 'Any two of: lower costs, small fixed risk with a daily limit, a tested narrow playbook, honest journaling.' },
    { q: 'How many past examples should you test before trusting a setup?', a: 'At least 50–100, including failures, with costs included.' }],
  terminal: 'Use Go to and Replay at 300× to collect past examples of one setup quickly.' },

// Directive 15 §4 (2026-12-08): Setups and playbooks. Five setups written as rules a member can test. Each one is a convention traders
// use, not a law of the market: the lessons say what to look for, where the trade is wrong, and how to test it before risking money.
{ id: 'lob', module: 'Setups and playbooks', title: 'Reading the order book (LOB / DOM) and spotting spoofing', minutes: 9,
  lead: 'The book shows intentions; the tape shows what actually traded. Trust the second.',
  body: `
<h3>The limit order book and the DOM</h3>
<p>The <b>limit order book (LOB)</b> is every resting bid and ask at each price. A <b>DOM</b> (depth of market, or price ladder) shows the same thing as a vertical ladder: prices down the middle, resting size on each side, and often the volume that traded at each price. The heatmap in the terminal is the book drawn over time: each horizontal band is size resting at a price, brighter for more.</p>
<h3>What a large resting order can mean</h3>
<p>A large bid below the price can be a real buyer who wants to fill there, a market maker's quote, a hedge, or an order placed to be seen and pulled. The book alone cannot tell you which. What tells you is <b>what happens when price reaches it</b>:</p>
<ul>
<li><b>It fills and holds:</b> aggressive sellers trade into it, the size shrinks on the tape, and price does not go through. That is <b>absorption</b>: a real buyer.</li>
<li><b>It is pulled</b> just before price arrives: the band vanishes on the heatmap with little or no volume traded at that price. The order was never meant to fill.</li>
<li><b>It moves with price</b>, staying a fixed distance away: a quote or a deterrent, not a level.</li>
</ul>
<h3>Spoofing</h3>
<p><b>Spoofing</b> is placing orders you intend to cancel before they fill, to make others believe there is more supply or demand than there is. In US futures markets it is illegal under the Dodd-Frank Act (2010), which added it to the Commodity Exchange Act; the best-known case is Navinder Sarao, who pleaded guilty in 2016 to spoofing E-mini S&amp;P 500 futures around the 2010 Flash Crash. Crypto venues differ in how they police it, so assume you will see it.</p>
<p>The pattern on the heatmap: a large wall appears a little away from the price, price drifts away from it (others front-run it), and the wall disappears as price comes back. Repeated appear-and-pull at the same distance is the signature. The defence is simple: <b>never treat a wall as support or resistance until it has traded</b>.</p>
<h3>A playbook: the held wall</h3>
<ol>
<li>Mark a large wall that has stayed in the book for several minutes without moving with price.</li>
<li>Wait for price to reach it. Watch the tape and delta at that price: heavy aggressive selling into a bid that does not shrink is absorption.</li>
<li>Enter only after the reaction: a candle that closes back away from the wall with delta turning the other way.</li>
<li>Stop just beyond the wall. If it is pulled or traded through, the idea is wrong; get out.</li>
</ol>
<p class="note">Walls pulled before price arrives are information too: the side that pulled did not want to trade there. Do not fade a move just because a wall was in the way a minute ago.</p>`,
  quiz: [
    { q: 'A 500 BTC bid sits 0.5% below the price. Price falls to it and the bid disappears with almost no volume traded at that price. What happened?', a: 'The order was pulled before it could fill. It was not real support, and price is now free to trade lower.' },
    { q: 'How do you tell absorption from a pulled order on the heatmap?', a: 'Absorption: the band stays while aggressive volume trades into it at that price (high volume, price holds). A pull: the band vanishes before or as price arrives, with little traded there.' },
    { q: 'Where does the stop go on a held-wall trade, and why?', a: 'Just beyond the wall: if price trades through it or the wall is pulled, the reason for the trade no longer exists.' }],
  terminal: 'On the heatmap, find a wall that has rested for 10 minutes. Replay the moment price reaches it with the footprint on and watch whether it fills or vanishes.' },

{ id: 'amtvwap', module: 'Setups and playbooks', title: 'VWAP through an Auction Market Theory lens', minutes: 8,
  lead: 'VWAP is where the day has done its business. Distance from it is a question: is the market accepting new prices or rejecting them?',
  body: `
<h3>VWAP as the fair price of the session</h3>
<p>The <b>VWAP</b> is the average price of every unit traded since the anchor (the session open), weighted by volume: <code>Σ(price × volume) ÷ Σ volume</code>, using the typical price (high + low + close) ÷ 3 of each candle. It is where the average participant of the day is positioned, which is why many funds benchmark their fills against it.</p>
<h3>The auction view</h3>
<p>Auction Market Theory (from J. Peter Steidlmayer's work at the CBOT and James Dalton's <i>Mind Over Markets</i>) says a market moves to find the price that trades the most volume, then rotates around it until new information pushes it away. Read that way:</p>
<ul>
<li><b>VWAP is the session's centre of value</b>: the volume-weighted average of where business was done, the role the POC plays in a profile.</li>
<li><b>The standard deviation bands</b> around VWAP (the volume-weighted spread of prices) mark the edges of value. ±1σ plays the role of the value area high and low (VAH, VAL).</li>
<li><b>Inside ±1σ</b> the market is in balance: responsive trade, fading the edges back to VWAP, is the base case.</li>
<li><b>Outside ±1σ with acceptance</b> (time and volume building there, VWAP turning toward price) the market is in imbalance: initiative trade, going with the move, is the base case.</li>
</ul>
<h3>Two playbooks</h3>
<p><b>Rotation (balance):</b> VWAP flat, price tagging +1σ and failing (a rejection candle, delta fading). Target VWAP; stop beyond the band's extreme. Do not take it when VWAP is sloping hard: that is a trend day, and the band is where trends pause, not end.</p>
<p><b>Acceptance (imbalance):</b> price breaks +1σ, holds above it for several candles with volume, and VWAP starts to slope up. The plan: a long on the first pullback that holds the band (the old edge of value is now support), invalidated back inside value, with +2σ or the prior day's levels as targets.</p>
<p class="note">The AMT VWAP indicator in the Clean Chart draws exactly this: VWAP as an orange POC line, the ±1σ value area shaded with its VAH and VAL. Change the width in its settings if you want 0.5σ or 2σ.</p>`,
  quiz: [
    { q: 'VWAP is flat and price has spent three hours between the ±1σ bands. Which kind of trade is the base case?', a: 'Responsive: fade the edges of value back toward VWAP. The market is in balance.' },
    { q: 'What turns a break above +1σ from a likely fade into a likely continuation?', a: 'Acceptance: time and volume building above the band, a successful retest that holds, and VWAP turning up toward price.' },
    { q: 'How is VWAP calculated?', a: 'The sum of typical price × volume divided by the sum of volume, from the anchor (here the 00:00 UTC session open).' }],
  terminal: 'In the Clean Chart, open Order Flow and switch on AMT VWAP. Find one balance day and one trend day this month and compare how price used the bands.' },

{ id: 'sfp', module: 'Setups and playbooks', title: 'The swing failure pattern (SFP)', minutes: 7,
  lead: 'A break of a high that cannot hold above it often tells you who was trapped.',
  body: `
<h3>What it is</h3>
<p>A <b>swing failure pattern</b> is a candle that trades beyond a clear prior swing high (or low) and then <b>closes back inside</b> it. The wick takes out the level; the close says the market could not stay there.</p>
<h3>Why it can work</h3>
<p>Above an obvious swing high rest buy-stop orders: stops of shorts and breakout buy orders. When price trades through, those orders fill as market buys, and that liquidity lets larger sellers fill their size. If no new buyers keep price above the level, it falls back, and the breakout buyers are now trapped long with their stops below. That is the fuel for the move back.</p>
<h3>The rules (a bearish SFP; flip them for a bullish one)</h3>
<ol>
<li><b>The level:</b> a clear swing high that others can see, ideally one that has held for some time or is a prior day's or week's high. Equal highs are better: more stops sit above them.</li>
<li><b>The sweep:</b> a candle trades above the high.</li>
<li><b>The failure:</b> the same candle closes back below the high. On your trading timeframe, wait for the close; a wick that is still forming is not an SFP.</li>
<li><b>Confirmation (optional but useful):</b> negative delta or CVD turning down on the sweep candle, open interest rising into the sweep (new longs that are now trapped), or absorption of the buying on the footprint.</li>
<li><b>Entry:</b> at the close of the SFP candle, or on a retest of the swept level from below.</li>
<li><b>Stop:</b> above the wick's high. If price trades there again, the failure failed.</li>
<li><b>Target:</b> the middle of the range, then the opposite swing; at least 2R, or skip it.</li>
</ol>
<p class="note">An SFP against a strong trend on a higher timeframe fails often. They work best at the edges of a range, or at a higher-timeframe level, when the sweep happens on falling momentum.</p>`,
  quiz: [
    { q: 'Price trades above yesterday\'s high and the 1h candle closes above it. Is that an SFP?', a: 'No. An SFP needs the candle to close back inside, below the swept high. A close above is a breakout that has held so far.' },
    { q: 'Where is the stop on a bearish SFP?', a: 'Above the high of the sweep wick.' },
    { q: 'Why are equal highs a better SFP level than a single high?', a: 'More traders see them and place stops and breakout orders above them, so the sweep releases more liquidity and traps more people.' }],
  terminal: 'Replay the last month on the 1h chart. Mark every sweep of a prior day high or low and note which closed back inside and what happened next. Draw each with the Long/Short box to measure R.' },

{ id: 'sfpfvg', module: 'Setups and playbooks', title: 'SFP plus FVG: entering from an inefficient area', minutes: 9,
  lead: 'A sweep tells you who is trapped. The gap the reversal leaves tells you where to get in.',
  body: `
<h3>Fair value gaps</h3>
<p>A <b>fair value gap (FVG)</b>, also called an imbalance or inefficiency, is a three-candle pattern in a fast move. In a move up, it is the space between the <b>high of candle 1</b> and the <b>low of candle 3</b>, which candle 2 crossed so quickly that the two never overlapped. Price traded there in one direction only; little two-sided business was done. In a move down it is the space between candle 1's low and candle 3's high.</p>
<p>Price often returns into such gaps before continuing; often is not always. Treat an FVG as an area to look for an entry, not as a level that must hold. The midpoint of the gap (its 0.5, sometimes called consequent encroachment) is a common reference: a gap that is filled past its 0.5 on a closing basis is weakening.</p>
<h3>Putting the two together</h3>
<ol>
<li><b>Context:</b> a higher-timeframe level (prior day or week high or low, a range edge, an HTF FVG or order block).</li>
<li><b>Sweep:</b> an SFP at that level on your timeframe (previous lesson).</li>
<li><b>Displacement:</b> the reversal from the sweep is fast and leaves an FVG on the way back. That gap is evidence the other side stepped in with size.</li>
<li><b>Entry:</b> a limit order in the FVG left by the displacement, at its near edge or its 0.5.</li>
<li><b>Stop:</b> beyond the sweep's wick. Not inside the gap: a gap can be filled completely and still hold.</li>
<li><b>Target:</b> the opposite liquidity, such as the other side of the range or the next swing. Check that it is at least 2R from your entry before you place the order.</li>
</ol>
<h3>When to stand aside</h3>
<ul>
<li>The move away from the sweep is slow and overlapping (no FVG): no displacement, no evidence.</li>
<li>Price closes through the far side of the gap before your entry fills: the gap failed.</li>
<li>The higher timeframe is trending hard through the level you are fading.</li>
</ul>
<p class="note">In the Clean Chart, draw a Zone over the gap, turn on its 0.5 midpoint and label it FVG. The Long/Short box shows your R before you commit.</p>`,
  quiz: [
    { q: 'In a move up, which two prices bound the fair value gap?', a: 'The high of the first candle and the low of the third candle.' },
    { q: 'Why does the stop go beyond the sweep wick and not just beyond the FVG?', a: 'Because a gap can be filled fully and still hold. The trade is only wrong if the sweep itself fails, that is, if price takes out the wick.' },
    { q: 'The reversal from the sweep is slow and every candle overlaps the last. Take the trade?', a: 'No. There is no displacement and no FVG, so no evidence that size stepped in. Stand aside.' }],
  terminal: 'Find three sweeps of a prior day high or low this month on the 15m chart. Mark the FVG each reversal left with a Zone (0.5 midpoint on, label FVG) and record whether price came back into it.' },

{ id: 'structure', module: 'Setups and playbooks', title: 'Market structure: BOS, MSB, order blocks and the golden pocket', minutes: 10,
  lead: 'Structure tells you the direction; the retracement levels tell you where the risk is small.',
  body: `
<h3>Structure</h3>
<p>An uptrend makes <b>higher highs and higher lows</b>; a downtrend makes lower lows and lower highs. A <b>break of structure (BOS)</b> is price closing beyond the last swing in the direction of the trend: a new higher high in an uptrend. A <b>market structure break (MSB)</b>, also called a change of character, is a close beyond the last swing <b>against</b> the trend: in an uptrend, a close below the last higher low. A BOS says the trend continues; an MSB is the first sign it may be ending.</p>
<h3>Points of interest and order blocks</h3>
<p>A <b>point of interest (POI)</b> is an area on a higher timeframe where you expect a reaction: a prior high or low, an HTF FVG, a volume node, or an order block. An <b>order block</b>, as the term is used by many traders, is the last opposite-colour candle before the displacement that broke structure: for a bullish one, the last down candle before the strong move up. The idea is that it marks where large buying started; price returning to it can find the same buyers. It is a convention, so test it like any other.</p>
<h3>The fib levels</h3>
<p>Draw a Fibonacci retracement over the impulse that made the BOS, from the swing low to the new high for a move up:</p>
<ul>
<li><b>0.5, equilibrium:</b> the midpoint. Above it is premium, below it is discount. In an uptrend, buy in discount, not in premium.</li>
<li><b>0.618 to 0.718, the golden pocket:</b> a deep retracement that still leaves the impulse intact. Entries here keep the stop (below the swing low) close.</li>
</ul>
<p>The numbers matter less than the logic: you want to buy a pullback deep enough that the risk to the swing low is small, in a trend that is still intact.</p>
<h3>The playbook (bullish; flip it for bearish)</h3>
<ol>
<li><b>HTF direction:</b> on the 4h or daily, the last BOS was up, or price is at an HTF POI in discount.</li>
<li><b>LTF shift:</b> on the 15m or 1h, an MSB up away from the POI, with displacement.</li>
<li><b>Map the leg:</b> fib from the swing low to the high that made the MSB. Mark the order block or FVG the move left.</li>
<li><b>Entry:</b> where the order block or FVG overlaps the 0.5 to 0.718 zone. An overlap of two reasons is the point.</li>
<li><b>Stop:</b> below the swing low of the leg (the 1.0).</li>
<li><b>Targets:</b> the high of the leg (0.0) first, then the next HTF liquidity. Skip trades under 2R.</li>
<li><b>Invalidation:</b> a close below the swing low, or below the order block, ends the idea.</li>
</ol>
<p class="note">In the Clean Chart, the fib tool has presets for 0.5 EQ only and for the Golden pocket (0.5, 0.618, 0.718, shaded). The Zone tool marks the order block with its 0.5 midpoint and an OB, POI or BOS label.</p>`,
  quiz: [
    { q: 'In an uptrend, price closes below the last higher low. Is that a BOS or an MSB?', a: 'An MSB (change of character): a break against the trend, the first sign it may be ending.' },
    { q: 'You draw a fib from a swing low of 100 to a high of 120. Where are the 0.5 and the golden pocket?', a: '0.5 is 110. The golden pocket 0.618 to 0.718 is about 107.64 to 105.64 (120 − 20 × 0.618 and 120 − 20 × 0.718).' },
    { q: 'Why look for an order block inside the golden pocket rather than either alone?', a: 'Two independent reasons at one price make the level more meaningful, and the deep retracement keeps the stop below the swing low small relative to the target.' }],
  terminal: 'On the 1h chart, find the last MSB. Draw the fib with the Golden pocket preset over the leg and a Zone (label OB, 0.5 on) on the order block. Use Replay to see how price treated the overlap.' },
// Directive 22 §7 (2026-12-09): Module 7, institutional indicators and reversals, and Module 8, systematic trading foundations.
{ id: 'hull', module: 'Institutional indicators', title: 'Hull Suite (HMA, EHMA, THMA): trend and dynamic support without lag', minutes: 8,
  lead: 'A moving average that keeps up with price, and what it can and cannot tell you.',
  body: `
<h3>The problem it solves</h3>
<p>A simple moving average of 55 candles reacts to a turn about 27 candles late: it is centred on the middle of its window. Alan Hull's moving average (2005) cuts most of that delay while staying smooth.</p>
<h3>How it is built</h3>
<ul>
<li><b>HMA:</b> WMA(2 × WMA(price, L/2) − WMA(price, L), √L). The difference of a fast and a slow weighted average pushes the line towards the newest prices; the last, short WMA smooths it again.</li>
<li><b>EHMA:</b> the same recipe with exponential averages. A little smoother, a little slower.</li>
<li><b>THMA:</b> three weighted averages (L/3, L/2 and L, with L taken as half the length): the fastest of the three and the noisiest.</li>
</ul>
<h3>Reading it in the terminal</h3>
<p>Chart › Indicators › Averages › <b>Hull Suite</b>. The line is green while it is above where it stood two candles ago and red while it is below; the ribbon between the two shows the slope at a glance. Length 55 suits swings on the 1h to 4h; 180 to 200 makes a slow line that price often reacts to, a "floating" support or resistance.</p>
<p class="note">A colour flip is a change in slope, not a signal to trade. In a range the line flips often and each flip arrives after the move it describes. Use it to say which side the trend favours, then look for a reason to act at a level.</p>`,
  quiz: [
    { q: 'Why does a 55-candle SMA turn late?', a: 'It weighs every candle in its window equally, so it is centred about 27 candles in the past.' },
    { q: 'What does the Hull Suite colour mean?', a: 'Whether the Hull line is above (green) or below (red) its own value two candles earlier: its slope, not a forecast.' },
    { q: 'Which of the three variations reacts fastest?', a: 'THMA, at the cost of more noise.' }],
  terminal: 'Add Hull Suite on the 1h, length 55. Scroll back two weeks and count the flips inside ranges against those in trends. Then try length 180 and mark where price reacted to the line.' },

{ id: 'leledc', module: 'Institutional indicators', title: 'Leledc exhaustion levels: climaxes and unmitigated reversal zones', minutes: 8,
  lead: 'A long run in one direction that ends on a reversal candle at the extreme often marks tired participants.',
  body: `
<h3>The rule</h3>
<p>Count the closes above the close four candles back. Once the count passes the <b>qualifier</b> (6 for major, 5 for minor), a candle that closes <b>down</b> while making the <b>highest high</b> of the last <b>length</b> candles (30 for major, 5 for minor) is an exhaustion of the up-move; the count then starts again. Flip every word for the down-move.</p>
<h3>Why it can matter</h3>
<p>Late in a run, the buyers left are often the ones chasing. A new high that closes lower says the chase met supply. It is the same idea as a buying climax in Wyckoff's work: the last burst before a pause.</p>
<h3>Levels</h3>
<p>Chart › Indicators › Reversals › <b>Leledc Levels</b>. Major marks are triangles, minor ones dots. With projection on, a dashed level runs right from each major mark's high (or low) until a close goes through it; it ends there with a small cross. A level still open is a zone the market has not yet taken back.</p>
<p class="note">The marks are taken on closed candles only: a mark you see will not disappear. They are still many and often early in a strong trend; treat each as a place to look for confirmation, not an entry.</p>`,
  quiz: [
    { q: 'What three things make a major top exhaustion?', a: 'More than 6 closes above the close four candles back, a down close, and the highest high of the last 30 candles.' },
    { q: 'When does a projected level end?', a: 'When a candle closes through it.' },
    { q: 'Why are the marks taken on closed candles only?', a: 'So they do not repaint: a mark that appears stays.' }],
  terminal: 'Add Leledc Levels on the 4h. For the last ten major marks, note whether price reached the level again within 20 candles and whether a close went through it.' },

{ id: 'confluence', module: 'Institutional indicators', title: 'Confluence: Hull plus Leledc with footprint absorption', minutes: 9,
  lead: 'One reason is a guess; three independent reasons at one place is a plan.',
  body: `
<h3>Three questions, three tools</h3>
<ol>
<li><b>Which way is the slope?</b> Hull Suite (length 55) on the timeframe above the one you trade.</li>
<li><b>Is the move tired?</b> A Leledc major mark, or an open Leledc level price returns to.</li>
<li><b>Is someone absorbing?</b> On the footprint: heavy aggressive buying at the high with price unable to move up, or a large resting wall on the heatmap that is hit and holds.</li>
</ol>
<h3>A worked example (short)</h3>
<p>The 4h Hull has turned red. On the 1h, price rallies into an open Leledc top level. On the footprint, the candle into the level prints strong positive delta but closes at its low, and the heatmap shows a wall above that is not pulled. Entry on the close, stop above the wall and the wick, first target the middle of the range, at least 2R or no trade.</p>
<h3>What breaks it</h3>
<p>The wall is pulled, the delta keeps rising while price rises, or the higher-timeframe Hull turns back up. Any one of them is a reason to stand aside or exit.</p>
<p class="note">Confluence raises the odds of a setup; it does not make one certain. Record every attempt, winners and losers, so your own numbers tell you whether it works for you. Not financial advice.</p>`,
  quiz: [
    { q: 'Why should the three reasons be independent?', a: 'Three tools that read the same thing (say three moving averages) add no new information; trend, exhaustion and order flow look at different things.' },
    { q: 'Name one sign that the setup has failed.', a: 'The wall is pulled, delta keeps rising with price, or the higher-timeframe Hull turns back.' }],
  terminal: 'Build a layout: Hull Suite and Leledc Levels on the chart, footprint and heatmap on. Save it as "Confluence". Mark every time all three lined up last week and journal what followed.' },

{ id: 'quant', module: 'Systematic trading', title: 'Thinking like a quant: backtesting, walk-forward and overfitting', minutes: 10,
  lead: 'A backtest is a hypothesis test, and most backtests fail it once they meet new data.',
  body: `
<h3>The honest backtest</h3>
<ul>
<li><b>Rules written first.</b> Entry, exit, size and costs fixed before you look at the result.</li>
<li><b>Costs in.</b> Fees, spread and slippage on every fill; funding on perpetuals held over a funding time.</li>
<li><b>No look-ahead.</b> A signal on a candle's close fills at the next price, not at that close.</li>
</ul>
<h3>Overfitting</h3>
<p>Try enough settings and one will look excellent by luck alone. Bailey, Borwein, López de Prado and Zhu (2014) call this backtest overfitting and show how quickly the best of many trials stops meaning anything. The fewer settings you tried and the simpler the rules, the more the result is worth.</p>
<h3>Walk-forward</h3>
<p>Split history into windows. Choose settings on one window (in-sample), test them untouched on the next (out-of-sample), roll forward and repeat. Judge the strategy only by the stitched out-of-sample results.</p>
<p class="note">Out-of-sample results that are much worse than in-sample ones are the normal outcome, not bad luck. Past results do not guarantee future ones.</p>`,
  quiz: [
    { q: 'What is look-ahead bias?', a: 'Using information in a test that was not known at the time of the decision, such as filling at the close that produced the signal.' },
    { q: 'In walk-forward testing, which results do you judge the strategy by?', a: 'Only the out-of-sample windows, stitched together.' }],
  terminal: 'Pick one rule from your playbook. Write it down exactly, then replay three months on the chart and record each trade with costs. Then replay the next month without changing anything.' },

{ id: 'microstructure', module: 'Systematic trading', title: 'Execution: spread, market impact, maker quality and markouts', minutes: 9,
  lead: 'Two traders with the same signal can earn very different results from how they fill.',
  body: `
<h3>The costs you do not see on the chart</h3>
<ul>
<li><b>Spread:</b> crossing it costs half the spread each way against the mid price.</li>
<li><b>Market impact:</b> a large market order walks the book. A common rule of thumb (the square-root law) has impact growing with the square root of the size relative to daily volume.</li>
<li><b>Fees:</b> maker fees are lower than taker fees, sometimes negative.</li>
</ul>
<h3>Maker quality and markouts</h3>
<p>A passive (maker) fill saves the spread, but you are filled most often when price is about to move through you: adverse selection. To measure it, record each fill's price and the mid price 1, 5 and 15 minutes later: the <b>markout</b>. Positive markouts mean your fills were well placed; consistently negative 15-minute markouts mean the market is picking you off.</p>
<h3>In the terminal</h3>
<p>The order book and heatmap show depth and how fast it is pulled; Book stats show the spread and imbalance. Before a large order, read how much size sits within 0.1% of the price.</p>
<p class="note">Execution cannot rescue a strategy with no edge, but poor execution can erase a small real one.</p>`,
  quiz: [
    { q: 'What is a 15-minute markout?', a: 'The move of the mid price 15 minutes after a fill, measured in your favour or against you.' },
    { q: 'Why do maker fills suffer adverse selection?', a: 'Resting orders tend to be filled when price is moving through them, so a fill is more likely just before a move against you.' }],
  terminal: 'For your next ten fills, note the price and read the mid price 1, 5 and 15 minutes later on the 1m chart. Average the markouts for market and limit fills separately.' },

{ id: 'riskrails', module: 'Systematic trading', title: 'Risk rails and Socratic review: drawdown caps, leverage limits, drills', minutes: 8,
  lead: 'Rules you set while calm protect you from decisions you would make while not.',
  body: `
<h3>Rails, set in advance</h3>
<ul>
<li><b>Risk per trade:</b> a fixed fraction of the account at the stop, commonly 0.25% to 1%.</li>
<li><b>Daily loss cap:</b> stop trading for the day after a set loss, for example 3R.</li>
<li><b>Gross leverage cap:</b> the total notional of all positions against the account, kept below a number you choose.</li>
<li><b>Drawdown review:</b> after a set fall from the account's high, cut size and review before trading normally again.</li>
</ul>
<h3>Socratic review</h3>
<p>Review each trade by questions, not by the result: What was the plan? Which condition was met? What would have made me skip it? Did I follow the size rule? Questions find process errors that a winning trade hides and a losing one exaggerates.</p>
<h3>Drills in the terminal</h3>
<p>Replay a day you have not seen, call each setup out loud before the next candle, then check. Use the Risk & margin tool on the chart to size every drill trade from the stop.</p>
<p class="note">No rail removes risk. Trading leveraged products can lose more than the margin put up. Not financial advice.</p>`,
  quiz: [
    { q: 'Why review a trade by questions rather than by its result?', a: 'A good result can come from a bad process and the reverse; questions test whether the plan was followed.' },
    { q: 'What does a daily loss cap protect against?', a: 'Compounding losses from trading on after a bad run, when judgment is worst.' }],
  terminal: 'Write your four rails on one line in your journal. Run three replay drills this week, sizing each with Risk & margin, and answer the review questions after each.' },
];

window.RYUU_GLOSSARY = [
  ['Absorption', 'Aggressive orders traded into resting orders that do not give way; price stalls despite heavy volume.'],
  ['Ask / offer', 'A resting order to sell at a price.'], ['Bid', 'A resting order to buy at a price.'],
  ['CVD', 'Cumulative volume delta: running total of taker buy minus taker sell volume.'],
  ['Delta', 'Taker buy volume minus taker sell volume for a period.'],
  ['Funding', 'Periodic payment between perp longs and shorts that keeps the perp near spot. Positive: longs pay shorts.'],
  ['HVN / LVN', 'High- and low-volume nodes of a volume profile: accepted and rejected prices.'],
  ['Initial balance', 'In market profile, the range of the first hour of the session.'],
  ['Liquidation', 'Forced closing of a leveraged position when its margin falls to the maintenance level.'],
  ['Maker / taker', 'Maker: your order rests and is filled later. Taker: your order trades at once against resting orders.'],
  ['Mark price', 'The reference price an exchange uses for profit, loss and liquidation, built from several spot venues.'],
  ['Open interest', 'Number of derivative contracts open. Rising: positions opening. Falling: positions closing.'],
  ['POC', 'Point of control: the price with the most volume in a profile.'],
  ['R', 'Your planned risk on a trade; results are measured as multiples of it.'],
  ['Slippage', 'Difference between the expected price and the average fill.'],
  ['Spoofing', 'Placing orders with the intent to cancel them, to mislead others about supply or demand.'],
  ['Spread', 'Gap between the best bid and the best ask.'],
  ['TPO', 'Time price opportunity: a letter in a market profile marking that price traded in a given period.'],
  ['Value area', 'Prices around the POC holding about 70% of the volume.'],
  ['VWAP', 'Volume-weighted average price from an anchor point.'],
];
