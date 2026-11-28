const { readFile } = require('node:fs/promises');
const { readFileSync, writeFileSync, renameSync, mkdirSync } = require('node:fs');
const { join } = require('node:path');
const { performance } = require('node:perf_hooks');
const { app, BaseWindow, Menu, WebContentsView, session, dialog, ipcMain, shell, nativeImage, net } = require('electron');

const gameUrl = 'https://pokeidle.io/app';
const gameOrigin = new URL(gameUrl).origin;
const discordOrigin = 'https://discord.com';
const hubUrl = 'https://hub.invalid/';
const hubOrigin = new URL(hubUrl).origin;
const profileCount = 4;
const projectUrl = 'https://github.com/All4ce/PokeIdle-Deck';
const retryDelays = [3_000, 10_000, 30_000];
const previewData = join(app.getPath('appData'), 'PokeIdle Deck Preview');
mkdirSync(previewData, { recursive: true });
app.setPath('userData', previewData);
const assets = new Map([
  ['/', ['panel.html', 'text/html; charset=utf-8']],
  ['/panel.css', ['panel.css', 'text/css; charset=utf-8']],
  ['/panel.js', ['panel.js', 'text/javascript; charset=utf-8']],
  ['/mascote-referencia.png', ['mascote-referencia.png', 'image/png']],
]);

function isSprite(url) {
  try {
    const target = new URL(url);
    return target.origin === gameOrigin && !target.username && !target.password &&
      !target.search && !target.hash && /^\/(?:assets|img)\/[a-z0-9_./-]+\.(?:png|webp|gif|jpg|avif)$/i.test(target.pathname);
  } catch {
    return false;
  }
}

function isSpriteSnapshot(value) {
  return typeof value === 'string' && value.length <= 24_000 &&
    /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(value);
}

const configuredSessions = new WeakSet();
function createView(profile, preferences = {}) {
  if (!configuredSessions.has(profile)) {
    configuredSessions.add(profile);
    profile.setPermissionCheckHandler(() => false);
    profile.setPermissionRequestHandler((_contents, _permission, respond) => respond(false));
    profile.on('will-download', (event) => event.preventDefault());
  }

  const view = new WebContentsView({
    webPreferences: {
      session: profile,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: false,
      ...preferences,
    },
  });
  view.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  return view;
}

