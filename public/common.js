const SOL_MINT = 'So11111111111111111111111111111111111111112';
const KNOWN = { [SOL_MINT]: 'SOL', EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: 'USDC', Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: 'USDT' };
const PUMP_SUPPLY = 1e9; // pump.fun coins: market cap in SOL = price × 1B
// Market caps are shown in dollars, from the live SOL price.
let SOL_USD = null;
fetch('/api/solusd').then((r) => r.json()).then((j) => { SOL_USD = j.usd; }).catch(() => {});
const mcap = (solPerCoin) => {
  const sol = solPerCoin * PUMP_SUPPLY;
  return SOL_USD ? '$' + compact(sol * SOL_USD) : compact(sol) + ' SOL';
};

const api = (p) => fetch(p).then((r) => (r.ok ? r.json() : Promise.reject(r)));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const short = (a) => (a ? a.slice(0, 4) + '…' + a.slice(-4) : '');
const lam = (l) => Number(l || 0) / 1e9;
const pairName = (c) => KNOWN[c.pair_mint] || c.pair_symbol || short(c.pair_mint);

// "1043.51271" -> bright integer + first decimals, dim tail (the Heartbeat look)
function bigNum(v, dp = 5, bright = 2) {
  const [i, d = ''] = Number(v).toFixed(dp).split('.');
  const int = Number(i).toLocaleString('en-US');
  return dp ? `${int}<i>.</i>${d.slice(0, bright)}<i>${d.slice(bright)}</i>` : int;
}
const fmt = (v, dp = 3) => Number(v).toLocaleString('en-US', { maximumFractionDigits: dp, minimumFractionDigits: dp });
const compact = (v) => (v >= 1e6 ? fmt(v / 1e6, 2) + 'M' : v >= 1e3 ? fmt(v / 1e3, 1) + 'K' : fmt(v, v < 10 ? 2 : 1));
const clock = (t) => {
  const d = new Date(t);
  const p = (n, w = 2) => String(n).padStart(w, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}<i>.${p(d.getMilliseconds(), 3)}</i>`;
};

const LOGO = `<svg class="tidelogo" width="30" height="26" viewBox="0 0 685 600" aria-hidden="true"><path d="M0.0 170.7 L14.6 176.3 L29.2 181.2 L43.9 185.4 L58.5 188.9 L73.1 191.6 L87.8 193.6 L102.4 194.7 L117.0 195.0 L117.0 570.0 L102.4 569.7 L87.8 568.6 L73.1 566.6 L58.5 563.9 L43.9 560.4 L29.2 556.2 L14.6 551.3 L0.0 545.7Z" fill="var(--pair)"><animate attributeName="d" dur="2.6s" repeatCount="indefinite" values="M0.0 170.7 L14.6 176.3 L29.2 181.2 L43.9 185.4 L58.5 188.9 L73.1 191.6 L87.8 193.6 L102.4 194.7 L117.0 195.0 L117.0 570.0 L102.4 569.7 L87.8 568.6 L73.1 566.6 L58.5 563.9 L43.9 560.4 L29.2 556.2 L14.6 551.3 L0.0 545.7Z;M0.0 156.4 L14.6 163.2 L29.2 169.5 L43.9 175.2 L58.5 180.3 L73.1 184.7 L87.8 188.3 L102.4 191.2 L117.0 193.3 L117.0 568.3 L102.4 566.2 L87.8 563.3 L73.1 559.7 L58.5 555.3 L43.9 550.2 L29.2 544.5 L14.6 538.2 L0.0 531.4Z;M0.0 144.5 L14.6 152.1 L29.2 159.2 L43.9 165.8 L58.5 171.9 L73.1 177.3 L87.8 182.1 L102.4 186.2 L117.0 189.5 L117.0 564.5 L102.4 561.2 L87.8 557.1 L73.1 552.3 L58.5 546.9 L43.9 540.8 L29.2 534.2 L14.6 527.1 L0.0 519.5Z;M0.0 139.9 L14.6 147.7 L29.2 155.0 L43.9 162.0 L58.5 168.4 L73.1 174.2 L87.8 179.4 L102.4 183.9 L117.0 187.7 L117.0 562.7 L102.4 558.9 L87.8 554.4 L73.1 549.2 L58.5 543.4 L43.9 537.0 L29.2 530.0 L14.6 522.7 L0.0 514.9Z;M0.0 144.5 L14.6 152.1 L29.2 159.2 L43.9 165.8 L58.5 171.9 L73.1 177.3 L87.8 182.1 L102.4 186.2 L117.0 189.5 L117.0 564.5 L102.4 561.2 L87.8 557.1 L73.1 552.3 L58.5 546.9 L43.9 540.8 L29.2 534.2 L14.6 527.1 L0.0 519.5Z;M0.0 156.4 L14.6 163.2 L29.2 169.5 L43.9 175.2 L58.5 180.3 L73.1 184.7 L87.8 188.3 L102.4 191.2 L117.0 193.3 L117.0 568.3 L102.4 566.2 L87.8 563.3 L73.1 559.7 L58.5 555.3 L43.9 550.2 L29.2 544.5 L14.6 538.2 L0.0 531.4Z;M0.0 170.7 L14.6 176.3 L29.2 181.2 L43.9 185.4 L58.5 188.9 L73.1 191.6 L87.8 193.6 L102.4 194.7 L117.0 195.0 L117.0 570.0 L102.4 569.7 L87.8 568.6 L73.1 566.6 L58.5 563.9 L43.9 560.4 L29.2 556.2 L14.6 551.3 L0.0 545.7Z;M0.0 182.1 L14.6 186.2 L29.2 189.5 L43.9 192.1 L58.5 193.9 L73.1 194.8 L87.8 195.0 L102.4 194.3 L117.0 192.8 L117.0 567.8 L102.4 569.3 L87.8 570.0 L73.1 569.8 L58.5 568.9 L43.9 567.1 L29.2 564.5 L14.6 561.2 L0.0 557.1Z;M0.0 188.3 L14.6 191.2 L29.2 193.3 L43.9 194.5 L58.5 195.0 L73.1 194.6 L87.8 193.5 L102.4 191.5 L117.0 188.7 L117.0 563.7 L102.4 566.5 L87.8 568.5 L73.1 569.6 L58.5 570.0 L43.9 569.5 L29.2 568.3 L14.6 566.2 L0.0 563.3Z;M0.0 190.1 L14.6 192.5 L29.2 194.1 L43.9 194.9 L58.5 194.9 L73.1 194.0 L87.8 192.4 L102.4 189.9 L117.0 186.7 L117.0 561.7 L102.4 564.9 L87.8 567.4 L73.1 569.0 L58.5 569.9 L43.9 569.9 L29.2 569.1 L14.6 567.5 L0.0 565.1Z;M0.0 188.3 L14.6 191.2 L29.2 193.3 L43.9 194.5 L58.5 195.0 L73.1 194.6 L87.8 193.5 L102.4 191.5 L117.0 188.7 L117.0 563.7 L102.4 566.5 L87.8 568.5 L73.1 569.6 L58.5 570.0 L43.9 569.5 L29.2 568.3 L14.6 566.2 L0.0 563.3Z;M0.0 182.1 L14.6 186.2 L29.2 189.5 L43.9 192.1 L58.5 193.9 L73.1 194.8 L87.8 195.0 L102.4 194.3 L117.0 192.8 L117.0 567.8 L102.4 569.3 L87.8 570.0 L73.1 569.8 L58.5 568.9 L43.9 567.1 L29.2 564.5 L14.6 561.2 L0.0 557.1Z;M0.0 170.7 L14.6 176.3 L29.2 181.2 L43.9 185.4 L58.5 188.9 L73.1 191.6 L87.8 193.6 L102.4 194.7 L117.0 195.0 L117.0 570.0 L102.4 569.7 L87.8 568.6 L73.1 566.6 L58.5 563.9 L43.9 560.4 L29.2 556.2 L14.6 551.3 L0.0 545.7Z"/></path><path d="M144.0 193.4 L158.4 191.4 L172.8 188.6 L187.1 185.2 L201.5 181.0 L215.9 176.1 L230.2 170.6 L244.6 164.5 L259.0 157.9 L259.0 532.9 L244.6 539.5 L230.2 545.6 L215.9 551.1 L201.5 556.0 L187.1 560.2 L172.8 563.6 L158.4 566.4 L144.0 568.4Z" fill="var(--pair)"><animate attributeName="d" dur="2.6s" repeatCount="indefinite" values="M144.0 193.4 L158.4 191.4 L172.8 188.6 L187.1 185.2 L201.5 181.0 L215.9 176.1 L230.2 170.6 L244.6 164.5 L259.0 157.9 L259.0 532.9 L244.6 539.5 L230.2 545.6 L215.9 551.1 L201.5 556.0 L187.1 560.2 L172.8 563.6 L158.4 566.4 L144.0 568.4Z;M144.0 195.0 L158.4 194.8 L172.8 193.7 L187.1 191.9 L201.5 189.4 L215.9 186.0 L230.2 182.0 L244.6 177.3 L259.0 171.9 L259.0 546.9 L244.6 552.3 L230.2 557.0 L215.9 561.0 L201.5 564.4 L187.1 566.9 L172.8 568.7 L158.4 569.8 L144.0 570.0Z;M144.0 193.6 L158.4 194.7 L172.8 195.0 L187.1 194.5 L201.5 193.2 L215.9 191.1 L230.2 188.2 L244.6 184.6 L259.0 180.3 L259.0 555.3 L244.6 559.6 L230.2 563.2 L215.9 566.1 L201.5 568.2 L187.1 569.5 L172.8 570.0 L158.4 569.7 L144.0 568.6Z;M144.0 192.6 L158.4 194.2 L172.8 194.9 L187.1 194.9 L201.5 194.0 L215.9 192.4 L230.2 190.0 L244.6 186.9 L259.0 183.0 L259.0 558.0 L244.6 561.9 L230.2 565.0 L215.9 567.4 L201.5 569.0 L187.1 569.9 L172.8 569.9 L158.4 569.2 L144.0 567.6Z;M144.0 193.6 L158.4 194.7 L172.8 195.0 L187.1 194.5 L201.5 193.2 L215.9 191.1 L230.2 188.2 L244.6 184.6 L259.0 180.3 L259.0 555.3 L244.6 559.6 L230.2 563.2 L215.9 566.1 L201.5 568.2 L187.1 569.5 L172.8 570.0 L158.4 569.7 L144.0 568.6Z;M144.0 195.0 L158.4 194.8 L172.8 193.7 L187.1 191.9 L201.5 189.4 L215.9 186.0 L230.2 182.0 L244.6 177.3 L259.0 171.9 L259.0 546.9 L244.6 552.3 L230.2 557.0 L215.9 561.0 L201.5 564.4 L187.1 566.9 L172.8 568.7 L158.4 569.8 L144.0 570.0Z;M144.0 193.4 L158.4 191.4 L172.8 188.6 L187.1 185.2 L201.5 181.0 L215.9 176.1 L230.2 170.6 L244.6 164.5 L259.0 157.9 L259.0 532.9 L244.6 539.5 L230.2 545.6 L215.9 551.1 L201.5 556.0 L187.1 560.2 L172.8 563.6 L158.4 566.4 L144.0 568.4Z;M144.0 187.9 L158.4 184.2 L172.8 179.9 L187.1 174.9 L201.5 169.2 L215.9 163.0 L230.2 156.3 L244.6 149.1 L259.0 141.6 L259.0 516.6 L244.6 524.1 L230.2 531.3 L215.9 538.0 L201.5 544.2 L187.1 549.9 L172.8 554.9 L158.4 559.2 L144.0 562.9Z;M144.0 181.6 L158.4 176.8 L172.8 171.4 L187.1 165.4 L201.5 158.8 L215.9 151.8 L230.2 144.4 L244.6 136.6 L259.0 128.5 L259.0 503.5 L244.6 511.6 L230.2 519.4 L215.9 526.8 L201.5 533.8 L187.1 540.4 L172.8 546.4 L158.4 551.8 L144.0 556.6Z;M144.0 178.8 L158.4 173.6 L172.8 167.8 L187.1 161.5 L201.5 154.7 L215.9 147.4 L230.2 139.8 L244.6 131.8 L259.0 123.6 L259.0 498.6 L244.6 506.8 L230.2 514.8 L215.9 522.4 L201.5 529.7 L187.1 536.5 L172.8 542.8 L158.4 548.6 L144.0 553.8Z;M144.0 181.6 L158.4 176.8 L172.8 171.4 L187.1 165.4 L201.5 158.8 L215.9 151.8 L230.2 144.4 L244.6 136.6 L259.0 128.5 L259.0 503.5 L244.6 511.6 L230.2 519.4 L215.9 526.8 L201.5 533.8 L187.1 540.4 L172.8 546.4 L158.4 551.8 L144.0 556.6Z;M144.0 187.9 L158.4 184.2 L172.8 179.9 L187.1 174.9 L201.5 169.2 L215.9 163.0 L230.2 156.3 L244.6 149.1 L259.0 141.6 L259.0 516.6 L244.6 524.1 L230.2 531.3 L215.9 538.0 L201.5 544.2 L187.1 549.9 L172.8 554.9 L158.4 559.2 L144.0 562.9Z;M144.0 193.4 L158.4 191.4 L172.8 188.6 L187.1 185.2 L201.5 181.0 L215.9 176.1 L230.2 170.6 L244.6 164.5 L259.0 157.9 L259.0 532.9 L244.6 539.5 L230.2 545.6 L215.9 551.1 L201.5 556.0 L187.1 560.2 L172.8 563.6 L158.4 566.4 L144.0 568.4Z"/></path><path d="M285.0 144.8 L299.5 137.0 L314.0 128.9 L328.5 120.5 L343.0 112.1 L357.5 103.5 L372.0 95.0 L386.5 86.6 L401.0 78.3 L401.0 453.3 L386.5 461.6 L372.0 470.0 L357.5 478.5 L343.0 487.1 L328.5 495.5 L314.0 503.9 L299.5 512.0 L285.0 519.8Z" fill="var(--pair)"><animate attributeName="d" dur="2.6s" repeatCount="indefinite" values="M285.0 144.8 L299.5 137.0 L314.0 128.9 L328.5 120.5 L343.0 112.1 L357.5 103.5 L372.0 95.0 L386.5 86.6 L401.0 78.3 L401.0 453.3 L386.5 461.6 L372.0 470.0 L357.5 478.5 L343.0 487.1 L328.5 495.5 L314.0 503.9 L299.5 512.0 L285.0 519.8Z;M285.0 160.8 L299.5 153.8 L314.0 146.4 L328.5 138.7 L343.0 130.6 L357.5 122.3 L372.0 113.9 L386.5 105.3 L401.0 96.8 L401.0 471.8 L386.5 480.3 L372.0 488.9 L357.5 497.3 L343.0 505.6 L328.5 513.7 L314.0 521.4 L299.5 528.8 L285.0 535.8Z;M285.0 170.9 L299.5 164.8 L314.0 158.2 L328.5 151.1 L343.0 143.5 L357.5 135.6 L372.0 127.5 L386.5 119.1 L401.0 110.6 L401.0 485.6 L386.5 494.1 L372.0 502.5 L357.5 510.6 L343.0 518.5 L328.5 526.1 L314.0 533.2 L299.5 539.8 L285.0 545.9Z;M285.0 174.3 L299.5 168.5 L314.0 162.2 L328.5 155.3 L343.0 148.0 L357.5 140.3 L372.0 132.3 L386.5 124.1 L401.0 115.7 L401.0 490.7 L386.5 499.1 L372.0 507.3 L357.5 515.3 L343.0 523.0 L328.5 530.3 L314.0 537.2 L299.5 543.5 L285.0 549.3Z;M285.0 170.9 L299.5 164.8 L314.0 158.2 L328.5 151.1 L343.0 143.5 L357.5 135.6 L372.0 127.5 L386.5 119.1 L401.0 110.6 L401.0 485.6 L386.5 494.1 L372.0 502.5 L357.5 510.6 L343.0 518.5 L328.5 526.1 L314.0 533.2 L299.5 539.8 L285.0 545.9Z;M285.0 160.8 L299.5 153.8 L314.0 146.4 L328.5 138.7 L343.0 130.6 L357.5 122.3 L372.0 113.9 L386.5 105.3 L401.0 96.8 L401.0 471.8 L386.5 480.3 L372.0 488.9 L357.5 497.3 L343.0 505.6 L328.5 513.7 L314.0 521.4 L299.5 528.8 L285.0 535.8Z;M285.0 144.8 L299.5 137.0 L314.0 128.9 L328.5 120.5 L343.0 112.1 L357.5 103.5 L372.0 95.0 L386.5 86.6 L401.0 78.3 L401.0 453.3 L386.5 461.6 L372.0 470.0 L357.5 478.5 L343.0 487.1 L328.5 495.5 L314.0 503.9 L299.5 512.0 L285.0 519.8Z;M285.0 127.1 L299.5 118.7 L314.0 110.2 L328.5 101.7 L343.0 93.2 L357.5 84.8 L372.0 76.6 L386.5 68.6 L401.0 61.0 L401.0 436.0 L386.5 443.6 L372.0 451.6 L357.5 459.8 L343.0 468.2 L328.5 476.7 L314.0 485.2 L299.5 493.7 L285.0 502.1Z;M285.0 113.5 L299.5 105.0 L314.0 96.4 L328.5 88.0 L343.0 79.7 L357.5 71.6 L372.0 63.8 L386.5 56.4 L401.0 49.5 L401.0 424.5 L386.5 431.4 L372.0 438.8 L357.5 446.6 L343.0 454.7 L328.5 463.0 L314.0 471.4 L299.5 480.0 L285.0 488.5Z;M285.0 108.4 L299.5 99.9 L314.0 91.4 L328.5 83.0 L343.0 74.9 L357.5 67.0 L372.0 59.4 L386.5 52.3 L401.0 45.6 L401.0 420.6 L386.5 427.3 L372.0 434.4 L357.5 442.0 L343.0 449.9 L328.5 458.0 L314.0 466.4 L299.5 474.9 L285.0 483.4Z;M285.0 113.5 L299.5 105.0 L314.0 96.4 L328.5 88.0 L343.0 79.7 L357.5 71.6 L372.0 63.8 L386.5 56.4 L401.0 49.5 L401.0 424.5 L386.5 431.4 L372.0 438.8 L357.5 446.6 L343.0 454.7 L328.5 463.0 L314.0 471.4 L299.5 480.0 L285.0 488.5Z;M285.0 127.1 L299.5 118.7 L314.0 110.2 L328.5 101.7 L343.0 93.2 L357.5 84.8 L372.0 76.6 L386.5 68.6 L401.0 61.0 L401.0 436.0 L386.5 443.6 L372.0 451.6 L357.5 459.8 L343.0 468.2 L328.5 476.7 L314.0 485.2 L299.5 493.7 L285.0 502.1Z;M285.0 144.8 L299.5 137.0 L314.0 128.9 L328.5 120.5 L343.0 112.1 L357.5 103.5 L372.0 95.0 L386.5 86.6 L401.0 78.3 L401.0 453.3 L386.5 461.6 L372.0 470.0 L357.5 478.5 L343.0 487.1 L328.5 495.5 L314.0 503.9 L299.5 512.0 L285.0 519.8Z"/></path><path d="M427.0 64.1 L441.4 56.8 L455.8 49.9 L470.1 43.4 L484.5 37.5 L498.9 32.2 L513.2 27.6 L527.6 23.6 L542.0 20.4 L542.0 395.4 L527.6 398.6 L513.2 402.6 L498.9 407.2 L484.5 412.5 L470.1 418.4 L455.8 424.9 L441.4 431.8 L427.0 439.1Z" fill="var(--pair)"><animate attributeName="d" dur="2.6s" repeatCount="indefinite" values="M427.0 64.1 L441.4 56.8 L455.8 49.9 L470.1 43.4 L484.5 37.5 L498.9 32.2 L513.2 27.6 L527.6 23.6 L542.0 20.4 L542.0 395.4 L527.6 398.6 L513.2 402.6 L498.9 407.2 L484.5 412.5 L470.1 418.4 L455.8 424.9 L441.4 431.8 L427.0 439.1Z;M427.0 81.8 L441.4 73.7 L455.8 65.9 L470.1 58.5 L484.5 51.4 L498.9 44.9 L513.2 38.8 L527.6 33.4 L542.0 28.6 L542.0 403.6 L527.6 408.4 L513.2 413.8 L498.9 419.9 L484.5 426.4 L470.1 433.5 L455.8 440.9 L441.4 448.7 L427.0 456.8Z;M427.0 95.3 L441.4 87.0 L455.8 78.8 L470.1 70.8 L484.5 63.1 L498.9 55.8 L513.2 49.0 L527.6 42.6 L542.0 36.8 L542.0 411.8 L527.6 417.6 L513.2 424.0 L498.9 430.8 L484.5 438.1 L470.1 445.8 L455.8 453.8 L441.4 462.0 L427.0 470.3Z;M427.0 100.4 L441.4 92.0 L455.8 83.7 L470.1 75.5 L484.5 67.7 L498.9 60.2 L513.2 53.0 L527.6 46.3 L542.0 40.2 L542.0 415.2 L527.6 421.3 L513.2 428.0 L498.9 435.2 L484.5 442.7 L470.1 450.5 L455.8 458.7 L441.4 467.0 L427.0 475.4Z;M427.0 95.3 L441.4 87.0 L455.8 78.8 L470.1 70.8 L484.5 63.1 L498.9 55.8 L513.2 49.0 L527.6 42.6 L542.0 36.8 L542.0 411.8 L527.6 417.6 L513.2 424.0 L498.9 430.8 L484.5 438.1 L470.1 445.8 L455.8 453.8 L441.4 462.0 L427.0 470.3Z;M427.0 81.8 L441.4 73.7 L455.8 65.9 L470.1 58.5 L484.5 51.4 L498.9 44.9 L513.2 38.8 L527.6 33.4 L542.0 28.6 L542.0 403.6 L527.6 408.4 L513.2 413.8 L498.9 419.9 L484.5 426.4 L470.1 433.5 L455.8 440.9 L441.4 448.7 L427.0 456.8Z;M427.0 64.1 L441.4 56.8 L455.8 49.9 L470.1 43.4 L484.5 37.5 L498.9 32.2 L513.2 27.6 L527.6 23.6 L542.0 20.4 L542.0 395.4 L527.6 398.6 L513.2 402.6 L498.9 407.2 L484.5 412.5 L470.1 418.4 L455.8 424.9 L441.4 431.8 L427.0 439.1Z;M427.0 48.3 L441.4 42.0 L455.8 36.2 L470.1 31.1 L484.5 26.6 L498.9 22.8 L513.2 19.7 L527.6 17.4 L542.0 15.8 L542.0 390.8 L527.6 392.4 L513.2 394.7 L498.9 397.8 L484.5 401.6 L470.1 406.1 L455.8 411.2 L441.4 417.0 L427.0 423.3Z;M427.0 38.3 L441.4 32.9 L455.8 28.2 L470.1 24.1 L484.5 20.8 L498.9 18.2 L513.2 16.3 L527.6 15.3 L542.0 15.0 L542.0 390.0 L527.6 390.3 L513.2 391.3 L498.9 393.2 L484.5 395.8 L470.1 399.1 L455.8 403.2 L441.4 407.9 L427.0 413.3Z;M427.0 35.0 L441.4 30.0 L455.8 25.6 L470.1 22.0 L484.5 19.1 L498.9 17.0 L513.2 15.6 L527.6 15.0 L542.0 15.2 L542.0 390.2 L527.6 390.0 L513.2 390.6 L498.9 392.0 L484.5 394.1 L470.1 397.0 L455.8 400.6 L441.4 405.0 L427.0 410.0Z;M427.0 38.3 L441.4 32.9 L455.8 28.2 L470.1 24.1 L484.5 20.8 L498.9 18.2 L513.2 16.3 L527.6 15.3 L542.0 15.0 L542.0 390.0 L527.6 390.3 L513.2 391.3 L498.9 393.2 L484.5 395.8 L470.1 399.1 L455.8 403.2 L441.4 407.9 L427.0 413.3Z;M427.0 48.3 L441.4 42.0 L455.8 36.2 L470.1 31.1 L484.5 26.6 L498.9 22.8 L513.2 19.7 L527.6 17.4 L542.0 15.8 L542.0 390.8 L527.6 392.4 L513.2 394.7 L498.9 397.8 L484.5 401.6 L470.1 406.1 L455.8 411.2 L441.4 417.0 L427.0 423.3Z;M427.0 64.1 L441.4 56.8 L455.8 49.9 L470.1 43.4 L484.5 37.5 L498.9 32.2 L513.2 27.6 L527.6 23.6 L542.0 20.4 L542.0 395.4 L527.6 398.6 L513.2 402.6 L498.9 407.2 L484.5 412.5 L470.1 418.4 L455.8 424.9 L441.4 431.8 L427.0 439.1Z"/></path><path d="M568.0 16.4 L582.6 15.3 L597.2 15.0 L611.9 15.5 L626.5 16.9 L641.1 19.1 L655.8 22.0 L670.4 25.7 L685.0 30.2 L685.0 405.2 L670.4 400.7 L655.8 397.0 L641.1 394.1 L626.5 391.9 L611.9 390.5 L597.2 390.0 L582.6 390.3 L568.0 391.4Z" fill="var(--pair)"><animate attributeName="d" dur="2.6s" repeatCount="indefinite" values="M568.0 16.4 L582.6 15.3 L597.2 15.0 L611.9 15.5 L626.5 16.9 L641.1 19.1 L655.8 22.0 L670.4 25.7 L685.0 30.2 L685.0 405.2 L670.4 400.7 L655.8 397.0 L641.1 394.1 L626.5 391.9 L611.9 390.5 L597.2 390.0 L582.6 390.3 L568.0 391.4Z;M568.0 21.6 L582.6 18.8 L597.2 16.7 L611.9 15.4 L626.5 15.0 L641.1 15.4 L655.8 16.6 L670.4 18.6 L685.0 21.4 L685.0 396.4 L670.4 393.6 L655.8 391.6 L641.1 390.4 L626.5 390.0 L611.9 390.4 L597.2 391.7 L582.6 393.8 L568.0 396.6Z;M568.0 27.8 L582.6 23.8 L597.2 20.4 L611.9 17.9 L626.5 16.1 L641.1 15.2 L655.8 15.1 L670.4 15.8 L685.0 17.3 L685.0 392.3 L670.4 390.8 L655.8 390.1 L641.1 390.2 L626.5 391.1 L611.9 392.9 L597.2 395.4 L582.6 398.8 L568.0 402.8Z;M568.0 30.6 L582.6 26.1 L597.2 22.3 L611.9 19.3 L626.5 17.0 L641.1 15.6 L655.8 15.0 L670.4 15.2 L685.0 16.3 L685.0 391.3 L670.4 390.2 L655.8 390.0 L641.1 390.6 L626.5 392.0 L611.9 394.3 L597.2 397.3 L582.6 401.1 L568.0 405.6Z;M568.0 27.8 L582.6 23.8 L597.2 20.4 L611.9 17.9 L626.5 16.1 L641.1 15.2 L655.8 15.1 L670.4 15.8 L685.0 17.3 L685.0 392.3 L670.4 390.8 L655.8 390.1 L641.1 390.2 L626.5 391.1 L611.9 392.9 L597.2 395.4 L582.6 398.8 L568.0 402.8Z;M568.0 21.6 L582.6 18.8 L597.2 16.7 L611.9 15.4 L626.5 15.0 L641.1 15.4 L655.8 16.6 L670.4 18.6 L685.0 21.4 L685.0 396.4 L670.4 393.6 L655.8 391.6 L641.1 390.4 L626.5 390.0 L611.9 390.4 L597.2 391.7 L582.6 393.8 L568.0 396.6Z;M568.0 16.4 L582.6 15.3 L597.2 15.0 L611.9 15.5 L626.5 16.9 L641.1 19.1 L655.8 22.0 L670.4 25.7 L685.0 30.2 L685.0 405.2 L670.4 400.7 L655.8 397.0 L641.1 394.1 L626.5 391.9 L611.9 390.5 L597.2 390.0 L582.6 390.3 L568.0 391.4Z;M568.0 15.0 L582.6 15.7 L597.2 17.3 L611.9 19.6 L626.5 22.7 L641.1 26.5 L655.8 31.1 L670.4 36.4 L685.0 42.2 L685.0 417.2 L670.4 411.4 L655.8 406.1 L641.1 401.5 L626.5 397.7 L611.9 394.6 L597.2 392.3 L582.6 390.7 L568.0 390.0Z;M568.0 16.6 L582.6 18.6 L597.2 21.4 L611.9 24.9 L626.5 29.2 L641.1 34.2 L655.8 39.8 L670.4 46.1 L685.0 52.9 L685.0 427.9 L670.4 421.1 L655.8 414.8 L641.1 409.2 L626.5 404.2 L611.9 399.9 L597.2 396.4 L582.6 393.6 L568.0 391.6Z;M568.0 17.7 L582.6 20.1 L597.2 23.4 L611.9 27.4 L626.5 32.1 L641.1 37.4 L655.8 43.4 L670.4 50.0 L685.0 57.1 L685.0 432.1 L670.4 425.0 L655.8 418.4 L641.1 412.4 L626.5 407.1 L611.9 402.4 L597.2 398.4 L582.6 395.1 L568.0 392.7Z;M568.0 16.6 L582.6 18.6 L597.2 21.4 L611.9 24.9 L626.5 29.2 L641.1 34.2 L655.8 39.8 L670.4 46.1 L685.0 52.9 L685.0 427.9 L670.4 421.1 L655.8 414.8 L641.1 409.2 L626.5 404.2 L611.9 399.9 L597.2 396.4 L582.6 393.6 L568.0 391.6Z;M568.0 15.0 L582.6 15.7 L597.2 17.3 L611.9 19.6 L626.5 22.7 L641.1 26.5 L655.8 31.1 L670.4 36.4 L685.0 42.2 L685.0 417.2 L670.4 411.4 L655.8 406.1 L641.1 401.5 L626.5 397.7 L611.9 394.6 L597.2 392.3 L582.6 390.7 L568.0 390.0Z;M568.0 16.4 L582.6 15.3 L597.2 15.0 L611.9 15.5 L626.5 16.9 L641.1 19.1 L655.8 22.0 L670.4 25.7 L685.0 30.2 L685.0 405.2 L670.4 400.7 L655.8 397.0 L641.1 394.1 L626.5 391.9 L611.9 390.5 L597.2 390.0 L582.6 390.3 L568.0 391.4Z"/></path></svg>`;

function chrome(active, { legend = false } = {}) {
  const top = document.createElement('div');
  top.innerHTML = `
    <div class="banner" id="dry" hidden>DEMO · simulated chain · not real money</div>
    <header class="top">
      <a class="logo" href="/">${LOGO}<span id="sitename">Tide</span></a>
      <nav>
        <a href="/launch" class="${active === 'launch' ? 'on' : ''}">Launch</a>
        <a href="/coins" class="${active === 'coins' ? 'on' : ''}">Coins</a>
        <a href="/how" class="${active === 'how' ? 'on' : ''}">How it works</a>
      </nav>
      <span id="pillslot" style="margin-left:auto"><span class="pill soon" id="mainpill"><img src="/tide-token.png" alt="" width="16" height="16" style="border-radius:4px"><b>$TIDE</b><span class="dim full">launching soon</span><span id="mainpillc"></span></span></span>
      <a class="xlink" href="https://x.com/LaunchOnTide" target="_blank" rel="noopener" aria-label="Tide on X">
        <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path fill="currentColor" d="M17.75 3h3.07l-6.7 7.66L22 21h-6.17l-4.83-6.32L5.47 21H2.4l7.17-8.2L2 3h6.33l4.37 5.77L17.75 3zm-1.08 16.2h1.7L7.4 4.73H5.58l11.09 14.47z"/></svg>
        <span>@LaunchOnTide</span></a>
      <span id="walletslot"></span>
    </header>`;
  document.body.prepend(top);
  const mp = document.getElementById('mainpill');
  let MAIN = null;
  mp.onclick = () => { if (!MAIN) return; navigator.clipboard.writeText(MAIN); document.getElementById('mainpillc').textContent = '✓'; setTimeout(() => { document.getElementById('mainpillc').textContent = '⧉'; }, 1400); };
  if (!window.TideWallet) { const s = document.createElement('script'); s.src = '/wallet.js'; document.head.append(s); }
  if (legend) {
    const f = document.createElement('footer');
    f.className = 'legend';
    f.innerHTML = (active === 'home' ? `
      <span><span class="sw" style="background:var(--fg);height:2px;vertical-align:3px"></span>Creator fees in</span>
      <span><span class="sw" style="background:var(--fg)"></span>Volume by Tide</span>
      <span class="pair"><span class="sw" style="background:var(--pair)"></span>Airdropped</span>
      <span class="pair">◆ Airdrop</span>` : `
      <span><span class="sw" style="background:var(--fg)"></span>Beat volume</span>
      <span>▲ Support</span><span>• Pulse</span><span>▼ Trim</span>
      <span class="pair">◆ Airdrop</span>`) + `
      <span class="r"><span id="mmwallet"></span><span class="dim">50% beat · 50% airdrop · every 15 min</span></span>`;
    document.body.append(f);
  }
  api('/api/stats').then((s) => {
    document.getElementById('dry').hidden = !s.dryRun;
    if (s.main) { MAIN = s.main; mp.classList.remove('soon'); mp.title = 'Copy the $TIDE contract address'; mp.querySelector('.full').textContent = short(s.main); document.getElementById('mainpillc').textContent = '⧉'; }
    document.getElementById('sitename').textContent = s.site;
    document.title = document.title.replace('Tide', s.site);
  }).catch(() => {});
}

function hidpi(canvas) {
  const r = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  if (canvas.width !== Math.round(r.width * dpr) || canvas.height !== Math.round(r.height * dpr)) {
    canvas.width = Math.round(r.width * dpr);
    canvas.height = Math.round(r.height * dpr);
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w: r.width, h: r.height };
}

// Bucket [t, price] samples into OHLC candles. Empty buckets carry the last close.
function toCandles(ticks, ms) {
  if (!ticks.length) return [];
  const start = Math.floor(ticks[0][0] / ms) * ms;
  const end = Math.floor(ticks[ticks.length - 1][0] / ms) * ms;
  const out = [];
  let i = 0, last = ticks[0][1];
  for (let t = start; t <= end; t += ms) {
    let o = null, h = -Infinity, l = Infinity, c = null;
    while (i < ticks.length && ticks[i][0] < t + ms) {
      const p = ticks[i][1];
      if (o === null) o = last; // open at the previous close so candles join up
      h = Math.max(h, p, o); l = Math.min(l, p, o); c = p; i++;
    }
    if (c === null) out.push({ t, o: last, h: last, l: last, c: last, flat: true });
    else { out.push({ t, o, h, l, c }); last = c; }
  }
  return out;
}

const COL = { up: '#26a57d', down: '#e5484d', flat: '#5b5e65', fg: '#f2f3f4', dim: '#7c7f86', grid: '#1a1b1e', pair: '#dcf83c', beat: '#ff7a3d' };

// The big chart: candles, beat/drip markers, beat volume bars, time axis, last price tag.
function drawChart(canvas, ticks, events, ms) {
  const { ctx, w, h } = hidpi(canvas);
  ctx.clearRect(0, 0, w, h);
  const all = toCandles(ticks, ms);
  const rightPad = 72;
  // Short history: widen candles (up to 16px) so the chart still fills out.
  const slot = Math.min(16, Math.max(9, (w - rightPad) / Math.max(1, all.length)));
  const n = Math.max(10, Math.floor((w - rightPad) / slot));
  const cs = all.slice(-n);
  const bw = Math.max(5, Math.round(slot * 0.62));
  if (!cs.length) {
    ctx.fillStyle = COL.dim; ctx.font = '12px Geist Mono, monospace';
    ctx.fillText('Waiting for the first beat…', 16, h / 2);
    return;
  }
  const volH = h * 0.16, axisH = 18, topPad = 26;
  const priceH = h - volH - axisH - topPad - 30;
  let hi = Math.max(...cs.map((c) => c.h)), lo = Math.min(...cs.map((c) => c.l));
  if (hi === lo) { hi *= 1.01; lo *= 0.99; }
  const pad = (hi - lo) * 0.12; hi += pad; lo -= pad;
  const y = (p) => topPad + (1 - (p - lo) / (hi - lo)) * priceH;
  const x0 = 0;
  const xOf = (i) => x0 + i * slot + slot / 2;
  const first = cs[0].t, idx = (t) => Math.floor((t - first) / ms);

  // volume per bucket from our beat trades
  const vol = new Array(cs.length).fill(0);
  const marks = [];
  for (const e of events) {
    const t = new Date(e.at).getTime();
    const i = idx(t);
    if (i < 0 || i >= cs.length) continue;
    if (['support', 'trim', 'pulse'].includes(e.kind)) vol[i] += lam(e.lamports);
    if (['support', 'trim', 'pulse', 'drip'].includes(e.kind)) marks.push({ i, k: e.kind });
  }

  // candles
  cs.forEach((c, i) => {
    const x = xOf(i);
    if (c.flat || c.o === c.c && c.h === c.l) {
      ctx.fillStyle = COL.flat; ctx.fillRect(x - bw / 2, y(c.c), bw, 1.2); return;
    }
    const col = c.c >= c.o ? COL.up : COL.down;
    ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x + 0.5, y(c.h)); ctx.lineTo(x + 0.5, y(c.l)); ctx.stroke();
    const top = y(Math.max(c.o, c.c)), bot = y(Math.min(c.o, c.c));
    ctx.fillRect(x - bw / 2, top, bw, Math.max(1.2, bot - top));
  });

  // markers: stacked under/over the candle
  const stack = {};
  ctx.font = '9px Geist Mono, monospace'; ctx.textAlign = 'center';
  for (const m of marks) {
    const c = cs[m.i], x = xOf(m.i) + 0.5;
    const key = m.i + (m.k === 'trim' ? 'u' : 'd');
    const k = (stack[key] = (stack[key] || 0) + 1);
    if (k > 3) continue; // keep busy candles readable
    if (m.k === 'trim') {
      ctx.fillStyle = COL.fg; ctx.fillText('▼', x, y(c.h) - 5 - (k - 1) * 9);
    } else if (m.k === 'drip') {
      ctx.fillStyle = COL.pair; ctx.fillText('◆', x, y(c.l) + 12 + (k - 1) * 9);
    } else {
      ctx.fillStyle = COL.fg; ctx.fillText(m.k === 'pulse' ? '•' : '▲', x, y(c.l) + 12 + (k - 1) * 9);
    }
  }

  // volume bars
  const vMax = Math.max(...vol, 1e-9);
  const vBase = h - axisH;
  vol.forEach((v, i) => {
    if (!v) return;
    const bh = Math.max(2, (v / vMax) * (volH - 6));
    ctx.fillStyle = '#e6e7e9'; ctx.fillRect(xOf(i) - bw / 2, vBase - bh, bw, bh);
  });

  // time axis
  ctx.fillStyle = COL.dim; ctx.textAlign = 'center'; ctx.font = '10px Geist Mono, monospace';
  const every = Math.max(1, Math.round(110 / slot));
  cs.forEach((c, i) => {
    if (i % every || xOf(i) < 30) return;
    const d = new Date(c.t);
    const lbl = ms >= 3600_000 ? `${d.getDate()}/${d.getMonth() + 1} ${String(d.getHours()).padStart(2, '0')}:00`
      : `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}${ms < 60_000 ? ':' + String(d.getSeconds()).padStart(2, '0') : ''}`;
    ctx.fillText(lbl, xOf(i), h - 4);
  });

  // last price tag (market cap in SOL)
  const lastC = cs[cs.length - 1];
  const ly = y(lastC.c);
  ctx.textAlign = 'left'; ctx.fillStyle = COL.fg; ctx.font = '11px Geist Mono, monospace';
  ctx.fillText(mcap(lastC.c), xOf(cs.length - 1) + 10, ly + 4);
  ctx.fillStyle = COL.dim; ctx.font = '10px Geist Mono, monospace'; ctx.fillText('mcap', xOf(cs.length - 1) + 10, ly + 17);
}

// Mini chart for the coins grid.
function drawMini(canvas, ticks) {
  const { ctx, w, h } = hidpi(canvas);
  ctx.clearRect(0, 0, w, h);
  if (ticks.length < 2) { ctx.fillStyle = COL.flat; ctx.fillRect(0, h / 2, w, 1); return; }
  const span = ticks[ticks.length - 1][0] - ticks[0][0];
  const n = Math.floor(w / 4);
  const cs = toCandles(ticks, Math.max(1000, Math.ceil(span / n))).slice(-n);
  let hi = Math.max(...cs.map((c) => c.h)), lo = Math.min(...cs.map((c) => c.l));
  if (hi === lo) { hi *= 1.01; lo *= 0.99; }
  const y = (p) => 4 + (1 - (p - lo) / (hi - lo)) * (h - 8);
  const s = w / cs.length;
  cs.forEach((c, i) => {
    const x = i * s + s / 2;
    if (c.flat) { ctx.fillStyle = COL.flat; ctx.fillRect(x - 1, y(c.c), 2, 1); return; }
    const col = c.c >= c.o ? COL.up : COL.down;
    ctx.fillStyle = col;
    ctx.fillRect(x, y(c.h), 1, Math.max(1, y(c.l) - y(c.h)));
    const top = y(Math.max(c.o, c.c)), bot = y(Math.min(c.o, c.c));
    ctx.fillRect(x - 1, top, 2.2, Math.max(1, bot - top));
  });
}

// Home chart: all coins together. Line = creator fees collected (running total),
// white bars = volume traded by the beat, blue bars + ◆ = SOL airdropped to holders.
function drawActivity(canvas, events, ms, totalFees) {
  const { ctx, w, h } = hidpi(canvas);
  ctx.clearRect(0, 0, w, h);
  const ev = events.map((e) => ({ ...e, t: new Date(e.at).getTime() })).sort((a, b) => a.t - b.t);
  if (!ev.length) {
    ctx.fillStyle = COL.dim; ctx.font = '12px Geist Mono, monospace';
    ctx.fillText('Waiting for the first launch…', 16, h / 2);
    return;
  }
  const rightPad = 84, axisH = 18, topPad = 24;
  const end = Math.floor(Date.now() / ms) * ms;
  const startAll = Math.floor(ev[0].t / ms) * ms;
  const slotMin = 9, maxN = Math.floor((w - rightPad) / slotMin);
  const n = Math.max(12, Math.min(maxN, Math.floor((end - startAll) / ms) + 1));
  const slot = (w - rightPad) / n;
  const start = end - (n - 1) * ms;
  const vol = new Array(n).fill(0), drop = new Array(n).fill(0), fees = new Array(n).fill(0), marks = new Array(n).fill(0);
  let before = 0;
  for (const e of ev) {
    const i = Math.floor((e.t - start) / ms);
    const l = lam(e.lamports);
    if (i < 0) { if (e.kind === 'fees') before += l; continue; }
    if (i >= n) continue;
    if (['support', 'trim', 'pulse'].includes(e.kind)) vol[i] += l;
    if (e.kind === 'pair_buy' || (e.kind === 'drip' && e.pair_mint === SOL_MINT)) drop[i] += l;
    if (e.kind === 'drip') marks[i]++;
    if (e.kind === 'fees') fees[i] += l;
  }
  // Running total, anchored so the line ends at the true all-time total.
  const inWindow = fees.reduce((a, b) => a + b, 0);
  let run = Math.max(0, (totalFees ?? before + inWindow) - inWindow);
  const cum = fees.map((f) => (run += f));
  const lineH = (h - axisH - topPad) * 0.62, barTop = topPad + lineH + 28, barH = h - axisH - barTop - 4;
  let hi = Math.max(...cum), lo = Math.min(...cum);
  if (hi === lo) { hi = hi * 1.02 + 1e-6; lo = lo * 0.98; }
  const pad = (hi - lo) * 0.1; hi += pad; lo = Math.max(0, lo - pad);
  const y = (v) => topPad + (1 - (v - lo) / (hi - lo)) * lineH;
  const x = (i) => i * slot + slot / 2;

  // grid
  ctx.strokeStyle = COL.grid; ctx.lineWidth = 1;
  for (let k = 0; k <= 3; k++) { const gy = topPad + (lineH * k) / 3; ctx.beginPath(); ctx.moveTo(0, gy + 0.5); ctx.lineTo(w - rightPad, gy + 0.5); ctx.stroke(); }

  // fees line (stepped)
  ctx.strokeStyle = COL.fg; ctx.lineWidth = 1.6; ctx.beginPath();
  cum.forEach((v, i) => { const px = i * slot, py = y(v); if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py); ctx.lineTo(px + slot, py); });
  ctx.stroke();
  // up-ticks where fees landed
  ctx.fillStyle = COL.up;
  fees.forEach((f, i) => { if (f > 0) ctx.fillRect(x(i) - 1, y(cum[i]) - 5, 2, 4); });

  // bars
  const vMax = Math.max(...vol, ...drop, 1e-9);
  const bw = Math.max(2, Math.floor(slot * 0.36));
  vol.forEach((v, i) => { if (!v) return; const bh = Math.max(2, (v / vMax) * barH); ctx.fillStyle = '#e6e7e9'; ctx.fillRect(x(i) - bw - 0.5, barTop + barH - bh, bw, bh); });
  drop.forEach((v, i) => { if (!v) return; const bh = Math.max(2, (v / vMax) * barH); ctx.fillStyle = COL.pair; ctx.fillRect(x(i) + 0.5, barTop + barH - bh, bw, bh); });
  ctx.fillStyle = COL.pair; ctx.font = '10px Geist Mono, monospace'; ctx.textAlign = 'center';
  marks.forEach((m, i) => { if (m) ctx.fillText('◆', x(i), barTop - 6); });

  // axis
  ctx.fillStyle = COL.dim; ctx.font = '10px Geist Mono, monospace';
  const every = Math.max(1, Math.round(110 / slot));
  for (let i = 0; i < n; i++) {
    if (i % every || x(i) < 30) continue;
    const d = new Date(start + i * ms), p2 = (v) => String(v).padStart(2, '0');
    ctx.fillText(ms >= 3600_000 ? `${d.getDate()}/${d.getMonth() + 1} ${p2(d.getHours())}:00` : `${p2(d.getHours())}:${p2(d.getMinutes())}${ms < 60_000 ? ':' + p2(d.getSeconds()) : ''}`, x(i), h - 4);
  }
  // labels
  ctx.textAlign = 'left'; ctx.fillStyle = COL.fg; ctx.font = '11px Geist Mono, monospace';
  ctx.fillText(fmt(cum[n - 1], 3) + ' SOL', w - rightPad + 8, y(cum[n - 1]) + 4);
  ctx.fillStyle = COL.dim; ctx.fillText('fees in', w - rightPad + 8, y(cum[n - 1]) + 17);
}
