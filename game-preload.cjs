const { ipcRenderer } = require('electron');

if (process.isMainFrame && location.origin === 'https://pokeidle.io') {
  window.addEventListener('DOMContentLoaded', () => {
    const nameElement = document.getElementById('tr-nick');
    const levelElement = document.getElementById('tr-level');
    if (!nameElement || !levelElement) return;

    let lastLabel;
    function publishCharacter() {
      let name = nameElement.textContent.trim();
      let level = levelElement.textContent.trim();
      if (!/^[A-Za-z0-9_]{3,16}$/.test(name) || !/^[1-9][0-9]{0,8}$/.test(level) ||
          nameElement.closest('.hidden, [hidden], [aria-hidden="true"]')) {
        name = '';
        level = '';
      }
      const label = `${name}:${level}`;
      if (label === lastLabel) return;
      lastLabel = label;
      ipcRenderer.send('game-character', name, level);
    }

    const observer = new MutationObserver(publishCharacter);
    const textChanges = { childList: true, characterData: true, subtree: true };
    observer.observe(nameElement, textChanges);
    observer.observe(levelElement, textChanges);
    for (let element = nameElement; element; element = element.parentElement) {
      observer.observe(element, {
        ...(element === nameElement ? textChanges : {}),
        attributes: true,
        attributeFilter: ['class', 'hidden', 'aria-hidden'],
      });
    }
    publishCharacter();
  }, { once: true });
}
