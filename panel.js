const workspace = document.querySelector('#workspace');
const tabs = document.querySelector('#accounts');
const about = document.querySelector('#about');
const farmPanel = document.querySelector('#farm');
const farmForm = document.querySelector('#farm-rule');
const farmInventory = document.querySelector('#farm-inventory');
const huntMode = document.querySelector('#farm-hunt-mode');
const huntFallback = document.querySelector('#farm-hunt-fallback');
const formatGold = new Intl.NumberFormat('pt-BR');
const formatRatio = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });
let editedItem;
let farmTableKey;
const addButton = document.querySelector('[data-action="add"]');
const labels = {
  ready: 'Pronta para abrir', loading: 'Carregando', active: 'Conectada',
  login: 'Login necessário', suspended: 'Suspensa', retry: 'Reconectando', offline: 'Sem conexão',
};
let state;
let rendered;
let boundsFrame;
let measuredAt;

function text(tag, content, className) {
  const element = document.createElement(tag);
  element.textContent = content;
  if (className) element.className = className;
  return element;
}

function button(label, action, id, title = label) {
  const element = text('button', label);
  element.dataset.action = action;
  if (id !== undefined) element.dataset.id = id;
  element.title = title;
  element.setAttribute('aria-label', title);
  return element;
}

function addIdentity(element, account) {
  if (account.sprite) {
    const sprite = document.createElement('img');
    sprite.className = 'sprite';
    sprite.alt = '';
    sprite.referrerPolicy = 'no-referrer';
    sprite.src = account.sprite;
    sprite.addEventListener('error', () => sprite.remove(), { once: true });
    element.append(sprite);
  }
  const label = account.name || `Conta ${account.id + 1}`;
  element.append(text('span', label, 'account-name'));
  if (account.level) element.append(text('span', `Nv ${account.level}`, 'level'));
}

function card(account) {
  const wrapper = text('article', '', account.id === state.focused ? 'card selected' : 'card');
  const header = text('header', '', 'card-head');
  addIdentity(header, account);
  header.append(text('span', labels[account.status], 'status'));
  if (state.mode === 'grid') header.append(button('Foco', 'focus', account.id));
  if (account.opened) {
    header.append(button('Suspender', 'suspend', account.id));
  }
  const stage = text('div', '', 'stage');
  if (account.opened && ['active', 'login', 'loading'].includes(account.status)) {
    stage.dataset.stage = account.id;
    stage.append(text('p', labels[account.status]));
  } else if (account.status === 'offline') {
    stage.append(text('p', 'A conexão com o jogo foi interrompida.'), button('Tentar novamente', 'reload', account.id));
  } else if (account.status === 'retry') {
    stage.append(text('p', 'Aguardando nova tentativa de conexão…'), button('Tentar agora', 'reload', account.id));
  } else if (account.status === 'suspended') {
    stage.append(text('p', 'Esta conta está suspensa.'), button('Reativar', 'open', account.id));
  } else {
    stage.append(button('Abrir conta', 'open', account.id));
  }
  wrapper.append(header, stage);
  return wrapper;
}

function sendBounds() {
  cancelAnimationFrame(boundsFrame);
  boundsFrame = requestAnimationFrame(() => {
    if (!state) return;
    const rectangles = Array.from(workspace.querySelectorAll('[data-stage]'), (element) => {
      const rect = element.getBoundingClientRect();
      const x = Math.ceil(rect.left);
      const y = Math.ceil(rect.top);
      return {
        id: Number(element.dataset.stage),
        x, y, width: Math.floor(rect.right) - x, height: Math.floor(rect.bottom) - y,
      };
    });
    window.deck.layout(state.layoutRevision, state.about || state.farmOpen ? [] : rectangles);
  });
}

