// Site-wide wallet: header button, wallet picker, reconnect, balance.
// window.TideWallet = { address, provider, balance, connect(), disconnect(), onChange(cb) }
(function () {
  const KEY = 'tide_wallet';
  const WALLETS = [
    { id: 'phantom', name: 'Phantom', get: () => window.phantom?.solana || (window.solana?.isPhantom ? window.solana : null), url: 'https://phantom.com/download',
      deeplink: (u) => `https://phantom.app/ul/browse/${encodeURIComponent(u)}?ref=${encodeURIComponent(location.origin)}` },
    { id: 'solflare', name: 'Solflare', get: () => (window.solflare?.isSolflare ? window.solflare : null), url: 'https://solflare.com/download',
      deeplink: (u) => `https://solflare.com/ul/v1/browse/${encodeURIComponent(u)}?ref=${encodeURIComponent(location.origin)}` },
    { id: 'backpack', name: 'Backpack', get: () => window.backpack || null, url: 'https://backpack.app/download' },
  ];
  // Plain letter tiles in each wallet's colour (not their logos).
  const tile = (bg, fg, ch) => `<svg viewBox="0 0 32 32" width="26" height="26"><rect width="32" height="32" rx="8" fill="${bg}"/><text x="16" y="21.5" font-size="14" font-weight="600" text-anchor="middle" fill="${fg}" font-family="Geist, system-ui, sans-serif">${ch}</text></svg>`;
  const ICON = { phantom: tile('#ab9ff2', '#1c1640', 'P'), solflare: tile('#fc7227', '#2a1204', 'S'), backpack: tile('#e33e3f', '#2a0909', 'B'), demo: tile('#2a2b2f', '#dcf83c', 'D') };
  const subs = [];
  const W = { address: null, provider: null, balance: null, walletId: null, dryRun: false };
  const emit = () => { render(); subs.forEach((f) => { try { f(W); } catch {} }); };
  const mobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

  async function refreshBalance() {
    if (!W.address) return;
    try { W.balance = (await (await fetch('/api/balance/' + W.address)).json()).sol; } catch { W.balance = null; }
    emit();
  }
  async function use(id, opts = {}) {
    if (id === 'demo') {
      W.provider = null; W.walletId = 'demo'; W.address = 'DemoWa11et1111111111111111111111111111111111';
    } else {
      const w = WALLETS.find((x) => x.id === id), p = w && w.get();
      if (!p) throw new Error(`${w ? w.name : 'Wallet'} not found`);
      const r = await p.connect(opts);
      W.provider = p; W.walletId = id; W.address = (r?.publicKey || p.publicKey).toString();
      p.on?.('accountChanged', (pk) => { if (pk) { W.address = pk.toString(); refreshBalance(); } else disconnect(); });
      p.on?.('disconnect', () => disconnect());
    }
    try { localStorage.setItem(KEY, id); } catch {}
    close(); emit(); refreshBalance();
  }
  function disconnect() {
    try { W.provider?.disconnect?.(); } catch {}
    Object.assign(W, { address: null, provider: null, balance: null, walletId: null });
    try { localStorage.removeItem(KEY); } catch {}
    emit();
  }

  // ---- picker ----
  let modal = null;
  function open() {
    if (modal) return;
    modal = document.createElement('div');
    modal.className = 'wm-back';
    const rows = WALLETS.map((w) => {
      const found = !!w.get();
      const action = found ? '<span class="wm-tag on">Detected</span>'
        : mobile && w.deeplink ? '<span class="wm-tag">Open in app</span>' : '<span class="wm-tag">Install</span>';
      return `<button class="wm-row" data-id="${w.id}" data-found="${found ? 1 : 0}">${ICON[w.id]}<b>${w.name}</b>${action}</button>`;
    }).join('') + (W.dryRun ? `<button class="wm-row" data-id="demo" data-found="1">${ICON.demo}<b>Demo wallet</b><span class="wm-tag">demo only</span></button>` : '');
    modal.innerHTML = `<div class="wm" role="dialog" aria-modal="true" aria-label="Connect a wallet">
      <div class="wm-top"><b>Connect a wallet</b><button class="wm-x" aria-label="Close">×</button></div>
      <div class="wm-list">${rows}</div>
      <div class="wm-err" id="wm-err"></div>
      <p class="wm-note">Tide never holds your keys. You approve the launch in your own wallet, and nothing is sent without your signature.</p></div>`;
    document.body.append(modal);
    modal.onclick = (e) => { if (e.target === modal) close(); };
    modal.querySelector('.wm-x').onclick = close;
    modal.querySelectorAll('.wm-row').forEach((b) => (b.onclick = async () => {
      const w = WALLETS.find((x) => x.id === b.dataset.id);
      if (b.dataset.found !== '1') { window.open(mobile && w.deeplink ? w.deeplink(location.href) : w.url, '_blank', 'noopener'); return; }
      b.classList.add('busy');
      try { await use(b.dataset.id); } catch (e) { modal && (modal.querySelector('#wm-err').textContent = e.message || 'Connection was cancelled'); b.classList.remove('busy'); }
    }));
    document.addEventListener('keydown', esc);
  }
  function esc(e) { if (e.key === 'Escape') close(); }
  function close() { if (!modal) return; modal.remove(); modal = null; document.removeEventListener('keydown', esc); }

  // ---- header button ----
  function render() {
    const slot = document.getElementById('walletslot');
    if (!slot) return;
    if (!W.address) { slot.innerHTML = '<button class="wbtn" id="wbtn">Connect wallet</button>'; slot.querySelector('#wbtn').onclick = open; return; }
    const bal = W.balance == null ? '' : `<span class="wbal">${Number(W.balance).toLocaleString('en-US', { maximumFractionDigits: 3 })} SOL</span>`;
    slot.innerHTML = `<div class="wcon"><button class="wbtn on" id="wbtn">${ICON[W.walletId] || ''}<span>${W.address.slice(0, 4)}…${W.address.slice(-4)}</span>${bal}</button>
      <div class="wmenu" id="wmenu" hidden><button data-a="copy">Copy address</button><button data-a="out">Disconnect</button></div></div>`;
    const menu = slot.querySelector('#wmenu');
    slot.querySelector('#wbtn').onclick = (e) => { e.stopPropagation(); menu.hidden = !menu.hidden; };
    menu.querySelector('[data-a=copy]').onclick = () => { navigator.clipboard.writeText(W.address); menu.hidden = true; };
    menu.querySelector('[data-a=out]').onclick = () => { menu.hidden = true; disconnect(); };
    document.addEventListener('click', () => { menu.hidden = true; }, { once: true });
  }

  window.TideWallet = Object.assign(W, {
    connect: open, disconnect, refreshBalance,
    onChange(cb) { subs.push(cb); cb(W); },
  });

  // Reconnect quietly if this site was approved before.
  window.addEventListener('load', async () => {
    try { W.dryRun = (await (await fetch('/api/stats')).json()).dryRun; } catch {}
    render();
    let last = null; try { last = localStorage.getItem(KEY); } catch {}
    if (last && last !== 'demo') { try { await use(last, { onlyIfTrusted: true }); } catch {} }
    setInterval(refreshBalance, 30000);
  });
})();
