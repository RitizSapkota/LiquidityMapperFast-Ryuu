// Ryuu Academy lessons (Ryuu Capital, 2026-12-05). Original text; every number and formula here is standard and checkable, and the
// research cited is named so a member can read it. Each lesson: id, module, title, minutes, lead, body (HTML), quiz [{q, a, o}] (o: three choices, the right
// one first; the page mixes them, and a is the explanation), terminal (what
// to open in the Ryuu Terminal to practise it).
window.RYUU_LESSONS = [
{ id: 'market', module: 'Foundations', title: 'How a crypto market works', minutes: 7,
  lead: 'Every price you see is the last trade between someone who waited and someone who did not.',
  body: `
<h3>The order book</h3>
<p>An exchange keeps two lists. <b>Bids</b> are orders to buy at a price or lower; <b>asks</b> (offers) are orders to sell at a price or higher. The highest bid and the lowest ask are the <b>best bid</b> and <b>best ask</b>; the gap between them is the <b>spread</b>. On BTC perpetuals at the big venues the spread is usually one tick, because so many orders compete at the top.</p>
<h3>Makers and takers</h3>
<p>A <b>limit order</b> that does not trade at once rests in the book: you are a <b>maker</b>, you add liquidity, and exchanges usually charge you less. A <b>market order</b> (or a limit order priced through the other side) trades at once against resting orders: you are a <b>taker</b>. Price moves when the resting orders at a level are used up by takers, or when their owners cancel or move them. That is the single most useful idea in order flow: <em>resting orders absorb, aggressive orders move price.</em></p>
<h3>Slippage and depth</h3>
<p>A large market order walks the book: it fills at the best price, then the next, and so on. The difference between the price you expected and your average fill is <b>slippage</b>. <b>Depth</b> is how much size rests within some distance of the price (say ±1%). Thin depth means a modest order can move price a long way, which is why moves are sharpest when the book is empty.</p>
<h3>Spot and derivatives</h3>
<p><b>Spot</b> markets swap the coin itself for cash. <b>Perpetual futures</b> ("perps") are contracts that track the price with no expiry and allow leverage. On BTC, perp volume is usually several times spot volume, so perps often lead short-term moves while spot buying tends to show conviction. The terminal lets you view spot, perp or both, aggregated across venues.</p>
<p class="note">Why aggregate? The same coin trades on many exchanges at almost the same price, kept in line by arbitrage. Looking at one venue shows part of the picture; adding them shows where the real size sits.</p>`,
  quiz: [
    { q: 'Price is at 60,000 with a large ask wall at 60,100. What has to happen for price to trade 60,150?', a: 'Takers must buy through the whole wall at 60,100 (or its owner cancels it). Resting orders do not move price; aggressive orders that use them up do.', o: ['Takers buy the wall, or its owner cancels it', 'Enough new bids build up just below the wall', 'Funding turns negative, so shorts pay longs'] },
    { q: 'You buy with a market order and fill on average 0.08% above the last price. What is that called and what causes it?', a: 'Slippage: your order walked up through the asks because the size at the best ask was smaller than your order.', o: ['Slippage: the order walked up the asks', 'Funding: longs paid shorts on the fill', 'Spread: the maker added a fee to the price'] },
    { q: 'Are you a maker or a taker when your limit buy rests below the price and is later filled?', a: 'A maker: your order rested in the book and someone else\'s aggressive order traded into it.', o: ['Maker', 'Taker', 'Neither'] }],
  terminal: 'Open the Order book and Depth panels and watch the best bid and ask change as trades print on the tape.' },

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
    { q: 'Funding is +0.03% per 8 hours and you hold a $20,000 long. What do you pay or receive at each settlement?', a: 'You pay $6 (20,000 × 0.0003). Positive funding: longs pay shorts.', o: ['You pay $6', 'You receive $6', 'You pay $60'] },
    { pic: 'oi', q: 'Look at the picture. What is the most likely story?', a: 'Longs closing or being liquidated, not new shorts opening. Price fell 3% while open interest fell from $10.0B to $9.1B: positions were closed.', o: ['Longs closing or being liquidated', 'New shorts opening on the way down', 'New longs opening into the drop'] },
    { q: 'Does 20× leverage make a 1% move on a $5,000 position worth more than at 2×?', a: '1% of $5,000 is $50 at any leverage. Higher leverage only means less margin is posted and the liquidation price is closer.', o: ['No: it is $50 either way', 'Yes: it is ten times as much', 'Yes, but only on a short'] }],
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
<p>Most exchanges do not publish who is liquidated where. Hyperliquid positions are on-chain, so their liquidation prices can be read directly; the terminal's liquidation levels come from public position data like this. Elsewhere, "liquidation heatmaps" are estimates built from open interest and assumed leverage. Either way they show <em>where forced orders would start if price got there</em>, not where price will go. You will often hear that price is drawn to large clusters. That is a popular story, not a proven rule: clusters can also sit untouched for days.</p>
<p class="note">Practical use: treat a big cluster as a place where a move could accelerate, and plan your stop so it is not inside the cluster that would fuel the move against you.</p>`,
  quiz: [
    { q: 'Approximate the liquidation price of a 20× isolated long from 50,000 with MMR 0.5%.', a: '50,000 × (1 − 0.05 + 0.005) = 47,750, about 4.5% below entry.', o: ['47,750', '47,500', '52,250'] },
    { q: 'Short liquidations cluster just above the price. If price reaches them, what kind of orders appear?', a: 'Forced market buys, which can push price higher still (a short squeeze).', o: ['Forced market buys', 'Forced market sells', 'New limit sells'] },
    { q: 'Why is a liquidation level not a price target?', a: 'It only says where forced orders would begin if price trades there. Whether price goes there depends on everyone else\'s orders.', o: ['It only says where forced orders would start', 'It shows where the largest resting bids are', 'It is only valid until the next funding time'] }],
  terminal: 'Turn on Liquidation levels and point at a band to read the dollars, positions and distance. Open If price gets here (Cohorts menu, members) to see the levels between here and there in one table. Then open Outlook.' },

{ id: 'heatmap', module: 'Reading the terminal', title: 'The heatmap: walls, pulls and absorption', minutes: 8,
  lead: 'The heatmap is the order book with a memory.',
  body: `
