// Before the app loads: the language of the loading screen (the same choice as
// src/i18n: the 語言 / Language setting, else the system's language), and its theme
// (the same as src/lib/themes) and the style of its moves (as in src/main.tsx).
(function () {
  var v = null;
  try {
    v = localStorage.getItem('eyes.lang');
  } catch (e) {}
  var sys = (navigator.languages && navigator.languages[0]) || navigator.language || 'zh';
  var en = v === 'en' || (v !== 'zh' && !/^zh\b/i.test(sys));
  document.documentElement.lang = en ? 'en' : 'zh-Hant';

  var bars = { light: '#f0ffd9', dark: '#1c2f15', glitch: '#0e1326', random: '#6f3004', mint: '#f3faf7' };
  var theme = null;
  try {
    theme = localStorage.getItem('eyes.theme');
  } catch (e) {}
  if (!Object.prototype.hasOwnProperty.call(bars, theme)) theme = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', theme);
  var meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', bars[theme]);
  try {
    var style = localStorage.getItem('eyes.motionStyle');
    if (style === 'hud' || style === 'terminal') document.documentElement.setAttribute('data-motion-style', style);
    if (localStorage.getItem('eyes.motion') === 'off') document.documentElement.setAttribute('data-motion', 'off');
  } catch (e) {}
})();
