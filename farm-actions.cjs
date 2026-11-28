// Runs fixed, narrowly scoped actions against the game's existing controls.
async function buyNpcItem({ item, lot, price, reserve, minimum, lookup = false }) {
  const visible = (node) => node && !node.closest('.hidden, [hidden]') && node.getClientRects().length > 0;
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const find = (selector) => document.querySelector(selector);
  const amount = (value) => {
    const text = value?.trim();
    return text && /^[0-9][0-9.,\s]*$/.test(text) ? Number(text.replace(/[.,\s]/g, '')) : NaN;
  };
  const normalize = (text) => text?.trim().normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
  const stock = () => {
    const section = item.kind === 'ball' ? '#auto-ball-opts' : '#auto-potion-opts';
    const chip = [...document.querySelectorAll(`${section} .auto-chip[title]`)]
      .find((node) => normalize(node.title.split(' — ')[0]) === normalize(item.name));
    return amount(chip?.querySelector('.q')?.textContent);
  };
  if (location.origin !== 'https://pokeidle.io' || [...document.querySelectorAll('.modal')].some(visible)) {
    return { status: 'busy' };
  }
  const opener = find('button[data-modal="market"]');
  if (!visible(opener)) return { status: 'busy' };
  let opened = false;
  let submitted = false;
  try {
    opener.click();
    opened = Boolean(find('#mk-corpo'));
    if (!opened) return { status: 'busy' };
    const buyTab = find('#mk-modos button[data-aba="compra"]');
    if (!buyTab) return { status: 'unavailable' };
    if (buyTab.getAttribute('aria-selected') !== 'true') buyTab.click();
    const categoryFor = (kind) => [...document.querySelectorAll('#mk-corpo .mk-cat')].find((node) => {
      const name = normalize(node.querySelector('b')?.textContent);
      return kind === 'ball' ? ['pokebolas', 'poke balls', 'pokeballs'].includes(name) : ['pocoes', 'potions'].includes(name);
    });
    const cardPrice = (card) => {
      const priceBox = card.querySelector('.mk-pal-preco')?.cloneNode(true);
      priceBox?.querySelector('small')?.remove();
      return amount(priceBox?.textContent);
    };
    if (lookup) {
      const entries = [];
      for (const kind of ['potion', 'ball']) {
        const category = categoryFor(kind);
        if (!category) continue;
        category.click();
        const prefix = kind === 'ball' ? 'b' : 'i';
        for (const card of document.querySelectorAll(`#mk-corpo .mk-pal[data-chave^="${prefix}"]`)) {
          const name = card.querySelector('.mk-nome')?.textContent.trim();
          const details = card.querySelector('.mk-sub')?.textContent ?? '';
          const fixed = details.match(/\+\s*([\d.,]+)\s*HP/i);
          const percent = details.match(/([\d.,]+)\s*%/);
          const amountGold = cardPrice(card);
          if (name && Number.isSafeInteger(amountGold) && amountGold > 0) {
            entries.push({ kind, name, amountGold, healing: fixed ? amount(fixed[1]) : null,
              healingPct: percent ? Number(percent[1].replace(',', '.')) : null });
          }
        }
      }
      return { status: entries.length ? 'quoted' : 'unavailable', entries };
    }
    const category = categoryFor(item.kind);
    if (!category) return { status: 'unavailable' };
    category.click();
    const prefix = item.kind === 'ball' ? 'b' : 'i';
    const cards = [...document.querySelectorAll(`#mk-corpo .mk-pal[data-chave^="${prefix}"]`)]
      .filter((node) => normalize(node.querySelector('.mk-nome')?.textContent) === normalize(item.name));
    if (cards.length !== 1) return { status: 'unavailable' };
    const card = cards[0];
    const actualPrice = cardPrice(card);
    const gold = amount(find('#tr-gold')?.textContent);
    const before = stock();
    const quantity = card.querySelector('.mk-qtd input[type="number"]');
    const buy = card.querySelector('button.mk-pal-comprar');
    if (!Number.isSafeInteger(actualPrice) || actualPrice < 1 || !Number.isSafeInteger(gold) ||
        !Number.isSafeInteger(before) || !quantity || !visible(buy)) return { status: 'unavailable' };
    if (before >= minimum) return { status: 'enough' };
    if (price !== null && actualPrice > price) return { status: 'price', actualPrice };
    if (gold - actualPrice * lot < reserve || lot > Number(quantity.max)) return { status: 'funds', actualPrice };
    quantity.value = String(lot);
    quantity.dispatchEvent(new Event('input', { bubbles: true }));
    if (buy.disabled || !buy.isConnected || Number(quantity.value) !== lot) return { status: 'unavailable' };
    submitted = true;
    buy.click();
    for (let attempt = 0; attempt < 20; attempt++) {
      await wait(250);
      const after = stock();
      if (after > before && after <= before + lot) return { status: 'bought', actualPrice, after };
    }
    return { status: 'unconfirmed' };
  } catch {
    return { status: submitted ? 'unconfirmed' : 'unavailable' };
  } finally {
    if (opened && find('#mk-corpo') && visible(find('#modal'))) find('#modal-fechar')?.click();
  }
}

