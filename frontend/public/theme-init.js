(function () {
  try {
    var stored = localStorage.getItem('ege_theme_v1');
    var theme =
      stored === 'light' || stored === 'dark'
        ? stored
        : window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches
          ? 'dark'
          : 'light';
    var root = document.documentElement;
    root.dataset.theme = theme;
    root.classList.toggle('dark', theme === 'dark');
  } catch (e) {
    document.documentElement.dataset.theme = 'light';
  }
})();