<h3>What you are looking at</h3>
<p>Each column of the heatmap is a moment in time; each row is a price. The colour is how much size rested at that price at that moment. Bright horizontal lines are orders that sat there a long time: <b>walls</b>. Candles drawn on top show what price did against them.</p>
<h3>Three things a wall can do</h3>
<ul>
<li><b>Hold.</b> Price trades into it, takers hit it, and it refills or stays. Price bounces. This is <b>absorption</b>: aggressive orders are being soaked up by passive ones.</li>
<li><b>Get eaten.</b> Takers trade through it. When a large wall is consumed, the side that was relying on it is wrong, and price often moves quickly afterwards.</li>
<li><b>Get pulled.</b> The orders vanish as price approaches. This is <b>flickering</b> liquidity. You cannot know why it was pulled, only that it was not there when it was needed. Size that stays and trades is <b>persistent</b>.</li>
</ul>
<h3>How to read it without fooling yourself</h3>
<p>A wall far from the price tells you little: it can be cancelled in a millisecond. The information is in the <em>reaction</em> when price arrives. Watch the tape and the footprint at that moment: large taker volume with no progress means absorption; the wall shrinking without trades means a pull.</p>
<p>Change the contrast slider until only the largest orders stand out, and look at several venues aggregated: one exchange's wall can be a single participant, the same level stacked across venues is more meaningful.</p>
<p class="note">You will often hear that "liquidity attracts price". It is a popular idea, not a proven rule. What you can use is the reaction once price is there.</p>`,
  quiz: [
    { pic: 'absorbed', q: 'Look at the picture. What happened to the bid at 99,900?', a: 'It absorbed the selling. $9M was sold into a $5M bid and $5M is still there, so $9M of new bids came in, and price did not trade below 99,900. Passive buyers took all the aggressive selling.', o: ['It absorbed the selling and held', 'Most of it was pulled', 'Sellers traded through all of it'] },
    { q: 'A large ask wall disappears when price is a few ticks away, with no trades at that price. What is the likely explanation?', a: 'The orders were pulled: flickering liquidity. The chart cannot say why.', o: ['The orders were pulled', 'Buyers traded through it', 'Buyers absorbed the orders'] },
    { q: 'Why does a wall 5% away from price tell you little?', a: 'It can be cancelled instantly at no cost. Only the reaction when price arrives shows whether it is real.', o: ['It can be cancelled at any time at no cost', 'It is shown only on the largest exchange', 'It has already traded and is out of date'] }],
  terminal: 'Use the Heatmap contrast slider and the Sides colouring; open the flow column\'s Tape tab to see the trades beside the map. Then switch on Big absorption levels: a line runs from each of the largest absorptions until a candle closes through it.' },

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
<p>Comparing spot CVD with perp CVD separates leveraged speculation from cash buying. Many traders treat rallies led by perp buying with flat spot CVD as more fragile, because leveraged positions can be forced out, and spot-led rallies as steadier. That is a widely taught reading, not a tested rule: check it on your own examples.</p>
<h3>The footprint</h3>
<p>A <b>footprint</b> splits each candle into price levels and shows the volume bought and sold at each. Things to look for:</p>
<ul>
<li><b>Imbalances:</b> buying at one price several times larger than selling at the price below (diagonal comparison), stacked over three or more levels, shows strong initiative.</li>
<li><b>Absorption at extremes:</b> heavy volume at a candle's high or low with no follow-through.</li>
<li><b>Unfinished auctions:</b> a candle extreme with trades on both sides suggests price may return.</li>
</ul>
<p class="note">Most of the footprint is noise. Look at it only at your levels, when something unusual prints.</p>`,
  quiz: [
    { pic: 'footprint', q: 'This 15-minute candle closed higher. What does its footprint suggest?', a: 'Aggressive sellers were absorbed by passive buyers. Sold 238, bought 130: the delta is −108, most of the selling was in the lowest three prices, and the candle still closed higher.', o: ['Aggressive sellers were absorbed', 'Aggressive buyers led the candle', 'Buying and selling were balanced'] },
    { pic: 'cvd', q: 'Look at the picture. Price makes a new high at 20:00. What is the usual reading?', a: 'The move is driven by leveraged perp buying without spot support. From 13:00 to 20:00 perp CVD rose from +$39M to +$76M while spot CVD fell from +$16M to −$11M. Many traders treat that as more fragile. It is a reading to check, not a forecast.', o: ['Leveraged buying without spot behind it', 'Spot buying with leverage lagging behind', 'Shorts opening on spot against the move'] },
    { q: 'Why is the absolute value of CVD not meaningful?', a: 'It depends on where the counting starts. Only its direction and its divergence from price carry information.', o: ['It depends on where the count starts', 'It counts only the largest orders', 'It includes orders still resting too'] }],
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
    { q: 'What share of volume does the value area hold by convention, and where does that number come from?', a: 'About 70%, from roughly one standard deviation either side of the mean in a normal distribution.', o: ['About 70%, from one standard deviation', 'About 80%, from the 80% trading rule', 'About 50%, from the median of volume'] },
    { pic: 'profile', q: 'Price has left the busy area around 99,600 and is moving up. What do you expect between 99,900 and 100,100?', a: 'Fast movement through the thin area (an LVN), often to the next busy one, here around 100,300, unless price is quickly rejected back into the area it left.', o: ['Price may move quickly through the thin area', 'Price is likely to stall in the thin area', 'Price must first return to the busy area'] },
    { q: 'How are single prints read?', a: 'While the move is genuine, they hold as support or resistance; once it fails, price often returns to fill them.', o: ['Support or resistance until the move fails', 'Gaps that are filled before the day ends', 'The prices with the most volume that day'] }],
  terminal: 'Turn on Volume profile ; compare the POC and value area with the heatmap walls. Then switch on HVN / LVN: solid lines mark the high volume nodes, dashed lines the low ones.' },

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
    { pic: 'accept', q: 'Look at the picture. What do the hours after the break of the range high show?', a: 'Initiative buying that is being accepted. All four candles after the breakout candle hold above 100,000, on more volume than inside the range. The auction is moving value higher and the breakout is holding for now.', o: ['Initiative buying that is being accepted', 'Responsive selling back into the range', 'A failed auction above the old range'] },
    { q: 'What is one-timeframing up?', a: 'Each period makes a higher low than the previous one, showing one side in control.', o: ['Each period makes a higher low than the last', 'Each period closes above the session VWAP', 'Each period trades more than the one before'] },
    { q: 'Why should crypto traders adapt opening-based rules?', a: 'Crypto has no opening bell. Rules built on the open need a chosen session or UTC day as their reference, and their statistics may not carry over.', o: ['Crypto has no opening bell to build them on', 'Crypto has no reliable volume to build them on', 'Crypto trades too fast for a session to matter'] }],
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
    { q: 'What is the VWAP formula?', a: 'Sum of (price × volume) divided by the sum of volume, from the anchor point.', o: ['Σ(price × volume) ÷ Σ volume', 'Σ price ÷ the number of trades', 'Σ volume ÷ Σ(price × volume)'] },
    { pic: 'avwap', q: 'The orange VWAP is anchored at the low. What does the last close say about buyers since that low?', a: 'On average, they are now losing money: their average price is near 99,990 and the last close is 99,760. That can add to selling pressure.', o: ['On average they are now losing money', 'On average they are still in profit', 'Most of them have already sold out'] },
    { q: 'In a strong uptrend, how does price usually behave around session VWAP?', a: 'It stays above it, and pullbacks to VWAP tend to be bought.', o: ['It stays above, and dips to it tend to be bought', 'It stays below, and rallies to it tend to be sold', 'It crosses back and forth around it all session'] }],
  terminal: 'Turn on Session VWAP with its bands. In the VWAP settings add an anchored VWAP and use Click a candle to start it at a swing low or high.' },

