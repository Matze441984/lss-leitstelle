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
    gameSession:()=>({}), readGameApi:async()=>({data:{credits_user_total:123}})};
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
  const ctx = {readGameApi: () => { calls++; return new Promise((_resolve, reject) => {finish=reject;}); }};
  vm.runInNewContext(section(script,'let vehiclesLoading','let buildingsLoadedAt'),ctx);
  const a = ctx.loadVehicles(), b = ctx.loadVehicles();
  assert.equal(a,b);
  assert.equal(calls,1);
  finish(new Error('503'));
  await a;
  const c = ctx.loadVehicles();
  assert.equal(calls,2);
  finish(new Error('503'));
  await c;
});

test('Browserfenster teilen API-Antworten nur innerhalb desselben Spielkontos', async () => {
  const values = new Map(), pending = new Map();
  let requests = 0, rejectNext = false;
  const locks = {request(key, fn) {
    const next = (pending.get(key) || Promise.resolve()).catch(() => {}).then(fn);
    pending.set(key, next);
    return next;
  }};
  const caches = {open: async()=>({
    match: key => values.get(key)?.clone(),
    put: (key, value) => values.set(key, value),
  })};
  function tab(user_id) {
    const ctx = {APP:null, recordDiagnostic(){}, window:{user_id,caches}, navigator:{locks}, caches, Response, AbortSignal,
      fetch: async () => {
        requests++;
        if (rejectNext) { rejectNext = false; return {ok:false,status:503}; }
        return {ok:true,json:async()=>[{id:requests}]};
      }};
    vm.runInNewContext(section(script,'const apiPending','let vehiclesLoading'),ctx);
    return ctx;
  }
  const dispo = tab(42), karte = tab(42), other = tab(43);
  const a = dispo.readGameApi('vehicles',5000);
  const b = karte.readGameApi('vehicles',5000);
  assert.deepEqual((await a).data, (await b).data);
  assert.equal(requests,1);
  await other.readGameApi('vehicles',5000);
  assert.equal(requests,2);
  rejectNext = true;
  await assert.rejects(dispo.readGameApi('buildings',5000),/503/);
  await karte.readGameApi('buildings',5000);
  assert.equal(requests,4);
});

test('Windows teilt API-Antworten pro Sitzung und leert den Cache beim Kontowechsel im Spiel', async () => {
  const ctx = {AbortSignal,GAME:'https://www.leitstellenspiel.de/'};
  vm.runInNewContext(section(main,'const apiBySession','const today'),ctx);
  let requests = 0, cookieChanged;
  const fetch = async () => ({ok:true,json:async()=>({credits_user_total:++requests})});
  const first = {fetch,cookies:{on:(_,fn)=>{cookieChanged=fn;}}};
  const second = {fetch,cookies:{on(){}}};
  const a = ctx.readGameApi(first,'credits',30000);
  const shared = ctx.readGameApi(first,'credits',30000);
  assert.equal((await a).network,true);
  assert.equal((await shared).network,false);
  assert.equal((await shared).data.credits_user_total,1);
  assert.equal((await ctx.readGameApi(first,'credits',30000)).data.credits_user_total,1);
  assert.equal((await ctx.readGameApi(second,'credits',30000)).data.credits_user_total,2);
  cookieChanged(null,{domain:'.leitstellenspiel.de',name:'_session'});
  assert.equal((await ctx.readGameApi(first,'credits',30000)).data.credits_user_total,3);
  assert.throws(()=>ctx.readGameApi(first,'missions',0),/Unbekannter/);
});

test('Fahrzeugauswahl behält Rangfolge bei und prüft den aktuellen Checkbox-Status', () => {
  function row(id, keys, dist, trailer = false) {
    return {value:id, checked:false, disabled:false, isConnected:true, keys,
      getAttribute: name => ({'data-distance':String(dist), trailer:trailer?'1':'0'})[name]};
  }
  const both = row(9,{water:1,crew:1},8);
  const close = row(3,{water:1},2);
  const trailer = row(7,{water:1},1,true);
  const ctx = {attrsFromCheckbox: cb=>cb.keys, isItwCheckbox:()=>false};
  vm.runInNewContext(section(script,'function vehicleCandidates','function ensureTractives'),ctx);
  const find = ctx.vehicleCandidates({querySelectorAll:()=>[both,close,trailer]});
  const keys = ['water','crew'];
  const ids = list => Array.from(list, c=>c.cb.value);
  assert.deepEqual(ids(find(keys)),[3,9,7]);
  close.checked = true;
  trailer.disabled = true;
  assert.deepEqual(ids(find(keys)),[9]);
  both.isConnected = false;
  assert.deepEqual(ids(find(keys)),[]);
});

