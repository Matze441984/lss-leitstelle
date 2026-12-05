const q = new URLSearchParams(location.search);
const target = q.get('u') || 'https://www.leitstellenspiel.de/';
document.getElementById('err').textContent = q.get('e') || '';
let left = 10;
const go = () => { location.href = target; };
document.getElementById('retry').addEventListener('click', go);
window.addEventListener('online', go);
setInterval(() => { left -= 1; document.getElementById('sec').textContent = Math.max(left, 0); if (left <= 0) { left = 10; if (navigator.onLine) go(); } }, 1000);