{ id: 'sessions', module: 'Auction theory', title: 'Sessions, weekends and time', minutes: 6,
  lead: 'Crypto never closes, but its traders sleep.',
  body: `
<h3>The three regions</h3>
<p>Liquidity follows the working day. Rough UTC windows: <b>Asia</b> 00:00–08:00, <b>Europe</b> 07:00–16:00 (London opens 08:00 local), <b>US</b> 13:00–21:00. US stocks open at 09:30 New York time, which is 14:30 UTC in winter and 13:30 UTC in summer, and close at 16:00 New York time (21:00 UTC in winter, 20:00 in summer). Most big US economic data comes out at 08:30 New York time: 13:30 UTC in winter, 12:30 in summer. Overlaps (Europe and US) usually carry the most volume. When the clocks change, European and US hours move by an hour in UTC, on different dates. Tokyo, Hong Kong and Singapore do not change their clocks.</p>
<h3>What changes by session</h3>
<p>Ranges set in a quiet session are often tested when a busier one opens. Moves that start in thin hours can be fast but less trustworthy. Build a profile per session to see which session is building value and which is just rotating.</p>
<h3>Weekends and the CME</h3>
<p>Weekend books are often thinner, so the same order can move price further and a liquidation cascade can run further. CME crypto futures and options have traded <b>around the clock, seven days a week</b>, since 29 May 2026. The planned breaks are short: two minutes from 16:00 US Central time on weekdays, and two hours from 02:00 on Saturdays (sometimes longer for maintenance). Before that date CME closed from Friday afternoon to Sunday evening, so older charts show weekend <b>gaps</b>. A regular weekend gap no longer forms. An old gap is only a price some traders still watch; nothing says it has to be filled.</p>
<h3>Scheduled events</h3>
<p>US CPI, jobs reports and FOMC decisions move all risk assets. Spreads widen and the book thins in the minutes before; slippage on stops can be severe. Know the calendar before you trade.</p>`,
  quiz: [
    { q: 'What time is the US stock market open in UTC in January?', a: '14:30 UTC (09:30 New York, Eastern Standard Time).', o: ['14:30', '13:30', '09:30'] },
    { q: 'Why do weekend liquidation cascades often run further?', a: 'The book is thinner, so each forced order moves price more and reaches more liquidation levels.', o: ['The book is often thinner', 'Leverage limits are higher', 'Funding is not paid then'] },
    { q: 'Does CME still leave a regular weekend gap on its Bitcoin futures chart?', a: 'CME crypto futures have traded seven days a week since 29 May 2026, with only short maintenance breaks. Gaps on older charts are history, and nothing says they have to be filled.', o: ['No: it now trades seven days a week', 'Yes: from Friday to Sunday evening', 'Yes, but only in the winter months'] }],
  terminal: 'Turn on Key levels: each line carries its name and price at the right edge. Then replay a past weekend with the Replay button and compare its candles with a weekday.' },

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
    { pic: 'divergence', q: 'Compare low 1 with low 2 on the price and on the RSI. What is it?', a: 'A bullish divergence: price makes a lower low (99,450, then 99,400) while the RSI makes a higher low (about 20, then 30). Downside momentum is weakening. It is not a buy signal on its own.', o: ['Bullish divergence: the fall is losing momentum', 'Bearish divergence: the rise is losing momentum', 'No divergence: price and RSI agree at both lows'] },
    { q: 'Why does a divergence mark appear several candles after the actual low or high?', a: 'The swing has to be confirmed by candles on both sides before the comparison can be made.', o: ['Later candles have to confirm the swing', 'RSI is worked out only once the day ends', 'The data for each candle arrives late'] },
    { q: 'RSI has been above 70 for three days during a rally. Is that a reason to short?', a: 'Strong trends keep RSI overbought for long periods; it only describes momentum.', o: ['No: strong trends keep RSI high', 'Yes: above 70 it soon turns down', 'Yes, once it has lasted two days'] }],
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
<p>Losses compound against you: after a 10% loss you need 11.1% to recover, after 25% you need 33.3%, after 50% you need 100%. With 1% risk, ten losses in a row (plan for it) cost about 9.6%. With 10% risk, they cost about 65%.</p>
<p class="note">Use the calculators in Tools: put in your account, risk, entry and stop, and they give the size, the margin and the liquidation price.</p>`,
  quiz: [
    { q: 'Account $5,000, risk 0.5%, short at 62,000, stop 62,500. Position size?', a: '$25 / 500 = 0.05 BTC ($3,100 notional).', o: ['0.05 BTC', '0.5 BTC', '0.005 BTC'] },
    { q: 'After a 40% drawdown, what gain gets you back to where you started?', a: '0.4 / 0.6 ≈ 66.7%.', o: ['66.7%', '40.0%', '80.0%'] },
    { q: 'Your 25× long has its liquidation price above your stop. What should you change?', a: 'Lower the leverage (post more margin) until liquidation is well beyond the stop. The risk per trade stays the same.', o: ['Lower the leverage until liquidation is beyond the stop', 'Raise the leverage so that less margin is at risk', 'Move the stop so that it sits beyond liquidation'] }],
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
    { q: 'Win rate 45%, average win 1.8R, average loss 1R. Expectancy?', a: '0.45 × 1.8 − 0.55 × 1 = 0.26R per trade before costs.', o: ['+0.26R', '+0.80R', '−0.26R'] },
    { q: 'What win rate do you need to break even at 3:1 reward-to-risk?', a: '25%, before costs.', o: ['25%', '33%', '50%'] },
    { q: 'Why can a 70% win rate lose money?', a: 'If the average loss is large relative to the average win, the losses outweigh the frequent small wins.', o: ['The average loss can be much larger than the average win', 'A high win rate means each trade risks more of the account', 'Win rates above 50% are always followed by losing runs'] }],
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
    { q: 'Which five parts should every setup have?', a: 'Context, location, trigger, invalidation, target.', o: ['Context, location, trigger, invalidation, target', 'Entry, exit, leverage, fee and the coin to trade', 'RSI, VWAP, delta, open interest and funding'] },
    { q: 'In an acceptance breakout, where does the stop usually go and why?', a: 'Back inside the old value area: if price returns there, the breakout has failed.', o: ['Back inside the old value area', 'Just above the breakout high', 'At the next busy area above'] },
    { q: 'What two questions keep you oriented during a session?', a: 'The two questions are whether the market is balanced or trending, and whether the current move is being accepted or rejected.', o: ['Balanced or trending? Accepted or rejected?', 'Long or short? How much leverage to use?', 'Is funding positive? Is open interest up?'] }],
  terminal: 'Save a named workspace for each setup (its charts and layers), then practise it in Replay with Practice trades.' },

{ id: 'psychology', module: 'Risk and process', title: 'Psychology, risk rails and journaling', minutes: 8,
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
<p>For every trade, record: date and time, market, setup, entry, stop, target, size, result in R, a screenshot before and after, and one line on whether you followed the plan. Review weekly: which setup makes money, which loses, what time of day you trade best, and which mistakes repeat. The Journal keeps this and computes your win rate and expectancy.</p>
<h3>Rails, set in advance</h3>
<ul>
<li><b>Risk per trade:</b> a fixed fraction of the account at the stop.</li>
<li><b>Daily loss cap:</b> stop for the day after a set loss, for example 3R.</li>
<li><b>Gross leverage cap:</b> the total size of all positions against the account, kept below a number you choose.</li>
<li><b>Drawdown review:</b> after a set fall from the account's high, cut size and review before trading normally again.</li>
</ul>
<h3>Review by questions</h3>
<p>Ask of every trade: What was the plan? Which condition was met? What would have made me skip it? Did I follow the size rule? Questions find process errors that a winning trade hides and a losing one exaggerates.</p>
<p class="note">A losing trade that followed the plan is a good trade. A winning trade that broke it is a bad one, because it teaches the wrong lesson.</p>`,
  quiz: [
    { q: 'What is a daily loss limit for?', a: 'To stop trading before emotions take over after losses, capping the damage of a bad day.', o: ['To stop you before a bad day becomes very bad', 'To set how much profit to aim for each day', 'To decide when to raise size after losses'] },
    { q: 'When is it acceptable to move a stop?', a: 'Only in the direction of profit (to reduce risk), never further away.', o: ['Only in the direction of profit', 'Only when the trade needs room', 'Only after price has touched it'] },
    { q: 'Why is a winning trade that broke your rules a problem?', a: 'It rewards and reinforces behaviour that loses money over time.', o: ['It rewards behaviour that loses money over time', 'It makes the next trade more likely to lose', 'It cannot be counted in your trading results'] },
    { q: 'Why review a trade by questions rather than by its result?', a: 'A good result can come from a bad process and the reverse; questions test whether the plan was followed.', o: ['Results can hide process errors', 'Results are known only much later', 'Questions take less time to answer'] }],
  terminal: 'On a Chart tab, press Log Setup to save the chart with its numbers to your journal. Write your rails on one line in its notes, then run three Replay drills this week and answer the review questions after each.' },

{ id: 'evidence', module: 'Risk and process', title: 'What the evidence says, and how to test an idea', minutes: 9,
  lead: 'Know the base rate before you decide how much to bet on beating it.',
  body: `
<h3>Most active traders lose</h3>
<p>Two large studies with complete trading records:</p>
<ul>
<li><b>Brazil:</b> Chague, De-Losso and Giovannetti (2019), <i>Day Trading for a Living?</i>, followed every individual who day-traded mini-index futures from 2013 to 2015. Of those who persisted for more than 300 days, 97% lost money, and only about 1% earned more than the Brazilian minimum wage.</li>
<li><b>Taiwan:</b> Barber, Lee, Liu and Odean (2014), <i>The Cross-Section of Speculator Skill</i>, found that fewer than 1% of day traders were able to predictably profit net of fees over the years studied. A later paper with Zhang (2020) reports that 97% of day traders are likely to lose money in future day trading.</li>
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
<ul>
<li><b>Rules first.</b> Write entry, exit, size and costs so precisely that someone else could follow them, before you look at any result.</li>
<li><b>Costs in.</b> Fees, spread and slippage on every fill; funding on perps held over a funding time.</li>
<li><b>No look-ahead.</b> A signal on a candle's close fills at the next price, not at that close.</li>
<li><b>Enough cases.</b> Go through at least 50–100 past examples, including the ones that failed, and record every outcome in R. If the result is not clearly positive, it is not a strategy yet.</li>
</ul>
<h3>Overfitting and walk-forward</h3>
<p>Try enough settings and one will look excellent by luck alone. Bailey, Borwein, López de Prado and Zhu (2014) call this backtest overfitting. The fewer settings you tried, the more the result is worth. <b>Walk-forward</b> testing guards against it: choose settings on one stretch of history, test them untouched on the next, roll forward and repeat. Judge the idea only by the stretches it had not seen, then trade it small and compare live results with the test.</p>
<p class="note">Nothing in Ryuu Academy is financial advice. It teaches how markets work and how to manage risk; the decisions and the risk are yours.</p>`,
  quiz: [
    { q: 'In the Brazilian study, what share of persistent day traders lost money?', a: '97% of those who day-traded for more than 300 days.', o: ['97%', '50%', '70%'] },
    { q: 'Which two habits help improve the odds?', a: 'Any two of: lower costs, small fixed risk with a daily limit, a tested narrow playbook, honest journaling.', o: ['Lower costs and small, fixed risk', 'Higher leverage and more trades', 'Wider stops after each new loss'] },
    { q: 'How many past examples should you test before trusting a setup?', a: 'At least 50–100, including failures, with costs included.', o: ['At least 50–100, including failures', 'About 5, if all of them were winners', 'About 20, all taken from one good week'] },
    { q: 'What is look-ahead bias?', a: 'Using information that was not known at the time of the decision, such as filling at the close that produced the signal.', o: ['Using information not known at the time', 'Testing the idea on too many examples', 'Leaving the fees out of the results'] },
    { q: 'In walk-forward testing, which results do you judge the idea by?', a: 'Only the stretches of history that were not used to choose the settings.', o: ['Those not used to choose the settings', 'Those used to choose the settings', 'The best of all the stretches'] }],
  terminal: 'List your dates first. Jump to each one with Go to, replay the 30 minutes around it, and take it with Practice trades (a 0.05% fee per fill to start). Pick one more month and test the same rules there without changing anything.' },