test('Funkstatus verschiebt ein Fahrzeug gezielt zwischen Einsätzen', () => {
  const vehicle = {mission:'100',fms:3,type:2,caption:'LF'};
  const ctx = {state:{vehicles:new Map([[10,vehicle]])}};
  vm.runInNewContext(section(script,'let missionIndex = null;','function parseMissingVehicles'),ctx);
  assert.equal(ctx.ownAtMission('100').drive[0].vid,'10');
  vehicle.mission = '200';
  vehicle.fms = 4;
  ctx.updateMissionIndex(10,'100',vehicle);
  assert.equal(ctx.ownAtMission('100').drive.length,0);
  assert.equal(ctx.ownAtMission('200').scene[0],10);
  vehicle.mission = null;
  ctx.updateMissionIndex(10,'200',vehicle);
  assert.equal(ctx.ownAtMission('200').scene.length,0);
});

test('Einzelwache lädt bedarfsgerecht, nutzt den Cache und behält Daten bei Fehlern', async () => {
  let reads = 0, fail = false, finish;
  const ctx = {
    state:{buildings:[{id:1, personal_count:1},{id:2, personal_count:1}]},
    bld:{persons:[{bid:2,name:'Bestehend'}],personalsAt:0,tab:'personal'},
    stationPersonalsPending:new Map(), stationPersonalsAt:new Map(), stationPersonalsFailed:new Set(),
    PERS_MAX_AGE:3600000, rebuildPersonals(){}, savePersonals(){}, renderBuildingsView(){},
    fetchStationPersonal:id=>{ reads++; return new Promise((resolve,reject) => {
      finish = () => fail ? reject(Error('503')) : resolve([{bid:id,name:'Neu'}]);
    }); },
  };
  vm.runInNewContext(section(script,'function loadStationPersonal','async function fetchStationPersonal'),ctx);
  const first = ctx.loadStationPersonal('1');
  assert.equal(ctx.loadStationPersonal(1),first);
  finish();
  assert.equal(await first,true);
  assert.equal(await ctx.loadStationPersonal(1),true);
  assert.equal(reads,1);
  assert.equal(ctx.bld.personalsAt,0);
  assert.deepEqual(Array.from(ctx.bld.persons,p=>p.bid),[2,1]);
  fail = true;
  const retry = ctx.loadStationPersonal(1,true);
  finish();
  assert.equal(await retry,false);
  assert.equal(ctx.bld.persons[1].name,'Neu');
});

test('Nachforderungsfilter benutzt die Spielmeldung auch bei eingeklappten Einsätzen', () => {
  const ctx = { onlyOpen:false, onlyReinforcements:true, needsAction:()=>true };
  vm.runInNewContext(section(script,'function applyOpenFilter','function updateOpenFilterBar'),ctx);
  const classes = new Set(['lst-collapsed','lst-missing']);
  const entry = {classList:{contains:c=>classes.has(c),toggle(c,b){if(b)classes.add(c);else classes.delete(c);}}};
  ctx.applyOpenFilter(entry,'10',new Set());
  assert.equal(classes.has('lst-hidden-done'),false);
  classes.delete('lst-missing');
  ctx.applyOpenFilter(entry,'10',new Set());
  assert.equal(classes.has('lst-hidden-done'),true);
});

test('Statusleiste zeigt Fahrzeugstatus und freie Fahrzeuge, ohne unverändertes HTML neu zu schreiben', () => {
  const counts = {}, statusBar = {};
  let writes = 0;
  Object.defineProperty(statusBar,'innerHTML',{set(html){writes++; this.html = html;}});
  const ctx = {statusBar, APP:null, state:{vehicles:new Map([[1,{fms:2,type:4}],[2,{fms:5,type:4}]])},
    document:{getElementById:()=>counts}, countMissions:()=>3,
    MISSION_LISTS:{Notfall:['list']}, OWN_LISTS:[], FMS:{2:{text:'Wache'},5:{text:'Sprechwunsch'}},
    FREE_COUNTERS:[{types:[4],label:'Testfahrzeug'}], hospitalHtml:()=>'', updateTabBadges(){}};
  vm.runInNewContext(section(script,'let missionTotals;','// ---------- Wachenübersicht'),ctx);
  ctx.renderCounts(true);
  assert.match(counts.innerHTML,/Sprechw\.<b>1<\/b>/);
  assert.match(statusBar.html,/Testfahrzeug frei.*1\/2/);
  ctx.renderCounts();
  assert.equal(writes,1);
});

