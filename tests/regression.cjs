'use strict';
// Vom Projektstamm mit node --test tests/regression.cjs ausführen.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const read = file => fs.readFileSync(file, 'utf8').replaceAll('\r', '');
const main = read('desktop/src/main.js');
const script = read('lss-leitstelle.user.js');
function section(src, from, to) {
  const a = src.indexOf(from), b = src.indexOf(to, a + 1);
  assert.ok(a >= 0 && b > a, from);
  return src.slice(a, b);
}

test('Spieladressen und Update-Fallback', async () => {
  const ctx = { require, URL, setTimeout, clearTimeout, AbortController, SCRIPT_URL: '', script: null,
    store: { file: () => 'cache' }, net: { fetch: async () => ({ ok: true, text: async () => script.slice(0, 1000) }) },
    fs: { readFileSync: file => file === 'cache' ? '' : script }, path: require('path'), __dirname };
  vm.runInNewContext(section(main, 'function gameUrl', 'function scriptVersion'), ctx);
  for (const host of ['leitstellenspiel.de', 'www.leitstellenspiel.de']) assert.ok(ctx.gameUrl(new URL('https://' + host)));
  assert.equal(ctx.gameUrl(new URL('http://leitstellenspiel.de')), false);
  assert.equal(ctx.gameUrl(new URL('https://keinleitstellenspiel.de')), false);
  assert.equal(ctx.validScript(script.replace('(function () {', '(function ( {')), false);
  await ctx.loadScript();
  assert.ok(ctx.script === script);
});

test('Zwei schnelle Notizen, sofortiges Beenden und veraltetes Kontofenster', async () => {
  const files = new Map(), module = {};
  const disk = { writeFileSync: (k,v) => files.set(k,v), renameSync: (a,b) => files.set(b,files.get(a)) };
  vm.runInNewContext(read('desktop/src/store.js'), { module, setTimeout, clearTimeout,
    require: k => k === 'electron' ? {app:{getPath:()=>'.'}} : k === 'fs' ? disk : require(k) });
  const store = module.exports, els = {};
  let id = 'A', send;
  const ctx = {store, account:()=>({id}), ipcMain:{handle:(_,fn)=>{send=fn;}},
    document:{querySelector:k=>els[k]??={value:'',addEventListener(k,f){this[k]=f;},focus(){}}},
    window:{app:{get:async()=>({account:{id,name:id}}),notesGet:async()=>({}),
      buildings:async()=>[1,2].map(id=>({id,name:'W'+id})),notesSet:async(...a)=>send(null,...a)}}};
  vm.runInNewContext(section(main,"ipcMain.handle('ui:notes-set'","ipcMain.handle('ui:install-update'"),ctx);
  await vm.runInNewContext(read('desktop/src/ui/notes.js'),ctx);
  function edit(i,v){ctx.select(i);els['#text'].value=v;return els['#text'].input();}
  const edits = [edit(1,'eins'),edit(2,'zwei')];
  store.saveSettings();
  store.saveStats();
  store.flushAll();
  await Promise.all(edits);
  assert.deepEqual(JSON.parse(files.get('notes.json')), {A:{1:'eins',2:'zwei'}});
  assert.ok(files.has('settings.json') && files.has('stats.json'));
  id = 'B';
  await edit(1,'falsch');
  assert.equal(store.notes.B, undefined);
  assert.match(els['#saved'].textContent,/fehlgeschlagen/);
});

test('Speicher voll, Wiederholung und zwei Statistikfenster', () => {
  let data = null, full = true;
  const localStorage = { getItem:()=>data, setItem(_,v){if(full) throw Error('voll'); data=v;} };
  function tab(){
    const ctx = {localStorage, CFG:{statsKeepDays:7}, window:{addEventListener(){}},
      state:{mode:'einzel'},PRIMARY_MODES:['einzel'],setInterval(){},setTimeout(){}};
    vm.runInNewContext(section(script,'function safeGet','function loadJson') +
      script.match(/function loadJson[^\n]+/)[0] + '\n' +
      section(script,'const STATS_KEY','function trackMissions'),ctx);
    return ctx;
  }
  const a=tab(), b=tab();
  a.statsAlarm(1); a.saveStats();
  assert.equal(data,null);
  full=false;
  b.statsAlarm(2); b.saveStats(); a.saveStats(); a.saveStats();
  assert.deepEqual(Object.values(JSON.parse(data).alarms),[{1:1,2:1}]);
});

test('Credits bleiben beim ursprünglichen Konto', async () => {
  let id='A';
  const ctx={store:{stats:{},saveStats(){}},account:()=>({id}),today:()=> 'heute',GAME:'',
    gameSession:()=>({fetch:async()=>({ok:true,json:async()=>({credits_user_total:123})})})};
  vm.runInNewContext(section(main,'function dayStats','async function pollCredits')+
    section(main,'async function pollCredits','\n}').concat('\n}'),ctx);
  const poll=ctx.pollCredits();
  id='B';
  await poll;
  assert.equal(ctx.store.stats.A.heute.creditsLast,123);
  assert.equal(ctx.store.stats.B,undefined);
});

test('Parallele Fahrzeugabfragen warten auf dieselbe Antwort', async () => {
  let calls = 0, finish;
  const ctx = {fetch: () => { calls++; return new Promise(resolve => {finish=resolve;}); }};
  vm.runInNewContext(section(script,'let vehiclesLoading','let buildingsLoadedAt'),ctx);
  const a = ctx.loadVehicles(), b = ctx.loadVehicles();
  assert.equal(a,b);
  assert.equal(calls,1);
  finish({ok:false,status:503});
  await a;
  const c = ctx.loadVehicles();
  assert.equal(calls,2);
  finish({ok:false,status:503});
  await c;
});
