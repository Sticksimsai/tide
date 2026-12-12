// Live dashboard for one coin: big stats, candle chart with markers, trade tape.
const TF = [['5s', 5e3], ['15s', 15e3], ['30s', 30e3], ['1m', 6e4], ['5m', 3e5], ['15m', 9e5], ['1h', 36e5], ['All', 0]];
const ROW = {
  support: ['▲ Support', 'up', 1], pulse: ['• Pulse', 'up', 1], trim: ['▼ Trim', 'down', -1],
  pair_buy: ['◆ Pair buy', 'pair', 0], drip: ['◆ Airdrop', 'pair', 0], fees: ['Fees in', 'dim', 1], lock: ['Fees locked', 'dim', 0], launch: ['Launched', 'dim', 0], gas: ['Gas top-up', 'dim', 1],
  buy: ['Buy', 'up', 1], sell: ['Sell', 'down', -1],
};

function dashboardHTML() {
  return `
  <section class="coinhead" id="d-head"></section>
  <section class="stats">
    <div class="stat"><div class="lbl">Creator fees</div><div class="big" id="d-fees">0</div><div class="sub" id="d-fees-sub"></div></div>
    <div class="stat"><div class="lbl">Volume by the beat</div><div class="big" id="d-vol">0</div><div class="sub" id="d-vol-sub"></div></div>
    <div class="stat"><div class="lbl pair">Airdropped to holders</div><div class="big" id="d-drip">0</div><div class="sub" id="d-drip-sub"></div></div>
    <div class="stat"><div class="lbl pair">Airdrop pot</div><div class="big" id="d-bucket">0</div><div class="sub" id="d-bucket-sub"></div></div>
    <div class="stat right"><div class="lbl">Next airdrop</div><div class="big" id="d-next">—</div><div class="segs" id="d-segs"><span></span><span></span><span></span><span></span><span></span></div></div>
  </section>
  <section class="board">
    <div class="chartwrap">
      <div class="tf" id="d-tf">${TF.map(([l], i) => `<button data-i="${i}" class="${i === 0 ? 'on' : ''}">${l}</button>`).join('')}</div>
      <canvas class="chart" id="d-chart"></canvas>
    </div>
    <div class="tape"><h4>Trades</h4><div id="d-tape"></div></div>
  </section>`;
}