function createToolbar() {
  const profile = session.fromPartition('hub-toolbar');
  profile.webRequest.onBeforeRequest(({ url, resourceType }, respond) => {
    respond({ cancel: new URL(url).origin !== hubOrigin && !(resourceType === 'image' && isSprite(url)) });
  });
  profile.protocol.handle('https', async (request) => {
    if (isSprite(request.url)) {
      return net.fetch(request.url, {
        bypassCustomProtocolHandlers: true, credentials: 'omit', redirect: 'error',
      }).catch(() => new Response(null, { status: 404 }));
    }
    const target = new URL(request.url);
    const asset = assets.get(target.pathname);
    if (target.origin !== hubOrigin || request.method !== 'GET' || !asset) {
      return new Response(null, { status: 404 });
    }
    const [file, type] = asset;
    return new Response(await readFile(join(__dirname, file)), {
      headers: {
        'Content-Type': type,
        'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: https://pokeidle.io; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
        'Referrer-Policy': 'no-referrer',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  });

  const toolbar = createView(profile, { preload: join(__dirname, 'toolbar-preload.cjs') });
  toolbar.webContents.on('will-navigate', (event) => event.preventDefault());
  toolbar.webContents.on('will-redirect', (event) => event.preventDefault());
  return toolbar;
}

function createGameView(number, window) {
  const view = createView(session.fromPartition(`persist:pokeidle-${number}`), {
    backgroundThrottling: false,
    preload: join(__dirname, 'game-preload.cjs'),
  });
  let discordLogin = false;
  let googlePromptOpen = false;
  const restrictNavigation = (event) => {
    const { origin, pathname } = new URL(event.url);
    if (origin === gameOrigin && pathname === '/auth/google') {
      event.preventDefault();
      if (googlePromptOpen) return;
      googlePromptOpen = true;
      dialog.showMessageBox(window, {
        type: 'info',
        title: 'Login com Google',
        message: 'O Google exige um navegador externo para este login.',
        detail: 'Você pode jogar pelo navegador ou entrar com usuário e senha no Hub, se tiver uma senha do PokeIdle. A sessão do navegador fica separada da sessão do Hub.',
        buttons: ['Voltar', 'Abrir PokeIdle no navegador'],
        defaultId: 0,
        cancelId: 0,
      }).then(({ response }) => {
        if (response === 1) return shell.openExternal(gameUrl);
      }).catch(() => {
        if (!window.isDestroyed()) dialog.showErrorBox('PokeIdle Hub', 'Não foi possível abrir o navegador.');
      }).finally(() => {
        googlePromptOpen = false;
      });
      return;
    }
    if (origin === gameOrigin) {
      if (pathname === '/auth/discord') discordLogin = true;
      return;
    }
    if (!discordLogin || origin !== discordOrigin) event.preventDefault();
  };
  view.webContents.on('will-navigate', restrictNavigation);
  view.webContents.on('will-redirect', (event) => {
    if (event.isMainFrame) restrictNavigation(event);
  });
  view.webContents.on('did-navigate', (_event, url) => {
    const { origin, pathname } = new URL(url);
    if (origin === gameOrigin && pathname !== '/auth/discord') discordLogin = false;
  });
  return view;
}

async function createWindow() {
  Menu.setApplicationMenu(null);
  const settingsPath = join(previewData, 'deck.json');
  let saved = {};
  try { saved = JSON.parse(readFileSync(settingsPath, 'utf8')) ?? {}; } catch {}
  const validSlots = Array.isArray(saved.slots)
    ? saved.slots.filter((slot) => Number.isInteger(slot) && slot >= 0 && slot < profileCount)
    : [0, 1, 2, 3];
  const slots = new Set(validSlots);
  const accounts = Array.from({ length: profileCount }, () => ({
    view: null, status: 'ready', name: '', level: '', sprite: '', retries: 0,
    retryTimer: null, lastUpdate: -Infinity, fromLogin: false,
  }));
  let focused = slots.values().next().value ?? null;
  let mode = saved.mode === 'grid' ? 'grid' : 'focus';
  let about = false;
  let layoutRevision = 0;
  let autoRefresh = saved.autoRefresh !== false;
  const started = performance.now();
  const previousTime = Number.isFinite(saved.totalMs) ? Math.max(0, saved.totalMs) : 0;
  const samples = saved.samples && typeof saved.samples === 'object' ? saved.samples : {};
  const icon = nativeImage.createFromPath(join(__dirname, 'mascote-referencia.png'))
    .crop({ x: 76, y: 72, width: 234, height: 234 }).resize({ width: 64, height: 64 });
  const window = new BaseWindow({
    title: 'PokeIdle Deck',
    icon,
    width: 1280,
    height: 850,
    minWidth: 740,
    minHeight: 540,
    backgroundColor: '#14151a',
    show: false,
  });
  const toolbar = createToolbar();
  window.contentView.addChildView(toolbar);

  function save() {
    try {
      writeFileSync(settingsPath + '.tmp', JSON.stringify({
        slots: [...slots], mode, autoRefresh, samples,
        totalMs: previousTime + Math.floor(performance.now() - started),
      }));
      renameSync(settingsPath + '.tmp', settingsPath);
    } catch (error) { console.error('Falha ao salvar preferências:', error.code); }
  }

  function metrics() {
    const sessionMs = Math.floor(performance.now() - started);
    const ram = Math.round(app.getAppMetrics().reduce((sum, entry) => sum + (entry.memory.workingSetSize || 0), 0) / 1024);
    return { ram, sessionMs, totalMs: previousTime + sessionMs };
  }

  function publish(changeLayout = false) {
    if (toolbar.webContents.isDestroyed()) return;
    if (changeLayout) {
      layoutRevision++;
      accounts.forEach(({ view }) => view?.setVisible(false));
    }
    toolbar.webContents.send('deck-state', {
      slots: [...slots].sort((a, b) => a - b).map((id) => {
        const { status, name, level, sprite, view } = accounts[id];
        return { id, status, name, level, sprite, opened: Boolean(view) };
      }),
      focused, mode, about, autoRefresh, layoutRevision, version: app.getVersion(), samples,
      ...metrics(),
    });
  }

  function resizeToolbar() {
    const [width, height] = window.getContentSize();
    toolbar.setBounds({ x: 0, y: 0, width, height });
  }

  function stopRetry(account) {
    clearTimeout(account.retryTimer);
    account.retryTimer = null;
  }

  function closeView(account) {
    stopRetry(account);
    if (!account.view) return;
    const { view } = account;
    account.view = null;
    window.contentView.removeChildView(view);
    const { webContents } = view;
    if (!webContents.isDestroyed()) {
      webContents.session.flushStorageData();
      webContents.session.cookies.flushStore().catch(() => {});
      webContents.close();
    }
  }

  function scheduleRetry(id) {
    const account = accounts[id];
    if (!account.view || account.status === 'login' || account.retryTimer) return;
    if (!autoRefresh || account.retries >= retryDelays.length) {
      account.status = 'offline';
      publish();
      return;
    }
    account.status = 'retry';
    account.retryTimer = setTimeout(() => {
      account.retryTimer = null;
      loadGame(id);
    }, retryDelays[account.retries++]);
    publish();
  }

  function loadGame(id) {
    const account = accounts[id];
    const contents = account.view?.webContents;
    if (!contents || contents.isDestroyed()) return;
    account.status = 'loading';
    publish();
    contents.loadURL(gameUrl).catch((error) => {
      if (account.view?.webContents !== contents || error.code === 'ERR_ABORTED' || error.errno === -3) return;
      scheduleRetry(id);
    });
  }

  function openAccount(id) {
    const account = accounts[id];
    if (account.view) return;
    account.retries = 0;
    account.fromLogin = false;
    const view = createGameView(id + 1, window);
    account.view = view;
    view.setVisible(false);
    window.contentView.addChildView(view);
    view.webContents.on('did-fail-load', (_event, code, _description, url, mainFrame) => {
      if (account.view === view && mainFrame && code !== -3 && url.startsWith(gameUrl)) scheduleRetry(id);
    });
    view.webContents.on('render-process-gone', (_event, details) => {
      if (account.view !== view) return;
      if (details.reason === 'oom') {
        closeView(account);
        account.status = 'suspended';
        publish(true);
        return;
      }
      scheduleRetry(id);
    });
    loadGame(id);
  }

  function fromMainFrame(event, contents, origin) {
    const frame = event.senderFrame;
    return Boolean(frame?.url && event.sender === contents && frame === contents.mainFrame &&
      new URL(frame.url).origin === origin);
  }

  function gameEvent(event, kind, payload) {
    const id = accounts.findIndex(({ view }) => view?.webContents === event.sender);
    if (id < 0 || !fromMainFrame(event, event.sender, gameOrigin)) return;
    const account = accounts[id];
    if (kind === 'character' && typeof payload?.name === 'string' && typeof payload.level === 'string' &&
        /^[A-Za-z0-9_]{3,16}$/.test(payload.name) && /^[1-9][0-9]{0,8}$/.test(payload.level)) {
      account.name = payload.name;
      account.level = payload.level;
      account.sprite = typeof payload.sprite === 'string' &&
        (isSpriteSnapshot(payload.sprite) || isSprite(payload.sprite)) ? payload.sprite : '';
      account.retries = 0;
      account.fromLogin = true;
      account.status = 'active';
      stopRetry(account);
    } else if (kind === 'login') {
      account.status = 'login';
      account.name = '';
      account.level = '';
      account.sprite = '';
      account.retries = 0;
      stopRetry(account);
    } else if (kind === 'offline') {
      if (account.fromLogin) scheduleRetry(id);
      return;
    } else if (kind === 'update') {
      if (!autoRefresh || performance.now() - account.lastUpdate < 120_000) return;
      account.lastUpdate = performance.now();
      account.status = 'loading';
      event.sender.send('deck-reload-requested');
    } else {
      return;
    }
    publish();
  }

  function placeGames(event, revision, rectangles) {
    if (!fromMainFrame(event, toolbar.webContents, hubOrigin) || revision !== layoutRevision ||
        !Array.isArray(rectangles) || rectangles.length > profileCount) return;
    const [width, height] = window.getContentSize();
    accounts.forEach(({ view }, id) => {
      if (!view) return;
      const cell = !about && slots.has(id) && (mode === 'grid' || focused === id)
        ? rectangles.find((entry) => entry?.id === id) : null;
      if (!cell || ![cell.x, cell.y, cell.width, cell.height].every(Number.isInteger) ||
          cell.x < 0 || cell.y < 85 || cell.width <= 0 || cell.height <= 0 ||
          cell.x + cell.width > width || cell.y + cell.height > height - 40) {
        view.setVisible(false);
        return;
      }
      view.setBounds({ x: cell.x, y: cell.y, width: cell.width, height: cell.height });
      view.setVisible(true);
    });
  }

  function toolbarAction(event, action, id) {
    if (!fromMainFrame(event, toolbar.webContents, hubOrigin)) return;
    if (action === 'github') {
      shell.openExternal(projectUrl).catch(() => {});
      return;
    }
    const account = slots.has(id) ? accounts[id] : null;
    if (action === 'add') {
      const free = accounts.findIndex((_entry, index) => !slots.has(index));
      if (free < 0) return;
      slots.add(free);
      focused ??= free;
    } else if (action === 'remove' && account) {
      closeView(account);
      Object.assign(account, { status: 'ready', name: '', level: '', sprite: '' });
      slots.delete(id);
      if (focused === id) focused = [...slots].sort((a, b) => a - b)[0] ?? null;
      if (mode === 'focus' && focused !== null && accounts[focused].status === 'ready') openAccount(focused);
    } else if (action === 'suspend' && account?.view) {
      closeView(account);
      account.status = 'suspended';
    } else if (action === 'open' && account) {
      openAccount(id);
    } else if ((action === 'select' || action === 'focus') && account) {
      focused = id;
      if (action === 'focus') mode = 'focus';
      if (account.status === 'ready') openAccount(id);
    } else if (action === 'grid' || action === 'single') {
      mode = action === 'grid' ? 'grid' : 'focus';
    } else if (action === 'about') {
      about = !about;
    } else if (action === 'reload' && account?.view) {
      stopRetry(account);
      account.retries = 0;
      loadGame(id);
    } else if (action === 'auto') {
      autoRefresh = !autoRefresh;
      if (!autoRefresh) accounts.forEach((entry) => {
        stopRetry(entry);
        if (entry.status === 'retry') entry.status = 'offline';
      });
      else accounts.forEach((entry, index) => {
        if (entry.view) entry.view.webContents.send('deck-check-update');
        if (entry.status === 'offline') {
          entry.retries = 0;
          scheduleRetry(index);
        }
      });
    } else if (action === 'sample') {
      const opened = accounts.filter(({ view }) => view).length;
      const suspended = accounts.filter(({ status }) => status === 'suspended').length;
      const scenario = opened === 4 ? 'four' : opened === 1 && suspended === 3 ? 'suspended' : opened === 1 ? 'one' : null;
      if (!scenario) return;
      samples[scenario] = metrics().ram;
    } else {
      return;
    }
    save();
    publish(true);
  }

  ipcMain.on('deck-action', toolbarAction);
  ipcMain.on('deck-layout', placeGames);
  ipcMain.on('deck-game', gameEvent);
  window.on('resize', resizeToolbar);
  const metricTimer = setInterval(() => publish(), 5_000);
  const saveTimer = setInterval(save, 30_000);
  window.on('closed', () => {
    clearInterval(metricTimer);
    clearInterval(saveTimer);
    save();
    ipcMain.removeListener('deck-action', toolbarAction);
    ipcMain.removeListener('deck-layout', placeGames);
    ipcMain.removeListener('deck-game', gameEvent);
    accounts.forEach((account) => {
      stopRetry(account);
      const contents = account.view?.webContents;
      if (contents && !contents.isDestroyed()) contents.close();
    });
    if (!toolbar.webContents.isDestroyed()) toolbar.webContents.close();
  });
  resizeToolbar();
  await toolbar.webContents.loadURL(hubUrl);
  window.show();
  if (focused !== null) openAccount(focused);
  publish(true);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.whenReady().then(createWindow).catch((error) => {
    console.error(error);
    dialog.showErrorBox('Falha ao iniciar', 'Não foi possível abrir o PokeIdle Hub.');
    app.exit(1);
  });
  app.on('window-all-closed', () => app.quit());
}
