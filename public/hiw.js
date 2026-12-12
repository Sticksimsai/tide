// "How it works" popup for the homepage: four animated steps, closeable, shown once per browser.
(function () {
  const STEPS = [
    { scene: 'launch', t: 'Launch with the fees locked', p: 'Launch on pump.fun from Tide. 100% of creator fees are locked to your coin\'s own wallet, set once and never changeable.' },
    { scene: 'flow', t: 'Every fee splits 50/50', p: 'Every trade pays a creator fee. Every minute Tide collects it: half to the beat, half to the airdrop pot.' },
    { scene: 'beat', t: 'The beat makes a market', p: 'It buys dips (▲), trims spikes back to SOL (▼) and pulses a small buy (•) when the chart is quiet. Real trades, no fake volume.' },
    { scene: 'drop', t: 'Holders get airdropped every 15 min', p: 'On the clock, the pot buys the token the creator picked and airdrops it to holders, sized by their bags.' },
  ];
  const KEY = 'tide_hiw_seen';
  const PER = 7000;
  let el = null, i = 0, timer = null, started = 0, raf = null, scenes = [];

  function seen() { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } }
  function remember() { try { localStorage.setItem(KEY, '1'); } catch {} }

  function open() {
    if (el) return;
    el = document.createElement('div');
    el.className = 'hiw-back';
    el.innerHTML = `
      <div class="hiw" role="dialog" aria-modal="true" aria-labelledby="hiw-t">
        ${STEPS.map((s, k) => `<canvas data-k="${k}" ${k ? 'style="display:none"' : ''}></canvas>`).join('')}
        <div class="body">
          <div class="top"><span id="hiw-n">How it works · 1 of ${STEPS.length}</span><button class="x" aria-label="Close">×</button></div>
          <h3 id="hiw-t"></h3>
          <p id="hiw-p"></p>
          <div class="nav">
            <div class="dots">${STEPS.map((_, k) => `<span data-k="${k}"><i></i></span>`).join('')}</div>
            <a class="more" href="/how">Full guide</a>
            <button class="btn ghost" id="hiw-back">Back</button>
            <button class="btn" id="hiw-next">Next</button>
          </div>
        </div>
      </div>`;
    document.body.append(el);
    scenes = [...el.querySelectorAll('canvas')].map((c) => mountScene(c, STEPS[c.dataset.k].scene));
    el.querySelector('.x').onclick = close;
    el.onclick = (e) => { if (e.target === el) close(); };
    el.querySelector('#hiw-next').onclick = () => (i === STEPS.length - 1 ? close() : go(i + 1));
    el.querySelector('#hiw-back').onclick = () => go(Math.max(0, i - 1));
    el.querySelectorAll('.dots span').forEach((d) => (d.onclick = () => go(Number(d.dataset.k))));
    document.addEventListener('keydown', onKey);
    go(0);
  }

  function onKey(e) {
    if (!el) return;
    if (e.key === 'Escape') close();
    if (e.key === 'ArrowRight') go(Math.min(STEPS.length - 1, i + 1));
    if (e.key === 'ArrowLeft') go(Math.max(0, i - 1));
  }

  function go(k) {
    i = k;
    el.querySelectorAll('canvas').forEach((c, n) => { c.style.display = n === k ? 'block' : 'none'; });
    scenes[k].wake();
    el.querySelector('#hiw-t').textContent = STEPS[k].t;
    el.querySelector('#hiw-p').textContent = STEPS[k].p;
    el.querySelector('#hiw-n').textContent = `How it works · ${k + 1} of ${STEPS.length}`;
    el.querySelector('#hiw-back').style.visibility = k ? 'visible' : 'hidden';
    el.querySelector('#hiw-next').textContent = k === STEPS.length - 1 ? 'Got it' : 'Next';
    el.querySelectorAll('.dots span').forEach((d, n) => { d.classList.toggle('done', n < k); d.querySelector('i').style.transform = 'scaleX(0)'; });
    started = performance.now();
    clearTimeout(timer);
    if (k < STEPS.length - 1) timer = setTimeout(() => go(k + 1), PER);
    cancelAnimationFrame(raf);
    const bar = el.querySelectorAll('.dots span i')[k];
    const tick = () => {
      const u = Math.min(1, (performance.now() - started) / PER);
      bar.style.transform = `scaleX(${k < STEPS.length - 1 ? u : 1})`;
      if (u < 1 && el) raf = requestAnimationFrame(tick);
    };
    tick();
  }

  function close() {
    if (!el) return;
    remember();
    clearTimeout(timer); cancelAnimationFrame(raf);
    document.removeEventListener('keydown', onKey);
    el.remove(); el = null;
  }

  window.startHowPopup = function () {
    const b = document.createElement('button');
    b.className = 'hiw-open';
    b.textContent = 'How it works';
    b.onclick = () => { i = 0; open(); };
    document.body.append(b);
    if (!seen()) setTimeout(open, 600);
  };
})();