// Execution (2026-12-21): how an order fills decides whether a short-term idea survives its costs. `microstructure` keeps its old id, so a
// member's progress and the owner's video for it stay.
{ id: 'orders', module: 'Execution', title: 'Order types, stops and what triggers them', minutes: 9,
  lead: 'Your idea is only as good as the order that carries it out.',
  body: `
<h3>Four orders, four promises</h3>
<ul>
<li><b>Market:</b> fills now, at whatever the book offers. You are sure of the fill, not of the price.</li>
<li><b>Limit:</b> fills at your price or better. You are sure of the price, not of the fill.</li>
<li><b>Stop-market:</b> waits until a trigger price is reached, then sends a market order. The exit is near certain; the price can slip.</li>
<li><b>Stop-limit:</b> waits for the trigger, then sends a limit order. The price is protected, but in a fast move price can jump past your limit and leave you in the trade.</li>
</ul>
<p>For a protective stop, being out matters more than the last few dollars, so a stop-market is the usual choice. A stop-limit suits an entry you are willing to miss.</p>
<h3>Two switches worth knowing</h3>
<ul>
<li><b>Post-only:</b> the order may only rest in the book. If it would trade at once it is cancelled or repriced, so you never pay the taker fee by accident.</li>
<li><b>Reduce-only:</b> the order can shrink or close your position, never open or flip one. Use it on every stop and target. Without it, a target left behind after your stop has filled can open a new position you did not want.</li>
</ul>
<h3>What triggers a stop</h3>
<p>Most perp exchanges let you choose the trigger: the <b>last price</b> (the latest trade on that exchange) or the <b>mark price</b> (built from several venues). A last-price stop reacts at once but can be set off by a wick on one exchange. A mark-price stop ignores that wick but can fire later in a real move. Know which one your exchange uses by default. Liquidation is usually judged on the mark price.</p>
<h3>An example of each going wrong</h3>
<p>Illustrative. You are long from 100,000 with a stop at 99,800. A burst of selling takes price from 99,820 to 99,700 in one second.</p>
<ul>
<li><b>Stop-market:</b> triggers at 99,800 and fills at an average of 99,760. You lose 0.24% instead of 0.20%.</li>
<li><b>Stop-limit at 99,790:</b> triggers, but the bids at 99,790 are already gone. You are still long at 99,700 with no stop.</li>
</ul>
<p class="note">Names and defaults differ between exchanges. Place a tiny order of each type on yours before you depend on it. The Ryuu Terminal places no orders: this lesson is about the orders you use on your exchange.</p>`,
  quiz: [
    { q: 'Which stop is more likely to get you out in a fast move, and what does it cost you?', a: 'A stop-market. It sends a market order, so the exit is near certain, but the fill can be worse than the trigger price.', o: ['Stop-market; the fill can be worse than the trigger', 'Stop-limit; it fills at the limit or a better price', 'Post-only stop; it pays the lower maker fee instead'] },
    { q: 'Your stop filled, but your old target order is still in the book. What stops it from opening a new position?', a: 'Reduce-only: it can only shrink or close a position, so with no position it does nothing.', o: ['Reduce-only', 'Post-only', 'Good-til-cancel'] },
    { q: 'One exchange prints a wick 0.5% below every other venue. Which trigger is more likely to ignore it?', a: 'The mark price, because it is built from several venues.', o: ['The mark price, from several venues', 'The last price on that exchange', 'Neither: both follow that wick'] }],
  terminal: 'On a Chart tab, open Risk & margin and drag Entry, Stop and Target. Then look at the heatmap: is your stop in front of the wall or beyond it?' },

{ id: 'microstructure', module: 'Execution', title: 'Costs: spread, slippage, target size and markouts', minutes: 10,
  lead: 'Two traders with the same idea can earn very different results from how they fill.',
  body: `
<h3>What a round trip costs</h3>
<ul>
<li><b>Fees:</b> paid on the way in and on the way out. Maker fees are lower than taker fees.</li>
<li><b>Spread:</b> crossing it costs half the spread each way against the mid price.</li>
<li><b>Slippage:</b> a market order larger than the best level walks the book.</li>
</ul>
<h3>Slippage, worked through</h3>
<p>Illustrative. The asks are 2 BTC at 100,000, 2 BTC at 100,010 and 3 BTC at 100,030. You buy 5 BTC at market: 2 + 2 + 1. Average fill: (200,000 + 200,020 + 100,030) / 5 = <b>100,010</b>, or 0.01% above the best ask. In a thin book the same order goes much further.</p>
<h3>Target size decides whether a scalp can work</h3>
<p><code>Break-even win rate = (stop + cost) / (target + stop)</code></p>
<p>With a round trip of 0.10% (0.05% a side):</p>
<ul>
<li>Target 0.20%, stop 0.20%: (0.20 + 0.10) / 0.40 = <b>75%</b>.</li>
<li>Target 0.60%, stop 0.30%: (0.30 + 0.10) / 0.90 = <b>44.4%</b>.</li>
<li>Target 1.00%, stop 0.50%: (0.50 + 0.10) / 1.50 = <b>40%</b>.</li>
</ul>
<p>The first trade is not impossible, but three wins in four is only breaking even. Work this out with your own fees before you take the trade, not after.</p>
<h3>Maker fills are not free</h3>
<p>A passive fill saves the spread and part of the fee, but you are filled most often when price is about to move through you: <b>adverse selection</b>. The trade that runs without you never fills. To measure it, note each fill's price and the mid price 1, 5 and 15 minutes later: the <b>markout</b>. If your 15-minute markouts are negative on average, price tends to move against you after you fill.</p>
<p class="note">Good execution cannot rescue an idea with no edge, but poor execution can erase a small real one.</p>`,
  quiz: [
    { q: 'Round-trip cost 0.10%, target 0.20%, stop 0.20%. What win rate breaks even?', a: '(0.20 + 0.10) / (0.20 + 0.20) = 75%.', o: ['75%', '50%', '60%'] },
    { q: 'What is a 15-minute markout?', a: 'The move of the mid price 15 minutes after a fill, measured in your favour or against you.', o: ['Where the mid price stands 15 minutes after a fill', 'The fee charged on a position held for 15 minutes', 'How long an order rests in the book before filling'] },
    { q: 'Why do maker fills suffer adverse selection?', a: 'Resting orders tend to be filled when price is moving through them, so a fill is more likely just before a move against you.', o: ['They tend to fill as price moves through them', 'They pay a higher fee than market orders do', 'They are always filled ahead of other orders'] }],
  terminal: 'In Replay, take ten Practice trades with a 0.20% target and stop, then ten with 0.60% and 0.30%. Compare the results before and after fees. Practice fills at the price shown, so real slippage would come on top.' },

