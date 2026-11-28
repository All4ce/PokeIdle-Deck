const { readFile } = require('node:fs/promises');
const { join } = require('node:path');
const { app, BaseWindow, Menu, WebContentsView, session, dialog, ipcMain, shell } = require('electron');

const gameUrl = 'https://pokeidle.io/app';
const gameOrigin = new URL(gameUrl).origin;
const discordOrigin = 'https://discord.com';
const hubUrl = 'https://hub.invalid/';
const hubOrigin = new URL(hubUrl).origin;
const toolbarHeight = 76;
const profileCount = 4;
const assets = new Map([
  ['/', ['panel.html', 'text/html; charset=utf-8']],
  ['/panel.css', ['panel.css', 'text/css; charset=utf-8']],
  ['/panel.js', ['panel.js', 'text/javascript; charset=utf-8']],
]);

function createView(profile, preferences = {}) {
  profile.setPermissionCheckHandler(() => false);
  profile.setPermissionRequestHandler((_contents, _permission, respond) => respond(false));
  profile.on('will-download', (event) => event.preventDefault());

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

function createToolbar(selectProfile) {
  const profile = session.fromPartition('hub-toolbar');
  // The toolbar's private session serves local files and never makes network requests.
  profile.webRequest.onBeforeRequest(({ url }, respond) => {
    respond({ cancel: new URL(url).origin !== hubOrigin });
  });
  profile.protocol.handle('https', async (request) => {
    const target = new URL(request.url);
    const asset = assets.get(target.pathname);
    if (target.origin !== hubOrigin || request.method !== 'GET' || !asset) {
      return new Response(null, { status: 404 });
    }
    const [file, type] = asset;
    return new Response(await readFile(join(__dirname, file)), {
      headers: {
        'Content-Type': type,
        'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
        'X-Content-Type-Options': 'nosniff',
      },
    });
  });

  const toolbar = createView(profile, { preload: join(__dirname, 'toolbar-preload.cjs') });
  const accountUrls = Array.from({ length: profileCount }, (_, index) => `${hubUrl}conta/${index + 1}`);
  toolbar.webContents.on('will-navigate', (event) => {
    event.preventDefault();
    const index = accountUrls.indexOf(event.url);
    if (index >= 0) selectProfile(index);
  });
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
  const window = new BaseWindow({
    title: 'PokeIdle Hub',
    width: 1280,
    height: 850,
    minWidth: 680,
    minHeight: 500,
    backgroundColor: '#10151f',
    show: false,
  });
  const games = Array.from({ length: profileCount }, (_, index) => createGameView(index + 1, window));
  const toolbar = createToolbar((index) => {
    games.forEach((view, i) => view.setVisible(i === index));
  });

  function updateCharacter(event, name, level) {
    const index = games.findIndex((view) => view.webContents === event.sender);
    if (index < 0 || !event.senderFrame || event.senderFrame !== event.sender.mainFrame ||
        new URL(event.senderFrame.url).origin !== gameOrigin) return;
    if (name !== '' || level !== '') {
      if (typeof name !== 'string' || !/^[A-Za-z0-9_]{3,16}$/.test(name) ||
          typeof level !== 'string' || !/^[1-9][0-9]{0,8}$/.test(level)) return;
    }
    toolbar.webContents.send('account-label', index, name, level);
  }
  ipcMain.on('game-character', updateCharacter);

  games.forEach((view, index) => {
    view.setVisible(index === 0);
    window.contentView.addChildView(view);
  });
  window.contentView.addChildView(toolbar);

  function layout() {
    const [width, height] = window.getContentSize();
    toolbar.setBounds({ x: 0, y: 0, width, height: toolbarHeight });
    games.forEach((view) => view.setBounds({
      x: 0, y: toolbarHeight, width, height: Math.max(0, height - toolbarHeight),
    }));
  }

  window.on('resize', layout);
  window.on('closed', () => {
    ipcMain.removeListener('game-character', updateCharacter);
    for (const { webContents } of [...games, toolbar]) {
      if (!webContents.isDestroyed()) webContents.close();
    }
  });
  layout();
  await toolbar.webContents.loadURL(hubUrl);
  window.show();

  for (const [index, view] of games.entries()) {
    view.webContents.loadURL(gameUrl).catch((error) => {
      if (view.webContents.isDestroyed()) return;
      console.error(`Conta ${index + 1}:`, error.message);
      view.webContents.loadFile(join(__dirname, 'offline.html')).catch(() => {});
    });
  }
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
