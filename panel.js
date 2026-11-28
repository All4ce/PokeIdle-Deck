const workspace = document.querySelector('#workspace');
const tabs = document.querySelector('#accounts');
const about = document.querySelector('#about');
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
    window.deck.layout(state.layoutRevision, state.about ? [] : rectangles);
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
  const key = JSON.stringify([state.slots, state.focused, state.mode, state.about, state.layoutRevision]);
  if (key !== rendered) {
    rendered = key;
    renderWorkspace();
    sendBounds();
  }
  about.hidden = !state.about;
  workspace.style.visibility = state.about ? 'hidden' : '';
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
