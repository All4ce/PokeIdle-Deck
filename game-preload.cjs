const { ipcRenderer } = require('electron');

if (process.isMainFrame && location.origin === 'https://pokeidle.io') {
  window.addEventListener('DOMContentLoaded', () => {
    const nameElement = document.getElementById('tr-nick');
    const levelElement = document.getElementById('tr-level');
    const activeCard = document.getElementById('ativo-card');
    const updateBanner = document.getElementById('aviso-versao');
    const updateButton = document.getElementById('aviso-versao-btn');
    const loginForms = Array.from(document.querySelectorAll('#portal .login-form'));
    const hidden = (node) => !node || Boolean(node.closest('.hidden, [hidden], [aria-hidden="true"]'));
    let lastCharacter = '';
    let updateVisible = false;
    let pending = false;
    let spriteKey = '';
    let spriteValue = '';
    let spriteAttempts = 0;
    let spriteTimer;

    function integerText(value) {
      const text = value?.trim();
      if (!text || !/^[0-9][0-9.,\s]*$/.test(text)) return null;
      const parsed = Number(text.replace(/[.,\s]/g, ''));
      return Number.isSafeInteger(parsed) ? parsed : null;
    }

    function reportFarm() {
      if (hidden(nameElement) || !/^[A-Za-z0-9_]{3,16}$/.test(nameElement.textContent.trim())) return;
      const items = [];
      for (const [kind, id] of [['potion', 'auto-potion-opts'], ['ball', 'auto-ball-opts']]) {
        for (const chip of document.querySelectorAll(`#${id} button.auto-chip[title]`)) {
          const count = integerText(chip.querySelector('.q')?.textContent);
          if (count !== null) items.push({ kind, name: chip.title.split(' — ')[0], count, selected: chip.classList.contains('on') });
        }
      }
      const [hp, maxHp] = (activeCard?.querySelector('.barra.hp span')?.textContent ?? '').split('/').map(integerText);
      const potionControl = document.querySelector('#auto-potion');
      const automation = potionControl?.closest('.painel');
      const threshold = automation?.querySelector('input.auto-limiar-barra[type="range"]');
      ipcRenderer.send('deck-game', 'farm', {
        items, hp, maxHp,
        pokemon: activeCard?.querySelector('.ativo-nome')?.textContent.trim() ?? '',
        gold: integerText(document.getElementById('tr-gold')?.textContent),
        hunt: document.getElementById('hud-hunt')?.textContent.trim() ?? '',
        threshold: threshold && potionControl.checked ? integerText(threshold.value) : null,
      });
    }

    function currentSprite() {
      const sprite = activeCard?.firstElementChild;
      if (!sprite || activeCard.classList.contains('vazio')) return '';
      const name = activeCard.querySelector('.ativo-nome');
      const key = [activeCard.className, ...Array.from(name?.childNodes ?? [])
        .filter((node) => !node.matches?.('.pl-lv')).map((node) => node.textContent)].join(':');
      if (key !== spriteKey) {
        spriteKey = key;
        spriteValue = '';
        spriteAttempts = 0;
        clearTimeout(spriteTimer);
        spriteTimer = null;
      }
      if (spriteValue) return spriteValue;
      const canvas = sprite.matches('canvas') ? sprite : sprite.querySelector('canvas');
      if (canvas && canvas.width > 0 && canvas.height > 0 && canvas.width <= 96 && canvas.height <= 96) {
        try {
          const pixels = canvas.getContext('2d')?.getImageData(0, 0, canvas.width, canvas.height).data;
          if (pixels?.some((value, index) => index % 4 === 3 && value > 0)) {
            spriteValue = canvas.toDataURL('image/png');
            return spriteValue;
          }
        } catch {}
        if (!spriteTimer && spriteAttempts < 6) {
          spriteAttempts++;
          spriteTimer = setTimeout(() => {
            spriteTimer = null;
            readInterface();
          }, 250);
        }
        return '';
      }
      const image = sprite.matches('img') ? sprite : sprite.querySelector('img');
      if (image) return image.currentSrc || image.src;
      return '';
    }

    function readInterface() {
      const name = nameElement?.textContent.trim() ?? '';
      const level = levelElement?.textContent.trim() ?? '';
      if (!hidden(nameElement) && /^[A-Za-z0-9_]{3,16}$/.test(name)) {
        const sprite = currentSprite();
        const signature = `${name}:${level}:${sprite}`;
        if (signature !== lastCharacter) {
          lastCharacter = signature;
          ipcRenderer.send('deck-game', 'character', { name, level, sprite });
        }
      } else if (lastCharacter !== 'login' && loginForms.some((form) => !hidden(form) && form.getClientRects().length)) {
        lastCharacter = 'login';
        spriteKey = spriteValue = '';
        ipcRenderer.send('deck-game', 'login');
      }
      if (!hidden(updateBanner) && updateButton && !updateButton.disabled) {
        if (!updateVisible) ipcRenderer.send('deck-game', 'update');
        updateVisible = true;
      } else {
        updateVisible = false;
      }
    }

    const observer = new MutationObserver(() => {
      if (pending) return;
      pending = true;
      setTimeout(() => {
        pending = false;
        readInterface();
      }, 125);
    });
    const watched = new Set([nameElement, levelElement, activeCard, updateBanner, ...loginForms].filter(Boolean));
    const ancestors = new Set();
    for (const target of watched) {
      for (let parent = target.parentElement; parent; parent = parent.parentElement) ancestors.add(parent);
    }
    for (const node of ancestors) {
      if (!watched.has(node)) observer.observe(node, { attributes: true, attributeFilter: ['class', 'hidden', 'aria-hidden'] });
    }
    for (const node of watched) observer.observe(node, {
      childList: true, subtree: true, characterData: true, attributes: true,
      attributeFilter: ['class', 'hidden', 'aria-hidden', 'src', 'srcset', 'style', 'disabled'],
    });
    ipcRenderer.on('deck-check-update', () => {
      updateVisible = false;
      readInterface();
    });
    ipcRenderer.on('deck-reload-requested', () => {
      if (!hidden(updateBanner) && updateButton && !updateButton.disabled) updateButton.click();
    });
    window.addEventListener('offline', () => ipcRenderer.send('deck-game', 'offline'));
    readInterface();
    reportFarm();
    setInterval(reportFarm, 10_000);
  }, { once: true });
}
