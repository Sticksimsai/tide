// Live dashboard for one coin: big stats, candle chart with markers, trade tape.
const TF = [['5s', 5e3], ['15s', 15e3], ['30s', 30e3], ['1m', 6e4], ['5m', 3e5], ['15m', 9e5], ['1h', 36e5], ['All', 0]];
const ROW = {
  support: ['▲ Support', 'up', 1], pulse: ['• Pulse', 'up', 1], trim: ['▼ Trim', 'down', -1],
  pair_buy: ['◆ Pair buy', 'pair', 0], drip: ['◆ Airdrop', 'pair', 0], fees: ['Fees in', 'dim', 1], lock: ['Fees locked', 'dim', 0], launch: ['Launched', 'dim', 0], gas: ['Gas top-up', 'dim', 1],
};

function dashboardHTML() {
  return `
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

  async function load() {
    try { data = await api('/api/coin/' + mint); } catch { mount.innerHTML = '<p class="page dim">Coin not found.</p>'; return; }
    const c = data;
    const isSol = c.pair_mint === SOL_MINT;
    const dripped = Number(c.pair_dripped) / 10 ** (isSol ? 9 : c.pair_decimals);
    const beats = c.events.filter((e) => ['support', 'trim', 'pulse'].includes(e.kind)).length;
    document.getElementById('d-fees').innerHTML = bigNum(lam(c.fees_in)) + '<small>SOL</small>';
    document.getElementById('d-fees-sub').textContent = `${c.status === 'live' ? '● live' : c.status === 'locking' ? 'locking fees…' : 'not launched'} · $${c.symbol || ''}${c.paired ? ' · paired with ' + pairName(c) : ''}`;
    document.getElementById('d-vol').innerHTML = bigNum(lam(c.beat_volume), 3) + '<small>SOL</small>';
    document.getElementById('d-vol-sub').textContent = `${beats} beat trades · ${fmt(lam(c.beat_bucket_sol ?? c.beat_bucket), 3)} SOL ready`;
    document.getElementById('d-drip').innerHTML = `<span class="pair">${bigNum(dripped, 3).replace(/<i>/g, '<i style="color:#5e6a1c">')}</span><small>${esc(pairName(c))}</small>`;
    document.getElementById('d-drip-sub').textContent = `${fmt(lam(c.airdropped_sol), 3)} SOL worth · ${c.holders_paid} holder payouts`;
    const pot = lam(c.pair_bucket_sol ?? c.pair_bucket), min = lam(c.min_drip);
    document.getElementById('d-bucket').innerHTML = `<span class="pair">${bigNum(pot, 4).replace(/<i>/g, '<i style="color:#5e6a1c">')}</span><small>SOL</small>`;
    document.getElementById('d-bucket-sub').textContent = pot >= min
      ? (c.paired ? `${pairName(c)} for holders next drop` : `buys ${pairName(c)} for holders next drop`)
      : `rolls over until it reaches ${fmt(min, 2)} SOL`;
    document.getElementById('pillslot').innerHTML = `<span class="pill" id="d-pill" title="Copy contract address"><b>$${esc(c.symbol || '')}</b><span class="dim full">${short(c.mint)}</span>⧉</span>`;
    document.getElementById('d-pill').onclick = () => navigator.clipboard.writeText(c.mint);
    const mm = document.getElementById('mmwallet');
    if (mm) mm.innerHTML = `<a href="https://solscan.io/account/${c.wallet}" target="_blank" rel="noopener">Coin wallet ${short(c.wallet)}</a>`;
    document.title = `$${c.symbol || short(mint)} · Tide`;

    const rows = c.events.slice(0, 26).map((e) => {
      const [label, cls, sign] = ROW[e.kind] || [e.kind, 'dim', 0];
      const ours = !['fees', 'lock', 'launch'].includes(e.kind);
      let amt = '';
      if (e.kind === 'drip') amt = `<span class="pair">${esc(e.note)}</span>`;
      else if (e.lamports) amt = `<span class="${cls}">${sign < 0 ? '−' : '+'}${fmt(lam(e.lamports), 3)} SOL</span>`;
      const mc = e.price ? '' + compact(e.price * PUMP_SUPPLY) : '';
      const link = e.sig && !e.sig.startsWith('sim') ? `https://solscan.io/tx/${e.sig}` : null;
      const id = e.at + e.kind;
      return `<div class="row ${ours ? 'ours' : ''} ${seen && !seen.has(id) ? 'fresh' : ''}" ${link ? `onclick="window.open('${link}')" style="cursor:pointer"` : ''}>
        <span class="t">${clock(e.at)}</span><span class="who ${cls === 'pair' ? 'pair' : ''}">${label}</span><span class="amt">${amt}</span><span class="x">${mc}</span></div>`;
    }).join('');
    document.getElementById('d-tape').innerHTML = rows || '<div class="dim" style="font-size:12px">No trades yet. Once fees are locked, the beat starts on its own.</div>';
    seen = new Set(c.events.map((e) => e.at + e.kind));
    paint(); countdown();
  }
  load();
  setInterval(load, 2500);
  setInterval(countdown, 100);
  window.addEventListener('resize', paint);
}