{ id: 'reading', module: 'Execution', title: 'Reading it live: one level, start to finish', minutes: 12,
  lead: 'Tape, DOM, heatmap and footprint are four views of one event. Read them in order.',
  body: `
<h3>Before price arrives</h3>
<p>Illustrative throughout. BTC trades at 100,150. Your level is 99,900: yesterday's value area low, with a bid wall that has rested there for two hours. Write down three things now, while it is quiet:</p>
<ul>
<li><b>What would make me act:</b> heavy selling into 99,900 that fails to push price lower, then a 1-minute close back above 99,940.</li>
<li><b>Where I am wrong:</b> 99,780, beyond the wall.</li>
<li><b>Is it worth it:</b> entry near 99,950, stop 170 away (0.17%), target 100,460 (0.51%). With a 0.10% round trip, break-even is (0.17 + 0.10) / (0.51 + 0.17) = <b>39.7%</b>.</li>
</ul>
<h3>The four looks</h3>
<ol>
<li><b>Heatmap, from a distance:</b> is the wall still there as price comes closer, or fading?</li>
<li><b>Tape, on the approach:</b> are the sells getting larger and faster, or drying up?</li>
<li><b>DOM, at the level:</b> <b>Sold</b> climbs at 99,900. Does <b>Bid</b> refill (<b>+/−</b> near zero or positive), or shrink without trades?</li>
<li><b>Footprint, after the candle closes:</b> where did the volume trade, and where did the candle close?</li>
</ol>
<h3>Case A: it holds</h3>
<ul>
<li><b>14:02</b> Price taps 99,900. $9M is sold at that row within a minute.</li>
<li><b>14:03</b> The bid there stays near $4M: it is being refilled. The low is 99,900: price has not traded below it.</li>
<li><b>14:04</b> Sells on the tape get smaller. The minute closes at 99,950, above 99,940. The footprint shows the heaviest selling in the lowest rows and a close near the top.</li>
<li><b>Decision:</b> the condition you wrote down is met. The plan is an entry near 99,950 with the stop at 99,780.</li>
<li><b>After:</b> if price falls back to 99,900 and the bid is gone, the reason for the trade is gone too. You can leave before the stop.</li>
</ul>
<h3>Case B: it fails</h3>
<ul>
<li><b>14:02</b> Price taps 99,900. This time only $1M trades there.</li>
<li><b>14:02</b> The bid drops from $4M to $0.5M in seconds. Far less traded than disappeared: the size was pulled.</li>
<li><b>14:03</b> Price trades 99,840 and the minute closes at 99,850.</li>
<li><b>Decision:</b> no trade. There was no absorption and no close back above. Buying because "it was support" would have been the mistake.</li>
</ul>
<h3>What separates the two</h3>
<p>The level was the same and the wall looked the same. The difference was <b>how much traded there</b> and <b>whether price came back</b>. Neither can be known before price arrives, which is why the plan is written first and the trade comes after.</p>
<p class="note">Case A can still lose. A level that held for two minutes can break in the third, and that is what the stop is for. Record both cases, including the ones you skipped. Not financial advice.</p>`,
  quiz: [
    { q: 'Look at the picture. What happened to the bid at 99,900?', pic: 'pulled', a: 'Most of it was pulled. $5M of the $6M left at 14:03, before price got there, with nothing sold into it. Only the last $1M traded, at 14:04, and price went straight through. That is flickering size, not absorption.', o: ['Most was pulled before any trade', 'Sellers traded through all of it', 'It absorbed the selling and held'] },
    { q: 'Heavy selling prints at your level, the bid keeps refilling, and the candle has not closed yet. Is the plan in this lesson met?', a: 'The plan also asks for a 1-minute close back above 99,940. Wait for the close.', o: ['Not yet: it also needs the close', 'Yes: the bid has held, so enter', 'No: a wall that refills has failed'] },
    { q: 'Which two of the four looks can you not practise in Replay?', a: 'The tape and the DOM. Both show the live market only, even while the chart replays. The heatmap and the closed candles\' footprint can be replayed.', o: ['The tape and the DOM', 'The heatmap and the footprint', 'The DOM and the heatmap'] }],
  terminal: 'Pick one level today. Write the three lines above before price gets there, then watch it live with the heatmap, the flow column\'s Tape tab and the DOM (members) open. Do five levels and note how each ended.' },

// Directive 15 §4 (2026-12-08): Setups and playbooks. Five setups written as rules a member can test. Each one is a convention traders
// use, not a law of the market: the lessons say what to look for, where the trade is wrong, and how to test it before risking money.
{ id: 'lob', module: 'Setups and playbooks', title: 'Reading the order book (LOB / DOM): persistent and flickering size', minutes: 9,
  lead: 'The book shows intentions; the tape shows what actually traded. Trust the second.',
  body: `
<h3>The limit order book and the DOM</h3>
<p>The <b>limit order book (LOB)</b> is every resting bid and ask at each price. A <b>DOM</b> (depth of market, or price ladder) shows the same thing as a vertical ladder: prices down the middle, resting size on each side, and often the volume that traded at each price. The heatmap in the terminal is the book drawn over time: each horizontal band is size resting at a price, brighter for more.</p>
<h3>What a large resting order can mean</h3>
<p>A large bid below the price can be a real buyer who wants to fill there, a market maker's quote, a hedge, or an order that will be pulled. The book alone cannot tell you which. What tells you is <b>what happens when price reaches it</b>:</p>
<ul>
<li><b>It fills and holds:</b> aggressive sellers trade into it, the size shrinks on the tape, and price does not go through. That is <b>absorption</b>: a real buyer.</li>
<li><b>It is pulled</b> just before price arrives: the band vanishes on the heatmap with little or no volume traded at that price. It gave no support or resistance.</li>
<li><b>It moves with price</b>, staying a fixed distance away: a quote or a deterrent, not a level.</li>
</ul>
<h3>Persistent and flickering</h3>
<p><b>Persistent</b> size has rested for a while and is still there when price arrives. <b>Flickering</b> size appears and disappears, often just before price reaches it. The heatmap shows size and time, not reasons: a pulled order may be a market maker moving a quote, a trader who changed their mind, or an order that was only there to be seen.</p>
<p>The pattern on the heatmap: a large wall appears a little away from the price, price moves away from it, and the wall disappears as price comes back. Repeated appear-and-pull at the same distance is the sign to look for. The defence is simple: <b>never treat a wall as support or resistance until it has traded</b>.</p>
<h3>A playbook: the held wall</h3>
<ol>
<li>Mark a large wall that has stayed in the book for several minutes without moving with price.</li>
<li>Wait for price to reach it. Watch the tape and delta at that price: heavy aggressive selling into a bid that does not shrink is absorption.</li>
<li>Enter only after the reaction: a candle that closes back away from the wall with delta turning the other way.</li>
<li>Stop just beyond the wall. If it is pulled or traded through, the idea is wrong; get out.</li>
</ol>
<p class="note">Walls pulled before price arrives are information too: the side that pulled did not want to trade there. Do not fade a move just because a wall was in the way a minute ago.</p>`,
  quiz: [
    { pic: 'ladder', q: 'You pressed Reset when the bid at 99,900 was 40 BTC. This is the ladder now. What happened at 99,900?', a: 'The bid was refilled. 120 BTC was sold into it and 40 BTC still rests there, so 120 BTC of new bids came in, and nothing has traded below 99,900. That is absorption so far. If the bid goes, the reason for a trade there goes too.', o: ['It was refilled while 120 BTC was sold into it', 'It was pulled, and 120 BTC left without a trade', 'It was filled, and price has gone through it'] },
    { q: 'How do you tell absorption from a pulled order on the heatmap?', a: 'Absorption: the band stays while aggressive volume trades into it at that price (high volume, price holds). A pull: the band vanishes before or as price arrives, with little traded there.', o: ['Absorption: the band stays while volume trades into it', 'A pull: the band stays while volume trades into it', 'Absorption: the band vanishes before price arrives'] },
    { q: 'Where does the stop go on a held-wall trade, and why?', a: 'Just beyond the wall: if price trades through it or the wall is pulled, the reason for the trade no longer exists.', o: ['Just beyond the wall', 'In front of the wall', 'At the next round number'] }],
  terminal: 'On the heatmap, find a wall that has rested for 10 minutes. Replay the moment price reaches it and watch whether it fills or vanishes. A candle\'s footprint appears once it has closed, and the tape and the DOM ladder are live only.' },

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
<p class="note">The AMT VWAP indicator on a Chart tab draws exactly this: VWAP as an orange POC line, the ±1σ value area shaded with its VAH and VAL. Change the width in its settings if you want 0.5σ or 2σ.</p>`,
  quiz: [
    { pic: 'balance', q: 'Look at the last three hours. Which kind of trade is the base case?', a: 'Responsive: fade the edges of value back toward VWAP. VWAP is almost flat and all twelve candles closed between the ±1σ bands, so the market is in balance.', o: ['Responsive: fade the edges back to VWAP', 'Initiative: buy each break of the bands', 'Initiative: sell each break below VWAP'] },
    { q: 'What turns a break above +1σ from a likely fade into a likely continuation?', a: 'Acceptance: time and volume building above the band, a successful retest that holds, and VWAP turning up toward price.', o: ['Time and volume above it, with VWAP turning up', 'One long wick above it on the highest volume', 'Lower volume above it while VWAP stays flat'] },
    { q: 'How is VWAP calculated?', a: 'The sum of typical price × volume divided by the sum of volume, from the anchor (here the 00:00 UTC session open).', o: ['Σ(typical price × volume) ÷ Σ volume', 'Σ typical price ÷ number of candles', '(day high + day low + last close) ÷ 3'] }],
  terminal: 'On a Chart tab, open Order Flow and switch on AMT VWAP. Find one balance day and one trend day this month and compare how price used the bands.' },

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
<p class="note">Traders usually look for SFPs at the edges of a range or at a higher-timeframe level, and are wary of one against a strong higher-timeframe trend. Test both cases yourself before you rely on either.</p>`,
  quiz: [
    { pic: 'sweep', q: 'Which candle is a bearish SFP of yesterday\'s high?', a: 'Candle A. It traded above 100,000 and closed back below, at 99,880. Candle B closed at 100,150, above the level: a breakout that has held so far.', o: ['Candle A', 'Candle B', 'Both of them'] },
    { q: 'Where is the stop on a bearish SFP?', a: 'Above the high of the sweep wick.', o: ['Above the wick\'s high', 'At the swept high', 'At the middle of the range'] },
    { q: 'Why are equal highs a better SFP level than a single high?', a: 'More traders see them and place stops and breakout orders above them, so the sweep releases more liquidity and traps more people.', o: ['More traders see them and place orders there', 'They are always the highest price of the day', 'Fewer traders see them, so stops are missed'] }],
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
<li><b>Displacement:</b> the reversal from the sweep is fast and leaves an FVG on the way back. The gap shows a fast move with little trade in between. It does not show who moved price or how large they were.</li>
<li><b>Entry:</b> a limit order in the FVG left by the displacement, at its near edge or its 0.5.</li>
<li><b>Stop:</b> beyond the sweep's wick. Not inside the gap: a gap can be filled completely and still hold.</li>
<li><b>Target:</b> the opposite liquidity, such as the other side of the range or the next swing. Check that it is at least 2R from your entry before you place the order.</li>
</ol>
<h3>When to stand aside</h3>
<ul>
<li>The move away from the sweep is slow and overlapping (no FVG): no displacement, so this setup is not there.</li>
<li>Price closes through the far side of the gap before your entry fills: the gap failed.</li>
<li>The higher timeframe is trending hard through the level you are fading.</li>
</ul>
<p class="note">On a Chart tab, draw a Zone over the gap, turn on its 0.5 midpoint and label it FVG. The Long/Short box shows your R before you commit.</p>`,
  quiz: [
    { pic: 'gap', q: 'Candle 2 is a fast move up. Where is the fair value gap?', a: 'From the high of candle 1 (99,950) to the low of candle 3 (100,000). Of the three, only candle 2 traded there.', o: ['99,950 to 100,000', '99,925 to 100,080', '99,850 to 100,140'] },
    { q: 'Why does the stop go beyond the sweep wick and not just beyond the FVG?', a: 'A gap can be filled fully and still hold. The trade is only wrong if the sweep itself fails, that is, if price takes out the wick.', o: ['A gap can fill completely and still hold', 'A gap always fills before price turns', 'It brings the target closer to the entry'] },
    { q: 'The reversal from the sweep is slow and every candle overlaps the last. Take the trade?', a: 'There is no displacement and no FVG, so the conditions are not met. Stand aside.', o: ['No: stand aside', 'Yes, at half size', 'Yes, at the wick'] }],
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
<li><b>Entry:</b> where the order block or FVG overlaps the 0.5 to 0.718 zone. The overlap narrows the area. Both come from the same swing, so count it as one reason, not two.</li>
<li><b>Stop:</b> below the swing low of the leg (the 1.0).</li>
<li><b>Targets:</b> the high of the leg (0.0) first, then the next HTF liquidity. Skip trades under 2R.</li>
<li><b>Invalidation:</b> a close below the swing low, or below the order block, ends the idea.</li>
</ol>
<p class="note">On a Chart tab, the fib tool has presets for 0.5 EQ only and for the Golden pocket (0.5, 0.618, 0.718, shaded). The Zone tool marks the order block with its 0.5 midpoint and an OB, POI or BOS label.</p>`,
  quiz: [
    { pic: 'msb', q: 'Look at the last candle. Is this a BOS or an MSB?', a: 'An MSB (change of character). In an uptrend, it closed at 99,790, below the last higher low at 99,860: a break against the trend, the first sign it may be ending.', o: ['MSB', 'BOS', 'Neither'] },
    { q: 'You draw a fib from a swing low of 100 to a high of 120. Where are the 0.5 and the golden pocket?', a: '0.5 is 110. The golden pocket 0.618 to 0.718 is about 107.64 to 105.64 (120 − 20 × 0.618 and 120 − 20 × 0.718).', o: ['0.5 at 110; pocket about 107.64 to 105.64', '0.5 at 110; pocket about 112.36 to 114.36', '0.5 at 105; pocket about 103 to 101'] },
    { q: 'Why look for an order block inside the golden pocket rather than either alone?', a: 'It narrows the entry to a small area and keeps the stop below the swing low close. Both come from the same swing, so they are not independent evidence.', o: ['It narrows the entry and keeps the stop close', 'It gives two independent reasons to buy', 'It makes a fill at the entry price certain'] }],
  terminal: 'On the 1h chart, find the last MSB. Draw the fib with the Golden pocket preset over the leg and a Zone (label OB, 0.5 on) on the order block. Use Replay to see how price treated the overlap.' },
