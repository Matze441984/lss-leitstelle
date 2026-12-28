const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
let list = [], notes = {}, cur = null, accountId = null, revision = 0;

function renderList() {
  const q = $('#q').value.trim().toLowerCase(), only = $('#onlyNotes').checked;
  $('#items').innerHTML = list.filter(b => (!q || b.name.toLowerCase().includes(q)) && (!only || notes[b.id]))
    .map(b => `<div class="item ${cur && cur.id === b.id ? 'on' : ''}" data-id="${b.id}"><span>${esc(b.name)}</span>${notes[b.id] ? '<span class="dot">●</span>' : ''}</div>`).join('');
}
function select(id) {
  cur = list.find(b => String(b.id) === String(id));
  if (!cur) return;
  $('#title').textContent = cur.name;
  $('#meta').textContent = cur.soll ? `Personal ${cur.personal} / Soll ${cur.soll}` : '';
  $('#text').disabled = false;
  $('#text').value = notes[cur.id] || '';
  $('#saved').textContent = '';
  $('#text').focus();
  renderList();
}
$('#items').addEventListener('click', e => { const it = e.target.closest('.item'); if (it) select(it.dataset.id); });
$('#q').addEventListener('input', renderList);
$('#onlyNotes').addEventListener('change', renderList);
$('#text').addEventListener('input', async () => {
  if (!cur) return;
  const id = cur.id, val = $('#text').value, change = ++revision;
  if (val.trim()) notes[id] = val; else delete notes[id];
  $('#saved').textContent = 'Speichert …';
  const ok = await window.app.notesSet(accountId, id, val).catch(() => false);
  if (change !== revision) return;
  if (!ok) $('#saved').textContent = 'Speichern fehlgeschlagen';
  else if (cur && cur.id === id) $('#saved').textContent = 'Gespeichert ' + new Date().toLocaleTimeString('de-DE');
  renderList();
});
(async () => {
  const info = await window.app.get();
  accountId = info.account.id;
  $('#sub').textContent = 'Account: ' + info.account.name;
  notes = await window.app.notesGet();
  list = await window.app.buildings();
  if (!list) { $('#items').innerHTML = '<p class="hint" style="padding:10px">Wachen konnten nicht geladen werden – bitte erst im Spiel anmelden.</p>'; list = []; return; }
  renderList();
})();
