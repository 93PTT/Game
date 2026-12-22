(() => {
  const system = document.body.dataset.system;
  const core = system === 'arcade' ? 'arcade' : 'nes';
  const gamesBox = document.querySelector('#games');
  const status = document.querySelector('#status');
  const gameBox = document.querySelector('#game');
  let activeUrl = '';
  let emulatorLoader;

  function safeText(value) { return String(value ?? ''); }
  function loadGame(url, name, local = false) {
    if (!url) return;
    document.querySelector('#library').hidden = true;
    if (emulatorLoader && !local) {
      sessionStorage.setItem('pendingGame', JSON.stringify({url, name}));
      location.reload();
      return;
    }
    if (activeUrl.startsWith('blob:')) URL.revokeObjectURL(activeUrl);
    activeUrl = url;
    status.textContent = `Đang tải: ${name}`;
    gameBox.innerHTML = '<div class="empty"><div class="pixel">⌛</div><h2>Đang khởi động game</h2><p>Chờ emulator tải ROM…</p></div>';
    window.EJS_player = '#game';
    window.EJS_core = core;
    window.EJS_gameUrl = url;
    window.EJS_gameName = name;
    window.EJS_pathtodata = 'https://cdn.emulatorjs.org/stable/data/';
    window.EJS_volume = 1;
    window.EJS_startOnLoaded = true;
    window.EJS_color = '#ad8bff';
    window.EJS_backgroundColor = '#08080b';
    window.EJS_ready = () => { status.textContent = `Emulator sẵn sàng: ${name}`; };
    window.EJS_onGameStart = () => { status.textContent = `Đang chơi: ${name}`; };
    if (!emulatorLoader) {
      emulatorLoader = document.createElement('script');
      emulatorLoader.src = `${window.EJS_pathtodata}loader.js`;
      emulatorLoader.onerror = () => { status.textContent = 'Không tải được EmulatorJS. Kiểm tra kết nối mạng rồi tải lại trang.'; };
      document.body.appendChild(emulatorLoader);
    }
    if (local) document.querySelectorAll('.game-item').forEach(el => el.classList.remove('selected'));
  }

  function renderGames(entries) {
    const filtered = entries.filter(item => item.system === system);
    const count = document.querySelector('#count');
    if (count) count.textContent = filtered.length;
    gamesBox.replaceChildren();
    if (!filtered.length) {
      const empty = document.createElement('p'); empty.className = 'hint';
      empty.textContent = 'Chưa có game. Thêm mục vào games.json, hoặc mở ROM từ thiết bị bên dưới.';
      gamesBox.append(empty); return;
    }
    filtered.forEach(item => {
      const button = document.createElement('button'); button.className = 'game-item'; button.type = 'button';
      const icon = document.createElement('span'); icon.className = 'game-icon'; icon.textContent = system === 'nes' ? '▣' : '✦';
      const label = document.createElement('span'); const title = document.createElement('span'); title.className = 'game-name'; title.textContent = safeText(item.name || item.file);
      const file = document.createElement('span'); file.className = 'game-file'; file.textContent = safeText(item.file);
      label.append(title, file); button.append(icon, label);
      button.addEventListener('click', () => { document.querySelectorAll('.game-item').forEach(el => el.classList.remove('selected')); button.classList.add('selected'); loadGame(new URL(item.file, document.baseURI).href, item.name || item.file); });
      gamesBox.append(button);
    });
  }

  fetch('./games.json', {cache: 'no-store'}).then(response => { if (!response.ok) throw new Error('games.json missing'); return response.json(); })
    .then(data => {
      renderGames(Array.isArray(data) ? data : data.games || []);
      const pending = sessionStorage.getItem('pendingGame');
      if (pending) {
        sessionStorage.removeItem('pendingGame');
        try { const game = JSON.parse(pending); loadGame(game.url, game.name); } catch { /* ignore invalid saved selection */ }
      }
    })
    .catch(() => renderGames([]));

  document.querySelector('#rom-file').addEventListener('change', event => {
    const file = event.target.files && event.target.files[0];
    if (file) loadGame(URL.createObjectURL(file), file.name, true);
  });
  function sendInput(index, down) {
    unlockAudio();
    const manager = window.EJS_emulator?.gameManager;
    if (typeof manager?.simulateInput === 'function') manager.simulateInput(0, Number(index), down ? 1 : 0);
  }
  function unlockAudio() {
    const context = window.AL?.currentCtx?.audioCtx;
    if (context?.state === 'suspended') context.resume().catch(() => {});
  }
  document.querySelectorAll('[data-input]').forEach(button => {
    const index = button.dataset.input;
    button.addEventListener('pointerdown', event => {event.preventDefault(); button.setPointerCapture?.(event.pointerId); sendInput(index,true); button.classList.add('pressed');});
    ['pointerup','pointercancel','lostpointercapture'].forEach(type => button.addEventListener(type, () => {sendInput(index,false); button.classList.remove('pressed');}));
  });
  const stick = document.querySelector('[data-stick]');
  if (stick) {
    let held = [];
    const setStick = (event, active) => {
      const rect = stick.parentElement.getBoundingClientRect();
      let next = [];
      if (active) {
        const dx = (event.clientX - (rect.left + rect.width / 2)) / (rect.width / 2);
        const dy = (event.clientY - (rect.top + rect.height / 2)) / (rect.height / 2);
        if (Math.hypot(dx,dy) > .22) {
          if (Math.abs(dx) > .35) next.push(dx < 0 ? 6 : 7);
          if (Math.abs(dy) > .35) next.push(dy < 0 ? 4 : 5);
        }
      }
      held.filter(index => !next.includes(index)).forEach(index => sendInput(index,false));
      next.filter(index => !held.includes(index)).forEach(index => sendInput(index,true));
      held = next;
      if (active) {
        const x = Math.max(-24, Math.min(24, (event.clientX - rect.left - rect.width / 2) * .18));
        const y = Math.max(-24, Math.min(24, (event.clientY - rect.top - rect.height / 2) * .18));
        stick.style.transform = `translate(${x}px,${y}px)`;
      } else stick.style.transform = '';
    };
    stick.addEventListener('pointerdown', event => {event.preventDefault(); stick.setPointerCapture?.(event.pointerId); setStick(event,true);});
    stick.addEventListener('pointermove', event => {if (stick.hasPointerCapture?.(event.pointerId)) setStick(event,true);});
    ['pointerup','pointercancel','lostpointercapture'].forEach(type => stick.addEventListener(type, event => setStick(event,false)));
  }
  document.querySelectorAll('[data-action]').forEach(button => button.addEventListener('click', () => {
    const action = button.dataset.action;
    if (action === 'library') document.querySelector('#library').hidden = false;
    if (action === 'close') document.querySelector('#library').hidden = true;
    if (action === 'save') document.querySelector('#library').hidden = false;
  }));
})();
