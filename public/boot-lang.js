// Before the app loads: the language of the loading screen (the same choice as
// src/i18n: the 語言 / Language setting, else the system's language).
(function () {
  var v = null;
  try {
    v = localStorage.getItem('eyes.lang');
  } catch (e) {}
  var sys = (navigator.languages && navigator.languages[0]) || navigator.language || 'zh';
  var en = v === 'en' || (v !== 'zh' && !/^zh\b/i.test(sys));
  document.documentElement.lang = en ? 'en' : 'zh-Hant';
})();