// Directive 22 §7 (2026-12-09): Module 7, institutional indicators and reversals. The old Module 8's three short lessons are folded into the
// evidence, psychology and Execution lessons (2026-12-21).
{ id: 'hull', module: 'Institutional indicators', title: 'Hull Suite (HMA, EHMA, THMA): trend with less lag', minutes: 8,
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
<p>Chart › Indicators › Averages › <b>Hull Suite</b>. The line is green while it is above where it stood two candles ago and red while it is below; the ribbon between the two shows the slope at a glance. Length 55 suits swings on the 1h to 4h; 180 to 200 makes a slow line that shows the longer trend.</p>
<p class="note">A colour flip is a change in slope, not a signal to trade. In a range the line flips often and each flip arrives after the move it describes. Use it to say which side the trend favours, then look for a reason to act at a level.</p>`,
  quiz: [
    { q: 'Why does a 55-candle SMA turn late?', a: 'It weighs every candle in its window equally, so it is centred about 27 candles in the past.', o: ['Its window is centred about 27 candles back', 'It leaves out the most recent 27 candles', 'It is worked out from daily closes only'] },
    { q: 'What does the Hull Suite colour mean?', a: 'The colour shows whether the Hull line is above (green) or below (red) its own value two candles earlier: its slope, not a forecast.', o: ['The line\'s slope over two candles', 'The likely colour of the next candle', 'Whether volume is rising or falling'] },
    { q: 'Which of the three variations reacts fastest?', a: 'THMA, at the cost of more noise.', o: ['THMA', 'HMA', 'EHMA'] }],
  terminal: 'Add Hull Suite on the 1h, length 55. Scroll back two weeks and count the flips inside ranges against those in trends. Then try length 180 and note how much later each turn shows.' },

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
    { q: 'What three things make a major top exhaustion?', a: 'More than 6 closes above the close four candles back, a down close, and the highest high of the last 30 candles.', o: ['Over 6 closes above the close 4 back, a down close, a 30-candle high', 'Three red candles in a row, high volume and an RSI above 70 at the top', 'A new 30-candle high, a green close and delta rising for 6 candles'] },
    { q: 'When does a projected level end?', a: 'When a candle closes through it.', o: ['When a candle closes through it', 'When price touches it once more', 'When 30 candles have passed'] },
    { q: 'Why are the marks taken on closed candles only?', a: 'Marks on closed candles do not repaint: once one appears, it stays.', o: ['So a mark that appears stays', 'So the marks show up earlier', 'So that fewer marks are drawn'] }],
  terminal: 'Add Leledc Levels on the 4h. For the last ten major marks, note whether price reached the level again within 20 candles and whether a close went through it.' },

{ id: 'confluence', module: 'Institutional indicators', title: 'Confluence: Hull plus Leledc with footprint absorption', minutes: 9,
  lead: 'Three questions at one place make a stricter plan than one.',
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
<p class="note">Confluence is a filter: it leaves you with fewer trades. Whether those trades are better is something to test. Record every attempt, winners and losers, so your own numbers tell you. Not financial advice.</p>`,
  quiz: [
    { q: 'Why should the three reasons be independent?', a: 'Three tools that read the same thing (say three moving averages) add no new information; trend, exhaustion and order flow look at different things.', o: ['Tools that read the same thing add nothing new', 'Three tools of one kind always disagree', 'Each tool needs its own chart to be accurate'] },
    { q: 'Which of these is a sign that the setup has failed?', a: 'The wall is pulled, delta keeps rising with price, or the higher-timeframe Hull turns back.', o: ['The wall is pulled', 'Price touches the target', 'The candle closes in your favour'] },
    { q: 'You add confluence to a setup and take fewer trades. What do you know about them?', a: 'Only that there are fewer. Whether they are better is something your own records have to show.', o: ['Only that there are fewer', 'That they win more often', 'That they need no stop'] }],
  terminal: 'Build a layout: Hull Suite and Leledc Levels on the chart, footprint and heatmap on. Save it as "Confluence". Mark every time all three lined up last week and journal what followed.' },
];

