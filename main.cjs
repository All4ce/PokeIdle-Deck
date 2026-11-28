const { readFile } = require('node:fs/promises');
const { readFileSync, writeFileSync, renameSync, mkdirSync } = require('node:fs');
const { join } = require('node:path');
const { performance } = require('node:perf_hooks');
const { cleanSnapshot, cleanRule, recordFarm, summarizeFarm } = require('./farm.cjs');
const { buyNpcItem, readGuide, readPokemonSheet, prepareHuntLink, confirmHuntLink, runPageAction } = require('./farm-actions.cjs');
const { app, BaseWindow, Menu, WebContentsView, session, dialog, ipcMain, shell, nativeImage, net } = require('electron');

const gameUrl = 'https://pokeidle.io/app';
const gameOrigin = new URL(gameUrl).origin;
const discordOrigin = 'https://discord.com';
const hubUrl = 'https://hub.invalid/';
const hubOrigin = new URL(hubUrl).origin;
const profileCount = 4;
const projectUrl = 'https://github.com/All4ce/PokeIdle-Deck';
const retryDelays = [3_000, 10_000, 30_000];
const huntCheckInterval = 120_000;
const huntSwitchInterval = 600_000;
const minimumHuntGain = 0.08;
const formatHuntGain = new Intl.NumberFormat('pt-BR', { style: 'percent', maximumFractionDigits: 1 });
const previewData = join(app.getPath('appData'), 'PokeIdle Deck 0.3');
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
  const accounts = Array.from({ length: profileCount }, (_, index) => ({
    view: null, status: 'ready', name: '', level: '', sprite: '', retries: 0,
    retryTimer: null, lastUpdate: -Infinity, fromLogin: false, farm: [],
    farmRules: Object.fromEntries(Object.entries(saved.farmRules?.[index] ?? {}).slice(0, 100)
      .filter(([key]) => key.length <= 160).map(([key, value]) => [key, cleanRule(value)])),
    huntMode: ['xp', 'gold', 'shiny', 'net'].includes(saved.huntModes?.[index]) ? saved.huntModes[index] : '',
    allowUnrankedHuntSwitch: saved.allowUnrankedHuntSwitch?.[index] === true,
    huntSignature: '', huntChecked: -Infinity, lastSwitch: -Infinity, farmTask: false,
    farmNotice: '', huntNotice: '', huntEconomy: new Map(),
  }));
  let focused = slots.values().next().value ?? null;
  let mode = saved.mode === 'grid' ? 'grid' : 'focus';
  let about = false;
  let farmOpen = false;
  let guideBusy = false;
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
        slots: [...slots], mode, autoRefresh, samples, farmRules: accounts.map((entry) => entry.farmRules),
        huntModes: accounts.map((entry) => entry.huntMode),
        allowUnrankedHuntSwitch: accounts.map((entry) => entry.allowUnrankedHuntSwitch),
        totalMs: previousTime + Math.floor(performance.now() - started),
      }));
      renameSync(settingsPath + '.tmp', settingsPath);
      return true;
    } catch (error) {
      console.error('Falha ao salvar preferências:', error.code);
      return false;
    }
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
      focused, mode, about, farmOpen, autoRefresh, layoutRevision, version: app.getVersion(), samples,
      farm: farmOpen && focused !== null ? summarizeFarm(accounts[focused].farm, accounts[focused].farmRules) : null,
      farmControls: farmOpen && focused !== null ? {
        huntMode: accounts[focused].huntMode, farmNotice: accounts[focused].farmNotice,
        allowUnrankedHuntSwitch: accounts[focused].allowUnrankedHuntSwitch,
        huntNotice: accounts[focused].huntNotice, busy: accounts[focused].farmTask,
      } : null,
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
    account.farm.length = 0;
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

  async function updateHunt(account, snapshot) {
    const mode = account.huntMode;
    const allowUnranked = account.allowUnrankedHuntSwitch;
    const level = Number(account.level);
    const timestamp = performance.now();
    let netTarget = '';
    if (mode === 'net') {
      if (!snapshot.hunt || /escolha|choose/i.test(snapshot.hunt)) {
        account.huntNotice = 'Para comparar lucro, comece uma caça e deixe o Deck medir.';
        return;
      }
      const report = summarizeFarm(account.farm, account.farmRules);
      const relevant = snapshot.items.filter(({ selected }) => selected)
        .map(({ id }) => [id, account.farmRules[id]?.observedPrice ?? account.farmRules[id]?.price ?? null])
        .sort(([left], [right]) => left.localeCompare(right));
      const configuration = JSON.stringify([level, snapshot.pokemon, snapshot.threshold, relevant]);
      if (report.durationMs < 600_000 || report.netPerHour === null) {
        account.huntNotice = 'O modo lucro precisa de pelo menos 10 minutos por caça e preços dos consumíveis usados.';
        return;
      }
      account.huntEconomy.set(snapshot.hunt, { configuration, net: report.netPerHour, at: timestamp });
      while (account.huntEconomy.size > 24) account.huntEconomy.delete(account.huntEconomy.keys().next().value);
      const candidate = [...account.huntEconomy.entries()].filter(([hunt, data]) => hunt !== snapshot.hunt &&
        data.configuration === configuration && timestamp - data.at < 3_600_000)
        .sort(([, left], [, right]) => right.net - left.net)[0];
      if (!candidate || candidate[1].net - report.netPerHour < Math.max(1, Math.abs(report.netPerHour) * 0.08)) {
        account.huntNotice = 'Caça mantida. Nenhum outro mapa medido nesta configuração tem lucro claramente maior.';
        return;
      }
      netTarget = candidate[0];
    }
    const signature = JSON.stringify([mode, allowUnranked, level, snapshot.pokemon, snapshot.hunt, netTarget]);
    if (guideBusy || !mode || !level || !snapshot.pokemon || account.huntSignature === signature ||
        timestamp - account.huntChecked < huntCheckInterval || timestamp - account.lastSwitch < huntSwitchInterval) return;
    account.huntChecked = timestamp;
    account.farmTask = true;
    guideBusy = true;
    account.huntNotice = 'Consultando o /hunt…';
    publish();
    const contents = account.view.webContents;
    let guide;
    try {
      const sheet = await runPageAction(contents, readPokemonSheet);
      if (!sheet) {
        account.huntNotice = 'Aguardando a ficha do Pokémon ativo e a interface livre.';
        return;
      }
      guide = createView(session.fromPartition('farm-guide'), { backgroundThrottling: false });
      guide.webContents.on('will-navigate', (event) => event.preventDefault());
      guide.webContents.on('will-redirect', (event) => {
        if (event.isMainFrame) event.preventDefault();
      });
      await guide.webContents.loadURL('https://pokeidleguide.io/#hunt');
      const result = await runPageAction(guide.webContents, readGuide, {
        sheet, level, goal: mode === 'net' ? 'gold' : mode, current: snapshot.hunt, target: netTarget,
      });
      if (!result?.name || typeof result.name !== 'string') {
        account.huntNotice = 'O guia ainda não devolveu uma recomendação verificável.';
        return;
      }
      const recommendationIsCurrent = () => {
        const latest = account.farm.at(-1);
        return account.view?.webContents === contents && account.huntMode === mode && Number(account.level) === level &&
          account.allowUnrankedHuntSwitch === allowUnranked && latest?.pokemon === snapshot.pokemon && latest?.hunt === snapshot.hunt;
      };
      if (!recommendationIsCurrent()) return;
      const missingFallback = mode !== 'net' && allowUnranked && result.comparison === 'missing';
      if (mode !== 'net' && result.currentRank === 1) {
        account.huntSignature = signature;
        account.huntNotice = `Caça mantida: ${result.name} continua em primeiro no /hunt.`;
      } else if (mode !== 'net' && result.comparison === 'compared' && result.gain < minimumHuntGain - 1e-9) {
        account.huntSignature = signature;
        account.huntNotice = `Caça mantida: ${result.name} tem ganho estimado de ${formatHuntGain.format(result.gain)}. O mínimo para trocar é 8%.`;
      } else if (mode !== 'net' && !missingFallback && !['compared', 'no-current'].includes(result.comparison)) {
        const reasons = {
          missing: 'A caça atual não apareceu no ranking.',
          ambiguous: 'O ranking retornou mais de uma opção para a caça atual.',
          unreadable: 'O guia não mostrou taxas comparáveis para as duas caças.',
        };
        account.huntNotice = `Sugestão: ${result.name}. ${reasons[result.comparison] ?? 'Comparação indisponível.'} Nova tentativa em até cerca de 2 min.`;
      } else if (result.catalogStatus !== 'ready') {
        const cause = result.catalogStatus === 'unavailable'
          ? 'O catálogo de caças do guia está indisponível ou provisório.'
          : 'O guia não forneceu um destino único para esse nome, região e nível.';
        account.huntNotice = `Sugestão: ${result.name}. ${cause} O Deck tentará de novo.`;
      } else {
        const destination = await runPageAction(contents, prepareHuntLink, {
          slug: result.slug, level: result.level, trainerLevel: level,
          current: snapshot.hunt, knownCurrent: result.knownCurrent,
        });
        if (!recommendationIsCurrent()) return;
        if (destination?.status !== 'ready' || typeof destination.slug !== 'string' ||
            !/^[a-z0-9][a-z0-9_-]{0,79}$/.test(destination.slug)) {
          const reasons = {
            busy: 'Aguardando a tela principal de uma caça comum, sem janelas abertas.',
            locked: 'Seu nível ainda não libera o destino.',
            'unknown-map': 'O identificador ou o nível do destino é inválido.',
          };
          account.huntNotice = `Sugestão: ${result.name}. ${reasons[destination?.status] ?? reasons['unknown-map']}`;
          return;
        }
        const url = new URL(gameUrl);
        url.searchParams.set('hunt', destination.slug);
        account.lastSwitch = performance.now();
        account.huntNotice = `Abrindo ${result.name} pelo atalho do jogo…`;
        publish();
        await contents.loadURL(url.href);
        const switched = await runPageAction(contents, confirmHuntLink, {
          name: result.name, level: result.level, slug: destination.slug,
        });
        if (switched) account.huntSignature = signature;
        account.huntNotice = switched
          ? missingFallback
            ? `Caça alterada para ${result.name}. A caça anterior não constava no ranking.`
            : `Caça alterada para ${result.name} por ${mode === 'net' ? 'lucro medido' : 'ranking do /hunt'}.`
          : `Sugestão: ${result.name}. O jogo não confirmou o destino após a recarga.`;
      }
    } catch {
      account.huntNotice = 'O /hunt ou o mapa do jogo não respondeu. Nenhuma troca foi confirmada.';
    } finally {
      if (guide && !guide.webContents.isDestroyed()) guide.webContents.close();
      guideBusy = false;
      account.farmTask = false;
      publish();
    }
  }

  async function updateFarm(account, snapshot) {
    if (account.farmTask || !account.view) return;
    let rearmed = false;
    for (const item of snapshot.items) {
      const rule = account.farmRules[item.id];
      if (rule?.enabled && !rule.armed && !rule.uncertain && !rule.blocked && item.count >= rule.minimum) {
        rule.armed = true;
        rearmed = true;
      }
    }
    if (rearmed && !save()) return;
    const item = snapshot.items.find((entry) => {
      const rule = account.farmRules[entry.id];
      return rule?.enabled && rule.armed && !rule.uncertain && !rule.blocked && entry.count < rule.minimum &&
        snapshot.gold !== null && snapshot.gold > rule.reserve && snapshot.gold >= (rule.waitForGold ?? 0);
    });
    if (!item) {
      await updateHunt(account, snapshot);
      return;
    }
    const rule = account.farmRules[item.id];
    const contents = account.view.webContents;
    account.farmTask = true;
    rule.armed = false;
    rule.uncertain = true;
    try {
      if (!save()) {
        rule.armed = true;
        rule.uncertain = false;
        account.farmNotice = 'Configuração não gravada. Compra não iniciada.';
        return;
      }
      const result = await runPageAction(contents, buyNpcItem, {
        item, lot: rule.lot, price: rule.price, reserve: rule.reserve, minimum: rule.minimum,
      });
      if (account.farmRules[item.id] !== rule) return;
      if (Number.isSafeInteger(result?.actualPrice) && result.actualPrice > 0) rule.observedPrice = result.actualPrice;
      rule.uncertain = result?.status === 'unconfirmed' || !result;
      if (result?.status === 'busy' || result?.status === 'enough') rule.armed = true;
      if (result?.status === 'funds') {
        rule.armed = true;
        rule.waitForGold = Math.max(snapshot.gold + 1, rule.reserve + result.actualPrice * rule.lot);
      }
      if (result?.status === 'price' || result?.status === 'unavailable') rule.blocked = result.status;
      if (result?.status === 'bought') rule.waitForGold = null;
      const notices = {
        busy: 'Aguardando fechar as janelas do jogo.',
        enough: 'O estoque já está acima do limite de compra.',
        unavailable: 'Não consegui identificar o item ou validar o botão de compra.',
        price: 'O preço da loja ultrapassou o limite configurado.',
        funds: 'O lote ultrapassa o saldo disponível ou a reserva mínima.',
        unconfirmed: 'Compra sem confirmação. Confira a mochila antes de reativar.',
      };
      account.farmNotice = result?.status === 'bought'
        ? `+ ${rule.lot} ${item.name} · ${result.actualPrice * rule.lot} ouro · estoque observado ${result.after}`
        : notices[result?.status] ?? notices.unconfirmed;
    } catch {
      account.farmNotice = 'Compra sem confirmação. Confira a mochila antes de reativar.';
    } finally {
      save();
      account.farmTask = false;
      publish();
    }
  }

  async function readShopPrices(account) {
    if (account.farmTask || !account.view || account.status !== 'active') return;
    account.farmTask = true;
    account.farmNotice = 'Lendo a loja de itens…';
    const contents = account.view.webContents;
    publish();
    try {
      const result = await runPageAction(contents, buyNpcItem, { lookup: true });
      let quoted = 0;
      for (const entry of result?.entries ?? []) {
        const item = account.farm.at(-1)?.items.find(({ kind, name }) => kind === entry.kind && name === entry.name);
        if (!item) continue;
        const rule = cleanRule(account.farmRules[item.id]);
        rule.observedPrice = entry.amountGold;
        rule.healing ??= entry.healing;
        rule.healingPct = entry.healingPct;
        account.farmRules[item.id] = cleanRule(rule);
        quoted++;
      }
      account.farmNotice = quoted ? `Preços da loja atualizados para ${quoted} itens.`
        : 'Feche as janelas do jogo e tente ler os preços novamente.';
      save();
    } catch {
      account.farmNotice = 'A loja não respondeu à leitura de preços.';
    } finally {
      account.farmTask = false;
      publish();
    }
  }

  function gameEvent(event, kind, payload) {
    const id = accounts.findIndex(({ view }) => view?.webContents === event.sender);
    if (id < 0 || !fromMainFrame(event, event.sender, gameOrigin)) return;
    const account = accounts[id];
    if (kind === 'farm') {
      const snapshot = cleanSnapshot(payload);
      if (account.status === 'active' && snapshot) {
        recordFarm(account.farm, snapshot, performance.now());
        void updateFarm(account, snapshot).catch(() => {});
      }
      return;
    }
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
      account.farm.length = 0;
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
      const cell = !about && !farmOpen && slots.has(id) && (mode === 'grid' || focused === id)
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
      farmOpen = false;
      about = !about;
    } else if (action === 'farm') {
      about = false;
      farmOpen = !farmOpen;
    } else if (action === 'farm-prices' && focused !== null) {
      void readShopPrices(accounts[focused]);
      return;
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
  function setFarmRule(event, id, itemId, values) {
    if (!fromMainFrame(event, toolbar.webContents, hubOrigin) || !slots.has(id)) return;
    const account = accounts[id];
    const live = account.farm.at(-1);
    if (account.farmTask || !live?.items.some(({ id: key }) => itemId === key)) return;
    const prior = account.farmRules[itemId];
    const rule = cleanRule({ ...values, observedPrice: prior?.observedPrice, healingPct: prior?.healingPct, captureHunt: live.hunt });
    rule.enabled &&= rule.minimum > 0;
    account.farmRules[itemId] = rule;
    save();
    publish();
  }
  ipcMain.on('deck-farm-rule', setFarmRule);
  function setHuntMode(event, id, mode) {
    if (!fromMainFrame(event, toolbar.webContents, hubOrigin) || !slots.has(id) ||
        !['', 'xp', 'gold', 'shiny', 'net'].includes(mode)) return;
    const account = accounts[id];
    account.huntMode = mode;
    account.huntSignature = '';
    account.huntNotice = mode ? 'Aguardando a próxima leitura da ficha.' : '';
    save();
    publish();
  }
  ipcMain.on('deck-hunt-mode', setHuntMode);
  function setUnrankedHuntSwitch(event, id, enabled) {
    if (!fromMainFrame(event, toolbar.webContents, hubOrigin) || !slots.has(id) || typeof enabled !== 'boolean') return;
    const account = accounts[id];
    if (account.allowUnrankedHuntSwitch === enabled) return;
    account.allowUnrankedHuntSwitch = enabled;
    account.huntSignature = '';
    if (account.huntMode && account.huntMode !== 'net') account.huntNotice = 'Configuração salva. Aguardando a próxima consulta ao /hunt.';
    save();
    publish();
  }
  ipcMain.on('deck-unranked-hunt-switch', setUnrankedHuntSwitch);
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
    ipcMain.removeListener('deck-farm-rule', setFarmRule);
    ipcMain.removeListener('deck-hunt-mode', setHuntMode);
    ipcMain.removeListener('deck-unranked-hunt-switch', setUnrankedHuntSwitch);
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
