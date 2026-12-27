(() => {
  function fitViewport() {
    const viewport = window.visualViewport;
    if (!viewport || viewport.scale !== 1) return;
    document.documentElement.style.setProperty('--screen-width', viewport.width + 'px');
    document.documentElement.style.setProperty('--screen-height', viewport.height + 'px');
  }
  fitViewport();
  window.addEventListener('resize', fitViewport);
  window.visualViewport?.addEventListener('resize', fitViewport);

  const repository = { owner: '93PTT', name: 'Game', branch: 'main' };
  const root = new URL('./', location.href);
  const stage = document.querySelector('.stage');
  const gameScreen = document.querySelector('.game-screen');
  const defaultControls = '.ejs_virtualGamepad_parent, .ejs_virtualGamepad_open, .ejs_menu_bar, .ejs_menu_button';
  function disableDefaultControls(root) {
    if (!(root instanceof Element)) return;
    if (root.matches(defaultControls)) root.inert = true;
    root.querySelectorAll(defaultControls).forEach(control => { control.inert = true; });
  }
  disableDefaultControls(gameScreen);
  new MutationObserver(records => {
    for (const record of records) record.addedNodes.forEach(disableDefaultControls);
  }).observe(gameScreen, { childList: true, subtree: true });
  const message = document.querySelector('#message');
  const list = document.querySelector('#game-list');
  const search = document.querySelector('#search');
  const systems = {
    nes: 'NES', arcade: 'Arcade', snes: 'SNES', gb: 'Game Boy',
    gba: 'Game Boy Advance', n64: 'Nintendo 64', segaMD: 'Mega Drive'
  };
  const extensions = {
    nes: 'nes', zip: 'arcade', sfc: 'snes', smc: 'snes', gb: 'gb',
    gbc: 'gb', gba: 'gba', n64: 'n64', z64: 'n64', v64: 'n64',
    md: 'segaMD', gen: 'segaMD', smd: 'segaMD'
  };
  const controls = {
    nes: { a: 0, b: 8, select: 2, start: 3 },
    gb: { a: 0, b: 8, select: 2, start: 3 },
    gba: { a: 0, b: 8, select: 2, start: 3 },
    arcade: { a: 0, b: 1, c: 8, x: 9, y: 10, z: 11, select: 2, start: 3 },
    snes: { a: 8, b: 0, x: 9, y: 1, z: 11, c: 10, select: 2, start: 3 },
    n64: { a: 0, b: 8, x: 9, y: 1, c: 10, z: 11, select: 2, start: 3 },
    segaMD: { a: 1, b: 0, c: 8, x: 9, y: 10, z: 11, select: 2, start: 3 }
  };
  let catalog = [];
  let catalogTime = 0;
  let catalogNotice = '';
  let active = null;
  let loading = false;
  let started = false;
  let dbPromise;
  let saveBusy = false;
  let restoreCheckpoint = false;
  let lastAutoSave = 0;
  let pendingGame;
  const autoSaveToggle = document.querySelector('#auto-save');
  try { autoSaveToggle.checked = localStorage.getItem('game-auto-save') === 'true'; } catch {}
  autoSaveToggle.addEventListener('change', () => {
    try { localStorage.setItem('game-auto-save', String(autoSaveToggle.checked)); } catch {}
  });
  const sessionKey = 'game-playing';
  const diagnosticKey = 'game-session-details';
  function readDiagnostics() {
    try { return JSON.parse(sessionStorage.getItem(diagnosticKey) || 'null'); } catch { return null; }
  }
  function writeDiagnostics(details) {
    try {
      if (details) sessionStorage.setItem(diagnosticKey, JSON.stringify(details));
      else sessionStorage.removeItem(diagnosticKey);
    } catch {}
  }
  function recordDiagnostic(field, value) {
    const details = readDiagnostics();
    if (!details) return;
    details[field] = value;
    details.updated = Date.now();
    writeDiagnostics(details);
  }
  function showDiagnostics() {
    const details = readDiagnostics();
    const note = document.querySelector('#recovery-diagnostic');
    const navigation = performance.getEntriesByType('navigation')[0]?.type || 'không rõ';
    const observedAt = details && ['pagehide', 'pagehide (bộ đệm)', 'trang bị ẩn'].includes(details.event)
      ? details.updated : Date.now();
    const seconds = details ? Math.max(0, Math.round((observedAt - details.started) / 1000)) : null;
    note.textContent = 'Chẩn đoán · Điều hướng ' + navigation +
      (details ? ' · Phiên ~' + seconds + ' giây · Lõi ' + details.core +
        ' · Sự kiện cuối ' + (details.event || 'khởi động') +
        (details.error ? ' · Lỗi ' + details.error : '') : ' · Không có dữ liệu phiên');
    note.hidden = false;
  }
  function readPlaying() {
    try { return sessionStorage.getItem(sessionKey); } catch { return null; }
  }
  function markPlaying(file) {
    try {
      if (file) sessionStorage.setItem(sessionKey, file);
      else sessionStorage.removeItem(sessionKey);
    } catch {}
    writeDiagnostics(file ? { started: Date.now(), core: active?.core || active?.system || 'không rõ', event: 'khởi động' } : null);
  }

  const showMessage = text => { message.textContent = text; message.hidden = !text; };
  // Giữ một mục lịch sử trong cùng tài liệu khi đang chơi.
  function armNavigationGuard() {
    if ((!started && !loading) || history.state?.gameGuard) return;
    try {
      history.replaceState({ gameBase: true }, '', location.href);
      history.pushState({ gameGuard: true }, '', location.href);
    } catch {}
  }
  let navigationNoticeTimer;
  window.addEventListener('popstate', event => {
    if (!active || !event.state?.gameBase) return;
    releaseAll();
    recordDiagnostic('event', 'quay lại trong trang');
    const notice = 'Đã giữ phiên chơi. Quay lại lần nữa để rời trang.';
    showMessage(notice);
    clearTimeout(navigationNoticeTimer);
    navigationNoticeTimer = setTimeout(() => { if (message.textContent === notice) showMessage(''); }, 2500);
  });
  document.addEventListener('pointerup', armNavigationGuard, { capture: true, passive: true });
  const filePath = path => path.split('/').map(encodeURIComponent).join('/');
  const cleanPath = path => typeof path === 'string' && !path.startsWith('/') &&
    !path.includes('\\') && !path.split('/').some(part => !part || part === '.' || part === '..') &&
    !/^[a-z]+:/i.test(path);
  const extension = path => path.split('.').pop().toLowerCase();
  const titleFromPath = path => path.split('/').pop().replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
  const gameUrl = path => new URL(filePath(path), root).href;
  function makeGame(path, system, name) {
    if (!cleanPath(path)) return null;
    const core = Object.prototype.hasOwnProperty.call(systems, system) ? system : extensions[extension(path)];
    if (!core) return null;
    return { file: path, system: core, name: name || titleFromPath(path),
      lightCore: core === 'arcade' && /(^|\/)dino\.zip$/i.test(path) ? 'fbalpha2012_cps1' : null };
  }
  const stateKey = game => game?.core ? game.file + '::' + game.core : game?.file;

  function fetchTimed(url, options) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    return fetch(url, { ...options, signal: controller.signal }).finally(() => clearTimeout(timer));
  }

  async function getCatalog(force = false) {
    if (!force && catalogTime && Date.now() - catalogTime < 60000) return catalog;
    const api = 'https://api.github.com/repos/' + encodeURIComponent(repository.owner) + '/' +
      encodeURIComponent(repository.name) + '/git/trees/' + encodeURIComponent(repository.branch) + '?recursive=1';
    const results = await Promise.allSettled([
      fetchTimed(new URL('games.json', root), { cache: 'no-store' }).then(r => {
        if (!r.ok) throw new Error('manifest');
        return r.json();
      }),
      fetchTimed(api, { cache: 'no-store', headers: { Accept: 'application/vnd.github+json' } }).then(r => {
        if (!r.ok) throw new Error('github');
        return r.json();
      })
    ]);
    const found = new Map();
    if (results[1].status === 'fulfilled') {
      const tree = results[1].value;
      for (const item of tree.tree || []) {
        if (item.type !== 'blob') continue;
        const game = makeGame(item.path);
        if (game) found.set(game.file, game);
      }
      catalogNotice = tree.truncated ? 'GitHub trả về danh sách chưa đầy đủ.' : '';
    } else {
      catalogNotice = 'Chưa đọc được danh sách GitHub. Đang dùng games.json nếu có.';
    }
    if (results[0].status === 'fulfilled') {
      const data = results[0].value;
      for (const item of (Array.isArray(data) ? data : data.games || [])) {
        const game = makeGame(item.file, item.system, item.name);
        if (game) found.set(game.file, game);
      }
    }
    catalog = [...found.values()].sort((a, b) => a.name.localeCompare(b.name, 'vi', { numeric: true }));
    catalogTime = Date.now();
    return catalog;
  }

  function renderList() {
    const query = search.value.trim().toLocaleLowerCase('vi');
    const matches = catalog.filter(game => (game.name + ' ' + game.file + ' ' + systems[game.system])
      .toLocaleLowerCase('vi').includes(query));
    list.replaceChildren();
    for (const game of matches) {
      const button = document.createElement('button');
      button.type = 'button';
      const name = document.createElement('span');
      name.textContent = game.name;
      const detail = document.createElement('small');
      detail.textContent = systems[game.system] + ' · ' + game.file;
      button.append(name, detail);
      button.addEventListener('click', () => selectGame(game));
      list.append(button);
    }
    if (!matches.length || catalogNotice) {
      const note = document.createElement('p');
      note.className = 'list-note';
      note.textContent = [!matches.length ? 'Chưa tìm thấy game.' : '', catalogNotice].filter(Boolean).join(' ');
      list.append(note);
    }
  }
  function closePanels() {
    document.querySelectorAll('.overlay').forEach(panel => { panel.hidden = true; });
    releaseAll();
  }
  async function openGames() {
    closePanels();
    document.querySelector('#games-panel').hidden = false;
    search.value = '';
    list.textContent = 'Đang đọc danh sách game…';
    await getCatalog();
    renderList();
  }
  function selectGame(game, choice) {
    closePanels();
    if (game.lightCore && !choice) {
      pendingGame = game;
      document.querySelector('#core-panel').hidden = false;
      return;
    }
    game = { ...game, core: choice === game.lightCore ? choice : null };
    if (active && stateKey(active) === stateKey(game)) return;
    const url = new URL(location.href);
    url.search = '';
    url.searchParams.set('game', game.file);
    url.searchParams.set('system', game.system);
    if (game.core) url.searchParams.set('core', game.core);
    if (loading || active) {
      location.replace(url.href);
      return;
    }
    history.replaceState(null, '', url);
    startGame(game);
    armNavigationGuard();
  }
  document.querySelector('#light-core').addEventListener('click', () => {
    if (pendingGame) selectGame(pendingGame, pendingGame.lightCore);
  });
  document.querySelector('#default-core').addEventListener('click', () => {
    if (pendingGame) selectGame(pendingGame, 'arcade');
  });
  function startGame(game) {
    active = game;
    loading = true;
    markPlaying(game.file);
    stage.dataset.system = game.system;
    document.querySelector('[data-control="select"]').textContent = game.system === 'arcade' ? 'Bỏ xu' : 'Select';
    showMessage('Đang tải ' + game.name + '…');
    window.EJS_player = '#emulator';
    window.EJS_core = game.core || game.system;
    window.EJS_threads = false;
    window.EJS_gameUrl = gameUrl(game.file);
    window.EJS_gameName = game.name;
    window.EJS_pathtodata = 'https://cdn.emulatorjs.org/stable/data/';
    window.EJS_startOnLoaded = true;
    window.EJS_volume = 1;
    window.EJS_backgroundColor = '#050505';
    window.EJS_Buttons = {
      playPause: false, restart: false, mute: false, settings: false, fullscreen: false,
      saveState: false, loadState: false, screenRecord: false, gamepad: false, cheat: false,
      volume: false, saveSavFiles: false, loadSavFiles: false, quickSave: false,
      quickLoad: false, screenshot: false, cacheManager: false, exitEmulation: false
    };
    window.EJS_ready = () => { showMessage('Đang khởi động ' + game.name + '…'); };
    window.EJS_onGameStart = () => {
      started = true; loading = false; showMessage('');
      recordDiagnostic('event', 'đang chơi');
      lastAutoSave = Date.now();
      if (restoreCheckpoint) {
        restoreCheckpoint = false;
        restoreAutomaticState(stateKey(game));
      }
    };
    const script = document.createElement('script');
    script.src = window.EJS_pathtodata + 'loader.js';
    script.onerror = () => { loading = false; markPlaying(null); showMessage('Không tải được EmulatorJS. Kiểm tra kết nối mạng.'); };
    document.body.append(script);
  }

  function unlockAudio() {
    const contexts = new Set([window.AL?.currentCtx?.audioCtx]);
    const sources = window.EJS_emulator?.Module?.AL?.currentCtx?.sources;
    if (Array.isArray(sources)) sources.forEach(source => contexts.add(source?.gain?.context));
    for (const context of contexts) {
      if (context?.state === 'suspended' || context?.state === 'interrupted') {
        try { context.resume().catch(() => {}); } catch {}
      }
    }
  }
  function send(index, down) {
    if (index === undefined || !started) return;
    unlockAudio();
    const manager = window.EJS_emulator?.gameManager;
    if (typeof manager?.simulateInput === 'function') manager.simulateInput(0, index, down ? 1 : 0);
  }
  const held = new Set();
  const buttons = [...document.querySelectorAll('[data-control]')];
  function setButton(button, down) {
    const control = button.dataset.control;
    if (down === held.has(control)) return;
    if (down) held.add(control); else held.delete(control);
    button.classList.toggle('pressed', down);
    send((controls[active?.system] || controls.arcade)[control], down);
  }
  buttons.forEach(button => {
    button.addEventListener('pointerdown', event => {
      event.preventDefault();
      button.setPointerCapture?.(event.pointerId);
      setButton(button, true);
    });
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(type =>
      button.addEventListener(type, () => setButton(button, false)));
    button.addEventListener('keydown', event => {
      if ((event.key === ' ' || event.key === 'Enter') && !event.repeat) { event.preventDefault(); setButton(button, true); }
    });
    button.addEventListener('keyup', event => {
      if (event.key === ' ' || event.key === 'Enter') { event.preventDefault(); setButton(button, false); }
    });
  });
  const joystick = document.querySelector('#joystick');
  const knob = joystick.querySelector('.stick-knob');
  let directions = [];
  let stickPointer = null;
  function setDirections(next) {
    directions.filter(i => !next.includes(i)).forEach(i => send(i, false));
    next.filter(i => !directions.includes(i)).forEach(i => send(i, true));
    directions = next;
  }
  function moveStick(event) {
    const rect = joystick.getBoundingClientRect();
    let x = event.clientX - rect.left - rect.width / 2;
    let y = event.clientY - rect.top - rect.height / 2;
    if (matchMedia('(orientation: portrait)').matches) [x, y] = [y, -x];
    const radius = rect.width / 2;
    const length = Math.hypot(x, y);
    const scale = length ? Math.min(1, radius * .48 / length) : 1;
    knob.style.transform = 'translate(' + x * scale + 'px,' + y * scale + 'px)';
    const next = [];
    if (length > radius * .22) {
      if (Math.abs(x) > radius * .28) next.push(x < 0 ? 6 : 7);
      if (Math.abs(y) > radius * .28) next.push(y < 0 ? 4 : 5);
    }
    setDirections(next);
  }
  function releaseStick() {
    stickPointer = null;
    setDirections([]);
    knob.style.transform = '';
  }
  function releaseAll() {
    buttons.forEach(button => setButton(button, false));
    releaseStick();
  }
  joystick.addEventListener('pointerdown', event => {
    event.preventDefault();
    stickPointer = event.pointerId;
    joystick.setPointerCapture?.(event.pointerId);
    moveStick(event);
  });
  joystick.addEventListener('pointermove', event => { if (event.pointerId === stickPointer) moveStick(event); });
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(type =>
    joystick.addEventListener(type, releaseStick));
  window.addEventListener('blur', releaseAll);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) releaseAll();
    if (started) recordDiagnostic('event', document.hidden ? 'trang bị ẩn' : 'trang hiện lại');
  });
  window.addEventListener('pagehide', event => {
    if (started) recordDiagnostic('event', event.persisted ? 'pagehide (bộ đệm)' : 'pagehide');
  });
  document.addEventListener('pointerdown', unlockAudio, { capture: true, passive: true });
  document.querySelector('#open-games').addEventListener('click', openGames);
  document.querySelector('#reload-page').addEventListener('click', () => {
    if (started || loading) {
      closePanels();
      document.querySelector('#reload-panel').hidden = false;
    } else reloadPage();
  });
  function reloadPage() {
    markPlaying(null);
    location.reload();
  }
  document.querySelector('#confirm-reload').addEventListener('click', reloadPage);
  document.querySelector('#open-save').addEventListener('click', () => {
    closePanels();
    document.querySelector('#save-message').textContent = started ? '' : 'Hãy chọn game trước.';
    document.querySelector('#save-panel').hidden = false;
  });
  document.querySelectorAll('[data-close]').forEach(button =>
    button.addEventListener('click', closePanels));
  search.addEventListener('input', renderList);

  function database() {
    if (!dbPromise) dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open('game-states', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('states');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    return dbPromise;
  }
  async function stateStore(mode, value, key = stateKey(active)) {
    if (!key) throw new Error('missing game');
    const db = await database();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('states', mode);
      const store = tx.objectStore('states');
      const request = mode === 'readwrite' ? store.put(value, key) : store.get(key);
      tx.oncomplete = () => resolve(request.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  }
  async function hasCheckpoint(file) {
    if (!file) return false;
    try {
      const db = await database();
      return await new Promise((resolve, reject) => {
        const request = db.transaction('states', 'readonly').objectStore('states').count('auto:' + file);
        request.onsuccess = () => resolve(request.result > 0);
        request.onerror = () => reject(request.error);
      });
    } catch { return false; }
  }
  async function restoreAutomaticState(file) {
    try {
      const state = await stateStore('readonly', undefined, 'auto:' + file);
      if (!state || stateKey(active) !== file) throw new Error('missing checkpoint');
      await window.EJS_emulator.gameManager.loadState(state);
    } catch {
      showMessage('Không khôi phục được bản dự phòng.');
    }
  }
  async function saveAutomaticState() {
    if (!autoSaveToggle.checked || !started || document.hidden || saveBusy || !active ||
        Date.now() - lastAutoSave < 120000) return;
    const file = stateKey(active);
    const manager = window.EJS_emulator?.gameManager;
    if (typeof manager?.getState !== 'function') return;
    saveBusy = true;
    lastAutoSave = Date.now();
    try {
      const state = await manager.getState();
      if (state?.length && stateKey(active) === file) await stateStore('readwrite', state, 'auto:' + file);
    } catch { /* Một số core không hỗ trợ lưu trạng thái. */ }
    finally { saveBusy = false; }
  }
  setInterval(saveAutomaticState, 15000);
  document.querySelector('#save-state').addEventListener('click', async () => {
    const note = document.querySelector('#save-message');
    const manager = window.EJS_emulator?.gameManager;
    if (!started || !manager) { note.textContent = 'Hãy chọn game trước.'; return; }
    if (saveBusy) { note.textContent = 'Đang lưu trạng thái.'; return; }
    saveBusy = true;
    try {
      const state = await manager.getState();
      if (!state?.length) throw new Error('empty');
      await stateStore('readwrite', state);
      note.textContent = 'Đã lưu trên thiết bị này.';
    } catch { note.textContent = 'Không lưu được trạng thái cho game này.'; }
    finally { saveBusy = false; }
  });
  document.querySelector('#load-state').addEventListener('click', async () => {
    const note = document.querySelector('#save-message');
    const manager = window.EJS_emulator?.gameManager;
    if (!started || !manager) { note.textContent = 'Hãy chọn game trước.'; return; }
    try {
      const state = await stateStore('readonly');
      if (!state) { note.textContent = 'Chưa có bản lưu cho game này.'; return; }
      await manager.loadState(state);
      closePanels();
    } catch { note.textContent = 'Không tải được trạng thái đã lưu.'; }
  });

  const params = new URLSearchParams(location.search);
  const restored = makeGame(params.get('game'), params.get('system'));
  if (restored?.lightCore && params.get('core') === restored.lightCore) restored.core = restored.lightCore;
  const checkpointButton = document.querySelector('#restore-checkpoint');
  async function offerCheckpoint(file) {
    checkpointButton.hidden = true;
    if (await hasCheckpoint(file)) checkpointButton.hidden = false;
  }
  if (restored) {
    try {
      restoreCheckpoint = sessionStorage.getItem('restore-checkpoint') === restored.file;
      sessionStorage.removeItem('restore-checkpoint');
    } catch {}
  }
  checkpointButton.addEventListener('click', () => {
    if (active) {
      try { sessionStorage.setItem('restore-checkpoint', active.file); } catch { return; }
      reloadPage();
    } else if (restored) {
      restoreCheckpoint = true;
      closePanels();
      startGame(restored);
    }
  });
  function showInterruption(text) {
    if (!active) return;
    releaseAll();
    document.querySelector('#recovery-message').textContent = text;
    document.querySelectorAll('.overlay').forEach(panel => { panel.hidden = true; });
    document.querySelector('#recovery-panel').hidden = false;
    showDiagnostics();
    offerCheckpoint(stateKey(active));
  }
  document.addEventListener('webglcontextlost', event => {
    if (started && event.target instanceof HTMLCanvasElement && event.target.closest('.game-screen')) {
      recordDiagnostic('error', 'mất WebGL');
      showInterruption('Trình duyệt đã mất kết nối đồ họa. Hãy mở lại game để tiếp tục.');
    }
  }, true);
  window.addEventListener('error', event => {
    if (/out of memory|memory access out of bounds|cannot enlarge memory/i.test(event.message || '')) {
      recordDiagnostic('error', 'lỗi bộ nhớ WebAssembly');
      showInterruption('Trình giả lập gặp lỗi bộ nhớ. Hãy mở lại game để thử lại.');
    }
  });
  document.querySelector('#retry-game').addEventListener('click', () => {
    if (active) {
      markPlaying(null);
      location.reload();
    } else if (restored) {
      closePanels();
      startGame(restored);
    }
  });
  if (restored && readPlaying() === restored.file) {
    document.querySelector('#recovery-panel').hidden = false;
    const navigation = performance.getEntriesByType('navigation')[0]?.type;
    if (navigation === 'back_forward') {
      document.querySelector('#recovery-message').textContent = 'Trang đã được mở lại qua lịch sử Trở về/Tiến tới. Anh có thể mở lại game.';
    }
    showDiagnostics();
    offerCheckpoint(stateKey(restored));
  } else if (restored) {
    startGame(restored);
  }
})();
