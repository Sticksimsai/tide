// Home: every coin on Tide together. Same layout as a coin page, totals instead of one coin.
const HTF = [['15s', 15e3], ['1m', 6e4], ['5m', 3e5], ['15m', 9e5], ['1h', 36e5], ['All', 0]];
const HROW = {
  support: ['▲ Support', 'up', 1], pulse: ['• Pulse', 'up', 1], trim: ['▼ Trim', 'down', -1],
  pair_buy: ['◆ Pair', 'pair', 0], drip: ['◆ Airdrop', 'pair', 0], fees: ['Fees in', 'dim', 1],
  lock: ['Fees locked', 'dim', 0], launch: ['Launched', 'fg', 0], gas: ['Gas top-up', 'dim', 1],
};

function startHome(mount) {
  mount.innerHTML = `
  <section class="stats">
    <div class="stat"><div class="lbl">Creator fees</div><div class="big" id="h-fees">0</div><div class="sub" id="h-fees-sub"></div></div>
    <div class="stat"><div class="lbl">Volume by Tide</div><div class="big" id="h-vol">0</div><div class="sub" id="h-vol-sub"></div></div>
    <div class="stat"><div class="lbl pair">Airdropped to holders</div><div class="big" id="h-drop">0</div><div class="sub" id="h-drop-sub"></div></div>
    <div class="stat"><div class="lbl pair">Airdrop pot</div><div class="big" id="h-pot">0</div><div class="sub" id="h-pot-sub"></div></div>
    <div class="stat right"><div class="lbl">Next airdrop</div><div class="big" id="h-next">—</div><div class="segs" id="h-segs"><span></span><span></span><span></span><span></span><span></span></div></div>
  </section>
  <section class="board">
    <div class="chartwrap">
      <div class="charttabs" id="h-tabs">
        <button data-v="main" class="on"><img src="/tide-token.png" alt="" width="16" height="16">$TIDE</button>
        <button data-v="all">All coins</button>
        <span class="mono dim" id="h-mainnote"></span>
      </div>
      <div class="tf" id="h-tf">${HTF.map(([l], i) => `<button data-i="${i}" class="${i === 1 ? 'on' : ''}">${l}</button>`).join('')}</div>
      <canvas class="chart" id="h-chart"></canvas>
    </div>
    <div class="tape"><h4>All coins</h4><div id="h-tape"></div></div>
  </section>`;
  let tf = 1, data = null, seen = null, main = null, view = 'main';
  document.querySelectorAll('#h-tabs button').forEach((b) => (b.onclick = () => {
    view = b.dataset.v;
    document.querySelectorAll('#h-tabs button').forEach((x) => x.classList.toggle('on', x === b));
    paint();
  }));
  document.querySelectorAll('#h-tf button').forEach((b) => (b.onclick = () => {
    tf = Number(b.dataset.i);
    document.querySelectorAll('#h-tf button').forEach((x) => x.classList.toggle('on', x === b));
    paint();
  }));

  function paint() {
    if (!data) return;
    const cv = document.getElementById('h-chart');
    const showMain = view === 'main' && main && main.live;
    document.getElementById('h-mainnote').textContent = view === 'main' && !(main && main.live) ? 'chart appears once $TIDE is trading' : '';
    let ms = HTF[tf][1];
    if (showMain) {
      if (!ms) ms = Math.max(5e3, Math.ceil(((main.ticks.at(-1)?.[0] || 0) - (main.ticks[0]?.[0] || 0)) / 120));
      drawChart(cv, main.ticks, [], ms);
      return;
    }
    if (!ms) {
      const first = data.events.length ? new Date(data.events.at(-1).at).getTime() : Date.now();
      ms = Math.max(15e3, Math.ceil((Date.now() - first) / 100));
    }
    drawActivity(cv, data.events, ms, lam(data.fees));
  }

  function countdown() {
    if (!data) return;
    const left = Math.max(0, data.next_drip_at - Date.now());
    if (left === 0) { data.next_drip_at += data.drip_every; } // the clock rolls on by itself
    const m = Math.floor(left / 60000), s = Math.floor((left % 60000) / 1000), t = Math.floor((left % 1000) / 100);
    document.getElementById('h-next').innerHTML = m ? `${m}<i>:</i>${String(s).padStart(2, '0')}<small>min</small>` : `${s}<i>.${t}</i><small>s</small>`;
    const done = 1 - left / data.drip_every;
    document.querySelectorAll('#h-segs span').forEach((sg, i, all) => sg.classList.toggle('on', done >= (i + 1) / all.length || i === 0));
  }

  async function load() {
    try { [data, main] = await Promise.all([api('/api/overview'), api('/api/main').catch(() => null)]); } catch { return; }
    if (main && main.sol_usd) SOL_USD = main.sol_usd;
    const d = data;
    document.getElementById('h-fees').innerHTML = bigNum(lam(d.fees)) + '<small>SOL</small>';
    document.getElementById('h-fees-sub').textContent = `${d.coins} coin${d.coins === 1 ? '' : 's'} live · 50% beat · 50% airdrop`;
    document.getElementById('h-vol').innerHTML = bigNum(lam(d.beat_volume), 3) + '<small>SOL</small>';
    document.getElementById('h-vol-sub').textContent = `${d.beat_trades} beat trades · ${fmt(lam(d.beat_ready), 3)} SOL ready`;
    document.getElementById('h-drop').innerHTML = `<span class="pair">${bigNum(lam(d.airdropped_sol), 3).replace(/<i>/g, '<i style="color:#5e6a1c">')}</span><small>SOL</small>`;
    document.getElementById('h-drop-sub').textContent = `${d.airdrops} airdrops · ${d.holders_paid} holder payouts`;
    document.getElementById('h-pot').innerHTML = `<span class="pair">${bigNum(lam(d.pot), 4).replace(/<i>/g, '<i style="color:#5e6a1c">')}</span><small>SOL</small>`;
    document.getElementById('h-pot-sub').textContent = `goes out next drop to ${d.dropping} coin${d.dropping === 1 ? '' : 's'}' holders`;

    document.getElementById('h-tape').innerHTML = d.events.slice(0, 28).map((e) => {
      const [label, cls, sign] = HROW[e.kind] || [e.kind, 'dim', 0];
      let amt = '';
      if (e.kind === 'drip') amt = `<span class="pair">${esc(e.note)}</span>`;
      else if (e.lamports) amt = `<span class="${cls === 'fg' ? '' : cls}">${sign < 0 ? '−' : '+'}${fmt(lam(e.lamports), 3)} SOL</span>`;
      const id = e.at + e.kind + e.mint;
      return `<a class="row hrow ${['fees', 'lock', 'launch'].includes(e.kind) ? '' : 'ours'} ${seen && !seen.has(id) ? 'fresh' : ''}" href="/coin/${e.mint}">
        <span class="t">${clock(e.at)}</span><span class="tk">$${esc(e.symbol || '')}</span><span class="who ${cls === 'pair' ? 'pair' : ''}">${label}</span><span class="amt">${amt}</span></a>`;
    }).join('') || '<div class="dim" style="font-size:12px">Nothing yet. <a href="/launch" style="text-decoration:underline">Launch the first coin.</a></div>';
    seen = new Set(d.events.map((e) => e.at + e.kind + e.mint));
    paint(); countdown();
  }
  load();
  setInterval(load, 3000);
  setInterval(countdown, 100);
  window.addEventListener('resize', paint);
}