function renderWorkspace() {
  const previous = document.activeElement?.closest('button[data-action]');
  const focusKey = previous && [previous.dataset.action, previous.dataset.id];
  tabs.replaceChildren(...state.slots.map((account) => {
    const tab = text('div', '', 'tab');
    const title = account.name || `Conta ${account.id + 1}`;
    const select = button('', 'select', account.id, `${title}, ${labels[account.status]}`);
    select.className = 'select';
    if (state.focused === account.id) select.setAttribute('aria-current', 'true');
    addIdentity(select, account);
    const remove = button('×', 'remove', account.id, `Remover ${title}`);
    remove.className = 'remove';
    tab.append(select, remove);
    return tab;
  }));
  const visible = state.mode === 'grid' ? state.slots : state.slots.filter(({ id }) => id === state.focused);
  workspace.classList.toggle('grid', state.mode === 'grid');
  workspace.replaceChildren(...visible.map(card));
  if (!visible.length) workspace.append(text('div', 'Use o botão + para adicionar uma conta.', 'stage'));
  if (focusKey && !document.contains(previous)) {
    [...document.querySelectorAll('button[data-action]')].find((element) =>
      element.dataset.action === focusKey[0] && element.dataset.id === focusKey[1])?.focus({ preventScroll: true });
  }
}