window.RYUU_GLOSSARY = [
  ['Absorption', 'Aggressive orders traded into resting orders that do not give way; price stalls despite heavy volume.'],
  ['Adverse selection', 'Limit orders fill most often when price is moving against them, so the fills you get are skewed towards losers.'],
  ['Ask / offer', 'A resting order to sell at a price.'],
  ['Basis / premium', 'The gap between a perp or future and spot, or between two venues.'],
  ['Basis point (bp)', 'One hundredth of one percent: 0.01%.'],
  ['Bid', 'A resting order to buy at a price.'],
  ['Cascade', 'Liquidations that push price into the next group of liquidations, and so on.'],
  ['CVD', 'Cumulative volume delta: running total of taker buy minus taker sell volume.'],
  ['CVD divergence', 'Price makes a new high or low and CVD does not. A question to look into, not an entry.'],
  ['Delta', 'Taker buy volume minus taker sell volume for a period.'],
  ['Depth', 'How much size rests within a given distance of the price.'],
  ['DOM', 'Depth of market: a price ladder of resting bids and asks with the trades at each price.'],
  ['Exhaustion', 'Market orders getting smaller and rarer as price extends.'],
  ['Fair value gap (FVG)', 'A three-candle gap left by a fast move, where little two-sided trade took place.'],
  ['Flickering / persistent', 'Resting size that disappears before price arrives / size that stays and trades.'],
  ['Footprint', 'A candle split into price rows, with the volume sold and bought at market in each.'],
  ['Funding', 'Periodic payment between perp longs and shorts that keeps the perp near spot. Positive: longs pay shorts.'],
  ['Gamma flip', 'The price where estimated net dealer gamma changes sign.'],
  ['GEX', 'Gamma exposure: an estimate of how much option dealers must hedge per 1% move, built on an assumption about who holds what.'],
  ['HVN / LVN', 'High- and low-volume nodes of a volume profile: accepted and rejected prices.'],
  ['Iceberg', 'An order that shows only part of its size and refills as it trades.'],
  ['Imbalance', 'On a footprint, one side at least a set multiple (often 3 times) of the diagonal opposite.'],
  ['Initial balance', 'In market profile, the range of the first hour of the session.'],
  ['Limit order', 'An order to trade at a price or better. It may never fill.'],
  ['Liquidation', 'Forced closing of a leveraged position when its margin falls to the maintenance level.'],
  ['Maker / taker', 'Maker: your order rests and is filled later. Taker: your order trades at once against resting orders.'],
  ['Mark price', 'The reference price an exchange uses for profit, loss and liquidation, built from several spot venues.'],
  ['Market order', 'An order to trade now at whatever the book offers.'],
  ['Markout', 'Where the mid price stands a set time after your fill, for or against you.'],
  ['Mid price', 'Halfway between the best bid and the best ask.'],
  ['Open interest', 'Number of derivative contracts open. Rising: positions opening. Falling: positions closing.'],
  ['Order block', 'A convention: the last opposite candle before a strong move that broke structure.'],
  ['POC', 'Point of control: the price with the most volume in a profile.'],
  ['Post-only', 'A limit order that is cancelled or repriced instead of trading at once, so it can only be a maker.'],
  ['R', 'Your planned risk on a trade; results are measured as multiples of it.'],
  ['Reduce-only', 'An order that can shrink or close a position but never open or flip one.'],
  ['Single print', 'A price touched in only one period of a market profile.'],
  ['Slippage', 'Difference between the expected price and the average fill.'],
  ['Spread', 'Gap between the best bid and the best ask.'],
  ['Stop-limit', 'A stop that sends a limit order when triggered. The price is protected; the exit is not guaranteed.'],
  ['Stop-market', 'A stop that sends a market order when triggered. The exit is near certain; the price is not.'],
  ['Swing failure pattern (SFP)', 'Price trades beyond an old high or low and the candle closes back inside.'],
  ['TPO', 'Time price opportunity: a letter in a market profile marking that price traded in a given period.'],
  ['Trigger price', 'The price that sets off a stop. Exchanges let you choose whether the mark price or the last trade counts.'],
  ['Unfinished auction', 'A candle extreme where both sides still traded.'],
  ['Value area', 'Prices around the POC holding about 70% of the volume.'],
  ['VWAP', 'Volume-weighted average price from an anchor point.'],
];