test('Filterklick schaltet sofort zwischen offenen Einsätzen, Nachforderungen und allen um', () => {
  let click, updates = 0;
  function entry(id, initial) {
    const classes = new Set(initial);
    return {getAttribute:()=>id,querySelector:()=>null,querySelectorAll:()=>[],
      classList:{contains:c=>classes.has(c),toggle(c,active){if(active)classes.add(c);else classes.delete(c);}}};
  }
  const done = entry('1',[]), due = entry('2',['lst-missing']), radio = entry('3',[]);
  function clickFilter(attr) {
    click({target:{closest:()=>({hasAttribute:name=>name===attr})},preventDefault(){},stopPropagation(){}});
  }
  const ctx = {safeSet(){},safeGet:()=> '0',state:{sprech:new Map([[40,'3']])},
    document:{addEventListener:(_,handler)=>{click=handler;},querySelectorAll:()=>[done,due,radio]}};
  const source = section(script,'const OPEN_FILTER_KEY','// ---------------------------------------------------------------------------\n  // Anfahrt');
  vm.runInNewContext(source.replace(section(source,'function updateOpenFilterBar','function setMissionFilter'),'function updateOpenFilterBar() { tick(); }\n'),{...ctx,tick:()=>{updates++;}});
  const hidden = () => [done,due,radio].map(e=>e.classList.contains('lst-hidden-done'));
  clickFilter('data-lst-onlyopen');
  assert.deepEqual(hidden(),[true,false,false]);
  clickFilter('data-lst-reinforcements');
  assert.deepEqual(hidden(),[true,false,true]);
  clickFilter('data-lst-onlyopen');
  assert.deepEqual(hidden(),[true,false,false]);
  clickFilter('data-lst-onlyopen');
  assert.deepEqual(hidden(),[false,false,false]);
  assert.equal(updates,4);
});

test('Tickende Countdowns lösen weder Listen-Sweep noch Neuberechnung der Zähler aus', () => {
  let callback, updates = 0, stats = 0;
  const sweeps = [];
  const ctx = {document:{getElementById:()=>({})},
    MutationObserver:class {constructor(fn){callback=fn;} observe(){}}, scheduleSweep:v=>sweeps.push(v?[...v]:null),
    throttleRaf:fn=>fn, trackDone(){}, trackMissions:()=>{stats++;}, renderCounts:()=>{updates++;}};
  vm.runInNewContext(section(script,'const missionsBody =','// v1.9 – Wartezeit'),ctx);
  function node(countdown, id='2') {
    return {nodeType:1,id,getAttribute:()=> 'mission_deleted',closest(selector) {
      if (selector.includes('timeleft')) return countdown ? this : null;
      if (selector === '.missionSideBarEntry') return {getAttribute:()=>id};
      return null;
    }};
  }
  callback([{type:'characterData',target:{nodeType:3,parentElement:node(true)}}]);
  assert.deepEqual(sweeps,[]);
  assert.equal(updates,0);
  callback([{type:'characterData',target:{nodeType:3,parentElement:node(false)}}]);
  assert.deepEqual(sweeps,[['2']]);
  assert.equal(updates,0);
  callback([{type:'attributes',attributeName:'class',oldValue:'',target:node(false)}]);
  assert.equal(updates,1);
  assert.equal(stats,1);
});

function coverageContext(extra = {}) {
  const ctx = { ...extra };
  vm.runInNewContext(section(script,'const REQ_RULES =','const DEFAULT_TYPE_ATTRS =') +
    section(script,'function hasAny(','\n') + '\n' +
    section(script,'function vehicleRequirementRows','function fmtEta'),ctx);
  ctx.attrsOfType = type => ({9001:{fire:1},9002:{fire:1,rw:1},9003:{dlk:1}}[type] || {});
  return ctx;
}

