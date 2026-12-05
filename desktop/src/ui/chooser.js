document.querySelectorAll('[data-mode]').forEach(b => b.addEventListener('click', () => {
  window.app.choose(b.dataset.mode, document.getElementById('remember').checked);
}));