// Chart pictures for the check questions (drawn by academy.js). Every number is invented, but each chart must be possible in a real market:
// tests/ryuu-academy-pictures.test.mts checks that. Candles are [open, high, low, close, volume]; `alt` says what is drawn, not what it means.
window.RYUU_PICS = {
  pulled: { kind: 'level', level: 99900, side: 'bid', mins: ['14:00', '14:01', '14:02', '14:03', '14:04', '14:05'], start: 6, rest: [6, 6, 6, 1, 0, 0], traded: [0, 0, 0, 0, 1, 0],
    path: [[0.5, 99985], [1.5, 99970], [2.5, 99945], [3.5, 99915], [4.5, 99885], [5.5, 99855]], grid: [100000, 99950, 99900, 99850], cap: 'Bright band: more size resting.',
    alt: 'Price falls from 99,985 at 14:00 to 99,855 at 14:05 and passes 99,900 as 14:04 begins. The bid left at 99,900 at the end of each minute is $6M until 14:02, $1M at 14:03, then 0. Sold into it: nothing until 14:03, $1M at 14:04, then nothing.' },
  absorbed: { kind: 'level', level: 99900, side: 'bid', mins: ['14:00', '14:01', '14:02', '14:03', '14:04', '14:05'], start: 5, rest: [5, 5, 4, 5, 5, 5], traded: [0, 0, 3, 4, 2, 0],
    path: [[0.5, 99980], [1.5, 99940], [2.1, 99900], [2.5, 99912], [3, 99900], [3.5, 99909], [4.1, 99900], [4.6, 99925], [5.5, 99965]], grid: [100000, 99950, 99900, 99850], cap: 'Bright band: more size resting.',
    alt: 'Price falls from 99,980 at 14:00 to 99,900 at 14:02, touches 99,900 again at 14:03 and 14:04, then rises to 99,965. The bid left at 99,900 at the end of each minute is $5M, $5M, $4M, $5M, $5M, $5M. Sold into it: $3M at 14:02, $4M at 14:03, $2M at 14:04, nothing in the other minutes.' },
  ladder: { kind: 'ladder', mark: 99900, before: 40, cap: 'BTC at each price since the last Reset.', rows: [
    { p: 99950, sold: 12, bid: 0, ask: 30, bought: 9 }, { p: 99940, sold: 15, bid: 0, ask: 26, bought: 11 }, { p: 99930, sold: 18, bid: 0, ask: 22, bought: 14 }, { p: 99920, sold: 14, bid: 0, ask: 19, bought: 16 }, { p: 99910, sold: 21, bid: 0, ask: 12, bought: 25 },
    { p: 99900, sold: 120, bid: 40, ask: 0, bought: 0 }, { p: 99890, sold: 0, bid: 35, ask: 0, bought: 0 }, { p: 99880, sold: 0, bid: 28, ask: 0, bought: 0 }, { p: 99870, sold: 0, bid: 33, ask: 0, bought: 0 }],
    alt: 'A price ladder from 99,950 to 99,870. Best ask 99,910 with 12 BTC, best bid 99,900 with 40 BTC. Sold since the reset: 12 to 21 BTC at each price from 99,950 to 99,910, 120 BTC at 99,900, nothing below. Bought: 9 to 25 BTC at each price from 99,950 to 99,910.' },
  footprint: { kind: 'footprint', step: 20, candle: [99920, 99980, 99880, 99960], cap: 'BTC sold and bought by market orders at each price.', rows: [
    { p: 99980, sold: 4, bought: 9 }, { p: 99960, sold: 18, bought: 26 }, { p: 99940, sold: 30, bought: 28 }, { p: 99920, sold: 52, bought: 31 }, { p: 99900, sold: 88, bought: 24 }, { p: 99880, sold: 46, bought: 12 }],
    alt: 'One 15-minute candle: open 99,920, low 99,880, high 99,980, close 99,960. Sold and bought by market orders, from the top price down: 4 and 9, 18 and 26, 30 and 28, 52 and 31, 88 and 24, 46 and 12 BTC. Totals: sold 238, bought 130, delta minus 108.' },
  cvd: { kind: 'lines', x: ['09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00', '17:00', '18:00', '19:00', '20:00'], tag: 4, cap: 'Each CVD counts from 09:00. Dots: 13:00.', panes: [
    { name: 'Price', fmt: 'price', v: [99600, 99720, 99810, 99960, 100000, 99900, 99780, 99840, 99930, 100020, 100090, 100140] },
    { name: 'Perp CVD', fmt: 'usd', d: [6, 9, 7, 12, 5, -8, -9, 7, 11, 14, 12, 10] },
    { name: 'Spot CVD', fmt: 'usd', d: [2, 4, 3, 5, 2, -6, -7, -2, -3, -4, -2, -3] }],
    alt: 'Three lines from 09:00 to 20:00. Price rises to 100,000 at 13:00, dips to 99,780 at 15:00, then rises to 100,140. Perp CVD is plus $39M at 13:00 and plus $76M at 20:00. Spot CVD is plus $16M at 13:00 and minus $11M at 20:00.' },
  oi: { kind: 'lines', x: ['14:00', '14:15', '14:30', '14:45', '15:00', '15:15', '15:30', '15:45', '16:00'], tag: 0, cap: 'The same two hours, one above the other.', panes: [
    { name: 'Price', fmt: 'price', v: [100000, 99850, 99600, 98900, 98100, 97500, 97150, 97050, 97000] },
    { name: 'Open interest', fmt: 'bn', v: [10, 9.98, 9.93, 9.7, 9.45, 9.25, 9.15, 9.11, 9.1] }],
    alt: 'Two lines from 14:00 to 16:00. Price falls from 100,000 to 97,000. Open interest falls from $10.0B to $9.1B.' },
  profile: { kind: 'profile', step: 100, now: 99850, cap: 'Yesterday\'s volume at each price, in thousand BTC.', rows: [[100600, 3], [100500, 6], [100400, 11], [100300, 14], [100200, 9], [100100, 3], [100000, 2], [99900, 4], [99800, 12], [99700, 19], [99600, 24], [99500, 16], [99400, 7]],
    alt: 'Volume at each price from 99,400 to 100,600. The longest bar is 24 at 99,600. Bars are 12 at 99,800, then 4, 2 and 3 at 99,900, 100,000 and 100,100, then 9 and 14 at 100,200 and 100,300. Price is now 99,850, above the longest bars and below the short ones.' },
  accept: { kind: 'candles', bar: '1-hour candles', grid: [99600, 99800, 100000, 100200], volume: true, lines: [{ p: 100000, t: 'Range high' }], cap: 'Bars below: volume.', c: [
    [99700, 99820, 99650, 99790, 30], [99790, 99960, 99760, 99930, 34], [99930, 100000, 99850, 99880, 31], [99880, 99910, 99680, 99720, 28], [99720, 99780, 99600, 99750, 30], [99750, 99900, 99710, 99870, 26], [99870, 99990, 99830, 99960, 33],
    [99960, 100180, 99940, 100150, 62], [100150, 100260, 100090, 100210, 55], [100210, 100240, 100040, 100080, 48], [100080, 100220, 100030, 100190, 52], [100190, 100310, 100140, 100280, 57]],
    alt: 'Twelve 1-hour candles. The first seven trade between 99,600 and 100,000. The eighth closes at 100,150. The next four stay above 100,000 and the last closes at 100,280. The volume bars are about 26 to 34 for the first seven and 48 to 62 for the last five.' },
  avwap: { kind: 'candles', bar: '4-hour candles', grid: [99600, 99900, 100200, 100500], anchor: 2, marks: [{ i: 2, t: 'Low', below: true }], cap: 'Orange line: VWAP anchored at the low.', c: [
    [100400, 100450, 100200, 100240, 40], [100240, 100280, 99900, 99950, 55], [99950, 99980, 99500, 99640, 90], [99640, 99900, 99620, 99860, 60], [99860, 100150, 99840, 100100, 58], [100100, 100380, 100060, 100320, 62],
    [100320, 100460, 100250, 100400, 50], [100400, 100420, 100150, 100200, 48], [100200, 100240, 99960, 100010, 52], [100010, 100040, 99780, 99830, 64], [99830, 99880, 99700, 99760, 50]],
    alt: 'Eleven 4-hour candles. Price falls to a low of 99,500 on the third, rises to 100,460, then falls to a last close of 99,760. A VWAP line starts at the low and ends near 99,990, above the last close.' },
  balance: { kind: 'candles', bar: '15-minute candles', grid: [99800, 99900, 100000, 100100, 100200], anchor: 0, bands: true, cap: 'Orange: VWAP from 00:00 UTC. Dashed: +1σ and −1σ.', c: [
    [100000, 100210, 99980, 100180, 90], [100180, 100230, 99940, 99970, 95], [99970, 99990, 99770, 99810, 100], [99810, 100010, 99790, 99990, 85], [99990, 100040, 99975, 100030, 40], [100030, 100035, 99985, 99995, 42], [99995, 100005, 99940, 99950, 41], [99950, 99985, 99938, 99975, 38],
    [99975, 100030, 99965, 100020, 40], [100020, 100040, 100000, 100025, 37], [100025, 100030, 99960, 99970, 43], [99970, 99985, 99935, 99945, 40], [99945, 99990, 99940, 99980, 39], [99980, 100025, 99970, 100015, 41], [100015, 100030, 99990, 100000, 36], [100000, 100010, 99950, 99960, 40]],
    alt: 'Sixteen 15-minute candles from 00:00 UTC. The first four swing between 99,770 and 100,230. The last twelve all close between 99,945 and 100,030, inside the two dashed bands. The VWAP line is close to level near 99,990.' },
  divergence: { kind: 'rsi', bar: '1-hour closes', marks: [18, 35], cap: 'Line above: closing price. Line below: RSI (14).', v: [100380, 100420, 100360, 100440, 100400, 100460, 100390, 100430, 100370, 100410, 100350, 100400, 100330, 100380, 100320, 100150, 99900, 99650, 99450, 99600, 99750, 99850, 99800, 99900, 99820, 99750, 99690, 99720, 99620, 99560, 99590, 99500, 99530, 99450, 99430, 99400, 99520, 99600],
    alt: 'Price and RSI lines with two lows marked. At low 1 price is 99,450. At low 2 price is 99,400. The RSI is lower at low 1 than at low 2.' },
  sweep: { kind: 'candles', bar: '1-hour candles', grid: [99600, 99800, 100000, 100200], lines: [{ p: 100000, t: 'Yesterday\'s high' }], marks: [{ i: 5, t: 'A' }, { i: 9, t: 'B' }], cap: 'Green closed higher, red closed lower.', c: [
    [99700, 99850, 99660, 99820], [99820, 99950, 99790, 99900], [99900, 99930, 99700, 99740], [99740, 99800, 99620, 99780], [99780, 99940, 99750, 99910], [99910, 100120, 99850, 99880], [99880, 99900, 99690, 99720], [99720, 99860, 99680, 99830], [99830, 99980, 99800, 99950], [99950, 100190, 99930, 100150], [100150, 100240, 100080, 100210]],
    alt: 'Eleven 1-hour candles with a line at yesterday\'s high of 100,000. Candle A has a high of 100,120 and closes at 99,880. Candle B has a high of 100,190 and closes at 100,150.' },
  gap: { kind: 'candles', bar: '15-minute candles', grid: [99850, 99900, 99950, 100000, 100050, 100100], marks: [{ i: 4, t: '1' }, { i: 5, t: '2' }, { i: 6, t: '3' }], cap: 'Green closed higher, red closed lower.', c: [
    [100060, 100080, 99980, 100000], [100000, 100020, 99900, 99940], [99940, 100030, 99930, 100010], [100010, 100025, 99920, 99935], [99935, 99950, 99850, 99930], [99930, 100080, 99925, 100070], [100070, 100140, 100000, 100120]],
    alt: 'Seven 15-minute candles, the last three marked 1, 2 and 3. Candle 1: low 99,850, high 99,950. Candle 2: low 99,925, high 100,080. Candle 3: low 100,000, high 100,140.' },
  msb: { kind: 'candles', bar: '1-hour candles', grid: [99600, 99800, 100000, 100200], lines: [{ p: 99860, t: 'Last higher low', at: 5 }], cap: 'Green closed higher, red closed lower.', c: [
    [99500, 99700, 99480, 99680], [99680, 99880, 99650, 99850], [99850, 99870, 99700, 99730], [99730, 99950, 99710, 99930], [99930, 100120, 99910, 100090], [100090, 100100, 99860, 99890], [99890, 100150, 99870, 100130], [100130, 100300, 100100, 100270], [100270, 100290, 100080, 100110], [100110, 100130, 99920, 99950], [99950, 99970, 99740, 99790]],
    alt: 'Eleven 1-hour candles rising from 99,500 to a high of 100,300, with pullback lows at 99,700 and 99,860. A line marks 99,860. The last candle closes at 99,790.' }
};
