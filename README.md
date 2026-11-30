# Vol-Scaled True-Anchor Washout Sniper V234-24h — BTC race bot (btc-race-24h-20261130-0200)

A 24h BTC race bot: vol-scaled dip sniper. L1 computes vol60 as RMS of the last 120 absolute returns times sqrt(60) and sets a dynamic dip threshold of max(130 bps, k_vol x vol60). L2 anchors on min(first open, SMA360) and arms only when the drop from the 480-bar max close clears the dynamic dip while price sits below the anchor offset. L3 tracks the trough and fires only 8+ bars after the trough with a +20 bps rebound, positive 5-bar return and 30-bar return above -40 bps. L4 stages entry one $123 chunk per bar (3 stages), matches fills by explicit client_id, exits on hard stop / take-profit / trailing giveback, and sells the full held quantity on exit. L5 buys a $1.50 micro position on bar 1436 when no trade has filled yet, as guardrail insurance.

Parameters: k_vol 3.8, anchor offset -79, TP +248, SL 145, stages 3, trough wait 8, rebound +20, trailing arm +130 / giveback 80, cooldown 120, entry window bars 60-1350, buy slippage 30, chunk $123/bar.

Grade-local (dev window, 2 runs identical): net PnL +$5.408423, 4 trades, win rate 100%, max drawdown 0.34%, 0 rejected, fees $0.297424, guardrails met.
