/*
 * 首帧前应用主题：普通脚本在 <head> 阻塞执行，CSP 允许同源脚本。
 * 存储键必须与 src/theme/mode.ts 的 THEME_STORAGE_KEY 保持一致。
 */
/* global window, document */
(function () {
  var KEY = 'manage-skills:theme';
  var mode = 'light';
  try {
    var preference = window.localStorage.getItem(KEY);
    if (preference === 'light' || preference === 'dark') {
      mode = preference;
    } else if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
      mode = 'dark';
    }
  } catch {
    mode = 'light';
  }
  document.documentElement.setAttribute('data-theme', mode);
})();