test('Anfahrende Fahrzeuge decken nur belegte Anforderungen und werden nicht doppelt gezählt', () => {
  const {coveredOnRoute} = coverageContext();
  const lf = {vid:'1',type:9001}, combined = {vid:'2',type:9002}, dlk = {vid:'3',type:9003};
  assert.equal(coveredOnRoute('Fehlende Fahrzeuge: 1 Löschfahrzeug', [lf]),true);
  assert.equal(coveredOnRoute('Fehlende Fahrzeuge: 1x Löschfahrzeug, 1× Rüstwagen', [combined,lf]),true);
  assert.equal(coveredOnRoute('Fehlende Fahrzeuge: 2 Löschfahrzeuge', [lf,lf]),false);
  assert.equal(coveredOnRoute('Fehlende Fahrzeuge: 1 Drehleiter', [lf]),false);
  assert.equal(coveredOnRoute('Fehlende Fahrzeuge: 1 Drehleiter, 1 unbekanntes Fahrzeug', [dlk,lf]),false);
  assert.equal(coveredOnRoute('Fehlende Fahrzeuge: 1 Drehleiter Fehlendes Personal: 6', [dlk]),false);
  assert.equal(coveredOnRoute('Fehlende Fahrzeuge: 1 Drehleiter Uns fehlt: Wasser', [dlk]),false);
  assert.equal(coveredOnRoute('Fehlende Fahrzeuge: 1 Drehleiter, Licht fehlt', [dlk]),false);
});

test('Eingeklappte Einsätze werden bei vollständiger Deckung in beiden Filtern ausgeblendet', () => {
  let text = 'Fehlende Fahrzeuge: 1 Drehleiter';
  let drive = [{vid:'1',type:9003}];
  const classes = new Set(['lst-collapsed']);
  const badge = {};
  const entry = {
    querySelector: key => key === '.lst-missing-badge' ? badge : null,
    querySelectorAll: () => [],
    classList:{contains:c=>classes.has(c),toggle(c,active){if(active)classes.add(c);else classes.delete(c);}},
  };
  const ctx = coverageContext({
    document:{getElementById:()=>({textContent:text})},
    incomingForMission:()=>({drive, later:[{vid:'2',type:9003}]}),
    onlyOpen:true, onlyReinforcements:false,
  });
  vm.runInNewContext(section(script,'function needsAction','function updateOpenFilterBar'),ctx);
  function refresh(onlyOpen, reinforcements, calls = []) {
    ctx.onlyOpen = onlyOpen;
    ctx.onlyReinforcements = reinforcements;
    ctx.updateReinforcementBadge(entry,'10');
    ctx.applyOpenFilter(entry,'10',new Set(calls));
  }
  refresh(false,true);
  assert.equal(badge.textContent,'ANFAHRT');
  assert.equal(classes.has('lst-hidden-done'),true);
  refresh(true,false);
  assert.equal(classes.has('lst-hidden-done'),true);
  refresh(true,false,['10']);
  assert.equal(classes.has('lst-hidden-done'),false);
  drive = [];
  refresh(false,true);
  assert.equal(badge.textContent,'FEHLT');
  assert.equal(classes.has('lst-hidden-done'),false);
  text = '';
  refresh(false,true);
  assert.equal(classes.has('lst-missing'),false);
  assert.equal(classes.has('lst-covered-on-route'),false);
});

test('Anfahrtdaten aus Einsatzdetails müssen frisch sein und dürfen dem Funk nicht widersprechen', () => {
  const local = {vid:'1',type:4,arrive:0};
  const foreign = {vid:'2',type:4,arrive:0};
  const reassigned = {vid:'3',type:4,arrive:0};
  const queued = {vid:'4',type:4,arrive:0,later:true};
  const at = Date.now();
  const cached = {at,sig:'1',list:[local,foreign,reassigned,queued]};
  let fetches = 0;
  const ctx = {ownAtMission:()=>({drive:[local],scene:[]}), enrouteCache:new Map([['10',cached]]),
    enrouteOpened:new Map(), queueEnrouteFetch:()=>{fetches++;},
    state:{vehicles:new Map([[3,{radioAt:at+1,mission:'11',fms:3}]])}};
  vm.runInNewContext(section(script,'function incomingForMission','function renderEnroute'),ctx);
  const ids = list => Array.from(list,v=>v.vid);
  const current = ctx.incomingForMission('10');
  assert.deepEqual(ids(current.drive),['1','2']);
  assert.deepEqual(ids(current.later),['4']);
  cached.at -= 120000;
  assert.deepEqual(ids(ctx.incomingForMission('10').drive),['1']);
  assert.equal(fetches,0);
  ctx.incomingForMission('10',true);
  assert.equal(fetches,1);
});
