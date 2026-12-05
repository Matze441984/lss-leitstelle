const $ = s => document.querySelector(s);
const fmt = n => (n === null || n === undefined) ? '–' : Number(n).toLocaleString('de-DE');
const day = d => new Date(d + 'T12:00:00').toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' });
async function load() {
  const s = await window.app.summary();
  $('#sub').textContent = 'Account: ' + s.account;
  const t = s.days[0] && s.days[0].date === new Date().toLocaleDateString('sv-SE') ? s.days[0] : { new: 0, done: 0, sprech: 0, earned: null };
  $('#tEarned').textContent = fmt(t.earned); $('#tNew').textContent = fmt(t.new); $('#tDone').textContent = fmt(t.done); $('#tSprech').textContent = fmt(t.sprech);
  $('#rows').innerHTML = s.days.map(d => `<tr><td>${day(d.date)}</td><td class="num">${fmt(d.earned)}</td><td class="num">${fmt(d.new)}</td><td class="num">${fmt(d.done)}</td><td class="num">${fmt(d.sprech)}</td></tr>`).join('')
    || '<tr><td colspan="5" class="hint">Noch keine Daten – die App zählt ab jetzt mit.</td></tr>';
}
$('#refresh').addEventListener('click', async () => { await window.app.summaryRefresh(); load(); });
load();
setInterval(load, 60000);
