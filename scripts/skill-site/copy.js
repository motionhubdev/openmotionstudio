const root = document.documentElement;
const language = document.getElementById('language');
function display(lang) {
  root.lang = lang === 'zh' ? 'zh-CN' : 'en';
  language.textContent = lang === 'zh' ? 'English' : '中文';
}
let lang = new URLSearchParams(location.search).get('lang');
try {
  lang ||= localStorage.getItem('oms-lang');
  root.dataset.theme = localStorage.getItem('oms-theme') || 'light';
} catch { /* Storage can be disabled for local files. */ }
display(lang || (navigator.language.startsWith('zh') ? 'zh' : 'en'));
language.onclick = () => {
  const next = root.lang === 'en' ? 'zh' : 'en';
  display(next);
  try { localStorage.setItem('oms-lang', next); } catch { /* The page still switches. */ }
};
for (const button of document.querySelectorAll('pre + button')) {
  const label = button.innerHTML;
  let timer;
  button.onclick = async () => {
    const pre = button.previousElementSibling;
    const selected = pre.querySelector('[lang="' + root.lang + '"]') || pre;
    const zh = root.lang !== 'en';
    try {
      await navigator.clipboard.writeText(selected.textContent);
      button.textContent = zh ? '已复制' : 'Copied';
    } catch {
      const range = document.createRange();
      range.selectNodeContents(selected);
      getSelection().removeAllRanges();
      getSelection().addRange(range);
      button.textContent = zh ? '请按 Ctrl/Cmd + C' : 'Press Ctrl/Cmd + C';
    }
    clearTimeout(timer);
    timer = setTimeout(() => { button.innerHTML = label; }, 2200);
  };
}