function startDashboard(mint, mount) {
  mount.innerHTML = dashboardHTML();
  let tf = 0, data = null, seen = null;
  document.querySelectorAll('#d-tf button').forEach((b) => (b.onclick = () => {
    tf = Number(b.dataset.i);
    document.querySelectorAll('#d-tf button').forEach((x) => x.classList.toggle('on', x === b));
    paint();
  }));

  function paint() {
    if (!data) return;
    const ticks = data.ticks;
    let ms = TF[tf][1];
    if (!ms) ms = Math.max(1000, Math.ceil(((ticks.at(-1)?.[0] || 0) - (ticks[0]?.[0] || 0)) / 120));
    drawChart(document.getElementById('d-chart'), ticks, data.events, ms);
  }

  function countdown() {
    if (!data) return;
    const el = document.getElementById('d-next');
    const segs = [...document.querySelectorAll('#d-segs span')];
    const left = Math.max(0, data.next_drip_at - Date.now());
    if (left === 0) data.next_drip_at += data.drip_every; // shared clock rolls on
    const m = Math.floor(left / 60000), s = Math.floor((left % 60000) / 1000), t = Math.floor((left % 1000) / 100);
    el.innerHTML = m ? `${m}<i>:</i>${String(s).padStart(2, '0')}<small>min</small>` : `${s}<i>.${t}</i><small>s</small>`;
    const done = 1 - left / data.drip_every;
    segs.forEach((sg, i) => sg.classList.toggle('on', done >= (i + 1) / segs.length || i === 0));
  }

  const LINK = {
    x: '<svg viewBox="0 0 24 24" width="14" height="14"><path fill="currentColor" d="M17.75 3h3.07l-6.7 7.66L22 21h-6.17l-4.83-6.32L5.47 21H2.4l7.17-8.2L2 3h6.33l4.37 5.77L17.75 3zm-1.08 16.2h1.7L7.4 4.73H5.58l11.09 14.47z"/></svg>',
    web: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.6 2.5 15.4 0 18M12 3c-2.5 2.6-2.5 15.4 0 18"/></svg>',
    tg: '<svg viewBox="0 0 24 24" width="14" height="14"><path fill="currentColor" d="M21.5 4.2 2.9 11.4c-1 .4-1 1.7 0 2l4.6 1.5 1.8 5.5c.2.7 1.1.9 1.6.4l2.6-2.5 4.6 3.4c.6.4 1.4.1 1.6-.6l3.2-15.4c.2-.9-.7-1.7-1.5-1.3zM9.9 14.6l-.4 3.6-1.3-4 9.3-6.6-7.6 7z"/></svg>',
  };
  let headDone = false;
  function renderHead(c) {
    if (headDone) return;
    headDone = true;
    const m = c.meta || {}, pt = c.pair_token || {};
    const ext = (href, label, icon) => href ? `<a class="hl" href="${esc(href)}" target="_blank" rel="noopener" title="${label}">${icon}<span>${label}</span></a>` : '';
    const pairIcon = pt.icon ? `<img src="${esc(pt.icon)}" alt="" width="20" height="20">` : `<span class="ph">${esc((pairName(c) || '?')[0])}</span>`;
    document.getElementById('d-head').innerHTML = `
      <div class="ch-main">
        ${c.image ? `<img class="ch-img" src="${esc(c.image)}" alt="">` : `<span class="ch-img ph">${esc((c.symbol || '?')[0])}</span>`}
        <div class="ch-id">
          <div class="ch-name"><b>${esc(c.name || short(c.mint))}</b><span class="ch-tk">$${esc(c.symbol || '')}</span></div>
          <div class="ch-row">
            <button class="ch-ca mono" id="d-ca" title="Copy contract address">${short(c.mint)} <span>⧉</span></button>
            ${ext(m.twitter, 'X', LINK.x)}${ext(m.website, 'Website', LINK.web)}${ext(m.telegram, 'Telegram', LINK.tg)}
            ${ext('https://pump.fun/coin/' + c.mint, 'pump.fun', '<img src="/pumpfun.png" alt="" width="14" height="14" style="vertical-align:-2px">')}${ext('https://solscan.io/token/' + c.mint, 'Solscan', '↗')}
          </div>
        </div>
      </div>
      <div class="ch-pair">
        <span class="dim">${c.paired ? 'Paired with' : 'Holders get'}</span>
        <a class="ch-pt" href="https://solscan.io/token/${esc(c.pair_mint)}" target="_blank" rel="noopener">${pairIcon}<b>${esc(pt.symbol || pairName(c))}</b><span class="dim">${esc(pt.name || '')}</span></a>
        <span class="mono dim ch-note">${c.paired ? 'trades against it on pump.fun · airdropped every 15 min' : 'airdropped every 15 min'}</span>
      </div>`;
    const ca = document.getElementById('d-ca');
    ca.onclick = () => { navigator.clipboard.writeText(c.mint); ca.innerHTML = 'Copied <span>✓</span>'; setTimeout(() => { ca.innerHTML = short(c.mint) + ' <span>⧉</span>'; }, 1400); };
  }

  async function load() {
    try { data = await api('/api/coin/' + mint); } catch { mount.innerHTML = '<p class="page dim">Coin not found.</p>'; return; }
    const c = data;
    if (c.sol_usd) SOL_USD = c.sol_usd;
    renderHead(c);
    const isSol = c.pair_mint === SOL_MINT;
    const dripped = Number(c.pair_dripped) / 10 ** (isSol ? 9 : c.pair_decimals);
    const beats = c.events.filter((e) => ['support', 'trim', 'pulse'].includes(e.kind)).length;
    document.getElementById('d-fees').innerHTML = bigNum(lam(c.fees_in)) + '<small>SOL</small>';
    const fp = c.fees_pending;
    const pendTxt = fp ? ` · ${fmt(lam(fp.pending_sol), 4)} SOL waiting in pump.fun${fp.minimum_sol ? ` (collects at ${fmt(lam(fp.minimum_sol), 4)})` : ''}` : '';
    document.getElementById('d-fees-sub').textContent = `${c.status === 'live' ? '● live' : c.status === 'locking' ? 'locking fees…' : 'not launched'} · $${c.symbol || ''}${c.paired ? ' · paired with ' + pairName(c) : ''}${pendTxt}`;
    document.getElementById('d-vol').innerHTML = bigNum(lam(c.beat_volume), 3) + '<small>SOL</small>';
    document.getElementById('d-vol-sub').textContent = `${beats} beat trades · ${fmt(lam(c.beat_bucket_sol ?? c.beat_bucket), 3)} SOL ready`;
    document.getElementById('d-drip').innerHTML = `<span class="pair">${bigNum(dripped, 3).replace(/<i>/g, '<i style="color:#5e6a1c">')}</span><small>${esc(pairName(c))}</small>`;
    document.getElementById('d-drip-sub').textContent = `${fmt(lam(c.airdropped_sol), 3)} SOL worth · ${c.holders_paid} holder payouts`;
    const pot = lam(c.pair_bucket_sol ?? c.pair_bucket), min = lam(c.min_drip);
    document.getElementById('d-bucket').innerHTML = `<span class="pair">${bigNum(pot, 4).replace(/<i>/g, '<i style="color:#5e6a1c">')}</span><small>SOL</small>`;
    document.getElementById('d-bucket-sub').textContent = pot >= min
      ? (c.paired ? `${pairName(c)} for holders next drop` : `buys ${pairName(c)} for holders next drop`)
      : `rolls over until it reaches ${fmt(min, 2)} SOL`;
    const mm = document.getElementById('mmwallet');
    if (mm) mm.innerHTML = `<a href="https://solscan.io/account/${c.wallet}" target="_blank" rel="noopener">Coin wallet ${short(c.wallet)}</a>`;
    document.title = `$${c.symbol || short(mint)} · Tide`;

    const rows = c.events.slice(0, 40).map((e) => {
      const [label, cls, sign] = ROW[e.kind] || [e.kind, 'dim', 0];
      const market = e.kind === 'buy' || e.kind === 'sell';
      const ours = !market && !['fees', 'lock', 'launch'].includes(e.kind);
      const who = market ? `<span class="${cls}">${label}</span> <span class="dim">${esc(short(e.note || ''))}</span>` : label;
      let amt = '';
      if (e.kind === 'drip') amt = `<span class="pair">${esc(e.note)}</span>`;
      else if (e.lamports) amt = `<span class="${cls}">${sign < 0 ? '−' : '+'}${fmt(lam(e.lamports), 3)} SOL</span>`;
      const mc = e.price ? mcap(e.price) : '';
      const link = e.sig && !e.sig.startsWith('sim') ? `https://solscan.io/tx/${e.sig}` : null;
      const id = (e.sig || e.at) + e.kind;
      return `<div class="row ${ours ? 'ours' : ''} ${seen && !seen.has(id) ? 'fresh' : ''}" ${link ? `onclick="window.open('${link}')" style="cursor:pointer"` : ''}>
        <span class="t">${clock(e.at)}</span><span class="who ${cls === 'pair' ? 'pair' : ''}">${who}</span><span class="amt">${amt}</span><span class="x">${mc}</span></div>`;
    }).join('');
    document.getElementById('d-tape').innerHTML = rows || '<div class="dim" style="font-size:12px">No trades yet. Once fees are locked, the beat starts on its own.</div>';
    seen = new Set(c.events.map((e) => (e.sig || e.at) + e.kind));
    paint(); countdown();
  }
  load();
  setInterval(load, 2500);
  setInterval(countdown, 100);
  window.addEventListener('resize', paint);
}
