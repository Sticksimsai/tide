const SOL_MINT = 'So11111111111111111111111111111111111111112';
const KNOWN = { [SOL_MINT]: 'SOL', EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: 'USDC', Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: 'USDT' };
const PUMP_SUPPLY = 1e9; // pump.fun coins: market cap in SOL = price × 1B

const api = (p) => fetch(p).then((r) => (r.ok ? r.json() : Promise.reject(r)));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const short = (a) => (a ? a.slice(0, 4) + '…' + a.slice(-4) : '');
const lam = (l) => Number(l || 0) / 1e9;
const pairName = (c) => KNOWN[c.pair_mint] || short(c.pair_mint);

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

const LOGO = `<svg class="tidelogo" width="32" height="20" viewBox="0 0 32 20" aria-hidden="true"><rect x="0" y="16" width="2" height="4" fill="var(--fg)" style="animation-delay:-0.00s"/><rect x="3" y="14" width="2" height="6" fill="var(--fg)" style="animation-delay:-0.14s"/><rect x="6" y="11" width="2" height="9" fill="var(--fg)" style="animation-delay:-0.28s"/><rect x="9" y="7" width="2" height="13" fill="var(--fg)" style="animation-delay:-0.42s"/><rect x="12" y="3" width="2" height="17" fill="var(--fg)" style="animation-delay:-0.56s"/><rect x="15" y="1" width="2" height="19" fill="var(--fg)" style="animation-delay:-0.70s"/><rect x="18" y="3" width="2" height="17" fill="var(--pair)" style="animation-delay:-0.84s"/><rect x="21" y="7" width="2" height="13" fill="var(--pair)" style="animation-delay:-0.98s"/><rect x="24" y="11" width="2" height="9" fill="var(--pair)" style="animation-delay:-1.12s"/><rect x="27" y="14" width="2" height="6" fill="var(--pair)" style="animation-delay:-1.26s"/><rect x="30" y="16" width="2" height="4" fill="var(--pair)" style="animation-delay:-1.40s"/></svg>`;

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
      <span id="pillslot" style="margin-left:auto"></span>
    </header>`;
  document.body.prepend(top);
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

const COL = { up: '#26a57d', down: '#e5484d', flat: '#5b5e65', fg: '#f2f3f4', dim: '#7c7f86', grid: '#1a1b1e', pair: '#4c8dff', beat: '#ff7a3d' };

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
  ctx.fillText(compact(lastC.c * PUMP_SUPPLY) + ' SOL', xOf(cs.length - 1) + 10, ly + 4);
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
