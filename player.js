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
    window.EJS_startOnLoaded = true;
    window.EJS_color = '#ad8bff';
    window.EJS_backgroundColor = '#08080b';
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
    document.querySelector('#count').textContent = filtered.length;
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
  function press(button, down) {
    const code = button.dataset.key;
    if (!code) return;
    const key = ({ArrowUp:'ArrowUp',ArrowDown:'ArrowDown',ArrowLeft:'ArrowLeft',ArrowRight:'ArrowRight',Enter:'Enter',ShiftLeft:'Shift',ShiftRight:'Shift',KeyZ:'z',KeyX:'x',KeyA:'a',KeyS:'s',KeyD:'d',KeyJ:'j',KeyK:'k',KeyL:'l',Digit5:'5'})[code] || code;
    const number = ({ArrowUp:38,ArrowDown:40,ArrowLeft:37,ArrowRight:39,Enter:13,ShiftLeft:16,ShiftRight:16,KeyZ:90,KeyX:88,KeyA:65,KeyS:83,KeyD:68,KeyJ:74,KeyK:75,KeyL:76,Digit5:53})[code] || 0;
    window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', {key,code,bubbles:true,cancelable:true,keyCode:number,which:number}));
    button.classList.toggle('pressed', down);
  }
  document.querySelectorAll('[data-key]').forEach(button => {
    button.addEventListener('pointerdown', event => {event.preventDefault(); button.setPointerCapture?.(event.pointerId); press(button,true);});
    ['pointerup','pointercancel','lostpointercapture'].forEach(type => button.addEventListener(type, () => press(button,false)));
  });
  document.querySelectorAll('[data-action]').forEach(button => button.addEventListener('click', () => {
    const action = button.dataset.action;
    if (action === 'library') document.querySelector('#library').hidden = false;
    if (action === 'close') document.querySelector('#library').hidden = true;
    if (action === 'coin') { const fake = {dataset:{key:'Digit5'},classList:{toggle(){}}}; press(fake,true); setTimeout(() => press(fake,false),100); }
    if (action === 'save') document.querySelector('#library').hidden = false;
  }));
})();
