// Animated "how it works" scenes, drawn on canvas. Each scene only runs while it is on screen.
// Usage: mountScene(canvasEl, 'launch' | 'flow' | 'beat' | 'drop')
(function () {
  const C = { bg: '#0a0a0b', line: '#1e1f22', line2: '#2a2b2f', fg: '#f2f3f4', dim: '#7c7f86', dimmer: '#4b4d53', up: '#26a57d', down: '#e5484d', pair: '#dcf83c', beat: '#ff7a3d' };
  const MONO = '"Geist Mono", ui-monospace, monospace';
  const SANS = 'Geist, system-ui, sans-serif';
  const rnd = (a, b) => a + Math.random() * (b - a);
  const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  function rrect(ctx, x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function text(ctx, s, x, y, { size = 11, color = C.dim, font = MONO, align = 'left', weight = 400 } = {}) {
    ctx.font = `${weight} ${size}px ${font}`; ctx.fillStyle = color; ctx.textAlign = align; ctx.fillText(s, x, y);
  }
  // The Tide bar-wave mark.
  // Tide mark: five bars bent into a rolling wave. ~32x26 at s=1.
  const COLS = [[0, 117], [144, 259], [285, 401], [427, 542], [568, 685]];
  function logo(ctx, x, y, s = 1, t = 0) {
    const k = (32 / 685) * s, ph = 0.42 * Math.sin(t * 2.4);
    const top = (u) => 105 + 90 * Math.cos(Math.PI * (u - 115) / 480 - ph);
    ctx.fillStyle = C.pair;
    for (const [a, b] of COLS) {
      ctx.beginPath();
      for (let i = 0; i <= 8; i++) { const u = a + ((b - a) * i) / 8; ctx[i ? 'lineTo' : 'moveTo'](x + u * k, y + (top(u) - 15) * k); }
      for (let i = 8; i >= 0; i--) { const u = a + ((b - a) * i) / 8; ctx.lineTo(x + u * k, y + (top(u) + 360) * k); }
      ctx.closePath(); ctx.fill();
    }
  }


  // ---------- 1. Launch: form fills, coin goes live on pump.fun, fees lock ----------
  function launch() {
    const T = 9; // seconds per loop
    return (ctx, w, h, t) => {
      const p = (t % T) / T;
      const cx = w / 2;
      // form card
      const fw = Math.min(250, w * 0.42), fx = w * 0.05, fy = h * 0.07, fh = h * 0.86;
      const rowGap = (fh - 92) / 4;
      ctx.strokeStyle = C.line2; ctx.lineWidth = 1; rrect(ctx, fx, fy, fw, fh, 10); ctx.stroke();
      text(ctx, 'Launch on Tide', fx + 16, fy + 26, { color: C.fg, font: SANS, size: 13, weight: 500 });
      const fields = [['Name', 'Tide'], ['Ticker', 'TIDE'], ['Pair for holders', 'USDC'], ['First buy', '0.5 SOL']];
      fields.forEach(([k, v], i) => {
        const yy = fy + 48 + i * rowGap, fh2 = Math.min(22, rowGap - 16);
        text(ctx, k, fx + 16, yy, { size: 10 });
        ctx.strokeStyle = C.line2; rrect(ctx, fx + 16, yy + 5, fw - 32, fh2, 5); ctx.stroke();
        const typed = clamp((p - 0.04 - i * 0.07) / 0.07, 0, 1);
        text(ctx, v.slice(0, Math.round(v.length * typed)), fx + 24, yy + 5 + fh2 / 2 + 4, { color: i === 2 ? C.pair : C.fg, size: 11 });
      });
      const press = p > 0.36 && p < 0.42;
      ctx.fillStyle = press ? C.dim : C.fg; rrect(ctx, fx + 16, fy + fh - 38, 76, 26, 6); ctx.fill();
      text(ctx, 'Launch', fx + 54, fy + fh - 21, { color: C.bg, font: SANS, size: 12, weight: 600, align: 'center' });

      // arrow
      const ax0 = fx + fw + 14, ax1 = w * 0.55;
      const ap = clamp((p - 0.4) / 0.08, 0, 1);
      ctx.strokeStyle = C.dimmer; ctx.setLineDash([3, 4]); ctx.beginPath(); ctx.moveTo(ax0, h / 2); ctx.lineTo(ax0 + (ax1 - ax0) * ap, h / 2); ctx.stroke(); ctx.setLineDash([]);

      // coin on pump.fun with a rising curve
      const gp = clamp((p - 0.48) / 0.1, 0, 1);
      if (gp > 0) {
        ctx.globalAlpha = gp;
        const kx = w * 0.6, kw = w * 0.34, ky = h * 0.18, kh = h * 0.64;
        ctx.strokeStyle = C.line2; rrect(ctx, kx, ky, kw, kh, 10); ctx.stroke();
        ctx.fillStyle = '#232a0c'; ctx.beginPath(); ctx.arc(kx + 26, ky + 26, 12, 0, 7); ctx.fill();
        ctx.fillStyle = C.pair; ctx.beginPath(); ctx.arc(kx + 26, ky + 26, 6, 0, 7); ctx.fill();
        text(ctx, '$TIDE', kx + 46, ky + 24, { color: C.fg, size: 12 });
        text(ctx, 'live on pump.fun', kx + 46, ky + 37, { size: 9.5 });
        // bonding curve
        const cp = clamp((p - 0.55) / 0.3, 0, 1);
        ctx.strokeStyle = C.up; ctx.lineWidth = 1.6; ctx.beginPath();
        const steps = 40;
        for (let i = 0; i <= steps * cp; i++) {
          const u = i / steps, xx = kx + 16 + u * (kw - 32), yy = ky + kh - 52 - Math.pow(u, 1.8) * (kh - 110) + Math.sin(u * 22 + t * 3) * 3;
          i ? ctx.lineTo(xx, yy) : ctx.moveTo(xx, yy);
        }
        ctx.stroke(); ctx.lineWidth = 1;
        ctx.globalAlpha = 1;
        // lock
        const lp = clamp((p - 0.68) / 0.08, 0, 1);
        if (lp > 0) {
          const lx = kx + 70, ly = ky + kh - 22;
          ctx.globalAlpha = lp;
          ctx.strokeStyle = C.fg; ctx.lineWidth = 1.6;
          ctx.beginPath(); ctx.arc(lx - 64, ly - 8 + (1 - lp) * -5, 4.5, Math.PI, 0); ctx.stroke();
          ctx.fillStyle = C.fg; ctx.fillRect(lx - 70, ly - 8, 12, 9);
          ctx.lineWidth = 1;
          text(ctx, kw < 260 ? 'fees locked' : '100% fees → coin wallet · locked', lx - 52, ly, { color: C.fg, size: 9.5 });
          ctx.globalAlpha = 1;
        }
      }
      logo(ctx, w - 44, 10, 0.9, t);
    };
  }

  // ---------- 2. Flow: trades pay fees, fees split 50/50 ----------
  function flow() {
    const dots = [];
    let last = 0, beatSol = 0, potSol = 0, feeSol = 0, n = 0;
    return (ctx, w, h, t, dt) => {
      const src = { x: w * 0.08, y: h / 2 };
      const hub = { x: w * 0.42, y: h / 2 };
      const beat = { x: w * 0.86, y: h * 0.26 };
      const pot = { x: w * 0.86, y: h * 0.74 };
      if (t - last > 0.28) {
        last = t; n++;
        dots.push({ stage: 0, u: 0, sp: rnd(0.7, 1.1), side: n % 2 ? 'beat' : 'pot', buy: Math.random() > 0.4, v: rnd(0.004, 0.02) });
      }
      // trade ticker on the left
      text(ctx, 'trades on', src.x - 10, src.y - 44, { size: 10 });
      text(ctx, 'your coin', src.x - 10, src.y - 31, { size: 10 });
      for (let i = 0; i < 6; i++) {
        const yy = src.y - 14 + i * 9, on = (Math.floor(t * 4) + i) % 3;
        ctx.fillStyle = on ? (i % 2 ? C.down : C.up) : C.dimmer; ctx.fillRect(src.x - 10 + (i % 3) * 7, yy, 5, on ? 6 : 3);
      }
      // paths
      ctx.strokeStyle = C.line2; ctx.setLineDash([2, 5]);
      ctx.beginPath(); ctx.moveTo(src.x + 22, src.y); ctx.lineTo(hub.x - 30, hub.y); ctx.stroke();
      const curve = (to) => { ctx.beginPath(); ctx.moveTo(hub.x + 30, hub.y); ctx.bezierCurveTo(hub.x + 110, hub.y, to.x - 120, to.y, to.x - 42, to.y); ctx.stroke(); };
      curve(beat); curve(pot); ctx.setLineDash([]);
      // hub = coin wallet
      ctx.strokeStyle = C.fg; ctx.lineWidth = 1.4; rrect(ctx, hub.x - 30, hub.y - 26, 60, 52, 9); ctx.stroke(); ctx.lineWidth = 1;
      logo(ctx, hub.x - 16, hub.y - 16, 1, t);
      text(ctx, 'coin wallet', hub.x, hub.y + 44, { align: 'center', size: 10 });
      text(ctx, 'every minute', hub.x, hub.y - 36, { align: 'center', size: 9.5, color: C.dimmer });
      // ends
      const node = (o, label, sub, col, val) => {
        ctx.strokeStyle = col; ctx.lineWidth = 1.4; rrect(ctx, o.x - 42, o.y - 22, 84, 44, 8); ctx.stroke(); ctx.lineWidth = 1;
        text(ctx, label, o.x, o.y - 3, { align: 'center', color: col, size: 11.5, font: SANS, weight: 500 });
        text(ctx, val.toFixed(3) + ' SOL', o.x, o.y + 12, { align: 'center', size: 9.5 });
        text(ctx, sub, o.x, o.y + 36, { align: 'center', size: 9.5, color: C.dimmer });
      };
      node(beat, '50% Beat', 'makes a market', C.fg, beatSol);
      node(pot, '50% Pot', 'airdropped to holders', C.pair, potSol);
      text(ctx, 'fees in ' + feeSol.toFixed(3) + ' SOL', hub.x, h - 10, { align: 'center', size: 10, color: C.dim });

      for (let i = dots.length - 1; i >= 0; i--) {
        const d = dots[i];
        d.u += dt * d.sp * (d.stage === 0 ? 1.4 : 1.1);
        let x, y, col = C.up;
        if (d.stage === 0) {
          x = src.x + 22 + (hub.x - 30 - src.x - 22) * d.u; y = src.y;
          if (d.u >= 1) { d.stage = 1; d.u = 0; feeSol += d.v; }
        } else {
          const to = d.side === 'beat' ? beat : pot;
          const u = ease(Math.min(1, d.u));
          const p0 = { x: hub.x + 30, y: hub.y }, p1 = { x: hub.x + 110, y: hub.y }, p2 = { x: to.x - 120, y: to.y }, p3 = { x: to.x - 42, y: to.y };
          const mt = 1 - u;
          x = mt ** 3 * p0.x + 3 * mt * mt * u * p1.x + 3 * mt * u * u * p2.x + u ** 3 * p3.x;
          y = mt ** 3 * p0.y + 3 * mt * mt * u * p1.y + 3 * mt * u * u * p2.y + u ** 3 * p3.y;
          col = d.side === 'beat' ? C.fg : C.pair;
          if (d.u >= 1) { if (d.side === 'beat') beatSol += d.v; else potSol += d.v; dots.splice(i, 1); continue; }
        }
        ctx.fillStyle = col; ctx.beginPath(); ctx.arc(x, y, 3, 0, 7); ctx.fill();
      }
      if (feeSol > 9) { feeSol = beatSol = potSol = 0; }
    };
  }

  // ---------- 3. Beat: buys dips, trims spikes, pulses when quiet ----------
  function beat() {
    let price = 100, ema = 100, acc = 0, quiet = 0, cool = 0;
    const pts = [], marks = [];
    return (ctx, w, h, t, dt) => {
      const top = 34, bottom = h - 30, N = Math.floor((w - 90) / 6);
      if (!pts.length) acc = N * 0.09; // start with a full chart
      acc += dt;
      while (acc > 0.09) {
        acc -= 0.09; cool--;
        // random walk with occasional shocks
        let shock = Math.random() < 0.04 ? rnd(-7, 7) : 0;
        price = Math.max(40, price + rnd(-1.4, 1.4) + shock + (100 - price) * 0.004);
        ema += 0.06 * (price - ema);
        quiet++;
        let kind = null;
        if (cool <= 0 && price < ema * 0.96) { kind = 'support'; price += 2.4; }
        else if (cool <= 0 && price > ema * 1.08) { kind = 'trim'; price -= 2; }
        else if (quiet > 40) kind = 'pulse';
        if (kind) { marks.push({ i: pts.length, kind, p: price }); quiet = 0; cool = kind === 'pulse' ? 6 : 14; }
        pts.push({ p: price, e: ema });
        if (pts.length > N) { pts.shift(); marks.forEach((m) => m.i--); while (marks.length && marks[0].i < 0) marks.shift(); }
      }
      if (pts.length < 2) return;
      let hi = Math.max(...pts.map((q) => q.p)), lo = Math.min(...pts.map((q) => q.p));
      const pad = (hi - lo) * 0.25 + 2; hi += pad; lo -= pad;
      const y = (v) => top + (1 - (v - lo) / (hi - lo)) * (bottom - top);
      const x = (i) => 14 + i * 6;
      // average band
      ctx.strokeStyle = C.dimmer; ctx.setLineDash([4, 4]); ctx.beginPath();
      pts.forEach((q, i) => (i ? ctx.lineTo(x(i), y(q.e)) : ctx.moveTo(x(i), y(q.e)))); ctx.stroke(); ctx.setLineDash([]);
      // candles (every 2 pts)
      for (let i = 1; i < pts.length; i++) {
        const o = pts[i - 1].p, c = pts[i].p, col = c >= o ? C.up : C.down;
        ctx.fillStyle = col; const yt = y(Math.max(o, c)), yb = y(Math.min(o, c));
        ctx.fillRect(x(i) - 2, yt, 4, Math.max(1.2, yb - yt));
      }
      ctx.textAlign = 'center'; ctx.font = `10px ${MONO}`;
      for (const m of marks) {
        const xx = x(m.i), yy = y(pts[m.i] ? pts[m.i].p : m.p);
        if (m.kind === 'trim') { ctx.fillStyle = C.fg; ctx.fillText('▼', xx, yy - 8); }
        else if (m.kind === 'support') { ctx.fillStyle = C.fg; ctx.fillText('▲', xx, yy + 16); }
        else { ctx.fillStyle = C.fg; ctx.fillText('•', xx, yy + 14); }
      }
      // legend
      text(ctx, '— — average', 14, 18, { size: 10, color: C.dimmer });
      const nar = w < 500;
      text(ctx, nar ? '▲ buys dips' : '▲ support: buys dips', w - 14, 16, { size: 10, color: C.fg, align: 'right' });
      text(ctx, nar ? '▼ trims spikes' : '▼ trim: sells spikes back to SOL', w - 14, 29, { size: 10, color: C.fg, align: 'right' });
      text(ctx, nar ? '• pulse when quiet' : '• pulse: small buy when quiet', w - 14, 42, { size: 10, color: C.dim, align: 'right' });
      const last = pts[pts.length - 1];
      text(ctx, last.p.toFixed(1), x(pts.length - 1) + 8, y(last.p) + 4, { size: 10, color: C.fg });
    };
  }

  // ---------- 4. Drop: pot fills, every 15 min it buys the pair and airdrops holders ----------
  function drop() {
    const CYCLE = 7; // seconds standing in for 15 minutes
    const bags = [34, 21, 14, 10, 8, 6, 4, 3];
    const holders = bags.map((b) => ({ b, got: 0, flash: 0 }));
    let pot = 0, flying = [], lastCycle = -1;
    return (ctx, w, h, t, dt) => {
      const nar = w < 500;
      const cyc = Math.floor(t / CYCLE), p = (t % CYCLE) / CYCLE;
      const pw = nar ? 54 : 70, px = nar ? 14 : w * 0.08, ptop = h * 0.36, pbot = h - 22;
      if (p < 0.82) pot = Math.min(1, pot + dt * 0.16);
      if (cyc !== lastCycle && lastCycle !== -1) {
        const amount = pot;
        holders.forEach((hd, i) => {
          const n = Math.max(1, Math.round(hd.b / 5));
          for (let k = 0; k < n; k++) flying.push({ i, u: -k * 0.05 - Math.random() * 0.1, share: (amount * hd.b) / 100 });
        });
        pot = 0;
      }
      lastCycle = cyc;

      // countdown, top left
      const left = (1 - p) * 15, m = Math.floor(left), s = Math.floor((left - m) * 60);
      text(ctx, 'next airdrop', px, 22, { size: 10 });
      text(ctx, `${m}:${String(s).padStart(2, '0')}`, px, 50, { size: nar ? 22 : 26, color: C.fg, weight: 500 });
      for (let i = 0; i < 5; i++) { ctx.fillStyle = p >= i / 5 ? C.fg : C.line2; ctx.fillRect(px + i * 16, 60, 12, 3); }
      if (!nar) text(ctx, 'buys the pair token, then airdrops it', px + 100, 50, { size: 10, color: C.dimmer });

      // pot tank
      ctx.strokeStyle = C.pair; ctx.lineWidth = 1.4; rrect(ctx, px, ptop, pw, pbot - ptop, 8); ctx.stroke(); ctx.lineWidth = 1;
      const level = pot * (pbot - ptop - 8), bars = nar ? 6 : 9, bw = (pw - 12) / bars;
      for (let i = 0; i < bars; i++) {
        const bh = Math.max(0, level - Math.abs(Math.sin(t * 2 + i)) * 4);
        ctx.fillStyle = C.pair; ctx.fillRect(px + 6 + i * bw, pbot - 4 - bh, bw - 2, bh);
      }
      text(ctx, 'pot ' + (pot * 0.8).toFixed(3), px + pw / 2, ptop - 8, { align: 'center', size: 10, color: C.pair });
      // fees trickling in from above
      ctx.fillStyle = C.pair; ctx.globalAlpha = 0.6;
      for (let i = 0; i < 3; i++) { const yy = ptop - 34 + ((t * 50 + i * 12) % 24); ctx.fillRect(px + pw / 2 - 1, yy, 2, 4); }
      ctx.globalAlpha = 1;

      // holders
      const hx = nar ? w * 0.5 : w * 0.56, top = 24, gap = (h - 44) / holders.length;
      const scale = Math.min(2.2, (w - hx - (nar ? 80 : 110)) / 34);
      holders.forEach((hd, i) => {
        const yy = top + i * gap, r = 3 + Math.sqrt(hd.b) * (nar ? 1 : 1.3);
        ctx.fillStyle = hd.flash > 0 ? C.pair : C.line2; ctx.beginPath(); ctx.arc(hx, yy, r, 0, 7); ctx.fill();
        ctx.fillStyle = C.dimmer; ctx.fillRect(hx + 14, yy - 2, hd.b * scale, 4);
        text(ctx, hd.b + '%', hx + 19 + hd.b * scale, yy + 3, { size: 9.5 });
        if (hd.flash > 0) { text(ctx, '+' + (hd.got * 0.8).toFixed(3), w - 10, yy + 3, { size: 10, color: C.pair, align: 'right' }); hd.flash -= dt; }
      });
      text(ctx, 'holders, by bag', hx - 8, h - 6, { size: 9.5, color: C.dimmer });

      // drops arc from the top of the pot to each holder
      for (let i = flying.length - 1; i >= 0; i--) {
        const f = flying[i]; f.u += dt * 1.1;
        if (f.u < 0) continue;
        const u = ease(Math.min(1, f.u)), yy = top + f.i * gap;
        const x0 = px + pw / 2, y0 = ptop, x1 = hx - 8;
        const x = x0 + (x1 - x0) * u, y = y0 + (yy - y0) * u - Math.sin(u * Math.PI) * 30;
        ctx.fillStyle = C.pair; ctx.beginPath(); ctx.arc(x, y, 2.6, 0, 7); ctx.fill();
        if (f.u >= 1) { const hd = holders[f.i]; hd.got = f.share; hd.flash = 1.6; flying.splice(i, 1); }
      }
    };
  }

  const SCENES = { launch, flow, beat, drop };

  window.mountScene = function (canvas, name) {
    const draw = SCENES[name]();
    let visible = false, t = 0, lastTs = null, raf = null;
    const frame = (ts) => {
      raf = null;
      if (!visible) return;
      const dt = lastTs ? Math.min(0.05, (ts - lastTs) / 1000) : 0.016;
      lastTs = ts; t += dt;
      const r = canvas.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
      if (canvas.width !== Math.round(r.width * dpr) || canvas.height !== Math.round(r.height * dpr)) {
        canvas.width = Math.round(r.width * dpr); canvas.height = Math.round(r.height * dpr);
      }
      const ctx = canvas.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, r.width, r.height);
      draw(ctx, r.width, r.height, t, dt);
      raf = requestAnimationFrame(frame);
    };
    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting && canvas.offsetParent !== null;
      if (visible && !raf) { lastTs = null; raf = requestAnimationFrame(frame); }
    }, { threshold: 0.05 });
    io.observe(canvas);
    return { wake() { visible = canvas.offsetParent !== null; if (visible && !raf) { lastTs = null; raf = requestAnimationFrame(frame); } } };
  };
})();