async function readGuide({ sheet, level, goal, current, target }) {
  if (location.origin !== 'https://pokeidleguide.io' || location.hash !== '#hunt') return null;
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const find = (selector) => document.querySelector(selector);
  for (let attempt = 0; !find('#ph-ficha') && attempt < 40; attempt++) await wait(250);
  const input = find('#ph-ficha');
  const levelInput = find('#ph-nivel');
  if (!input || !levelInput) return null;
  const unlocked = find('[data-pref="soLiberadas"]');
  if (!unlocked) return null;
  if (!unlocked.checked) unlocked.click();
  const mode = [...document.querySelectorAll('#hunt-app button')].find((node) =>
    node.textContent.trim().toLowerCase() === ({ xp: 'xp/h', gold: 'ouro/h', shiny: 'shiny/h' })[goal]);
  if (!mode) return null;
  mode.click();
  input.value = sheet;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  levelInput.value = String(level);
  levelInput.dispatchEvent(new Event('input', { bubbles: true }));
  const nameOf = (row) => row.querySelector('.xpc-hunt-texto b')?.textContent.trim();
  const bareName = (text) => text.trim().split(/\s+[·—–-]\s+/)[0]
    .normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
  const mapLevel = (text) => {
    const match = text.match(/(?:nível|level|nv\.?|lv\.?)\s*([0-9][\d.,]*)/i);
    return match ? Number(match[1].replace(/[.,]/g, '')) : null;
  };
  function catalogMatch(hunts, name, level, regionText = '') {
    const matches = hunts.filter((hunt) => hunt && typeof hunt.nome === 'string' &&
      bareName(hunt.nome) === bareName(name) && Number.isSafeInteger(hunt.nivel) && hunt.nivel === level &&
      typeof hunt.regiao === 'string' && /^[a-z0-9][a-z0-9_-]{0,79}$/.test(hunt.regiao) &&
      typeof hunt.slug === 'string' && /^[a-z0-9][a-z0-9_-]{0,79}$/.test(hunt.slug));
    const regionWords = regionText.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().match(/[a-z0-9_-]+/g) ?? [];
    const regional = matches.filter(({ regiao }) => regionWords.includes(regiao));
    if (regional.length === 1) return regional[0];
    if (!regional.length && matches.length === 1) return matches[0];
    return null;
  }
  let catalogRequest;
  async function attachCatalog(result, rankDetails) {
    catalogRequest ??= fetch('/data/jogo/hunts.json', {
      credentials: 'omit', redirect: 'error', cache: 'no-cache', signal: AbortSignal.timeout(5000),
    }).then((response) => response.ok ? response.json() : null).catch(() => null);
    const catalog = await catalogRequest;
    if (catalog?.provisorio !== false || !Array.isArray(catalog.hunts)) return { ...result, catalogStatus: 'unavailable' };
    const destination = catalogMatch(catalog.hunts, result.name, result.level, rankDetails);
    if (!destination) return { ...result, catalogStatus: 'unknown-map' };
    const currentLevel = mapLevel(current);
    const knownCurrent = currentLevel !== null && catalog.hunts.some((hunt) => hunt &&
      typeof hunt.nome === 'string' && bareName(hunt.nome) === bareName(current) && hunt.nivel === currentLevel);
    return { ...result, catalogStatus: 'ready', region: destination.regiao, slug: destination.slug, knownCurrent };
  }
  const findHunt = (rows, text) => {
    const sameName = rows.filter((row) => bareName(nameOf(row)) === bareName(text));
    const level = mapLevel(text);
    return level === null ? sameName : sameName.filter((row) =>
      mapLevel(row.querySelector('.xpc-hunt-texto small')?.innerText ?? '') === level);
  };
  const rate = (row) => {
    const text = row?.cells[2]?.textContent.trim().toLowerCase() ?? '';
    if (goal === 'shiny') {
      const durations = [...text.matchAll(/([\d.,]+)\s*(min|h|s|d)/g)];
      const hours = durations.reduce((sum, [, count, unit]) =>
        sum + Number(count.replace(',', '.')) * ({ min: 1 / 60, h: 1, s: 1 / 3600, d: 24 })[unit], 0);
      return hours > 0 ? 1 / hours : null;
    }
    const match = text.match(/^([\d.,]+)\s*(mil|mi|bi|k|m|b)?$/);
    if (!match) return null;
    const [, count, suffix] = match;
    const value = Number(suffix ? count.replace(',', '.') : count.replace(/[.,]/g, ''));
    return value * ({ mil: 1e3, k: 1e3, mi: 1e6, m: 1e6, bi: 1e9, b: 1e9 })[suffix || ''] || value;
  };
  const hasCurrent = Boolean(current) && !/escolha|choose/i.test(current);
  let pages = 0;
  let lastRowCount = 0;
  let fallback = null;
  for (let attempt = 0; attempt < 40; attempt++) {
    await wait(250);
    const rows = [...document.querySelectorAll('#hunt-app tbody tr')].filter((row) =>
      nameOf(row) && !row.querySelector('.ph-bloq') && !row.classList.contains('ph-inviavel'));
    if (!rows.length) continue;
    const matches = target ? findHunt(rows, target) : [rows[0]];
    const sameHunt = hasCurrent ? findHunt(rows, current) : [];
    const more = find('#ph-mais');
    if (((target && !matches.length) || (hasCurrent && !sameHunt.length)) && more && pages < 8 && rows.length > lastRowCount) {
      lastRowCount = rows.length;
      pages++;
      more.click();
      continue;
    }
    if (matches.length !== 1) {
      if (target && more && pages < 8) continue;
      return null;
    }
    const best = matches[0];
    const previous = sameHunt.length === 1 ? sameHunt[0] : null;
    const rankDetails = best.querySelector('.xpc-hunt-texto small')?.innerText ?? '';
    const topRate = rate(best);
    const currentRate = rate(previous);
    const gain = previous && Number.isFinite(topRate) && Number.isFinite(currentRate) && currentRate > 0
      ? topRate / currentRate - 1 : null;
    const result = { name: nameOf(best), level: mapLevel(rankDetails),
      currentRank: previous ? rows.indexOf(previous) + 1 : null, gain,
      comparison: !hasCurrent ? 'no-current' : sameHunt.length > 1 ? 'ambiguous' :
        !previous ? 'missing' : gain === null ? 'unreadable' : 'compared' };
    if (result.comparison === 'missing' && more && pages < 8) {
      fallback = { result, rankDetails };
      continue;
    }
    return attachCatalog(result, rankDetails);
  }
  return fallback ? attachCatalog(fallback.result, fallback.rankDetails) : null;
}

