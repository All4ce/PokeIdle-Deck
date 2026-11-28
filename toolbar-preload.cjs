const { ipcRenderer } = require('electron');

ipcRenderer.on('account-label', (_event, index, name, level) => {
  const account = document.querySelectorAll('nav a')[index];
  if (!account) return;
  account.querySelector('.account-name').textContent = name || `Conta ${index + 1}`;
  account.querySelector('.account-level').textContent = level ? `Nv ${level}` : '';
  account.title = name ? `${name} · Nv ${level}` : '';
});
