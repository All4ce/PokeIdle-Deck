const accounts = document.querySelectorAll('nav a');

for (const account of accounts) {
  account.addEventListener('click', (event) => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    document.querySelector('[aria-current]').removeAttribute('aria-current');
    account.setAttribute('aria-current', 'true');
  });
}