async function readPokemonSheet() {
  if (location.origin !== 'https://pokeidle.io') return null;
  const open = (node) => node && !node.closest('.hidden, [hidden]') && node.getClientRects().length > 0;
  if ([...document.querySelectorAll('.modal')].some(open)) return null;
  const active = document.querySelector('#ativo-card:not(.vazio)');
  const clipboard = navigator.clipboard;
  if (!active || !clipboard || typeof clipboard.writeText !== 'function') return null;
  active.click();
  const button = document.querySelector('#fi-gpt');
  if (!button) {
    if (open(document.querySelector('#ficha'))) document.querySelector('#ficha-fechar')?.click();
    return null;
  }
  const original = Object.getOwnPropertyDescriptor(clipboard, 'writeText');
  let captured = null;
  try {
    Object.defineProperty(clipboard, 'writeText', { configurable: true, value: async (text) => { captured = text; } });
    button.onclick?.();
    return typeof captured === 'string' && captured.length <= 32_000 ? captured : null;
  } finally {
    if (original) Object.defineProperty(clipboard, 'writeText', original);
    else delete clipboard.writeText;
    document.querySelector('#ficha-fechar')?.click();
  }
}

function prepareHuntLink({ slug, level, trainerLevel, current, knownCurrent }) {
  if (location.origin !== 'https://pokeidle.io' || location.pathname !== '/app') return { status: 'busy' };
  const hud = () => document.querySelector('#hud-hunt')?.textContent.trim();
  const activeModal = () => [...document.querySelectorAll('.modal')].some((node) =>
    !node.closest('.hidden, [hidden]') && node.getClientRects().length > 0);
  if ((!knownCurrent && !/^(?:escolha um mapa|choose a map)/i.test(current)) || hud() !== current || activeModal() ||
      Number(document.querySelector('#tr-level')?.textContent.replace(/[.,\s]/g, '')) !== trainerLevel) {
    return { status: 'busy' };
  }
  if (!Number.isSafeInteger(level) || level < 1 || !/^[a-z0-9][a-z0-9_-]{0,79}$/.test(slug)) return { status: 'unknown-map' };
  if (level > trainerLevel) return { status: 'locked' };
  return { status: 'ready', slug };
}

async function confirmHuntLink({ name, level, slug }) {
  const url = new URL(location.href);
  if (url.origin !== 'https://pokeidle.io' || url.pathname !== '/app') return false;
  const normalize = (text) => text.trim().normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
  try {
    for (let attempt = 0; attempt < 50; attempt++) {
      const hunt = document.querySelector('#hud-hunt')?.textContent.trim() ?? '';
      const shownName = hunt.split(/\s+[·—–-]\s+/)[0];
      const shownLevel = hunt.match(/(?:nível|level|nv\.?|lv\.?)\s*([\d.,]+)/i)?.[1];
      if (normalize(shownName) === normalize(name) && shownLevel &&
          Number(shownLevel.replace(/[.,]/g, '')) === level) return true;
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
    return false;
  } finally {
    const current = new URL(location.href);
    if (current.origin === url.origin && current.pathname === url.pathname && current.searchParams.get('hunt') === slug) {
      current.searchParams.delete('hunt');
      history.replaceState(history.state, '', current.href);
    }
  }
}

function runPageAction(contents, action, options) {
  return contents.executeJavaScript(`(${action.toString()})(${JSON.stringify(options ?? null)})`);
}

module.exports = { buyNpcItem, readGuide, readPokemonSheet, prepareHuntLink, confirmHuntLink, runPageAction };
