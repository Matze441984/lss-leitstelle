const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const VOL = { master: 'Gesamt', notfall: 'Neuer Einsatz', verband: 'Verbandseinsatz', ktp: 'Krankentransport', sprechwunsch: 'Sprechwunsch', wecker: 'Geplanter Einsatz' };
const WINS = { dispo: 'Dispo', karte: 'Karte', einzel: 'Ein Bildschirm', gebaeude: 'Gebäude' };
let S = null, info = null;

const getPath = (o, p) => p.split('.').reduce((a, k) => (a ? a[k] : undefined), o);
function patchFor(path, value) {
  const keys = path.split('.'); const out = {}; let cur = out;
  keys.forEach((k, i) => { if (i === keys.length - 1) cur[k] = value; else { cur[k] = {}; cur = cur[k]; } });
  return out;
}
async function save(path, value) { S = await window.app.set(patchFor(path, value)); }

function bindAll() {
  document.querySelectorAll('[data-k]').forEach(el => {
    const p = el.dataset.k, v = getPath(S, p);
    if (el.type === 'checkbox') el.checked = !!v; else if (v !== undefined) el.value = v;
    if (el.__bound) return; el.__bound = true;
    el.addEventListener('change', () => save(p, el.type === 'checkbox' ? el.checked : (el.type === 'range' ? Number(el.value) : el.value)));
    if (el.type === 'range') el.addEventListener('input', () => { const o = el.parentElement.querySelector('.val'); if (o) o.textContent = el.value + ' %'; });
  });
}

function render() {
  $('#ver').textContent = `App ${info.appVersion} · Skript ${info.scriptVersion} · Account: ${info.account.name}`;
  const sel = $('[data-k="startMode"]');
  if (sel.options.length === 1) Object.entries(info.layouts).forEach(([k, l]) => sel.add(new Option(l, k)));
  $('#switchBtns').innerHTML = Object.entries(info.layouts).map(([k, l]) => `<button data-sw="${k}">${esc(l)}</button>`).join(' ');
  $('#aot').innerHTML = Object.entries(WINS).map(([k, l]) => `<label style="flex:0 0 auto"><input type="checkbox" data-k="windows.${k}.alwaysOnTop">${l}</label>`).join(' ');
  $('#vol').innerHTML = Object.entries(VOL).map(([k, l]) => `<div class="row"><label>${l}</label><input type="range" min="0" max="100" step="5" data-k="volume.${k}"><span class="val">${S.volume[k] ?? 100} %</span></div>`).join('');
  $('#notif').innerHTML = Object.entries(info.notifyLabels).map(([k, l]) => `<div class="row"><label><input type="checkbox" data-k="notify.${k}">${l}</label></div>`).join('');
  $('#acc').innerHTML = S.accounts.map(a => `<tr><td>${esc(a.name)} ${a.id === S.account ? '<span class="tag on">aktiv</span>' : ''}</td>
    <td style="text-align:right">${a.id === S.account ? '' : `<button data-accsw="${a.id}">Wechseln</button> <button class="danger" data-accrm="${a.id}">Entfernen</button>`}</td></tr>`).join('');
  $('#upd').hidden = !info.updateReady;
  document.querySelectorAll('[data-k]').forEach(el => { el.__bound = false; });
  bindAll();
}

document.addEventListener('click', async e => {
  const t = e.target.closest('button'); if (!t) return;
  if (t.dataset.sw) await window.app.choose(t.dataset.sw, false);
  else if (t.dataset.accsw) { S = await window.app.accountSwitch(t.dataset.accsw); info = await window.app.get(); render(); }
  else if (t.dataset.accrm) { if (confirm('Account entfernen? Die Anmeldung dieses Accounts wird gelöscht.')) { S = await window.app.accountRemove(t.dataset.accrm); render(); } }
  else if (t.id === 'accAdd') { const n = $('#accName').value.trim(); if (n) { S = await window.app.accountAdd(n); $('#accName').value = ''; render(); } }
  else if (t.id === 'resetWin') await window.app.resetWindows();
  else if (t.id === 'updBtn') await window.app.installUpdate();
});

window.app.onSettings(s => { S = s; bindAll(); });
(async () => { info = await window.app.get(); S = info.settings; render(); })();