function duration(ms) {
  const minutes = Math.floor(ms / 60_000);
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}min`;
}

function showClock() {
  if (!state) return;
  const elapsed = performance.now() - measuredAt;
  document.querySelector('#clock').textContent =
    `Aberto ${duration(state.sessionMs + elapsed)} · Total ${duration(state.totalMs + elapsed)}`;
}

function closeFarmForm() {
  editedItem = undefined;
  farmForm.hidden = true;
}

function editFarmRule(item) {
  editedItem = { account: state.focused, item: item.id };
  document.querySelector('#farm-item-name').textContent = item.name;
  for (const key of ['minimum', 'lot', 'price', 'reserve', 'healing', 'capturePct']) {
    farmForm.elements.namedItem(key).value = item.rule[key] ?? '';
  }
  farmForm.elements.namedItem('enabled').checked = item.rule.enabled && !item.rule.uncertain;
  document.querySelector('#farm-healing-label').hidden = item.kind !== 'potion';
  document.querySelector('#farm-capture-label').hidden = item.kind !== 'ball';
  farmForm.hidden = false;
  showFarmRuleExample();
  farmForm.elements.namedItem('minimum').focus();
}

function renderFarm() {
  const report = state.farm;
  const context = document.querySelector('#farm-context');
  const rates = document.querySelector('#farm-rates');
  const recommendation = document.querySelector('#farm-potion');
  const ballRecommendation = document.querySelector('#farm-ball');
  const controls = state.farmControls;
  huntMode.value = controls?.huntMode ?? '';
  huntMode.disabled = state.focused === null;
  huntFallback.checked = controls?.allowUnrankedHuntSwitch === true;
  huntFallback.disabled = huntMode.disabled || !['xp', 'gold', 'shiny'].includes(huntMode.value);
  const saveRule = farmForm.querySelector('button[type="submit"]');
  saveRule.disabled = Boolean(controls?.busy);
  document.querySelector('[data-action="farm-prices"]').disabled = !report || Boolean(controls?.busy);
  document.querySelector('#farm-hunt-notice').textContent = controls?.huntNotice ?? '';
  document.querySelector('#farm-buy-notice').textContent = controls?.farmNotice ?? '';
  if (editedItem && (editedItem.account !== state.focused || !report?.items.some(({ id }) => id === editedItem.item))) closeFarmForm();
  if (!report) {
    context.textContent = 'Entre em uma conta e aguarde a primeira leitura do jogo.';
    rates.replaceChildren();
    recommendation.textContent = '';
    ballRecommendation.textContent = '';
    farmInventory.replaceChildren();
    farmTableKey = undefined;
    return;
  }
  const account = state.slots.find(({ id }) => id === state.focused);
  const hp = report.maxHp && report.hp !== null ? `HP ${formatGold.format(report.hp)}/${formatGold.format(report.maxHp)}` : null;
  context.textContent = [account?.name || `Conta ${state.focused + 1}`, report.pokemon, report.hunt, hp,
    report.threshold !== null ? `Cura aos ${report.threshold}%` : null].filter(Boolean).join(' · ');
  const displayRate = (value) => value === null ? '—' : `${formatGold.format(value)} ouro/h`;
  rates.replaceChildren(...[
    ['Saldo atual', report.gold === null ? '—' : `${formatGold.format(report.gold)} ouro`],
    ['Tempo observado', duration(report.durationMs)],
    ['Ouro ganho estimado', displayRate(report.goldPerHour)],
    ['Custo de consumíveis estimado', displayRate(report.costPerHour)],
    ['Lucro estimado', displayRate(report.netPerHour)],
  ].flatMap(([label, value]) => [text('dt', label), text('dd', value)]));

  const potion = report.items.filter(({ goldPerUsefulHp }) => goldPerUsefulHp !== null)
    .sort((a, b) => a.goldPerUsefulHp - b.goldPerUsefulHp)[0];
  recommendation.textContent = potion
    ? `Menor custo teórico por HP recuperado: ${potion.name} (${formatRatio.format(potion.goldPerUsefulHp)} ouro/HP ao atingir o limite). O ritmo de dano também influencia a escolha.`
    : 'Para comparar poções, configure preço e cura de cada uma. As taxas por hora aparecem após dois minutos de observação.';
  const ball = report.items.filter(({ goldPerCapture }) => goldPerCapture !== null)
    .sort((a, b) => a.goldPerCapture - b.goldPerCapture)[0];
  ballRecommendation.textContent = ball
    ? `Menor custo estimado por captura: ${ball.name} (${formatRatio.format(ball.goldPerCapture)} ouro)${ball.capturesPerHour === null
      ? '' : ` · ${formatRatio.format(ball.capturesPerHour)} capturas/h no ritmo observado`}. Usa as chances informadas para esta caça.`
    : 'Para comparar Pokébolas, informe o preço e a chance estimada de captura de cada uma na caça atual.';

  const key = JSON.stringify(report.items);
  if (key === farmTableKey) return;
  farmTableKey = key;
  const table = document.createElement('table');
  const heading = table.createTHead().insertRow();
  for (const label of ['Item', 'Estoque', 'Queda/h', 'Regra de lote', 'Teto do lote', 'Situação', '']) heading.append(text('th', label));
  const body = table.createTBody();
  for (const item of report.items) {
    const row = body.insertRow();
    const { minimum, lot, price, observedPrice, armed, enabled, uncertain, reserve, waitForGold, blocked } = item.rule;
    let status = 'Aguardando compra';
    if (uncertain) status = 'Conferir compra';
    else if (!enabled) status = 'Desligada';
    else if (blocked) status = blocked === 'price' ? 'Rever teto de preço' : 'Rever item';
    else if (!armed) status = 'Aguardando novo ciclo';
    else if (item.count >= minimum) status = 'Estoque suficiente';
    else if (report.gold !== null && (report.gold <= reserve || report.gold < (waitForGold ?? 0))) status = 'Saldo insuficiente';
    for (const value of [
      `${item.name}${item.selected ? ' · selecionado' : ''}`,
      formatGold.format(item.count),
      item.consumedPerHour === null ? '—' : formatGold.format(item.consumedPerHour),
      item.count < minimum ? `Abaixo de ${formatGold.format(minimum)} · +${formatGold.format(lot)}` :
        `+ ${formatGold.format(lot)} abaixo de ${formatGold.format(minimum)}`,
      price !== null ? `${formatGold.format(price * lot)} ouro` : observedPrice !== null
        ? `Último preço: ${formatGold.format(observedPrice * lot)} ouro` : 'Preço da loja',
      status,
    ]) row.append(text('td', value));
    const configure = text('button', 'Configurar');
    configure.addEventListener('click', () => editFarmRule(item));
    row.insertCell().append(configure);
  }
  farmInventory.replaceChildren(report.items.length ? table : text('p', 'Aguardando o jogo exibir os consumíveis.'));
}

function showFarmRuleExample() {
  const { minimum, lot } = farmForm.elements;
  const min = minimum.valueAsNumber;
  const quantity = lot.valueAsNumber;
  document.querySelector('#farm-rule-example').textContent = min > 0 && quantity > 0
    ? `Ao cair para ${formatGold.format(min - 1)}, o Deck compra +${formatGold.format(quantity)}. A próxima compra só fica disponível após o estoque voltar ao mínimo e cair novamente.`
    : '';
}

farmForm.addEventListener('input', showFarmRuleExample);
huntMode.addEventListener('change', () => {
  if (state.focused !== null) window.deck.setHuntMode(state.focused, huntMode.value);
});
huntFallback.addEventListener('change', () => {
  if (state.focused !== null) window.deck.setUnrankedHuntSwitch(state.focused, huntFallback.checked);
});
farmForm.addEventListener('submit', (event) => {
  event.preventDefault();
  if (!editedItem || !farmForm.reportValidity()) return;
  const values = Object.fromEntries(['minimum', 'lot', 'price', 'healing', 'reserve', 'capturePct'].map((name) => {
    const input = farmForm.elements.namedItem(name);
    return [name, Number.isFinite(input.valueAsNumber) ? input.valueAsNumber : null];
  }));
  values.enabled = farmForm.elements.namedItem('enabled').checked;
  window.deck.saveFarmRule(editedItem.account, editedItem.item, values);
  closeFarmForm();
});
document.querySelector('#farm-cancel').addEventListener('click', closeFarmForm);

document.addEventListener('click', (event) => {
  const control = event.target.closest('button[data-action]');
  if (control && !control.disabled) {
    window.deck.action(control.dataset.action, control.dataset.id === undefined ? undefined : Number(control.dataset.id));
  }
});
new ResizeObserver(sendBounds).observe(workspace);
setInterval(showClock, 1_000);

window.deck.listen((next) => {
  state = next;
  measuredAt = performance.now();
  const key = JSON.stringify([state.slots, state.focused, state.mode, state.about, state.farmOpen, state.layoutRevision]);
  if (key !== rendered) {
    rendered = key;
    renderWorkspace();
    sendBounds();
  }
  about.hidden = !state.about;
  farmPanel.hidden = !state.farmOpen;
  document.querySelector('.toolbar [data-action="farm"]').setAttribute('aria-pressed', state.farmOpen);
  workspace.style.visibility = state.about || state.farmOpen ? 'hidden' : '';
  if (state.farmOpen) renderFarm();
  else closeFarmForm();
  addButton.disabled = state.slots.length >= 4;
  document.querySelector('#count').textContent = `${state.slots.length}/4 contas`;
  document.querySelector('[data-action="single"]').setAttribute('aria-pressed', state.mode === 'focus');
  document.querySelector('[data-action="grid"]').setAttribute('aria-pressed', state.mode === 'grid');
  document.querySelector('#auto').setAttribute('aria-pressed', state.autoRefresh);
  document.querySelector('#version').textContent = `v${state.version}`;
  document.querySelector('#about-version').textContent = `Versão instalada ${state.version}`;
  document.querySelector('#ram').textContent = `RAM ${state.ram} MB`;
  const opened = state.slots.filter(({ opened }) => opened).length;
  document.querySelector('[data-action="sample"]').disabled = ![1, 4].includes(opened);
  document.querySelector('#samples').replaceChildren(...[
    ['one', 'Uma conta aberta'],
    ['four', 'Quatro contas abertas'],
    ['suspended', 'Uma aberta e três suspensas'],
  ].flatMap(([id, label]) => [
    text('dt', label), text('dd', Number.isFinite(state.samples[id]) ? `${state.samples[id]} MB` : '—'),
  ]));
  showClock();
});
