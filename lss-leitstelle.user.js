// ==UserScript==
// @name         LSS Leitstellenansicht
// @namespace    https://eihsing360.de/lss
// @version      1.33.2
// @description  Leitstellenspiel.de als Leitstelle: zwei Fenster (#dispo + #karte), ein Bildschirm (#einzel) oder Handy (#handy), Gebäude-/Lehrgangsübersicht (#gebaeude). Einsatzhelfer mit Engpass-Warnung, KH-Betten, Fahrzeug-Benennung, Töne, zwei Designs.
// @author       Matze
// @match        https://www.leitstellenspiel.de/
// @match        https://leitstellenspiel.de/
// @run-at       document-idle
// @grant        none
// @noframes
// @homepageURL  https://github.com/Matze441984/lss-leitstelle
// @downloadURL  https://raw.githubusercontent.com/Matze441984/lss-leitstelle/main/lss-leitstelle.user.js
// @updateURL    https://raw.githubusercontent.com/Matze441984/lss-leitstelle/main/lss-leitstelle.user.js
// ==/UserScript==

(function () {
  'use strict';

  // ===========================================================================
  // Konfiguration
  // ===========================================================================
  // PC-App (Electron): Lautstärke, Nachtruhe und Windows-Benachrichtigungen kommen von dort
  const APP = (window.lssApp && typeof window.lssApp.notify === 'function') ? window.lssApp : null;

  // ===========================================================================
  // Selbst-Update: Die Apps laden das Skript nur beim Programmstart. Über das Einstellungsmenü holt sich das
  // Skript eine neuere Fassung von GitHub, merkt sie sich und startet sie beim nächsten Laden statt der eingebauten.
  // Rückfall: stürzt die neue Fassung ab, wird sie übersprungen und die eingebaute läuft.
  // ===========================================================================
  const SELF_VERSION = '1.33.2';   // muss mit @version oben übereinstimmen
  const UPD = { code: 'lst-upd-code', ver: 'lst-upd-ver', fail: 'lst-upd-fail', bad: 'lst-upd-bad',
    url: 'https://raw.githubusercontent.com/Matze441984/lss-leitstelle/main/lss-leitstelle.user.js' };
  function lsGet(k) { try { return localStorage.getItem(k); } catch (_) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); return true; } catch (_) { return false; } }
  function lsDel(k) { try { localStorage.removeItem(k); } catch (_) { /* egal */ } }
  function cmpVer(a, b) {
    const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
    for (let i = 0; i < 3; i++) { const d = (pa[i] || 0) - (pb[i] || 0); if (d) return d > 0 ? 1 : -1; }
    return 0;
  }
  let runningFromUpdate = false;
  function trySelfUpdate() {
    if (window.__lstSelfRun) {                      // wir sind die nachgeladene Fassung
      runningFromUpdate = true;
      setTimeout(() => lsDel(UPD.fail), 15000);     // 15 s ohne Absturz = in Ordnung
      return false;
    }
    const v = lsGet(UPD.ver), code = lsGet(UPD.code);
    if (!v || !code) return false;
    if (cmpVer(v, SELF_VERSION) <= 0) { lsDel(UPD.code); lsDel(UPD.ver); return false; }   // eingebaute Fassung ist gleich oder neuer
    if (lsGet(UPD.bad) === v) return false;
    const fails = Number(lsGet(UPD.fail) || 0);
    if (fails >= 3) { lsSet(UPD.bad, v); lsDel(UPD.fail); return false; }
    lsSet(UPD.fail, String(fails + 1));
    try { window.__lstSelfRun = v; (0, eval)(code); return true; }
    catch (err) {
      console.warn('[LSS-Leitstelle] Update ' + v + ' fehlgeschlagen, eingebaute Fassung wird genutzt', err);
      lsSet(UPD.bad, v); lsDel(UPD.fail); window.__lstSelfRun = 0;
      try { location.reload(); } catch (_) { /* egal */ }
      return true;                                  // saubere Seite nach dem Neuladen
    }
  }
  if (document.getElementById('map_outer') && document.getElementById('missions_outer') && trySelfUpdate()) return;

  const CFG = {
    barHeight: 38,                 // Höhe der Kopfzeile (px)
    statusBarHeight: 46,           // Höhe der FMS-Statusleiste im Kartenmodus (px)
    stationPanelWidth: 360,        // Breite der Wachenübersicht im Kartenmodus (px)
    buildPanelWidth: 440,          // Breite des Bau-Fensters in Karte / 1 Bildschirm (px)
    focusZoom: 15,                 // Zoomstufe beim Zentrieren auf einen Einsatz im Kartenfenster (15 ≈ 300-m-Maßstab)
    focusPulseMs: 5000,            // So lange pulsiert der Einsatz nach dem Zentrieren
    dispoListWidth: 30,            // Breite der linken Spalte im Dispo-Modus (% der Bildschirmbreite)
    dispoRadioHeight: 12,          // Dispo: Höhe des Funks rechts unten unter dem Alarmfenster (% der Bildschirmhöhe)
    einzelListWidth: 28,           // Ein-Bildschirm: Breite der Einsatzliste (% der Bildschirmbreite)
    einzelRadioHeight: 12,         // Ein-Bildschirm: Höhe des Funks unter der Karte (% der Bildschirmhöhe)
    plannedAlarmMs: 5 * 60000,     // Wecker: so lange vor Beginn eines geplanten Einsatzes melden
    hospitalWarnFree: 2,           // KH-Anzeige wird orange, wenn nur noch so viele Betten frei sind
    vehicleRefreshMs: 120000,      // Vollabgleich Fahrzeuge (/api/vehicles)
    swColRefreshMs: 20000,         // Sprechwunsch-Spalte rechts im Funk: Abgleich mit dem Spiel alle 20 s
    swColWidth: 45,                // Breite dieser Spalte (% der Funkleiste)
    buildingRefreshMs: 60000,      // Abgleich Gebäude (/api/buildings, u. a. Bettenbelegung der KH)
    hideNavbarInMap: true,         // Spiel-Menüleiste in Karte / 1 Bildschirm standardmäßig einklappen (Button "☰ Menü")
    compactBelow: 1700,            // Unter dieser Fensterbreite (px) wird die Kopfzeile kompakt (Laptop)
    radioMinPx: 130,               // Funk mindestens so hoch (px), damit auf kleinen Bildschirmen ~4 Zeilen sichtbar bleiben
    missionsCollapsed: true,       // Einsätze in der Liste eingeklappt: nur Titel + Fortschrittsbalken (Klick auf ▸ klappt auf)
    enrouteCollapseFrom: 3,        // Aufgeklappter Einsatz: Anfahrt-Details ab so vielen Zeilen eingeklappt
    stuckMinutes: { 3: 20, 4: 90 },  // Ab wann ein Fahrzeug in S3/S4 als "hängt" gilt (Minuten)
    statsKeepDays: 14,             // Statistik so viele Tage aufbewahren
    coverageMinutes: [5, 10],      // Abdeckungs-Karte: Ringe für diese Fahrzeiten (Minuten)
    coverageSpeed: { LF: 45, RTW: 55, NEF: 60, FuStW: 55 }, // Ø km/h Luftlinie (Straßen eingerechnet)
    helper: true,                  // Einsatzhelfer im Alarmfenster
    autoSelect: true,              // Beim Öffnen eines Einsatzes die fehlenden Fahrzeuge gleich anhaken (Alarmieren bleibt dein Klick)
    newMissionFlashMs: 8000,       // Wie lange neue Einsätze in der Liste hervorgehoben werden
    soundLevels: [0, 0.25, 0.7],   // Aus / Leise / Laut
  };

  const KEYS = {
    theme: 'lst-theme',
    sound: 'lst-sound',
    typeAttrs: 'lst-typeattrs',
    stations: 'lst-stations-open',
    stationFilter: 'lst-stations-filter',
    lastMode: 'lst-last-mode',
    nameIgnore: 'lst-name-ignore',
    mapView: 'lst-mapview-',
    homeView: 'lst-homeview-',
    navHidden: 'lst-navhidden-',
  };

  // ---------------------------------------------------------------------------
  // Fahrzeug-Benennung: <Typ> - <Nr> <Kürzel der Wache>
  // Kürzel: Feuerwehr -> "Fw <Ort>", THW -> "THW <Ort>", sonst "<Ort>". Ausnahmen hier eintragen.
  // ---------------------------------------------------------------------------
  const NAME_PREFIX_OVERRIDES = {
    'Feuerwehr Aalen 2': 'Fw Aa2',
  };
  const NAMED_RE = /^(.+?) - (\d+) (.+)$/;
  // Typbezeichnung aus dem Spiel -> Bezeichnung im Namen
  const NAME_LABEL_FIX = {
    'GW-L2-Wasser': 'GW-L2 Wasser',
  };

  // Zähler "frei" in der Statusleiste (vehicle_type aus /api/vehicles)
  const FREE_COUNTERS = [
    { label: 'LF/HLF', types: [0, 1, 30] },
    { label: 'RTW', types: [28] },
    { label: 'NEF', types: [29] },
    { label: 'KTW', types: [38] },
    { label: 'FuStW', types: [32] },
  ];

  const FMS = {
    1: { text: 'Frei auf Funk', color: '#2e7d32' },
    2: { text: 'Frei auf Wache', color: '#43a047' },
    3: { text: 'Einsatz übernommen', color: '#f9a825' },
    4: { text: 'Am Einsatzort', color: '#ef6c00' },
    5: { text: 'Sprechwunsch', color: '#d32f2f' },
    6: { text: 'Außer Dienst', color: '#616161' },
    7: { text: 'Patient aufgenommen', color: '#1565c0' },
    8: { text: 'Am Transportziel', color: '#6a1b9a' },
    9: { text: 'Anmeldung KH', color: '#00838f' },
  };

  const MODES = ['dispo', 'karte', 'einzel', 'gebaeude', 'handy'];
  const MODE_TITLES = { dispo: 'Disposition', karte: 'Lagebild', einzel: 'Leitstelle', gebaeude: 'Gebäude', handy: 'Leitstelle' };
  const PRIMARY_MODES = ['dispo', 'einzel', 'handy'];   // Diese Fenster fordern Einsätze an und spielen Töne
  const MISSION_LISTS = {
    'Notfall': ['mission_list'],
    'KTP': ['mission_list_krankentransporte', 'mission_list_krankentransporte_alliance'],
    'Verband': ['mission_list_alliance', 'mission_list_alliance_event'],
    'Geplant': ['mission_list_sicherheitswache', 'mission_list_sicherheitswache_alliance'],
  };
  // Welcher Ton bei neuen Einsätzen in welcher Liste
  const LIST_SOUND = {
    mission_list: 'notfall',
    mission_list_alliance: 'verband',
    mission_list_alliance_event: 'verband',
    mission_list_krankentransporte: 'ktp',
  };

  // Gebäudetypen für die Filter der Wachenübersicht
  const STATION_GROUPS = {
    FW: [0, 18],
    RD: [2, 5, 20],
    POL: [6, 11, 13, 19],
    THW: [9],
  };

  // ---------------------------------------------------------------------------
  // Einsatzhelfer: Anforderung (Text der Hilfeseite) -> Fahrzeug-Eigenschaften im Alarmfenster.
  // Die Eigenschaften stehen direkt als Attribute an den Fahrzeug-Checkboxen des Spiels.
  // Reihenfolge ist wichtig: spezifischere Muster zuerst.
  // ---------------------------------------------------------------------------
  const REQ_RULES = [
    // Drohne: THW MTW-Tr UL, Feuerwehr MTF/ELW/ELW 2 Drohne
    { re: /^drohneneinheit|^drohne/i, attrs: ['vt_125', 'vt_126', 'vt_128', 'vt_129'], short: 'Drohne' },
    // Betreuungs- und Verpflegungsausstattung: THW Anh 12 Lbw (FGr Log-V), Feuerwehr FKH / GW-Verpflegung
    { re: /^betreuungs- und verpflegungsausstattung|verpflegungsausstattung/i, attrs: ['vt_178', 'vt_141', 'vt_138'], short: 'Verpflegung' },
    { re: /^löschfahrzeuge, rüstwagen oder (gerätewagen )?öl/i, attrs: ['fire', 'rw', 'gwoel'], short: 'LF/RW/GW-Öl' },
    { re: /^löschfahrzeuge oder rüstwagen/i, attrs: ['fire', 'rw'], short: 'LF oder RW' },
    { re: /^löschfahrzeug/i, attrs: ['fire'], short: 'LF' },
    { re: /^feuerlöschpumpe/i, attrs: ['water_damage_pump'], short: 'Pumpe (LF)' },
    { re: /^drehleiter/i, attrs: ['dlk'], short: 'DLK' },
    { re: /^elw 1 \(seg\)/i, attrs: ['seg_elw'], short: 'ELW 1 (SEG)' },
    { re: /^elw 1/i, attrs: ['elw'], short: 'ELW 1' },
    { re: /^elw 2/i, attrs: ['elw2', 'elw2_or_ab_elw'], short: 'ELW 2' },
    { re: /^rüstwagen/i, attrs: ['rw', 'ab_ruest_rw'], short: 'RW' },
    { re: /^gw-a\b|^gw-atemschutz|^gerätewagen atemschutz/i, attrs: ['gwa'], short: 'GW-A' },
    { re: /^gw-öl|^gerätewagen öl/i, attrs: ['gwoel'], short: 'GW-Öl' },
    { re: /^lüfter|^gw-lüfter/i, attrs: ['ventilation', 'vt_114'], short: 'Lüfter' },
    { re: /^bahnrettungsfahrzeug/i, attrs: ['railway_fire', 'vt_162', 'vt_163'], short: 'Bahnrettung' },
    { re: /^gw-mess/i, attrs: ['gwmesstechnik'], short: 'GW-Mess' },
    { re: /^gw-gefahrgut/i, attrs: ['gwgefahrgut'], short: 'GW-G' },
    { re: /^gw-höhenrettung/i, attrs: ['gwhoehenrettung'], short: 'GW-H' },
    { re: /^gw-san/i, attrs: ['gw_san'], short: 'GW-San' },
    { re: /^gw-taucher/i, attrs: ['gw_taucher'], short: 'GW-Taucher' },
    { re: /^gw-wasserrettung/i, attrs: ['gw_wasserrettung'], short: 'GW-Wasserrettung' },
    { re: /^gw-werkfeuerwehr/i, attrs: ['gw_werkfeuerwehr'], short: 'GW-Werkfeuerwehr' },
    { re: /^dekon[- ]?p/i, attrs: ['dekon_p'], short: 'Dekon-P' },
    { re: /feuerwehrkr|^fwk/i, attrs: ['fwk'], short: 'FwK' },
    { re: /^schlauchwagen/i, attrs: ['gwl2wasser'], short: 'SW' },
    { re: /^flugfeldlösch/i, attrs: ['arff'], short: 'FLF' },
    { re: /^rettungstrepp/i, attrs: ['rettungstreppe'], short: 'Rettungstreppe' },
    { re: /^ulf/i, attrs: ['ulf'], short: 'ULF' },
    { re: /^teleskopmast|^tm 50/i, attrs: ['tm50'], short: 'TM 50' },
    { re: /^turbolöscher/i, attrs: ['turboloescher'], short: 'Turbolöscher' },
    { re: /^fustw \(dgl\)|^funkstreifenwagen \(dienstgruppenleitung/i, attrs: ['vt_103'], short: 'FuStW (DGL)' },
    { re: /^fustw \(ap\)|^funkstreifenwagen \(autobahn/i, attrs: ['vt_184'], short: 'FuStW (AP)' },
    { re: /^funkstreifenwagen,? zivilstreifenwagen oder polizeimotorr|^funkstreifenwagen oder zivilstreifenwagen oder polizeimotorr/i,
      attrs: ['fustw', 'vt_98', 'vt_95', 'fustw_or_police_motorcycle'], short: 'FuStW/Zivil/Krad' },
    { re: /^funkstreifenwagen oder zivilstreifenwagen/i, attrs: ['fustw', 'vt_98'], short: 'FuStW/Zivil' },
    { re: /^zivilstreifenwagen/i, attrs: ['vt_98'], short: 'ZivStW' },
    { re: /^funkstreifenwagen oder polizeimotorr/i, attrs: ['fustw_or_police_motorcycle'], short: 'FuStW/Krad' },
    { re: /^funkstreifenwagen|^fustw\b/i, attrs: ['fustw'], short: 'FuStW' },
    { re: /^grukw/i, attrs: ['grukw'], short: 'GruKw' },
    // THW Führung und Kommunikation: 144 FüKW (THW), 145 FüKomKW, 146 Anh FüLa, 147 FmKW, 148 MTW-FGr K – muss vor dem FüKW der Polizei stehen
    { re: /^fükw \(thw\)/i, attrs: ['vt_144'], short: 'FüKW (THW)' },
    { re: /^fükomkw/i, attrs: ['vt_145'], short: 'FüKomKW' },
    { re: /^anh(änger)? füla/i, attrs: ['vt_146'], short: 'Anh FüLa' },
    { re: /^fmkw/i, attrs: ['vt_147'], short: 'FmKW' },
    { re: /^mtw[- ]fgr k\b/i, attrs: ['vt_148'], short: 'MTW-FGr K' },
    { re: /^fükw|^fukw/i, attrs: ['fukw'], short: 'FüKW' },
    { re: /^lebefkw/i, attrs: ['lebefkw'], short: 'leBefKw' },
    { re: /^gefkw/i, attrs: ['gefkw'], short: 'GefKw' },
    { re: /^wasserwerfer/i, attrs: ['wasserwerfer'], short: 'WaWe' },
    { re: /^dhufükw|^diensthundeführer/i, attrs: ['k9', 'vt_94'], short: 'DHuFüKW' },
    { re: /^rtw/i, attrs: ['rtw'], short: 'RTW' },
    { re: /^ktw/i, attrs: ['ktw'], short: 'KTW' },
    { re: /^nef/i, attrs: ['nef'], short: 'NEF' },
    { re: /lna/i, attrs: ['kdow_lna'], short: 'KdoW-LNA' },
    { re: /orgl/i, attrs: ['kdow_orgl'], short: 'KdoW-OrgL' },
    { re: /^gkw|^gerätekraftwagen/i, attrs: ['gkw'], short: 'GKW' },
    { re: /mzkw|mzgw \(fgr n\)|mzgw fgr n/i, attrs: ['thw_mzkw', 'vt_41'], short: 'MzGW (FGr N)' },
    // Typnummern: 101 Anh SwPu, 102 Anh 7 (dient ebenfalls als Schmutzwasserpumpe), 109 MzGW SB
    { re: /schmutzwasserpumpe/i, attrs: ['vt_101', 'vt_102'], short: 'Schmutzwasserpumpen' },
    { re: /mzgw sb|mzgw \(fgr sb\)/i, attrs: ['vt_109'], short: 'MzGW SB' },
    // Brückenbau: 181 MzGW (FGr BrB), 182 Mobilkran, 183 Anh Plattform (FGr BrB)
    { re: /mzgw \(fgr brb\)|mzgw fgr brb|mzgw brb/i, attrs: ['vt_181'], short: 'MzGW BrB' },
    { re: /mobilkr[aä]n/i, attrs: ['vt_182'], short: 'Mobilkran' },
    { re: /anh(änger)? plattform|plattform \(fgr brb\)|plattformanhänger/i, attrs: ['vt_183'], short: 'Anh Plattform' },
    { re: /lkw k ?9/i, attrs: ['thw_lkw'], short: 'LKW K 9' },
    { re: /brmg/i, attrs: ['thw_brmg_r'], short: 'BRmG R' },
    { re: /\bdle\b|drucklufterzeug/i, attrs: ['thw_dle'], short: 'Anh DLE' },
    { re: /mtw-tz/i, attrs: ['thw_mtw'], short: 'MTW-TZ' },
    { re: /mlw ?5/i, attrs: ['thw_mlw5'], short: 'MLW 5' },
    { re: /boot/i, attrs: ['boot'], short: 'Boot' },
    { re: /^nea ?200/i, attrs: ['energy_supply_2'], short: 'NEA200' },
    { re: /^nea ?50/i, attrs: ['energy_supply'], short: 'NEA50' },
  ];

  // ---------------------------------------------------------------------------
  // Grundtabelle: Fahrzeugtyp -> Eigenschaften (wie an den Checkboxen im Alarmfenster).
  // Wird für Fahrzeuge gebraucht, die schon vor Ort/auf Anfahrt sind und deren Typ der
  // Helper noch nicht als freies Fahrzeug gesehen hat. Gelernte Werte haben Vorrang.
  // ---------------------------------------------------------------------------
  const DEFAULT_TYPE_ATTRS = {
    0: { fire: 1, lf_only: 1, wasser_amount: 2000, water_damage_pump: 1, foam_amount: 150 },            // LF 20
    2: { dlk: 1, dlk_or_tm50: 1 },                                                    // DLK 23
    3: { elw: 1, elw1_or_elw2: 1 },                                                   // ELW 1
    4: { rw: 1, rw_only: 1, ab_ruest_rw: 1 },                                         // RW
    5: { gwa: 1, gw_atemschutz_only: 1 },                                             // GW-A
    10: { gwoel: 1, gw_oel_only: 1 },                                                 // GW-Öl
    11: { gwl2wasser: 1, gwl2wasser_only: 1, water_modifier: 25 },                    // GW-L2 Wasser
    12: { gwmesstechnik: 1 },                                                         // GW-Messtechnik
    14: { gwl2wasser: 1, gwl2wasser_only: 1, water_modifier: 25 },                    // SW 2000
    28: { rtw: 1, ktw_or_rtw: 1 },                                                    // RTW
    29: { nef: 1, nef_only: 1 },                                                      // NEF
    30: { fire: 1, rw: 1, ab_ruest_rw: 1, lf_only: 1, hlf_only: 1, wasser_amount: 1600, water_damage_pump: 1, foam_amount: 150 }, // HLF 20
    32: { fustw: 1, fustw_or_police_motorcycle: 1 },                                  // FuStW
    33: { gwhoehenrettung: 1 },                                                       // GW-Höhenrettung
    34: { elw2: 1, elw2_or_ab_elw: 1, elw1_or_elw2: 1 },                              // ELW 2
    38: { ktw: 1, ktw_or_rtw: 1 },                                                    // KTW
    39: { gkw: 1 }, 40: { thw_mtw: 1 }, 41: { thw_mzkw: 1 }, 42: { thw_lkw: 1 },      // THW
    43: { thw_brmg_r: 1 }, 44: { thw_dle: 1 }, 45: { thw_mlw5: 1 },
    46: {},                                                                           // WLF (zählt über den AB)
    47: { ab_ruest_rw: 1, ab_ruest: 1 },                                              // AB-Rüst
    48: { gwa: 1, ab_atemschutz_only: 1 },                                             // AB-Atemschutz
    49: { gwoel: 1, ab_oel_only: 1 },                                                 // AB-Öl
    58: { ktw_b: 1 },                                                                 // KTW Typ B
    55: { kdow_lna: 1 }, 56: { kdow_orgl: 1 },                                        // KdoW
    57: { fwk: 1 },                                                                   // FwK
    62: { gwl2wasser: 1, abl2wasser_only: 1, water_modifier: 25 },                    // AB-Schlauch
    74: { naw: 1, ktw_or_rtw: 1 },                                                    // NAW
    77: { gwgefahrgut: 1, ab_gefahrgut_only: 1 },                                     // AB-Gefahrgut
    83: { gw_werkfeuerwehr: 1 },                                                      // GW-Werkfeuerwehr
    84: { ulf: 1, wasser_amount: 5000, foam_amount: 3000 },                                              // ULF mit Löscharm
    85: { tm50: 1, dlk_or_tm50: 1 },                                                  // TM 50
    86: { turboloescher: 1 },                                                         // Turbolöscher
    94: { k9: 1 },                                                                    // DHuFüKW
    110: { energy_supply: 1 },                                                        // NEA50
    114: { ventilation: 1 },                                                          // GW-Lüfter
    162: { rw: 1, ab_ruest_rw: 1, railway_fire: 1 },                                  // RW-Schiene
    163: { fire: 1, rw: 1, ab_ruest_rw: 1, lf_only: 1, wasser_amount: 1460, water_damage_pump: 1, foam_amount: 150, railway_fire: 1 }, // HLF Schiene
    112: { energy_supply_2: 1 },                                                      // NEA200
  };

  // Nur auf der Hauptseite mit Karte arbeiten
  if (!document.getElementById('map_outer') || !document.getElementById('missions_outer')) return;

  // Spieltöne so früh wie möglich abfangen (Funktion ist weiter unten definiert, wird hochgezogen)
  try { installGameMute(); } catch (_) { /* egal */ }

  // ===========================================================================
  // Zustand & Helfer
  // ===========================================================================
  const entryOpen = new Map();   // Einsatz-ID -> true (aufgeklappt) / false (zugeklappt), vom Nutzer gesetzt
  const enrouteOpen = new Map(); // Einsatz-ID -> true/false (Anfahrt-Details vom Nutzer auf-/zugeklappt)
  const enrouteOpened = new Map(); // Einsatz-ID -> Zeitpunkt, an dem das Alarmfenster geöffnet wurde
  const state = {
    mode: null,
    theme: safeGet(KEYS.theme) || 'klassisch',
    soundIdx: Number(safeGet(KEYS.sound) ?? 1),
    stationsOpen: safeGet(KEYS.stations) === '1',
    buildOpen: false,
    stationFilter: safeGet(KEYS.stationFilter) || 'ALLE',
    vehicles: new Map(),   // id -> { type, fms, building, caption, mission }
    vehiclesAt: 0,         // Zeitpunkt des letzten Vollabgleichs
    missionEnds: new Map(),// Einsatz-ID -> Ende (Unix-Sekunden), für die Engpass-Warnung
    sprech: new Map(),     // Fahrzeug-ID im Status 5 -> Einsatz-ID
    buildings: [],         // aus /api/buildings
    typeAttrs: loadJson(KEYS.typeAttrs, {}), // vehicle_type_id -> { attr: value }
  };
  if (!(state.soundIdx >= 0 && state.soundIdx < CFG.soundLevels.length)) state.soundIdx = 1;

  // Höchstentfernung für die automatische Fahrzeugwahl des Einsatzhelfers (km, 0 = keine Grenze)
  function maxDistKm() { const r = safeGet('lst-maxdist'); const v = Number(r); return r === null || r === '' || isNaN(v) ? 15 : v; }
  function safeGet(k) { try { return localStorage.getItem(k); } catch (_) { return null; } }
  function safeSet(k, v) { try { localStorage.setItem(k, v); return true; } catch (_) { return false; } }
  function loadJson(k, def) { try { return JSON.parse(safeGet(k)) || def; } catch (_) { return def; } }
  function esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
  function fmtNum(n) { return Number(n || 0).toLocaleString('de-DE'); }
  function modeFromHash() {
    const h = (location.hash || '').replace('#', '').toLowerCase();
    return MODES.includes(h) ? h : null;
  }
  function throttleRaf(fn) {
    let pending = false;
    return () => { if (pending) return; pending = true; requestAnimationFrame(() => { pending = false; fn(); }); };
  }
  function shortCaption(caption) { return String(caption || '').split(' - ')[0].trim() || '?'; }

  // ===========================================================================
  // CSS Hauptfenster
  // ===========================================================================
  const css = `
  :root { --lst-bar:${CFG.barHeight}px; --lst-status:${CFG.statusBarHeight}px; --lst-top:${CFG.barHeight}px;
          --lst-left:${CFG.dispoListWidth}vw; --lst-panel:${CFG.stationPanelWidth}px;
          --lst-eleft:${CFG.einzelListWidth}vw; --lst-radio:max(${CFG.einzelRadioHeight}vh, ${CFG.radioMinPx}px); --lst-build:${CFG.buildPanelWidth}px;
          --lst-dradio:max(${CFG.dispoRadioHeight}vh, ${CFG.radioMinPx}px); }

  /* ---------- Kopfzeile ---------- */
  #lst-bar { position:fixed; top:0; left:0; right:0; height:var(--lst-bar); z-index:10050; display:flex; align-items:center;
             gap:14px; padding:0 12px; font:600 13px/1 "Segoe UI", Arial, sans-serif; box-sizing:border-box; white-space:nowrap;
             overflow-x:auto; overflow-y:hidden; scrollbar-width:none; }
  #lst-bar::-webkit-scrollbar { display:none; }
  #lst-bar > * { flex-shrink:0; }
  #lst-counts { flex-shrink:1 !important; min-width:0; overflow:hidden; }
  /* In der PC-App steuert die App Fenster und Design – diese Knöpfe sind dort überflüssig */
  body.lst-in-app #lst-open-other, body.lst-in-app #lst-theme-btn, body.lst-in-app #lst-bar [data-lst-mode] { display:none !important; }
  body.lst-in-app #lst-btn-app { display:inline-block !important; }
  body.lst-in-app #lst-btn-gmute { display:none !important; }
  #lst-btn-app { background:#ffb300 !important; color:#111 !important; border-color:#ffb300 !important; }
  #lst-bar .lst-clock { font-variant-numeric:tabular-nums; font-size:20px; letter-spacing:1px; }
  #lst-bar .lst-date { opacity:.75; font-weight:400; }
  #lst-bar .lst-title { text-transform:uppercase; letter-spacing:2px; }
  #lst-bar .lst-sep { width:1px; align-self:stretch; margin:8px 0; opacity:.35; background:currentColor; }
  #lst-bar .lst-cnt b { font-variant-numeric:tabular-nums; margin-left:4px; }
  #lst-bar .lst-spacer { flex:1; }
  #lst-bar button { font:600 12px "Segoe UI", Arial, sans-serif; padding:5px 10px; border-radius:3px; cursor:pointer; }
  /* Kompakte Kopfzeile (Laptop) */
  body.lst-compact #lst-bar { gap:8px; padding:0 8px; }
  body.lst-compact #lst-bar .lst-date { display:none; }
  body.lst-compact #lst-bar .lst-title { letter-spacing:1px; }
  body.lst-compact #lst-bar .lst-clock { font-size:18px; letter-spacing:0; }
  body.lst-compact #lst-bar button { padding:4px 7px; }
  body.lst-compact #lst-bar .lst-cnt b, body.lst-compact #lst-bar .lst-kh b, body.lst-compact #lst-bar .lst-sum b { margin-left:2px; }
  body.lst-compact #lst-counts { font-size:12px; }
  body.lst-active { padding-top:var(--lst-bar) !important; }
  body.lst-active footer, body.lst-active #footer_hr, body.lst-active #bigMapMenu { display:none !important; }
  body:not(.lst-mode-karte):not(.lst-mode-einzel) #lst-btn-stations,
  body:not(.lst-mode-dispo):not(.lst-mode-einzel) #lst-btn-sound,
  body:not(.lst-mode-karte):not(.lst-mode-einzel) #lst-btn-build,
  body:not(.lst-mode-karte):not(.lst-mode-einzel) #lst-btn-cov,
  body:not(.lst-mode-karte):not(.lst-mode-einzel) #lst-btn-home,
  body:not(.lst-mode-karte):not(.lst-mode-einzel) #lst-btn-sethome { display:none; }
  #lst-bar .lst-title { cursor:default; user-select:none; }

  /* ---------- Bau-Fenster (Karte / 1 Bildschirm) ---------- */
  body.lst-mode-karte.lst-build-open #buildings_outer, body.lst-mode-einzel.lst-build-open #buildings_outer {
       display:block !important; position:fixed !important; top:var(--lst-top) !important; right:0 !important; left:auto !important;
       bottom:var(--lst-status) !important; width:var(--lst-build) !important; height:auto !important; margin:0 !important; padding:0 !important;
       z-index:10030; overflow-y:auto !important; box-sizing:border-box; opacity:1 !important; visibility:visible !important; pointer-events:auto !important; }
  body.lst-mode-einzel.lst-build-open #buildings_outer { bottom:calc(var(--lst-status) + var(--lst-radio)) !important; }
  body.lst-build-open #buildings_outer #buildings, body.lst-build-open #buildings_outer .panel { height:auto !important; max-height:none !important; }
  body.lst-build-open #buildings_outer #building_panel_body { height:auto !important; max-height:none !important; overflow:visible !important; }
  body.lst-mode-karte.lst-build-open #map_outer, body.lst-mode-einzel.lst-build-open #map_outer { right:var(--lst-build) !important; }
  #lst-bar .lst-kh b, #lst-bar .lst-sum b { font-variant-numeric:tabular-nums; margin-left:4px; }
  #lst-bar .lst-kh-full { color:#ff5252 !important; }
  #lst-bar .lst-kh-warn { color:#ffa726 !important; }
  #lst-btn-names { animation:lst-pulse 1.6s ease-in-out infinite; }
  @keyframes lst-pulse { 50% { box-shadow:0 0 0 3px rgba(255,179,0,.55); } }

  /* ---------- Benennen-Dialog ---------- */
  #lst-names { display:none; position:fixed; top:calc(var(--lst-bar) + 6px); right:12px; width:620px; max-height:70vh; z-index:10060;
       flex-direction:column; border-radius:4px; box-shadow:0 8px 28px rgba(0,0,0,.45); font:13px "Segoe UI", Arial, sans-serif; }
  #lst-names.lst-open { display:flex; }
  #lst-names .lst-n-head { padding:8px 12px; font-weight:700; text-transform:uppercase; letter-spacing:1px; font-size:12px; }
  #lst-names .lst-n-list { overflow-y:auto; padding:4px 12px; flex:1 1 auto; }
  #lst-names .lst-n-row { display:grid; grid-template-columns:1fr 1.4fr auto; gap:8px; align-items:center; padding:5px 0; }
  #lst-names .lst-n-old { font-size:12px; opacity:.8; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  #lst-names .lst-n-old small { display:block; opacity:.75; }
  #lst-names input { font:13px "Segoe UI", Arial, sans-serif; padding:4px 6px; border-radius:3px; width:100%; box-sizing:border-box; }
  #lst-names .lst-n-foot { display:flex; gap:8px; justify-content:flex-end; align-items:center; padding:8px 12px; }
  #lst-names .lst-n-foot span { flex:1; font-size:12px; opacity:.85; }
  #lst-names button { font:600 12px "Segoe UI", Arial, sans-serif; padding:4px 10px; border-radius:3px; cursor:pointer; }
  /* Lehrgänge & Ausbauten: Zeilen mit Platz für lange Namen */
  #lst-names .lst-n-rrow { grid-template-columns:1fr auto 80px; }
  #lst-names .lst-n-rrow .lst-n-old { white-space:normal; overflow:visible; opacity:1; }
  #lst-names .lst-n-rhead { display:flex; justify-content:space-between; align-items:center; padding:6px 0 4px; font-weight:700; }
  /* Handy: Dialoge füllen die Breite, Zeilen brechen um statt abzuschneiden */
  body.lst-mode-handy #lst-names { left:6px; right:6px; width:auto; max-height:calc(100dvh - var(--lst-top, 70px) - var(--lst-tabs, 58px) - var(--lst-sb, 0px) - 20px); }
  body.lst-mode-handy #lst-names .lst-n-list { padding:4px 10px; }
  /* Offenes Fenster: Sprechwunsch-Leiste weg, sonst liegt sie über den Knöpfen */
  body.lst-mode-handy:has(#lst-names.lst-open) { --lst-sb:0px !important; }
  body.lst-mode-handy:has(#lst-names.lst-open) #lst-sprechbar { display:none !important; }
  body.lst-mode-handy #lst-names .lst-n-srow { grid-template-columns:1fr auto !important; gap:4px 8px; padding:8px 0; }
  body.lst-mode-handy #lst-names .lst-n-srow > :nth-child(2) { grid-row:2; grid-column:1 / -1; }
  body.lst-mode-handy #lst-names .lst-n-srow > :nth-child(1) { font-size:14px; }
  body.lst-mode-handy #lst-names .lst-n-srow select { height:36px; font-size:14px; }
  body.lst-mode-handy #lst-names .lst-n-long { display:none; }
  body.lst-mode-handy #lst-names .lst-n-rrow { grid-template-columns:1fr auto; grid-template-areas:"info btn" "mid btn"; row-gap:4px; padding:8px 0; }
  body.lst-mode-handy #lst-names .lst-n-rrow > :nth-child(1) { grid-area:info; }
  body.lst-mode-handy #lst-names .lst-n-rrow > :nth-child(2) { grid-area:mid; }
  body.lst-mode-handy #lst-names .lst-n-rrow > :nth-child(3) { grid-area:btn; align-self:center; }
  body.lst-mode-handy #lst-names .lst-n-rrow > div:empty { display:none; }
  body.lst-mode-handy #lst-names .lst-n-rrow > :nth-child(2):not(:has(button)) { font-size:12px; opacity:.85; }
  body.lst-mode-handy #lst-names .lst-n-rrow > :nth-child(2) button { width:100%; }
  body.lst-mode-handy #lst-names .lst-n-foot { flex-wrap:wrap; padding:8px 10px; }
  body.lst-mode-handy #lst-names .lst-n-foot span { flex:0 0 100%; }
  body.lst-mode-handy #lst-names .lst-n-foot button { flex:1 1 0; min-height:34px; }
  body.lst-mode-handy #lst-names button { min-height:32px; }
  body.lst-theme-klassisch #lst-names { background:#fff; color:#333; border:1px solid #ccc; }
  body.lst-theme-klassisch #lst-names .lst-n-head { background:#c9302c; color:#fff; }
  body.lst-theme-klassisch #lst-names .lst-n-row { border-bottom:1px solid #eee; }
  body.lst-theme-klassisch #lst-names input { border:1px solid #ccc; }
  body.lst-theme-klassisch #lst-names button { background:#fff; border:1px solid #ccc; color:#333; }
  body.lst-theme-klassisch #lst-names button.lst-primary { background:#c9302c; border-color:#c9302c; color:#fff; }
  body.lst-theme-leitstelle #lst-names { background:#0f1720; color:#cfd8dc; border:1px solid #2c3e50; }
  body.lst-theme-leitstelle #lst-names .lst-n-head { background:#16212c; color:#ffb300; border-bottom:2px solid #ffb300; }
  body.lst-theme-leitstelle #lst-names .lst-n-row { border-bottom:1px solid #1a2733; }
  body.lst-theme-leitstelle #lst-names input { background:#0b1117; color:#e0e6ea; border:1px solid #2c3e50; }
  body.lst-theme-leitstelle #lst-names button { background:#16212c; border:1px solid #2c3e50; color:#cfd8dc; }
  body.lst-theme-leitstelle #lst-names button.lst-primary { background:#ffb300; border-color:#ffb300; color:#0d141c; }

  /* ---------- Modus EIN BILDSCHIRM ---------- */
  body.lst-mode-einzel #buildings_outer, body.lst-mode-einzel #chat_outer { display:none !important; }
  body.lst-mode-einzel #missions_outer { position:fixed !important; top:var(--lst-top) !important; left:0 !important; width:var(--lst-eleft) !important;
       bottom:var(--lst-status) !important; height:auto !important; display:flex !important; flex-direction:column; margin:0 !important; padding:0 !important;
       box-sizing:border-box; z-index:20; opacity:1 !important; visibility:visible !important; pointer-events:auto !important; }
  body.lst-mode-einzel #map_outer { position:fixed !important; top:var(--lst-top) !important; left:var(--lst-eleft) !important; right:0 !important;
       bottom:calc(var(--lst-status) + var(--lst-radio)) !important; width:auto !important; height:auto !important; padding:0 !important; margin:0 !important; z-index:1; }
  body.lst-mode-einzel.lst-stations-open #map_outer { right:var(--lst-panel) !important; }
  body.lst-mode-einzel #map { width:100% !important; height:100% !important; }
  body.lst-mode-einzel #radio_outer { position:fixed !important; left:var(--lst-eleft) !important; right:0 !important; bottom:var(--lst-status) !important;
       top:auto !important; width:auto !important; height:var(--lst-radio) !important; display:flex !important; flex-direction:column; margin:0 !important;
       padding:0 !important; box-sizing:border-box; z-index:20; opacity:1 !important; visibility:visible !important; pointer-events:auto !important; }
  body.lst-mode-einzel #missions, body.lst-mode-einzel #radio, body.lst-mode-einzel #radio > .panel {
       display:flex !important; flex-direction:column; flex:1 1 auto; min-height:0; height:100% !important; margin:0 !important; }
  body.lst-mode-einzel #missions-panel-body, body.lst-mode-einzel #radio_panel_body {
       flex:1 1 auto; min-height:0; height:auto !important; max-height:none !important; overflow-y:auto !important; }
  body.lst-mode-einzel .ui-resizable-handle { display:none !important; }
  /* Kopf der Einsatzliste (Filter, Sortierung) nie stauchen – sonst schiebt sich die lange Liste darüber */
  body.lst-mode-einzel #missions-panel-head, body.lst-mode-dispo #missions-panel-head { flex:0 0 auto !important; height:auto !important; max-height:none !important; overflow:visible !important; }
  body.lst-mode-einzel #missions-panel-body, body.lst-mode-dispo #missions-panel-body { flex:1 1 0 !important; }
  body.lst-mode-einzel .big_map_window_head { cursor:default !important; }
  body.lst-mode-einzel #lightbox_background { position:fixed !important; top:var(--lst-top) !important; left:var(--lst-eleft) !important;
       right:0 !important; bottom:var(--lst-status) !important; width:auto !important; height:auto !important; opacity:0 !important; pointer-events:none !important; }
  body.lst-mode-einzel #lightbox_box { position:fixed !important; top:var(--lst-top) !important; left:var(--lst-eleft) !important;
       right:0 !important; bottom:var(--lst-status) !important; width:auto !important; height:auto !important; margin:0 !important; z-index:10035 !important;
       border-radius:0 !important; box-sizing:border-box; box-shadow:-4px 0 18px rgba(0,0,0,.45) !important; }
  body.lst-mode-einzel #lightbox_box iframe.lightbox_iframe { width:100% !important; height:calc(100% - 34px) !important; border:0 !important; }

  /* ---------- Modus HANDY: eine Spalte, unten Reiter ---------- */
  #lst-tabs { display:none; }
  body.lst-mode-handy { --lst-tabs:58px; overflow:hidden !important; }
  body.lst-mode-handy #lst-tabs { display:flex; position:fixed; left:0; right:0; bottom:0; height:var(--lst-tabs); z-index:10070;
       font:600 11px "Segoe UI", Arial, sans-serif; padding-bottom:env(safe-area-inset-bottom); }
  #lst-tabs button { flex:1; border:0; background:none; color:inherit; display:flex; flex-direction:column; align-items:center; justify-content:center;
       gap:2px; font:inherit; position:relative; padding:0; -webkit-tap-highlight-color:transparent; }
  #lst-tabs button .lst-t-ico { font-size:20px; line-height:1; }
  #lst-tabs button .lst-t-badge { position:absolute; top:4px; left:calc(50% + 6px); min-width:18px; height:18px; padding:0 4px; border-radius:9px;
       background:#e53935; color:#fff; font:700 11px/18px Arial, sans-serif; box-sizing:border-box; }
  #lst-tabs button .lst-t-badge:empty { display:none; }
  body.lst-mode-handy #lst-bar { gap:4px 6px; padding:3px 6px; flex-wrap:wrap; align-content:center; overflow:hidden; }
  body.lst-mode-handy #lst-counts { order:99; flex:0 0 100% !important; overflow-x:auto; overflow-y:hidden; white-space:nowrap; }
  body.lst-mode-handy #lst-bar .lst-spacer { display:block !important; flex:1 1 auto; }
  #lst-sprechbar { display:none; }
  #lst-settings { display:none; position:fixed; inset:0; z-index:10100; background:rgba(0,0,0,.6); align-items:flex-start; justify-content:center; overflow:auto; }
  #lst-settings.lst-open { display:flex; }
  #lst-settings .lst-s-box { background:#121c26; color:#e0e6ea; border:1px solid #2c3e50; border-radius:10px; width:min(480px, 96vw); margin:max(8px, 2vh) auto; padding:12px 14px 14px; font:15px "Segoe UI", Arial, sans-serif; box-sizing:border-box; }
  #lst-settings h3 { margin:0 0 6px; font-size:18px; color:#ffb300; display:flex; align-items:center; justify-content:space-between; }
  #lst-settings h4 { margin:14px 0 4px; font-size:12px; letter-spacing:.6px; text-transform:uppercase; color:#90a4ae; }
  #lst-settings .lst-s-row { display:flex; align-items:center; justify-content:space-between; gap:10px; padding:8px 0; border-bottom:1px solid #1f2d3a; min-height:36px; }
  #lst-settings .lst-s-row:last-child { border-bottom:0; }
  #lst-settings .lst-s-seg { display:flex; gap:4px; }
  #lst-settings button { background:#1f2d3a; color:#e0e6ea; border:1px solid #2c3e50; border-radius:6px; padding:6px 10px; font:inherit; min-height:34px; }
  #lst-settings button.lst-on { background:#ffb300; color:#111; border-color:#ffb300; font-weight:700; }
  #lst-settings .lst-s-hint { font-size:12px; color:#78909c; margin-top:2px; }
  body.lst-mode-handy.lst-has-s5 { --lst-sb:46px; }   /* mit Liste setzt updateSprechBar() die Höhe */
  body.lst-mode-handy.lst-has-s5 #lst-sprechbar { display:flex; position:fixed; left:0; right:0; bottom:var(--lst-tabs); height:var(--lst-sb); z-index:10065;
       align-items:center; justify-content:center; gap:8px; background:#c62828; color:#fff; font:700 15px "Segoe UI", Arial, sans-serif;
       border-top:2px solid #ff5252; cursor:pointer; -webkit-tap-highlight-color:transparent; animation:lst-sb-pulse 2s ease-in-out infinite; }
  @keyframes lst-sb-pulse { 50% { background:#e53935; } }
  body.lst-mode-handy.lst-has-s5 #lst-sprechbar.lst-sb-list { flex-direction:column; align-items:stretch; justify-content:flex-start; gap:0; animation:none; background:#2a1215; overflow:hidden; box-sizing:border-box; }
  #lst-sprechbar .lst-sb-head { flex:0 0 32px; display:flex; align-items:center; justify-content:center; background:#c62828; font-size:14px; white-space:nowrap; animation:lst-sb-pulse 2s ease-in-out infinite; }
  #lst-sprechbar .lst-sb-rows { flex:1 1 auto; overflow-y:auto; }
  #lst-sprechbar .lst-sb-row { display:flex; align-items:center; gap:8px; height:32px; padding:0 10px; box-sizing:border-box; border-top:1px solid #4a1f24; font-size:13px; font-weight:400; }
  #lst-sprechbar .lst-sb-row b { flex:0 1 auto; max-width:55%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  #lst-sprechbar .lst-sb-row span { flex:1 1 0; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:#ffcdd2; }
  #lst-sprechbar .lst-sb-row small { flex:0 0 auto; color:#ffcdd2; }
  #lst-sprechbar .lst-sb-row.lst-sb-old small { color:#ffb300; font-weight:700; }
  #lst-settings .lst-gap { padding:6px 0; border-bottom:1px solid #1f2d3a; font-size:14px; }
  #lst-settings .lst-gap small { display:block; color:#78909c; }
  body.lst-mode-handy #lst-bar .lst-title, body.lst-mode-handy #lst-bar .lst-date, body.lst-mode-handy #lst-bar .lst-sep,
  body.lst-mode-handy #lst-bar .lst-spacer, body.lst-mode-handy #lst-bar [data-lst-mode], body.lst-mode-handy #lst-open-other,
  body.lst-mode-handy #lst-btn-stations, body.lst-mode-handy #lst-btn-home, body.lst-mode-handy #lst-btn-sethome,
  body.lst-mode-handy #lst-btn-cov, body.lst-mode-handy #lst-btn-build { display:none !important; }
  body.lst-mode-handy #lst-btn-nav { display:inline-block !important; }
  body.lst-mode-handy #lst-theme-btn { display:none !important; } /* Design steht im ⚙️-Menü, sonst bricht die Kopfzeile um */
  body.lst-mode-handy #lst-bar .lst-clock { font-size:15px; letter-spacing:0; flex:0 0 auto; }
  body.lst-mode-handy #lst-counts { flex:1 1 auto; min-width:0; overflow-x:auto; white-space:nowrap; scrollbar-width:none; font-size:12px; }
  body.lst-mode-handy #lst-counts::-webkit-scrollbar { display:none; }
  body.lst-mode-handy #lst-bar button { flex:0 0 auto; min-height:30px; min-width:34px; padding:4px 6px; font-size:14px; }
  body.lst-mode-handy.lst-hide-nav #col_navbar_holder { display:none !important; }
  body.lst-mode-handy #buildings_outer, body.lst-mode-handy #chat_outer { display:none !important; }
  body.lst-mode-handy #map_outer { position:fixed !important; top:var(--lst-top) !important; left:0 !important; right:0 !important;
       bottom:calc(var(--lst-tabs) + var(--lst-status)) !important; width:auto !important; height:auto !important; padding:0 !important; margin:0 !important; z-index:1; }
  body.lst-mode-handy #map { width:100% !important; height:100% !important; }
  body.lst-mode-handy #missions_outer, body.lst-mode-handy #radio_outer { position:fixed !important; top:var(--lst-top) !important; left:0 !important; right:0 !important;
       bottom:calc(var(--lst-tabs) + var(--lst-sb, 0px)) !important; width:auto !important; height:auto !important; display:none !important; flex-direction:column; margin:0 !important;
       padding:0 !important; box-sizing:border-box; z-index:20; opacity:1 !important; visibility:visible !important; pointer-events:auto !important; }
  body.lst-mode-handy.lst-htab-einsaetze #missions_outer, body.lst-mode-handy.lst-htab-funk #radio_outer { display:flex !important; }
  body.lst-mode-handy #missions, body.lst-mode-handy #radio, body.lst-mode-handy #radio > .panel {
       display:flex !important; flex-direction:column; flex:1 1 auto; min-height:0; height:100% !important; margin:0 !important; }
  body.lst-mode-handy #missions-panel-head { flex:0 0 auto !important; height:auto !important; max-height:none !important; overflow:visible !important; }
  body.lst-mode-handy #missions-panel-body, body.lst-mode-handy #radio_panel_body { flex:1 1 0 !important; min-height:0; height:auto !important;
       max-height:none !important; overflow-y:auto !important; -webkit-overflow-scrolling:touch; }
  body.lst-mode-handy .ui-resizable-handle { display:none !important; }
  body.lst-mode-handy .missionSideBarEntry { font-size:14px; }
  body.lst-mode-handy .missionSideBarEntry .btn, body.lst-mode-handy #missions-panel-head .btn { min-height:30px; }
  body.lst-mode-handy #lst-status { display:none; }
  body.lst-mode-handy.lst-htab-karte #lst-status { display:flex; position:fixed; left:0; right:0; bottom:var(--lst-tabs); height:var(--lst-status); z-index:10040;
       align-items:center; gap:6px; padding:0 6px; box-sizing:border-box; font:600 12px "Segoe UI", Arial, sans-serif; overflow-x:auto; }
  body.lst-mode-handy:not(.lst-htab-karte) #lst-status { display:none !important; }
  body.lst-mode-handy.lst-htab-wachen #lst-stations { display:flex !important; flex-direction:column; position:fixed; top:var(--lst-top); left:0; right:0;
       bottom:calc(var(--lst-tabs) + var(--lst-sb, 0px)); width:auto; z-index:25; box-sizing:border-box; font:14px "Segoe UI", Arial, sans-serif; }
  body.lst-mode-handy:not(.lst-htab-wachen) #lst-stations { display:none !important; }
  body.lst-mode-handy.lst-htab-gebaeude #lst-bld { display:flex; flex-direction:column; position:fixed; top:var(--lst-top); left:0; right:0;
       bottom:calc(var(--lst-tabs) + var(--lst-sb, 0px)); z-index:25; font:13px "Segoe UI", Arial, sans-serif; overflow:hidden; }
  body.lst-mode-handy #lst-bld .lst-b-top input[type=search] { width:100%; }
  body.lst-mode-handy #lst-bld > div { overflow-x:auto; }
  body.lst-mode-handy #lightbox_background { position:fixed !important; top:var(--lst-top) !important; left:0 !important; right:0 !important;
       bottom:var(--lst-tabs) !important; width:auto !important; height:auto !important; opacity:0 !important; pointer-events:none !important; }
  body.lst-mode-handy #lightbox_box { position:fixed !important; top:var(--lst-top) !important; left:0 !important; right:0 !important;
       bottom:var(--lst-tabs) !important; width:auto !important; height:auto !important; margin:0 !important; z-index:10035 !important;
       border-radius:0 !important; box-sizing:border-box; }
  body.lst-mode-handy #lightbox_box iframe.lightbox_iframe { width:100% !important; height:calc(100% - 34px) !important; border:0 !important; }
  body.lst-mode-handy #lightbox_close { font-size:28px !important; padding:0 10px !important; }
  body.lst-mode-handy #lst-names { left:6px; right:6px; width:auto; max-height:calc(100dvh - var(--lst-bar) - var(--lst-tabs) - 18px); }
  body.lst-theme-klassisch #lst-tabs { background:#fff; color:#555; border-top:1px solid #ccc; box-shadow:0 -1px 4px rgba(0,0,0,.15); }
  body.lst-theme-klassisch #lst-tabs button.lst-on { color:#c9302c; }
  body.lst-theme-leitstelle #lst-tabs { background:#0d141c; color:#78909c; border-top:2px solid #1f2d3a; }
  body.lst-theme-leitstelle #lst-tabs button.lst-on { color:#ffb300; }
  body.lst-theme-klassisch.lst-mode-handy #missions_outer, body.lst-theme-klassisch.lst-mode-handy #radio_outer,
  body.lst-theme-klassisch.lst-mode-handy #lst-stations { background:#fff; }
  body.lst-theme-leitstelle.lst-mode-handy #missions_outer, body.lst-theme-leitstelle.lst-mode-handy #radio_outer,
  body.lst-theme-leitstelle.lst-mode-handy #lst-stations { background:#0b1117; }

  /* ---------- Modus KARTE ---------- */
  body.lst-mode-karte #missions_outer, body.lst-mode-karte #buildings_outer,
  body.lst-mode-karte #chat_outer, body.lst-mode-karte #radio_outer { display:none !important; }
  body.lst-mode-karte.lst-hide-nav #col_navbar_holder, body.lst-mode-einzel.lst-hide-nav #col_navbar_holder { display:none !important; }
  body:not(.lst-mode-karte):not(.lst-mode-einzel) #lst-btn-nav { display:none; }
  body.lst-mode-karte #map_outer { position:fixed !important; top:var(--lst-top) !important; left:0 !important; right:0 !important;
       bottom:var(--lst-status) !important; width:auto !important; height:auto !important; padding:0 !important; margin:0 !important; z-index:1; }
  body.lst-mode-karte.lst-stations-open #map_outer { right:var(--lst-panel) !important; }
  body.lst-mode-karte #map { width:100% !important; height:100% !important; }
  #lst-status { display:none; }
  body.lst-mode-karte #lst-status, body.lst-mode-einzel #lst-status { display:flex; position:fixed; left:0; right:0; bottom:0; height:var(--lst-status); z-index:10040;
       align-items:center; gap:8px; padding:0 10px; box-sizing:border-box; font:600 13px "Segoe UI", Arial, sans-serif; overflow-x:auto; }
  .lst-chip { display:inline-flex; align-items:center; gap:6px; padding:5px 9px; border-radius:3px; white-space:nowrap; }
  .lst-chip .lst-fms { display:inline-block; min-width:22px; text-align:center; padding:2px 5px; border-radius:2px; color:#fff; font-weight:700; }
  .lst-chip b { font-variant-numeric:tabular-nums; font-size:15px; }
  .lst-chip.lst-zero { opacity:.4; }
  .lst-alert { animation:lst-blink 1s ease-in-out infinite; }
  .lst-pulse-icon { background:none !important; border:0 !important; pointer-events:none; }
  .lst-pulse { width:70px; height:70px; border-radius:50%; box-sizing:border-box; border:4px solid #ffb300;
               box-shadow:0 0 12px #ffb300; animation:lst-pulse-ring 1.2s ease-out infinite; }
  @keyframes lst-pulse-ring { 0% { transform:scale(.3); opacity:1; } 100% { transform:scale(1.4); opacity:0; } }
  @keyframes lst-blink { 50% { opacity:.3; } }  /* nur abdunkeln – bleibt immer anklickbar */

  /* ---------- Wachenübersicht (Kartenmodus) ---------- */
  #lst-stations { display:none; }
  body.lst-mode-karte.lst-stations-open #lst-stations, body.lst-mode-einzel.lst-stations-open #lst-stations { display:flex; flex-direction:column;
       position:fixed; top:var(--lst-top); right:0; bottom:var(--lst-status); width:var(--lst-panel); z-index:10030; box-sizing:border-box;
       font:13px "Segoe UI", Arial, sans-serif; }
  body.lst-mode-einzel.lst-stations-open #lst-stations { bottom:calc(var(--lst-status) + var(--lst-radio)); }
  #lst-stations .lst-st-filter { display:flex; gap:4px; padding:6px 8px; flex:0 0 auto; }
  #lst-stations .lst-st-filter button { flex:1; font:600 11px "Segoe UI", Arial, sans-serif; padding:4px 0; border-radius:3px; cursor:pointer; }
  #lst-stations .lst-st-list { flex:1 1 auto; overflow-y:auto; padding:0 8px 8px; }
  .lst-st { margin:6px 0 0; border-radius:3px; padding:5px 7px; }
  .lst-st-head { display:flex; justify-content:space-between; gap:8px; font-weight:600; cursor:pointer; }
  .lst-st-head .lst-st-free { font-variant-numeric:tabular-nums; white-space:nowrap; }
  .lst-st-head .lst-st-free.lst-empty-st { color:#ff5252; }
  .lst-st-veh { display:flex; flex-wrap:wrap; gap:3px; margin-top:4px; }
  .lst-veh { display:inline-flex; align-items:center; gap:3px; font-size:11px; padding:1px 5px 1px 1px; border-radius:2px; white-space:nowrap; }
  .lst-veh i { font-style:normal; color:#fff; font-weight:700; padding:0 4px; border-radius:2px; }

  /* ---------- Einsatzliste ---------- */
  body.lst-active .missionSideBarEntry .panel { border-left-width:5px !important; border-left-style:solid !important; }
  body.lst-active .missionSideBarEntry .mission_panel_red { border-left-color:#e53935 !important; }
  body.lst-active .missionSideBarEntry .mission_panel_yellow { border-left-color:#fbc02d !important; }
  body.lst-active .missionSideBarEntry .mission_panel_green { border-left-color:#43a047 !important; }
  .lst-credits { float:right; font:600 11px "Segoe UI", Arial, sans-serif; padding:2px 6px; border-radius:2px; margin-left:6px; }
  .lst-missing-badge { display:none; float:right; font:700 11px "Segoe UI", Arial, sans-serif; padding:2px 6px; border-radius:2px; margin-left:6px;
                       background:#e53935; color:#fff; }
  .missionSideBarEntry.lst-missing .lst-missing-badge,
  .missionSideBarEntry.lst-covered-on-route .lst-missing-badge { display:inline-block; }
  .missionSideBarEntry.lst-covered-on-route .lst-missing-badge { background:#23516e; color:#e7f6ff; }
  /* Priorität: Sprechwunsch & neue Einsätze oben (nur Anzeige-Reihenfolge, DOM bleibt unverändert) */
  body.lst-active [id^="mission_list"] { display:flex !important; flex-direction:column; }
  .lst-sw-badge { display:none; float:right; font:700 11px "Segoe UI", Arial, sans-serif; padding:2px 6px; border-radius:2px; margin-left:6px;
                  background:#d32f2f; color:#fff; animation:lst-blink 1s steps(2, start) infinite; }
  .missionSideBarEntry.lst-sw .lst-sw-badge { display:inline-block; }
  body.lst-active .missionSideBarEntry.lst-sw > .panel { box-shadow:0 0 0 2px #d32f2f !important; }
  .missionSideBarEntry.lst-new > .panel { animation:lst-flash 1s ease-in-out 0s 6; }
  .lst-soon-badge { display:none; float:right; font:700 11px "Segoe UI", Arial, sans-serif; padding:2px 6px; border-radius:2px; margin-left:6px;
                    background:#7b1fa2; color:#fff; }
  .missionSideBarEntry.lst-soon .lst-soon-badge { display:inline-block; }
  /* Anfahrt: wer ist unterwegs / vor Ort, deckt das die fehlenden Fahrzeuge ab? */
  .missionSideBarEntry.lst-hidden-done { display:none !important; }
  #lst-openfilter { display:flex; align-items:center; flex-wrap:wrap; gap:8px; padding:3px 6px; font:12px "Segoe UI", Arial, sans-serif; }
  #lst-openfilter button { font:600 12px "Segoe UI", Arial, sans-serif; padding:2px 8px; border-radius:3px; cursor:pointer;
    background:transparent; color:inherit; border:1px solid rgba(128,128,128,.5); }
  #lst-openfilter button.lst-on { border-color:#ffb300; color:#ffb300; }
  #lst-openfilter span { cursor:pointer; opacity:.75; text-decoration:underline dotted; }
  .missionSideBarEntry .lst-entry-toggle { display:inline-block; cursor:pointer; width:16px; text-align:center; margin-right:2px;
    font-size:13px; opacity:.75; user-select:none; }
  .missionSideBarEntry .lst-entry-toggle:hover { opacity:1; }
  .missionSideBarEntry.lst-collapsed [id^="mission_missing_"],
  .missionSideBarEntry.lst-collapsed [id^="mission_patient"],
  .missionSideBarEntry.lst-collapsed .mission_patient,
  .missionSideBarEntry.lst-collapsed [id^="mission_prisoners_"],
  .missionSideBarEntry.lst-collapsed .lst-enroute { display:none !important; }
  .lst-enroute { font:12px/1.35 "Segoe UI", Arial, sans-serif; margin:3px 0 2px; }
  .lst-enroute .lst-er-sum { opacity:.85; }
  .lst-enroute .lst-er-toggle { cursor:pointer; opacity:1; padding:1px 4px; border-radius:2px; user-select:none; }
  .lst-enroute .lst-er-toggle:hover { background:rgba(128,128,128,.18); }
  .lst-enroute .lst-er-sum-miss { border-left:4px solid #e53935; background:rgba(229,57,53,.12); }
  .lst-enroute .lst-er-arrow { display:inline-block; width:10px; }
  .lst-enroute .lst-er-c-ok { color:#66bb6a; } .lst-enroute .lst-er-c-later { color:#42a5f5; } .lst-enroute .lst-er-c-miss { color:#ef5350; font-weight:600; }
  .lst-enroute .lst-er-row { margin-top:2px; padding:2px 6px; border-radius:2px; border-left:4px solid; }
  .lst-enroute .lst-er-ok { border-color:#43a047; background:rgba(67,160,71,.15); }
  .lst-enroute .lst-er-later { border-color:#1e88e5; background:rgba(30,136,229,.15); }
  .lst-enroute .lst-er-part { border-color:#fbc02d; background:rgba(251,192,45,.15); }
  .lst-enroute .lst-er-none { border-color:#e53935; background:rgba(229,57,53,.12); }
  .lst-enroute .lst-er-unk { border-color:#888; background:rgba(128,128,128,.12); }
  body.lst-active .missionSideBarEntry.lst-soon > .panel { box-shadow:0 0 0 2px #7b1fa2 !important; }
  @keyframes lst-flash { 50% { box-shadow:0 0 0 3px #ffb300; } }

  /* ---------- Modus DISPO ---------- */
  body.lst-mode-dispo #buildings_outer, body.lst-mode-dispo #chat_outer { display:none !important; }
  /* Karte bleibt aktiv (für Spiel-Logik), aber außerhalb des Bildschirms */
  body.lst-mode-dispo #map_outer { position:fixed !important; left:-20000px !important; top:0 !important; width:800px !important; height:600px !important; }
  /* Einsatzliste links über die volle Höhe, Funk rechts unten unter dem Alarmfenster */
  body.lst-mode-dispo #missions_outer, body.lst-mode-dispo #radio_outer {
       position:fixed !important; display:flex !important; flex-direction:column;
       margin:0 !important; padding:0 !important; box-sizing:border-box; z-index:20;
       opacity:1 !important; visibility:visible !important; pointer-events:auto !important; }
  body.lst-mode-dispo #missions_outer { top:var(--lst-top) !important; left:0 !important; width:var(--lst-left) !important; bottom:0 !important; height:auto !important; }
  body.lst-mode-dispo #radio_outer { left:var(--lst-left) !important; right:0 !important; bottom:0 !important; top:auto !important;
       width:auto !important; height:var(--lst-dradio) !important; }
  body.lst-mode-dispo #missions, body.lst-mode-dispo #radio, body.lst-mode-dispo #radio > .panel {
       display:flex !important; flex-direction:column; flex:1 1 auto; min-height:0; height:100% !important; margin:0 !important; }
  body.lst-mode-dispo #missions-panel-body, body.lst-mode-dispo #radio_panel_body {
       flex:1 1 auto; min-height:0; height:auto !important; max-height:none !important; overflow-y:auto !important; }
  body.lst-mode-dispo .ui-resizable-handle { display:none !important; }
  /* Sprechwünsche rechts in der Funkleiste (Dispo + Ein Bildschirm); oben im Funk werden die eigenen dafür ausgeblendet */
  #lst-sw-col { display:none; }
  body.lst-mode-dispo #radio_outer, body.lst-mode-einzel #radio_outer { flex-direction:row !important; }
  body.lst-mode-dispo #radio_outer > #radio, body.lst-mode-einzel #radio_outer > #radio { flex:1 1 0 !important; min-width:0 !important; }
  body.lst-mode-dispo #lst-sw-col, body.lst-mode-einzel #lst-sw-col { display:flex; flex-direction:column; flex:0 0 ${CFG.swColWidth}%; min-width:260px; max-width:1000px; min-height:0;
       box-sizing:border-box; border-left:2px solid #1f2d3a; background:#0f1a24; color:#cfd8dc; font:12px "Segoe UI", Arial, sans-serif; }
  body.lst-theme-klassisch #lst-sw-col { background:#f4f4f4; color:#222; border-left-color:#b0b0b0; }
  #lst-sw-col .lst-sw-head { flex:0 0 auto; padding:4px 8px; font-weight:700; background:#2b3947; color:#fff; }
  #lst-sw-col.lst-sw-has .lst-sw-head { background:#d32f2f; }
  #lst-sw-col .lst-sw-list { flex:1 1 auto; min-height:0; overflow-y:auto; }
  #lst-sw-col .lst-sw-row { display:flex; align-items:center; gap:6px; padding:3px 8px; border-bottom:1px solid rgba(128,128,128,.25); cursor:pointer; }
  #lst-sw-col .lst-sw-row:hover { background:rgba(255,167,0,.16); }
  #lst-sw-col .lst-sw-row b { white-space:nowrap; }
  #lst-sw-col .lst-sw-m { flex:1 1 auto; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; opacity:.85; }
  #lst-sw-col .lst-sw-row small { white-space:nowrap; opacity:.85; }
  #lst-sw-col .lst-sw-old small { color:#ff9800; font-weight:700; opacity:1; }
  #lst-sw-col .lst-sw-row button { flex:0 0 auto; padding:1px 7px; font-size:11px; font-weight:700; border-radius:3px; border:1px solid #b36b00; background:#ffa000; color:#000; cursor:pointer; }
  #lst-sw-col .lst-sw-empty { padding:8px; opacity:.7; }
  body.lst-mode-dispo #radio_messages_important li:not(.radio_message_alliance):not(:has(.radio_message_close)),
  body.lst-mode-einzel #radio_messages_important li:not(.radio_message_alliance):not(:has(.radio_message_close)) { display:none !important; }
  body.lst-mode-dispo .big_map_window_head { cursor:default !important; }
  /* Hintergrund unsichtbar, aber mit echter Größe – das Spiel berechnet daraus die Fenstergröße */
  body.lst-mode-dispo #lightbox_background { position:fixed !important; top:var(--lst-top) !important; left:var(--lst-left) !important;
       right:0 !important; bottom:var(--lst-dradio) !important; width:auto !important; height:auto !important; opacity:0 !important; pointer-events:none !important; }
  body.lst-mode-dispo #lightbox_box { position:fixed !important; top:var(--lst-top) !important; left:var(--lst-left) !important;
       right:0 !important; bottom:var(--lst-dradio) !important; width:auto !important; height:auto !important; margin:0 !important; z-index:30 !important;
       border-radius:0 !important; box-sizing:border-box; }
  body.lst-mode-dispo #lightbox_box iframe.lightbox_iframe { width:100% !important; height:calc(100% - 34px) !important; border:0 !important; }
  #lst-empty { display:none; }
  body.lst-mode-dispo #lst-empty { display:flex; position:fixed; top:var(--lst-top); left:var(--lst-left); right:0; bottom:var(--lst-dradio); z-index:10;
       align-items:center; justify-content:center; flex-direction:column; gap:10px; font:600 18px "Segoe UI", Arial, sans-serif; letter-spacing:1px; }
  #lst-empty small { font-weight:400; font-size:13px; opacity:.7; letter-spacing:0; }

  /* ---------- Modus GEBÄUDE ---------- */
  body.lst-mode-gebaeude #missions_outer, body.lst-mode-gebaeude #buildings_outer,
  body.lst-mode-gebaeude #chat_outer, body.lst-mode-gebaeude #radio_outer { display:none !important; }
  body.lst-mode-gebaeude #map_outer { position:fixed !important; left:-20000px !important; top:0 !important; width:800px !important; height:600px !important; }
  #lst-bld { display:none; }
  body.lst-mode-gebaeude #lst-bld { display:flex; flex-direction:column; position:fixed; top:var(--lst-top); left:0; right:0; bottom:0; z-index:15;
       font:13px "Segoe UI", Arial, sans-serif; overflow:hidden; }
  #lst-bld .lst-b-top { display:flex; align-items:center; gap:8px; padding:8px 12px; flex-wrap:wrap; flex:0 0 auto; }
  #lst-bld .lst-b-top .lst-b-spacer { flex:1; }
  #lst-bld button { font:600 12px "Segoe UI", Arial, sans-serif; padding:4px 10px; border-radius:3px; cursor:pointer; }
  #lst-bld input[type=search] { font:13px "Segoe UI", Arial, sans-serif; padding:4px 8px; border-radius:3px; width:200px; }
  #lst-bld .lst-b-tiles { display:flex; gap:8px; padding:0 12px 8px; flex-wrap:wrap; flex:0 0 auto; }
  #lst-bld .lst-x-grid { display:grid; grid-template-columns:repeat(auto-fill, minmax(min(360px, 100%), 1fr)); gap:10px; align-items:start; }
  #lst-bld .lst-x-card { padding:10px 12px; border-radius:6px; border:1px solid rgba(128,128,128,.35); border-left:4px solid #78909c; display:flex; flex-direction:column; gap:6px; }
  #lst-bld .lst-x-card.lst-x-now { border-left-color:#43a047; }
  #lst-bld .lst-x-head { display:flex; flex-wrap:wrap; justify-content:space-between; gap:2px 10px; overflow-wrap:anywhere; }
  #lst-bld .lst-x-head > span:last-child { white-space:nowrap; font-weight:600; }
  #lst-bld .lst-x-veh { padding-top:6px; border-top:1px solid rgba(128,128,128,.25); line-height:1.45; }
  #lst-bld .lst-x-veh a { cursor:pointer; text-decoration:underline dotted; }
  #lst-bld .lst-x-veh summary { cursor:pointer; font-size:12px; opacity:.8; }
  #lst-bld .lst-b-tile { padding:6px 10px; border-radius:4px; min-width:150px; max-width:420px; }
  #lst-bld .lst-b-tile b { font-size:20px; display:block; font-variant-numeric:tabular-nums; }
  #lst-bld .lst-b-tile small { display:block; opacity:.85; line-height:1.4; }
  #lst-bld .lst-b-tile a { cursor:pointer; text-decoration:underline dotted; }
  #lst-bld .lst-b-body { flex:1 1 auto; overflow:auto; padding:0 12px 12px; }
  #lst-bld table { width:100%; border-collapse:collapse; }
  #lst-bld th { position:sticky; top:0; text-align:left; padding:6px 8px; cursor:pointer; white-space:nowrap; z-index:1; }
  #lst-bld th.lst-nosort { cursor:default; }
  #lst-bld td { padding:5px 8px; vertical-align:top; }
  #lst-bld td.lst-num { font-variant-numeric:tabular-nums; white-space:nowrap; }
  #lst-bld .lst-b-name { font-weight:600; cursor:pointer; }
  #lst-bld .lst-b-type { display:inline-block; font:700 10px "Segoe UI", Arial, sans-serif; padding:1px 5px; border-radius:2px; margin-right:6px; color:#fff; }
  #lst-bld .lst-warn { color:#e53935; font-weight:700; }
  #lst-bld .lst-ok { color:#43a047; font-weight:600; }
  #lst-bld .lst-muted { opacity:.6; }
  #lst-bld h3 { font:700 14px "Segoe UI", Arial, sans-serif; margin:14px 0 6px; text-transform:uppercase; letter-spacing:1px; }
  body.lst-theme-klassisch #lst-bld { background:#f5f5f5; color:#333; }
  body.lst-theme-klassisch #lst-bld th { background:#e9e9e9; border-bottom:2px solid #c9302c; }
  body.lst-theme-klassisch #lst-bld td { border-bottom:1px solid #e0e0e0; background:#fff; }
  body.lst-theme-klassisch #lst-bld button { background:#fff; border:1px solid #ccc; color:#333; }
  body.lst-theme-klassisch #lst-bld button.lst-on { background:#c9302c; border-color:#c9302c; color:#fff; }
  body.lst-theme-klassisch #lst-bld .lst-b-tile { background:#fff; border:1px solid #ddd; }
  body.lst-theme-klassisch #lst-bld input { border:1px solid #ccc; }
  body.lst-theme-leitstelle #lst-bld { background:#0b1117; color:#cfd8dc; }
  body.lst-theme-leitstelle #lst-bld th { background:#16212c; color:#ffb300; border-bottom:2px solid #ffb300; }
  body.lst-theme-leitstelle #lst-bld td { border-bottom:1px solid #1a2733; background:#0f1720; }
  body.lst-theme-leitstelle #lst-bld tr:hover td { background:#13202c; }
  body.lst-theme-leitstelle #lst-bld button { background:#16212c; border:1px solid #2c3e50; color:#cfd8dc; }
  body.lst-theme-leitstelle #lst-bld button.lst-on { background:#ffb300; border-color:#ffb300; color:#0d141c; }
  body.lst-theme-leitstelle #lst-bld .lst-b-tile { background:#121c26; border:1px solid #22313f; }
  body.lst-theme-leitstelle #lst-bld input { background:#0b1117; color:#e0e6ea; border:1px solid #2c3e50; }
  body.lst-theme-leitstelle #lst-bld h3 { color:#ffb300; }
  body.lst-theme-leitstelle #lst-bld .lst-b-name:hover { color:#ffb300; }
  #lst-bld select { font:13px "Segoe UI", Arial, sans-serif; padding:3px 6px; border-radius:3px; max-width:260px; }
  body.lst-theme-klassisch #lst-bld select { border:1px solid #ccc; background:#fff; color:#333; }
  body.lst-theme-leitstelle #lst-bld select { background:#0b1117; color:#e0e6ea; border:1px solid #2c3e50; }
  #lst-bld .lst-p-reco { margin:8px 0 4px; padding:8px 12px; border-radius:4px; line-height:1.6; }
  body.lst-theme-klassisch #lst-bld .lst-p-reco { background:#fff8e1; border:1px solid #ffcc80; }
  body.lst-theme-leitstelle #lst-bld .lst-p-reco { background:#1d1a0e; border:1px solid #6d5200; }
  #lst-bld .lst-p-reco b.lst-p-h { display:inline-block; min-width:120px; }
  #lst-bld .lst-chip { display:inline-block; padding:1px 6px; margin:1px 2px; border-radius:3px; font-size:12px; white-space:nowrap; }
  body.lst-theme-klassisch #lst-bld .lst-chip { background:#eee; }
  body.lst-theme-leitstelle #lst-bld .lst-chip { background:#16212c; }
  #lst-bld table.lst-matrix td, #lst-bld table.lst-matrix th { text-align:center; padding:4px 6px; }
  #lst-bld table.lst-matrix td:first-child, #lst-bld table.lst-matrix th:first-child { text-align:left; }
  #lst-bld table.lst-matrix th small { display:block; font-weight:400; opacity:.75; }
  #lst-bld .lst-m-ok { color:#43a047; font-weight:700; }
  #lst-bld .lst-m-low { color:#ffa726; font-weight:700; }
  #lst-bld .lst-m-miss { color:#e53935; font-weight:700; }
  #lst-bld .lst-m-none { opacity:.25; }

  /* ---------- Design KLASSISCH ---------- */
  body.lst-theme-klassisch #lst-bar { background:#c9302c; color:#fff; box-shadow:0 1px 4px rgba(0,0,0,.35); }
  body.lst-theme-klassisch #lst-bar button { background:rgba(255,255,255,.15); color:#fff; border:1px solid rgba(255,255,255,.4); }
  body.lst-theme-klassisch #lst-bar button.lst-on { background:#fff; color:#c9302c; }
  body.lst-theme-klassisch #lst-status { background:#f5f5f5; border-top:1px solid #ccc; color:#333; }
  body.lst-theme-klassisch .lst-chip { background:#fff; border:1px solid #ddd; }
  body.lst-theme-klassisch #lst-empty { background:#eee; color:#888; }
  body.lst-theme-klassisch #lst-stations { background:#f5f5f5; border-left:1px solid #ccc; color:#333; }
  body.lst-theme-klassisch #lst-stations .lst-st-filter button { background:#fff; border:1px solid #ccc; color:#333; }
  body.lst-theme-klassisch #lst-stations .lst-st-filter button.lst-on { background:#c9302c; border-color:#c9302c; color:#fff; }
  body.lst-theme-klassisch .lst-st { background:#fff; border:1px solid #ddd; }
  body.lst-theme-klassisch .lst-veh { background:#eee; color:#333; }
  body.lst-theme-klassisch .lst-credits { background:#eee; color:#555; }

  /* ---------- Design LEITSTELLE (dunkel) ---------- */
  body.lst-theme-leitstelle { background:#070b10 !important; }
  body.lst-theme-leitstelle #lst-bar { background:#0d141c; color:#ffb300; border-bottom:2px solid #ffb300; }
  body.lst-theme-leitstelle #lst-bar .lst-clock { color:#fff; font-size:22px; }
  body.lst-theme-leitstelle #lst-bar .lst-cnt { color:#cfd8dc; }
  body.lst-theme-leitstelle #lst-bar .lst-cnt b { color:#fff; }
  body.lst-theme-leitstelle #lst-bar button { background:#16212c; color:#cfd8dc; border:1px solid #2c3e50; }
  body.lst-theme-leitstelle #lst-bar button.lst-on { background:#ffb300; color:#0d141c; border-color:#ffb300; }
  body.lst-theme-leitstelle #lst-status { background:#0d141c; border-top:2px solid #1f2d3a; color:#cfd8dc; }
  body.lst-theme-leitstelle .lst-chip { background:#121c26; border:1px solid #22313f; }
  body.lst-theme-leitstelle #lst-empty { background:#0b1117; color:#455a64; }
  body.lst-theme-leitstelle #lst-stations { background:#0d141c; border-left:2px solid #1f2d3a; color:#cfd8dc; }
  body.lst-theme-leitstelle #lst-stations .lst-st-filter button { background:#16212c; border:1px solid #2c3e50; color:#cfd8dc; }
  body.lst-theme-leitstelle #lst-stations .lst-st-filter button.lst-on { background:#ffb300; border-color:#ffb300; color:#0d141c; }
  body.lst-theme-leitstelle .lst-st { background:#121c26; border:1px solid #22313f; }
  body.lst-theme-leitstelle .lst-st-head:hover { color:#ffb300; }
  body.lst-theme-leitstelle .lst-veh { background:#1a2733; color:#cfd8dc; }
  body.lst-theme-leitstelle .lst-credits { background:#1f2d3a; color:#ffb300; }
  body.lst-theme-leitstelle .leaflet-tile-pane { filter:invert(1) hue-rotate(195deg) brightness(.82) contrast(.9) saturate(.35); }
  body.lst-theme-leitstelle .leaflet-container { background:#0b1117 !important; }
  /* Navigation & Aufklappmenüs */
  body.lst-theme-leitstelle #main_navbar, body.lst-theme-leitstelle #main_navbar .navbar-collapse,
  body.lst-theme-leitstelle #col_navbar_holder { background:#0d141c !important; border-color:#1f2d3a !important; }
  body.lst-theme-leitstelle #main_navbar .navbar-nav > li > a { color:#cfd8dc !important; }
  body.lst-theme-leitstelle #main_navbar .navbar-nav > li > a:hover,
  body.lst-theme-leitstelle #main_navbar .navbar-nav > .open > a { background:#16212c !important; color:#ffb300 !important; }
  body.lst-theme-leitstelle .dropdown-menu { background:#121c26 !important; border:1px solid #2c3e50 !important;
       box-shadow:0 6px 18px rgba(0,0,0,.6) !important; }
  body.lst-theme-leitstelle .dropdown-menu > li > a, body.lst-theme-leitstelle .dropdown-menu > li > span { color:#cfd8dc !important; }
  body.lst-theme-leitstelle .dropdown-menu > li > a:hover, body.lst-theme-leitstelle .dropdown-menu > li > a:focus,
  body.lst-theme-leitstelle .dropdown-menu > .active > a { background:#1f2d3a !important; color:#ffb300 !important; }
  body.lst-theme-leitstelle .dropdown-menu .divider { background:#22313f !important; }
  body.lst-theme-leitstelle .dropdown-menu img, body.lst-theme-leitstelle .dropdown-menu .icon { filter:grayscale(1) brightness(1.6); }
  body.lst-theme-leitstelle .dropdown-header { color:#78909c !important; }
  /* Fenster & Panels */
  body.lst-theme-leitstelle .overview_outer.bigMapWindow { border:1px solid #1f2d3a !important; box-shadow:none !important; }
  body.lst-theme-leitstelle .panel, body.lst-theme-leitstelle .panel-body, body.lst-theme-leitstelle #missions,
  body.lst-theme-leitstelle #missions-panel-body, body.lst-theme-leitstelle #missions-panel-head, body.lst-theme-leitstelle .sidebar-nav {
       background:#0f1720 !important; color:#cfd8dc !important; border-color:#1f2d3a !important; }
  body.lst-theme-leitstelle .panel-heading, body.lst-theme-leitstelle .big_map_window_head { background:#16212c !important; color:#ffb300 !important; border-color:#1f2d3a !important; }
  body.lst-theme-leitstelle .missionSideBarEntry .panel, body.lst-theme-leitstelle .missionSideBarEntry .panel-heading { background:#131e29 !important; color:#e0e6ea !important; }
  body.lst-theme-leitstelle .missionSideBarEntry a { color:#90caf9 !important; }
  body.lst-theme-leitstelle .missionSideBarEntry .btn-default { background:#1f2d3a !important; color:#ffb300 !important; border-color:#2c3e50 !important; }
  body.lst-theme-leitstelle .alert-info { background:#0d2a3a !important; color:#b3e5fc !important; border-color:#164a63 !important; }
  body.lst-theme-leitstelle #radio_messages li, body.lst-theme-leitstelle #radio_messages_important li { border-color:#1f2d3a !important; color:#cfd8dc; }
  body.lst-theme-leitstelle input.form-control, body.lst-theme-leitstelle #search_input_field_missions,
  body.lst-theme-leitstelle select { background:#0b1117 !important; color:#e0e6ea !important; border-color:#2c3e50 !important; }
  body.lst-theme-leitstelle #lightbox_box { background:#0b1117 !important; border-color:#1f2d3a !important; }
  body.lst-theme-leitstelle #lightbox_close { color:#ffb300 !important; opacity:1 !important; }
  `;

  // ===========================================================================
  // CSS im Alarmfenster (iframe): Dunkles Design + Einsatzhelfer
  // ===========================================================================
  const iframeDarkCss = `
  body { background:#0b1117 !important; color:#cfd8dc !important; }
  .panel, .panel-body, .well, .table, .table td, .table th, .list-group-item, .modal-content { background:#0f1720 !important; color:#cfd8dc !important; border-color:#1f2d3a !important; }
  .panel-heading, .table thead th { background:#16212c !important; color:#ffb300 !important; border-color:#1f2d3a !important; }
  .table-striped > tbody > tr:nth-of-type(odd) > td { background:#121c26 !important; }
  .table-hover > tbody > tr:hover > td, tr.success > td, tr.success { background:#1b3a24 !important; }
  .nav-tabs { border-color:#1f2d3a !important; }
  .nav-tabs > li > a { color:#90a4ae !important; border-color:transparent !important; }
  .nav-tabs > li.active > a { background:#16212c !important; color:#ffb300 !important; border-color:#1f2d3a !important; }
  .navbar, .navbar-default { background:#0d141c !important; border-color:#1f2d3a !important; }
  .dropdown-menu { background:#121c26 !important; border-color:#2c3e50 !important; }
  .dropdown-menu > li > a { color:#cfd8dc !important; }
  .dropdown-menu > li > a:hover { background:#1f2d3a !important; color:#ffb300 !important; }
  a { color:#90caf9; }
  input, select, textarea, .form-control { background:#0b1117 !important; color:#e0e6ea !important; border-color:#2c3e50 !important; }
  h1, h2, h3, h4, h5 { color:#ffffff; }
  .alert-info { background:#0d2a3a !important; color:#b3e5fc !important; border-color:#164a63 !important; }
  .alert-danger { background:#3a0d0d !important; color:#ffcdd2 !important; border-color:#631616 !important; }
  .alert-warning { background:#3a2f0d !important; color:#ffe082 !important; border-color:#634f16 !important; }
  .alert-success { background:#12301a !important; color:#c8e6c9 !important; border-color:#1f5c2c !important; }
  `;

  const iframeHelperCss = `
  #lst-thw { margin:6px 0 10px; font:13px "Segoe UI", Arial, sans-serif; }
  #lst-thw .lst-thw-title { text-transform:uppercase; letter-spacing:1px; font-size:11px; font-weight:700; color:#1565c0; margin-right:6px; }
  #lst-thw .lst-thw-row { display:flex; flex-wrap:wrap; gap:5px; align-items:center; }
  #lst-thw button { font:600 12px "Segoe UI", Arial, sans-serif; padding:4px 10px; border-radius:3px; cursor:pointer; border:1px solid #1565c0;
                    background:#1565c0; color:#fff; }
  #lst-thw button.lst-thw-part { background:#f9a825; border-color:#f9a825; color:#111; }
  #lst-thw button.lst-thw-none { background:transparent; color:#90a4ae; border-color:#90a4ae; cursor:default; }
  #lst-thw button small { font-weight:400; opacity:.85; margin-left:4px; }
  #lst-thw .lst-thw-msg { font-size:12px; color:#607d8b; margin-top:4px; }
  body.lst-dark #lst-thw .lst-thw-title { color:#64b5f6; }
  #lst-helper { margin:6px 0 10px; border:1px solid #d0d7de; border-left:4px solid #c9302c; border-radius:4px; background:#fafafa;
                padding:6px 8px; font:13px "Segoe UI", Arial, sans-serif; color:#222; }
  #lst-helper .lst-h-head { display:flex; gap:12px; align-items:baseline; flex-wrap:wrap; margin-bottom:6px; }
  #lst-helper .lst-h-title { text-transform:uppercase; letter-spacing:1px; font-size:11px; font-weight:700; color:#c9302c; }
  #lst-helper .lst-h-meta { color:#555; font-size:12px; }
  #lst-helper .lst-h-meta b { color:#222; }
  #lst-helper .lst-h-grid { display:flex; flex-wrap:wrap; gap:5px; }
  #lst-helper .lst-h-item { display:inline-flex; align-items:center; gap:6px; padding:3px 8px; border-radius:3px; border:1px solid; font-weight:600; }
  #lst-helper .lst-h-item .lst-h-n { font-size:14px; font-variant-numeric:tabular-nums; }
  #lst-helper .lst-h-item small { font-weight:400; opacity:.85; }
  #lst-helper .lst-h-item.lst-h-click { cursor:pointer; user-select:none; -webkit-user-select:none; }
  #lst-helper .lst-h-item.lst-h-click:hover { filter:brightness(1.3); box-shadow:0 0 0 1px currentColor; }
  #lst-helper .lst-h-item.lst-h-click:active { transform:translateY(1px); }
  #lst-helper .lst-h-ok   { background:#e8f5e9; border-color:#66bb6a; color:#1b5e20; }
  #lst-helper .lst-h-sel  { background:#e3f2fd; border-color:#42a5f5; color:#0d47a1; }
  #lst-helper .lst-h-miss { background:#ffebee; border-color:#ef5350; color:#b71c1c; }
  #lst-helper .lst-h-unk  { background:#f5f5f5; border-color:#bbb; color:#333; }
  #lst-helper .lst-h-opt  { border-style:dashed; }
  #lst-helper .lst-h-foot { margin-top:6px; font-size:11px; color:#777; }
  /* AAO-Spalten: Breite nach Inhalt statt fester Bootstrap-Spalten, damit sich nichts überlappt */
  #mission-aao-group .tab-pane > .row, #mission_aao_no_category { display:flex !important; flex-wrap:wrap; gap:4px 14px; margin:4px 0 0 !important; }
  #mission-aao-group .tab-pane > .row::before, #mission-aao-group .tab-pane > .row::after,
  #mission_aao_no_category::before, #mission_aao_no_category::after { display:none !important; }
  #mission-aao-group .tab-pane > .row > [class*="col-"], #mission_aao_no_category > [class*="col-"] {
       float:none !important; width:auto !important; flex:0 0 auto; padding:0 !important; display:flex; flex-direction:column; gap:3px; }
  #mission-aao-group .tab-pane > .row > [class*="col-"]:empty, #mission_aao_no_category > [class*="col-"]:empty { display:none; }
  #mission-aao-group .tab-pane > .row > [class*="col-"] > br { display:none; }
  #mission-aao-group a.aao_btn { display:flex !important; align-items:center; justify-content:space-between; gap:8px; margin:0 !important; }
  #lst-helper .lst-h-btn { font:600 12px "Segoe UI", Arial, sans-serif; padding:3px 10px; border-radius:3px; cursor:pointer;
                           background:#c9302c; color:#fff; border:1px solid #a52824; }
  #lst-helper .lst-h-btn:disabled { opacity:.4; cursor:default; }
  body.lst-dark #lst-helper .lst-h-btn { background:#ffb300; color:#0d141c; border-color:#ffb300; }
  #lst-helper .lst-h-err  { color:#b71c1c; }
  #lst-helper .lst-h-eng { margin-top:6px; padding:4px 8px; border-radius:3px; background:#fff3e0; border:1px solid #ffb74d; color:#6d3a00; font-size:12px; }
  #lst-helper .lst-h-eng div + div { margin-top:2px; }
  #lst-helper .lst-h-eng b { font-weight:700; }
  #lst-helper .lst-h-eng button { font:600 11px "Segoe UI", Arial, sans-serif; padding:0 6px; margin-left:2px; border-radius:3px; cursor:pointer; }
  body.lst-dark #lst-helper .lst-h-eng { background:#2e1f08; border-color:#8d5a00; color:#ffcc80; }
  #lst-helper .lst-h-li { margin:1px 0 1px 14px; }
  #lst-bld .lst-crew { margin:0 0 12px; padding:6px 10px; border:1px solid rgba(128,128,128,.4); border-radius:4px; }
  #lst-bld .lst-crew summary { cursor:pointer; padding:2px 0; }
  #lst-bld .lst-crew summary button { margin-left:10px; }
  #lst-bld .lst-crew table { margin-top:6px; }
  #lst-helper .lst-h-pers.lst-h-pers-ok { background:#e8f5e9; border-color:#66bb6a; color:#1b5e20; }
  body.lst-dark #lst-helper .lst-h-pers.lst-h-pers-ok { background:#10291a; border-color:#2e7d32; color:#c8e6c9; }
  #lst-helper .lst-h-pers { margin-top:6px; padding:4px 8px; border-radius:3px; background:#e3f2fd; border:1px solid #64b5f6; color:#0d3c61; font-size:12px; line-height:1.6; }
  body.lst-dark #lst-helper .lst-h-pers { background:#0d2233; border-color:#1e5a8a; color:#bbdefb; }
  #lst-helper .lst-h-pers button { font:600 11px "Segoe UI", Arial, sans-serif; padding:0 6px; margin-left:4px; border-radius:3px; cursor:pointer; }
  #lst-transport { margin:6px 0 10px; padding:6px 10px; border-radius:4px; background:#e8f5e9; border:1px solid #66bb6a; color:#1b5e20;
                   font:13px "Segoe UI", Arial, sans-serif; }
  body.lst-dark #lst-transport { background:#0f2a14; border-color:#2e7d32; color:#c8e6c9; }
  #lst-transport button { font:600 12px "Segoe UI", Arial, sans-serif; padding:2px 10px; margin-left:8px; border-radius:3px; cursor:pointer;
                          background:#43a047; color:#fff; border:0; }
  body.lst-dark #lst-helper { background:#0f1720; border-color:#1f2d3a; border-left-color:#ffb300; color:#cfd8dc; }
  body.lst-dark #lst-helper .lst-h-title { color:#ffb300; }
  body.lst-dark #lst-helper .lst-h-meta { color:#90a4ae; }
  body.lst-dark #lst-helper .lst-h-meta b { color:#fff; }
  body.lst-dark #lst-helper .lst-h-ok   { background:#12301a; border-color:#2e7d32; color:#a5d6a7; }
  body.lst-dark #lst-helper .lst-h-sel  { background:#0d2a3a; border-color:#1e88e5; color:#90caf9; }
  body.lst-dark #lst-helper .lst-h-miss { background:#3a0d0d; border-color:#e53935; color:#ffab91; }
  body.lst-dark #lst-helper .lst-h-unk  { background:#16212c; border-color:#37474f; color:#cfd8dc; }
  body.lst-dark #lst-helper .lst-h-foot { color:#607d8b; }
  `;

  // ===========================================================================
  // DOM aufbauen
  // ===========================================================================
  const style = document.createElement('style');
  style.id = 'lst-style';
  style.textContent = css;
  document.head.appendChild(style);

  const bar = document.createElement('div');
  bar.id = 'lst-bar';
  bar.innerHTML = `
    <span class="lst-title" title="Doppelklick: zur normalen Spielansicht">Leitstelle</span>
    <span class="lst-clock" id="lst-clock">--:--:--</span>
    <span class="lst-date" id="lst-date"></span>
    <span class="lst-sep"></span>
    <span id="lst-counts"></span>
    <span class="lst-spacer"></span>
    <button type="button" id="lst-btn-names" style="display:none" title="Neue Fahrzeuge nach deinem Schema benennen"></button>
    <button type="button" id="lst-btn-stuck" style="display:none" title="Fahrzeuge, die ungewöhnlich lange in Status 3/4 hängen"></button>
    <button type="button" id="lst-btn-remind" style="display:none" title="Lehrgänge und Ausbauten"></button>
    <button type="button" id="lst-btn-queue" style="display:none" title="Vorgemerkte Nachalarmierungen"></button>
    <button type="button" id="lst-btn-sound" title="Ton bei neuen Einsätzen und Sprechwunsch (Aus / Leise / Laut)"></button>
    <button type="button" id="lst-btn-gmute" title="Originaltöne des Spiels stumm schalten (die Töne dieses Skripts bleiben)"></button>
    <button type="button" id="lst-btn-nav" title="Menüleiste des Spiels ein-/ausklappen (Credits, Suche, Menüs)" data-long="☰ Menü" data-short="☰">☰ Menü</button>
    <button type="button" id="lst-btn-stations" title="Wachenübersicht ein-/ausblenden" data-long="Wachen" data-short="🚒">Wachen</button>
    <button type="button" id="lst-btn-home" title="Zur Standardansicht der Karte springen" data-long="⌂ Standard" data-short="⌂">⌂ Standard</button>
    <button type="button" id="lst-btn-sethome" title="Aktuellen Kartenausschnitt als Standardansicht speichern">📌</button>
    <button type="button" id="lst-btn-cov" title="Abdeckung auf der Karte: wie schnell ist welches Fahrzeug wo? (Klick schaltet weiter)">📡 Abdeckung</button>
    <button type="button" id="lst-btn-build" title="Neues Gebäude bauen (Bau-Fenster des Spiels über der Karte)" data-long="🏗 Bauen" data-short="🏗">🏗 Bauen</button>
    <button type="button" id="lst-open-other" title="Zweites Fenster mit der anderen Ansicht öffnen">2. Fenster</button>
    <button type="button" id="lst-theme-btn" title="Design umschalten"></button>
    <button type="button" id="lst-btn-settings" title="Einstellungen: Töne, Spiel-Ton, Meldungen">⚙️</button>
    <button type="button" id="lst-btn-app" style="display:none" title="App-Menü: Einstellungen, Ansicht, Ton, Zusammenfassung, Notizen, Account" data-long="⚙️ App" data-short="⚙️">⚙️ App</button>
    <span class="lst-sep"></span>
    <button type="button" data-lst-mode="dispo" title="Einsatzliste, Alarmierung, Funk">Dispo</button>
    <button type="button" data-lst-mode="karte" title="Lagebild mit Statusleiste">Karte</button>
    <button type="button" data-lst-mode="einzel" title="Alles auf einem Bildschirm: Einsatzliste, Karte, Funk" data-long="1 Bildschirm" data-short="1 Bild.">1 Bildschirm</button>
    <button type="button" data-lst-mode="gebaeude" title="Gebäude- und Lehrgangsübersicht" data-long="Gebäude" data-short="Geb.">Gebäude</button>`;
  document.body.appendChild(bar);

  const HTABS = [
    { id: 'einsaetze', ico: '🚨', label: 'Einsätze' },
    { id: 'karte', ico: '🗺️', label: 'Karte' },
    { id: 'funk', ico: '📻', label: 'Funk' },
    { id: 'wachen', ico: '🚒', label: 'Wachen' },
    { id: 'gebaeude', ico: '🏢', label: 'Gebäude' },
  ];
  const tabsEl = document.createElement('div');
  tabsEl.id = 'lst-tabs';
  tabsEl.innerHTML = HTABS.map(t => `<button type="button" data-lst-htab="${t.id}"><span class="lst-t-ico">${t.ico}</span>${t.label}<span class="lst-t-badge"></span></button>`).join('');
  document.body.appendChild(tabsEl);
  const sprechBar = document.createElement('div');
  sprechBar.id = 'lst-sprechbar';
  document.body.appendChild(sprechBar);

  const statusBar = document.createElement('div');
  statusBar.id = 'lst-status';
  document.body.appendChild(statusBar);

  const stationsPanel = document.createElement('div');
  stationsPanel.id = 'lst-stations';
  stationsPanel.innerHTML = `<div class="lst-st-filter">${['ALLE', 'FW', 'RD', 'POL', 'THW']
    .map(f => `<button type="button" data-lst-filter="${f}">${f === 'ALLE' ? 'Alle' : f}</button>`).join('')}</div>
    <div class="lst-st-list" id="lst-st-list"></div>`;
  document.body.appendChild(stationsPanel);

  const namesBox = document.createElement('div');
  namesBox.id = 'lst-names';
  document.body.appendChild(namesBox);

  const bldView = document.createElement('div');
  bldView.id = 'lst-bld';
  document.body.appendChild(bldView);

  const empty = document.createElement('div');
  empty.id = 'lst-empty';
  empty.innerHTML = 'KEIN EINSATZ GEÖFFNET<small>Einsatz in der Liste links anklicken</small>';
  document.body.appendChild(empty);

  // ===========================================================================
  // Modus & Design
  // ===========================================================================
  function applyMode() {
    state.mode = modeFromHash();
    const b = document.body;
    MODES.forEach(m => b.classList.toggle('lst-mode-' + m, state.mode === m));
    b.classList.toggle('lst-active', !!state.mode);
    b.classList.toggle('lst-hide-nav', showsMap() && navHidden());
    if (!showsMap()) state.buildOpen = false;
    b.classList.toggle('lst-stations-open', state.stationsOpen && !state.buildOpen);
    b.classList.toggle('lst-build-open', state.buildOpen);
    bar.style.display = state.mode ? 'flex' : 'none';
    bar.querySelectorAll('[data-lst-mode]').forEach(btn =>
      btn.classList.toggle('lst-on', (btn.dataset.lstMode || null) === state.mode));
    const other = bar.querySelector('#lst-open-other');
    other.style.display = state.mode && state.mode !== 'einzel' ? '' : 'none';
    if (PRIMARY_MODES.includes(state.mode)) safeSet(KEYS.lastMode, state.mode);
    if (!state.mode) namesBox.classList.remove('lst-open');
    if (state.mode) document.title = `LSS – ${MODE_TITLES[state.mode]}`;
    if (state.mode === 'gebaeude') openBuildingsView();
    b.classList.toggle('lst-in-app', !!APP);
    // PC-App hat schon ein eigenes ⚙️ – das Skript-Menü bekommt dort ein anderes Symbol
    const setBtn = document.getElementById('lst-btn-settings');
    if (APP && setBtn) { setBtn.textContent = '🔧'; setBtn.title = 'Skript-Einstellungen: Höchstentfernung, Lücken-Melder, Version'; }
    if (state.mode === 'handy') { ensureViewport(); setHtab(state.htab, true); }
    else { HTABS.forEach(t => b.classList.remove('lst-htab-' + t.id)); b.classList.remove('lst-has-s5'); b.style.removeProperty('--lst-sb'); }
    fixCookieBar();
    hideOkEverywhere();
    applyGameMute();
    applyTheme();
    updateSoundBtn();
    updateGmuteBtn();
    updateStationsBtn();
    applyNav();
    applyCompact();
    setTimeout(() => { refreshMap(); restoreMapView(); }, 150);
    if (!state.mode) showNormalToggle(); else hideNormalToggle();
    if (showsMap() && state.stationsOpen) renderStations();
    renderCounts();
    updateNamesBtn();
    updateStuckBtn();
    updateRemindBtn();
    updateQueueBtn();
    if (!showsMap()) covIdx = 0;
    setTimeout(drawCoverage, 300);
  }

  // ---------- Handy ----------
  state.htab = HTABS.some(t => t.id === safeGet('lst-htab')) ? safeGet('lst-htab') : 'einsaetze';
  const HANDY_BAR = 64;   // Handy: zweizeilige Kopfzeile (oben Uhr + Knöpfe, darunter die Zähler)
  const bldVisible = () => state.mode === 'gebaeude' || (state.mode === 'handy' && state.htab === 'gebaeude');
  // Telefon erkennen – unabhängig vom Viewport (ohne viewport-Meta meldet das Handy 980 px Breite)
  function isPhone() {
    try {
      const small = Math.min(screen.width, screen.height) <= 820;
      const coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
      return (small && coarse) || /Android.+Mobile|iPhone|iPod/i.test(navigator.userAgent) || /LSSLeitstelleApp/.test(navigator.userAgent);
    } catch (_) { return false; }
  }
  function ensureViewport() {
    let m = document.querySelector('meta[name="viewport"]');
    if (!m) { m = document.createElement('meta'); m.name = 'viewport'; document.head.appendChild(m); }
    const want = 'width=device-width, initial-scale=1, viewport-fit=cover';
    if (m.content !== want) m.content = want;
  }
  function closeLightbox() {
    const box = document.getElementById('lightbox_box');
    if (!box || getComputedStyle(box).display === 'none') return;
    try { if (typeof window.lightboxClose === 'function') { window.lightboxClose(); return; } } catch (_) { /* egal */ }
    const x = document.getElementById('lightbox_close'); if (x) x.click();
  }
  function setHtab(t, silent) {
    if (!HTABS.some(x => x.id === t)) t = 'einsaetze';
    if (!silent && state.htab === t) { closeLightbox(); return; }
    state.htab = t;
    safeSet('lst-htab', t);
    const b = document.body;
    HTABS.forEach(x => b.classList.toggle('lst-htab-' + x.id, x.id === t));
    tabsEl.querySelectorAll('[data-lst-htab]').forEach(btn => btn.classList.toggle('lst-on', btn.dataset.lstHtab === t));
    if (!silent) closeLightbox();
    if (t === 'karte') setTimeout(refreshMap, 120);
    if (t === 'wachen') { state.stationsOpen = true; loadBuildings(); renderStations(); }
    if (t === 'gebaeude') openBuildingsView();
  }
  // Leiste mit den neuesten Sprechwünschen: Antippen einer Zeile öffnet den Einsatz, die Kopfzeile die Sammelliste
  function sprechRowsMax() { const r = safeGet('lst-sbrows'); const n = Number(r); return r === null || r === '' || isNaN(n) ? 6 : n; }
  function updateSprechBar() {
    if (state.mode !== 'handy') return;
    const now = Date.now(), rows = [];
    state.vehicles.forEach((v, vid) => { if (v.fms === 5) rows.push({ vid, caption: v.caption, mid: state.sprech.get(vid) || v.mission || null, since: v.since || now }); });
    rows.sort((a, b) => (b.since - a.since) || (b.vid - a.vid));   // neueste zuerst
    const max = sprechRowsMax(), show = rows.slice(0, max), more = rows.length - show.length;
    document.body.classList.toggle('lst-has-s5', rows.length > 0);
    sprechBar.classList.toggle('lst-sb-list', show.length > 0);
    // Höhe: Kopf + Zeilen, höchstens 40 % des Bildschirms (dann scrollbar)
    const h = show.length ? Math.min(34 + show.length * 32, Math.round((window.innerHeight || 640) * 0.4)) + 'px' : '';
    if (document.body.style.getPropertyValue('--lst-sb') !== h) { if (h) document.body.style.setProperty('--lst-sb', h); else document.body.style.removeProperty('--lst-sb'); }
    const title = rows.length ? `📻 ${rows.length} ${rows.length > 1 ? 'Sprechwünsche' : 'Sprechwunsch'}${show.length ? (more ? ` · + ${more} weitere` : '') + ' · abarbeiten ▸' : ' – tippen zum Abarbeiten'}` : '';
    const html = !show.length ? esc(title) : `<div class="lst-sb-head">${esc(title)}</div><div class="lst-sb-rows">` + show.map(r => {
      const mins = Math.max(0, Math.floor((now - r.since) / 60000));
      return `<div class="lst-sb-row${mins >= 5 ? ' lst-sb-old' : ''}" data-vid="${r.vid}"${r.mid ? ` data-mid="${esc(r.mid)}"` : ''}><b>${esc(r.caption)}</b><span>${r.mid ? esc(missionCaption(r.mid).replace(/,.*$/, '')) : 'ohne Einsatz'}</span><small>${mins < 1 ? 'neu' : mins + ' Min.'}</small></div>`;
    }).join('') + '</div>';
    if (sprechBar.__lstHtml !== html) { sprechBar.innerHTML = html; sprechBar.__lstHtml = html; }
  }

  sprechBar.addEventListener('click', e => {
    const row = e.target.closest('.lst-sb-row');
    if (row && typeof window.lightboxOpen === 'function') {
      namesBox.classList.remove('lst-open');
      window.lightboxOpen(row.dataset.mid ? '/missions/' + row.dataset.mid : '/vehicles/' + row.dataset.vid);
      return;
    }
    if (namesBox.classList.contains('lst-open') && namesBox.dataset.kind === 'sprech') { namesBox.classList.remove('lst-open'); return; }
    openSprechBox();
  });
  tabsEl.addEventListener('click', e => {
    const btn = e.target.closest('[data-lst-htab]');
    if (btn) setHtab(btn.dataset.lstHtab);
  });
  // Cookie-Hinweis des Spiels liegt unten unter den Reitern – über die Reiter heben, damit "OK" erreichbar ist
  function fixCookieBar() {
    if (state.mode !== 'handy') return;
    [...document.body.children].forEach(el => {
      if (el.id && el.id.startsWith('lst-')) return;
      if (!/Cookies helfen uns/i.test(el.textContent || '')) return;
      const cands = [el, ...el.querySelectorAll('*')].filter(x => /fixed|sticky/.test(getComputedStyle(x).position));
      const bar = cands[0] || el;
      if (bar.__lstCookieFix) return;
      bar.__lstCookieFix = true;
      bar.style.setProperty('position', 'fixed', 'important');
      bar.style.setProperty('bottom', 'var(--lst-tabs)', 'important');
      bar.style.setProperty('top', 'auto', 'important');
      bar.style.setProperty('left', '0', 'important');
      bar.style.setProperty('right', '0', 'important');
      bar.style.setProperty('z-index', '10090', 'important');
      bar.style.setProperty('max-height', '50vh', 'important');
      bar.style.setProperty('overflow-y', 'auto', 'important');
    });
  }


  function updateTabBadges(missions, s5) {
    if (state.mode !== 'handy') return;
    const set = (id, n, title) => {
      const el = tabsEl.querySelector(`[data-lst-htab="${id}"] .lst-t-badge`);
      const txt = n ? String(n) : '';
      if (el && el.textContent !== txt) el.textContent = txt;
    };
    set('einsaetze', (missions.find(m => m.label === 'Notfall') || {}).n || 0);
    set('funk', s5);
    updateSprechBar();
  }

  // Nach Standby / Bildschirm aus / App im Hintergrund verpasst das Spiel Live-Meldungen:
  // erledigte Einsätze bleiben in der Liste stehen, Zähler stimmen nicht. Dann beim Zurückkommen neu laden.
  let lastBeat = Date.now(), slept = false;
  const wakeReload = () => {
    if (!state.mode || document.visibilityState !== 'visible') return;
    slept = false;
    location.reload();
  };
  setInterval(() => {
    const now = Date.now();
    if (now - lastBeat > 180000) slept = true;
    lastBeat = now;
    if (slept) wakeReload();
  }, 10000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && (slept || Date.now() - lastBeat > 180000)) wakeReload();
  });

  // Befehle der PC-App (Tastenkürzel, Klick auf Benachrichtigung, Einstellungen)
  window.__lstAppApi = {
    openMission(id) { if (id && typeof window.lightboxOpen === 'function') window.lightboxOpen('/missions/' + id); },
    closeLightbox,
    nextMission() {
      const sm = new Set(state.sprech.values());
      const entries = [...document.querySelectorAll('#mission_list ' + LIVE_ENTRY)]
        .filter(e => !e.classList.contains('lst-hidden-done') && needsAction(e, e.getAttribute('mission_id'), sm));
      const e = entries[0] || document.querySelector('#mission_list ' + LIVE_ENTRY);
      const id = e && e.getAttribute('mission_id');
      if (id) this.openMission(id);
    },
    setTheme(name) {
      if (!['klassisch', 'leitstelle'].includes(name)) return;
      state.theme = name; safeSet(KEYS.theme, name); applyTheme();
    },
    mode: () => state.mode,
  };

  function applyTheme() {
    const b = document.body;
    // Design nur im Leitstellenmodus – die Normalansicht bleibt unverändert
    b.classList.toggle('lst-theme-klassisch', !!state.mode && state.theme === 'klassisch');
    b.classList.toggle('lst-theme-leitstelle', !!state.mode && state.theme === 'leitstelle');
    bar.querySelector('#lst-theme-btn').textContent = isCompact() ? '🎨' : (state.theme === 'leitstelle' ? 'Design: Leitstelle' : 'Design: Klassisch');
    bar.querySelector('#lst-theme-btn').title = 'Design umschalten (aktuell: ' + (state.theme === 'leitstelle' ? 'Leitstelle' : 'Klassisch') + ')';
    document.querySelectorAll('#lightbox_box iframe').forEach(setupIframe);
  }

  let barTight = false;   // Kopfzeile passt nicht ins Fenster → kompakt, auch auf großen Bildschirmen
  const isCompact = () => window.innerWidth < CFG.compactBelow || barTight;
  const lbl = (long, short) => (isCompact() ? short : long);
  function applyCompact(again) {
    if (!again) barTight = false;
    document.body.classList.toggle('lst-compact', isCompact());
    bar.querySelectorAll('button[data-long]').forEach(b => { b.textContent = lbl(b.dataset.long, b.dataset.short); });
    applyTheme();
    updateSoundBtn();
    updateGmuteBtn();
    updateNamesBtn();
    const other = bar.querySelector('#lst-open-other');
    other.textContent = state.mode === 'dispo' ? lbl('Karte öffnen', '⧉ Karte') : lbl('Dispo öffnen', '⧉ Dispo');
    if (!again && !isCompact() && state.mode && bar.scrollWidth > bar.clientWidth + 2) { barTight = true; applyCompact(true); }
  }

  // Spiel-Menüleiste je Ansicht ein-/ausklappen (nur Karte / 1 Bildschirm)
  const navHidden = () => {
    const v = safeGet(KEYS.navHidden + state.mode);
    return v === null ? CFG.hideNavbarInMap : v === '1';
  };
  function applyNav() {
    document.body.classList.toggle('lst-hide-nav', showsMap() && navHidden());
    bar.querySelector('#lst-btn-nav').classList.toggle('lst-on', showsMap() && !navHidden());
    updateTop();
    setTimeout(refreshMap, 100);
  }

  function updateTop() {
    const nav = document.getElementById('col_navbar_holder');
    const navVisible = nav && getComputedStyle(nav).display !== 'none';
    const barH = state.mode === 'handy' ? HANDY_BAR : CFG.barHeight;
    document.documentElement.style.setProperty('--lst-bar', barH + 'px');
    const top = barH + (navVisible ? nav.offsetHeight : 0);
    document.documentElement.style.setProperty('--lst-top', top + 'px');
  }

  function refreshMap() {
    try { if (window.map && typeof window.map.invalidateSize === 'function') window.map.invalidateSize(); } catch (_) { /* egal */ }
  }
  const showsMap = () => state.mode === 'karte' || state.mode === 'einzel' || state.mode === 'handy';

  // Kartenausschnitt je Ansicht merken (Karte / 1 Bildschirm)
  let mapHooked = false, restoringMap = false;
  function restoreMapView() {
    const m = window.map;
    if (!showsMap() || !m || typeof m.setView !== 'function') return;
    if (!mapHooked && typeof m.on === 'function') {
      mapHooked = true;
      m.on('moveend', () => {
        if (!showsMap() || restoringMap) return;
        try {
          const c = m.getCenter();
          safeSet(KEYS.mapView + state.mode, JSON.stringify({ lat: c.lat, lng: c.lng, z: m.getZoom() }));
        } catch (_) { /* egal */ }
      });
    }
    const v = loadJson(KEYS.homeView + state.mode, null) || loadJson(KEYS.mapView + state.mode, null);
    if (!v || !isFinite(v.lat) || !isFinite(v.lng)) return;
    try {
      restoringMap = true;
      m.setView([v.lat, v.lng], v.z || m.getZoom(), { animate: false });
    } catch (_) { /* egal */ } finally { setTimeout(() => { restoringMap = false; }, 300); }
  }

  function updateSoundBtn() {
    const btn = bar.querySelector('#lst-btn-sound');
    btn.textContent = (isCompact() ? ['🔕', '🔉', '🔊'] : ['🔕 Ton aus', '🔉 Leise', '🔊 Laut'])[state.soundIdx] || '🔉';
    btn.classList.toggle('lst-on', state.soundIdx > 0);
  }
  function updateGmuteBtn() {
    const btn = bar.querySelector('#lst-btn-gmute');
    if (!btn) return;
    const m = gameMuted();
    btn.textContent = isCompact() ? (m ? '🎵✖' : '🎵') : (m ? '🎵 Spiel stumm' : '🎵 Spiel-Ton');
    btn.classList.toggle('lst-on', !m);
  }
  function updateStationsBtn() {
    bar.querySelector('#lst-btn-stations').classList.toggle('lst-on', state.stationsOpen && !state.buildOpen);
    bar.querySelector('#lst-btn-build').classList.toggle('lst-on', state.buildOpen);
    stationsPanel.querySelectorAll('[data-lst-filter]').forEach(b => b.classList.toggle('lst-on', b.dataset.lstFilter === state.stationFilter));
  }

  // Kleiner Schalter in der Normalansicht
  let normalToggle = null;
  function showNormalToggle() {
    if (normalToggle) { normalToggle.style.display = ''; return; }
    normalToggle = document.createElement('button');
    normalToggle.type = 'button';
    normalToggle.textContent = 'Leitstellenansicht';
    normalToggle.style.cssText = 'position:fixed;bottom:12px;left:12px;z-index:10050;padding:6px 12px;font:600 12px Arial,sans-serif;' +
      'background:#c9302c;color:#fff;border:0;border-radius:3px;box-shadow:0 1px 4px rgba(0,0,0,.4);cursor:pointer;';
    normalToggle.addEventListener('click', () => { safeSet('lst-nohandy', '0'); location.hash = isPhone() ? 'handy' : (safeGet(KEYS.lastMode) || 'dispo'); });
    document.body.appendChild(normalToggle);
  }
  function hideNormalToggle() { if (normalToggle) normalToggle.style.display = 'none'; }

  bar.addEventListener('click', e => {
    const btn = e.target.closest('button');
    if (!btn) return;
    if (btn.hasAttribute('data-lst-mode')) {
      const m = btn.dataset.lstMode;
      if (m) location.hash = m; else goNormal();
    } else if (btn.id === 'lst-btn-stuck') {
      namesBox.classList.contains('lst-open') && namesBox.dataset.kind === 'stuck' ? namesBox.classList.remove('lst-open') : openStuckBox();
    } else if (btn.id === 'lst-btn-queue') {
      namesBox.classList.contains('lst-open') && namesBox.dataset.kind === 'queue' ? namesBox.classList.remove('lst-open') : openQueueBox();
    } else if (btn.id === 'lst-btn-remind') {
      namesBox.classList.contains('lst-open') && namesBox.dataset.kind === 'remind' ? namesBox.classList.remove('lst-open') : openRemindBox();
    } else if (btn.id === 'lst-btn-cov') {
      covIdx = (covIdx + 1) % COVERAGE.length;
      drawCoverage();
    } else if (btn.id === 'lst-btn-nav') {
      safeSet(KEYS.navHidden + state.mode, navHidden() ? '0' : '1');
      applyNav();
    } else if (btn.id === 'lst-btn-home') {
      if (!gotoStandard()) flashBtn(btn, 'Erst mit 📌 speichern');
    } else if (btn.id === 'lst-btn-sethome') {
      try {
        const c = window.map.getCenter();
        safeSet(KEYS.homeView + state.mode, JSON.stringify({ lat: c.lat, lng: c.lng, z: window.map.getZoom() }));
        flashBtn(btn, '✓ gespeichert');
      } catch (_) { flashBtn(btn, 'Fehler'); }
    } else if (btn.id === 'lst-btn-build') {
      toggleBuild(!state.buildOpen);
    } else if (btn.id === 'lst-btn-settings') {
      toggleSettings();
    } else if (btn.id === 'lst-btn-app') {
      if (APP && APP.menu) { const r = btn.getBoundingClientRect(); APP.menu(Math.round(r.left), Math.round(r.bottom)); }
    } else if (btn.id === 'lst-theme-btn') {
      state.theme = state.theme === 'leitstelle' ? 'klassisch' : 'leitstelle';
      safeSet(KEYS.theme, state.theme);
      applyTheme();
    } else if (btn.id === 'lst-open-other') {
      const target = state.mode === 'dispo' ? 'karte' : 'dispo';
      window.open(location.origin + '/#' + target, 'lss-' + target);
    } else if (btn.id === 'lst-btn-sound') {
      state.soundIdx = (state.soundIdx + 1) % CFG.soundLevels.length;
      safeSet(KEYS.sound, String(state.soundIdx));
      updateSoundBtn();
      updateGmuteBtn();
      if (state.soundIdx > 0) playTone('notfall');
    } else if (btn.id === 'lst-btn-gmute') {
      safeSet('lst-gamemute', gameMuted() ? '0' : '1');
      applyGameMute();
      updateGmuteBtn();
    } else if (btn.id === 'lst-btn-stations') {
      if (state.buildOpen) { toggleBuild(false); if (state.stationsOpen) return; }
      state.stationsOpen = !state.stationsOpen;
      safeSet(KEYS.stations, state.stationsOpen ? '1' : '0');
      document.body.classList.toggle('lst-stations-open', state.stationsOpen);
      updateStationsBtn();
      if (state.stationsOpen) { loadBuildings(); renderStations(); }
      setTimeout(refreshMap, 100);
    } else if (btn.id === 'lst-btn-names') {
      namesBox.classList.contains('lst-open') ? namesBox.classList.remove('lst-open') : openNamesBox();
    }
  });

  function flashBtn(btn, text) {
    const old = btn.textContent;
    btn.textContent = text;
    setTimeout(() => { btn.textContent = old; }, 1500);
  }

  function goNormal() {
    state.buildOpen = false;
    if (state.mode === 'handy') safeSet('lst-nohandy', '1');
    history.replaceState(null, '', location.pathname + location.search);
    applyMode();
  }
  // Zur Normalansicht nur per Doppelklick (Titel "Leitstelle" oder Spiel-Logo) – ein Klick passiert zu leicht aus Versehen
  bar.querySelector('.lst-title').addEventListener('dblclick', goNormal);
  const isLogoLink = el => {
    const a = el && el.closest && el.closest('#col_navbar_holder a, #main_navbar a');
    if (!a) return false;
    try { const u = new URL(a.href, location.href); return u.origin === location.origin && u.pathname === '/' && !a.classList.contains('dropdown-toggle'); } catch (_) { return false; }
  };
  document.addEventListener('click', e => {
    if (state.mode && isLogoLink(e.target)) { e.preventDefault(); e.stopPropagation(); }
  }, true);
  document.addEventListener('dblclick', e => {
    if (state.mode && isLogoLink(e.target)) { e.preventDefault(); goNormal(); }
  }, true);

  // Bau-Fenster des Spiels (#buildings_outer) über der Karte einblenden
  function toggleBuild(open) {
    state.buildOpen = !!open && showsMap();
    document.body.classList.toggle('lst-build-open', state.buildOpen);
    document.body.classList.toggle('lst-stations-open', state.stationsOpen && !state.buildOpen);
    updateStationsBtn();
    if (state.buildOpen) {
      // Direkt das Formular "Neues Gebäude bauen" öffnen, falls es noch nicht offen ist
      const form = document.querySelector('#buildings_outer form[action*="/buildings"], #buildings_outer #new_building');
      const link = document.getElementById('build_new_building');
      if (!form && link) link.click();
    } else if (showsMap() && state.stationsOpen) {
      renderStations();
    }
    setTimeout(refreshMap, 100);
  }

  window.addEventListener('hashchange', applyMode);
  window.addEventListener('resize', () => { applyCompact(); updateTop(); refreshMap(); });
  // Einstellungen aus dem anderen Fenster übernehmen
  window.addEventListener('storage', e => {
    if (e.key === KEYS.theme && e.newValue) { state.theme = e.newValue; applyTheme(); }
    if (e.key === KEYS.typeAttrs && e.newValue) { state.typeAttrs = loadJson(KEYS.typeAttrs, state.typeAttrs); }
  });

  // ===========================================================================
  // Einstellungen (Menü ⚙️): alles in localStorage, gilt in Browser, Handy-App und PC-App
  // ===========================================================================
  const TONE_KINDS = [
    ['notfall', 'Neuer Einsatz'], ['sprechwunsch', 'Sprechwunsch'], ['verband', 'Verbands-Einsatz'],
    ['ktp', 'Krankentransport'], ['wecker', 'Erinnerung (Lehrgang/Ausbau)'],
  ];
  function toneKindOn(kind) { return safeGet('lst-snd-' + kind) !== '0'; }
  // Grüne Erfolgsmeldung ("… wurden erfolgreich informiert"): Standard am Handy ausgeblendet
  function hideOkOn() { const v = safeGet('lst-hide-ok'); return v === null ? state.mode === 'handy' : v === '1'; }
  function hideOkAlerts(doc) {
    if (!doc || !hideOkOn()) return;
    try { doc.querySelectorAll('.alert-success').forEach(el => { if (/erfolgreich informiert/i.test(el.textContent) && el.style.display !== 'none') el.style.display = 'none'; }); } catch (_) { /* egal */ }
  }
  function hideOkEverywhere() {
    if (!hideOkOn()) return;
    hideOkAlerts(document);
    document.querySelectorAll('#lightbox_box iframe').forEach(f => { try { hideOkAlerts(f.contentDocument); } catch (_) { /* egal */ } });
  }
  function observeSuccessAlerts(doc) {
    const observer = new MutationObserver(records => {
      if (!hideOkOn()) return;
      if (records.some(({ target, addedNodes }) =>
        (target.nodeType === 1 ? target : target.parentElement)?.closest('.alert-success') ||
        [...addedNodes].some(node => node.nodeType === 1 &&
          (node.matches('.alert-success') || node.querySelector('.alert-success'))))) hideOkAlerts(doc);
    });
    observer.observe(doc.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['class'] });
  }

  const settingsEl = document.createElement('div');
  settingsEl.id = 'lst-settings';
  document.body.appendChild(settingsEl);
  settingsEl.addEventListener('click', e => { if (e.target === settingsEl) settingsEl.classList.remove('lst-open'); });
  const updInfo = { latest: null, text: null, status: 'noch nicht geprüft' };
  function toggleSettings() {
    if (settingsEl.classList.contains('lst-open')) { settingsEl.classList.remove('lst-open'); return; }
    renderSettings();
    settingsEl.classList.add('lst-open');
    checkUpdate();
  }
  async function checkUpdate() {
    updInfo.status = 'prüfe …'; renderSettings();
    try {
      const r = await fetch(UPD.url + '?t=' + Date.now(), { cache: 'no-store' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const text = await r.text();
      const m = text.match(/@version\s+(\d+\.\d+\.\d+)/);
      if (!m || !text.includes('==UserScript==')) throw new Error('keine gültige Fassung');
      updInfo.latest = m[1]; updInfo.text = text;
      updInfo.status = cmpVer(m[1], SELF_VERSION) > 0 ? 'neue Version verfügbar' : 'du bist aktuell ✓';
    } catch (err) { updInfo.status = 'Prüfung nicht möglich (' + (err && err.message ? err.message : 'Fehler') + ')'; }
    if (settingsEl.classList.contains('lst-open')) renderSettings();
  }
  function loadUpdate() {
    const t = updInfo.text;
    if (!t || !updInfo.latest || cmpVer(updInfo.latest, SELF_VERSION) <= 0) return;
    try { new Function(t); } catch (err) { updInfo.status = 'Fassung fehlerhaft – nicht installiert'; renderSettings(); return; }
    if (!lsSet(UPD.code, t)) { updInfo.status = 'Speichern nicht möglich (Speicher voll)'; renderSettings(); return; }
    lsSet(UPD.ver, updInfo.latest); lsDel(UPD.bad); lsDel(UPD.fail);
    updInfo.status = 'gespeichert – lade neu …'; renderSettings();
    setTimeout(() => location.reload(), 400);
  }
  let gapCopied = '';
  function copyText(t) {
    const old = () => {
      const ta = document.createElement('textarea');
      ta.value = t; ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
      document.body.appendChild(ta); ta.select();
      let ok = false; try { ok = document.execCommand('copy'); } catch (_) { /* egal */ }
      ta.remove(); return ok;
    };
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(t).then(() => true, old);
    return Promise.resolve(old());
  }
  let diagnosticsOn = safeGet('lst-diagnostics') === '1';
  const diagnostics = { api: [], full: [], partial: [] };
  function recordDiagnostic(kind, value = 0) {
    if (!diagnosticsOn) return;
    const samples = diagnostics[kind];
    const now = Date.now();
    while (samples.length && samples[0].at <= now - 60000) samples.shift();
    samples.push({ at: now, value });
  }
  function diagnosticsHtml() {
    if (!diagnosticsOn) return '';
    const samples = key => diagnostics[key].filter(x => x.at > Date.now() - 60000);
    const duration = key => {
      const runs = samples(key);
      if (!runs.length) return '–';
      const average = runs.reduce((sum, item) => sum + item.value, 0) / runs.length;
      return average.toLocaleString('de-DE', { maximumFractionDigits: 2 }) + ' ms (' + runs.length + '×)';
    };
    return `<div class="lst-s-hint">Letzte 60 Sekunden in diesem Fenster · API-Netzabrufe: ${samples('api').length}<br>
      Einsatzliste komplett: ${duration('full')} · gezielt: ${duration('partial')}</div>`;
  }

  function renderSettings() {
    const gaps = gapList();
    const seg = (items, cur, act) => `<div class="lst-s-seg">${items.map(([v, t]) => `<button type="button" class="${String(cur) === String(v) ? 'lst-on' : ''}" data-act="${act}" data-v="${v}">${t}</button>`).join('')}</div>`;
    const onoff = (on, act) => seg([['1', 'An'], ['0', 'Aus']], on ? '1' : '0', act);
    settingsEl.innerHTML = `<div class="lst-s-box">
      <h3>⚙️ Einstellungen <button type="button" data-act="close">✕</button></h3>
      ${APP ? '<div class="lst-s-hint">Töne und Aussehen stellst du in der PC-App ein (Strg + Komma).</div>' : `<h4>Töne dieses Skripts</h4>
      <div class="lst-s-row"><span>Lautstärke</span>${seg([[0, '🔕 Aus'], [1, '🔉 Leise'], [2, '🔊 Laut']], state.soundIdx, 'vol')}</div>
      ${TONE_KINDS.map(([k, t]) => `<div class="lst-s-row"><span>${t}</span><span style="display:flex;gap:6px">${onoff(toneKindOn(k), 'kind:' + k)}<button type="button" data-act="test:${k}" title="Testton">▶</button></span></div>`).join('')}
      <h4>Originaltöne des Spiels</h4>
      <div class="lst-s-row"><span>Spiel-Töne<div class="lst-s-hint">Sprechwunsch, Funk, Gong des Spiels</div></span>${seg([['0', 'An'], ['1', 'Stumm']], gameMuted() ? '1' : '0', 'gmute')}</div>`}
      <h4>Einsatzhelfer</h4>
      <div class="lst-s-row"><span>Höchstentfernung<div class="lst-s-hint">Weiter entfernte Fahrzeuge wählt der Helfer nicht automatisch. Du siehst „fehlt … nächster frei x km“ und kannst sie von Hand anklicken.</div></span>${seg([['10', '10 km'], ['15', '15 km'], ['20', '20 km'], ['30', '30 km'], ['50', '50 km'], ['0', 'Aus']], String(maxDistKm()), 'maxdist')}</div>
      ${state.mode === 'handy' ? `<h4>Sprechwünsche</h4>
      <div class="lst-s-row"><span>Zeilen in der Leiste<div class="lst-s-hint">Die neuesten zuerst. Tippen öffnet den Einsatz.</div></span>${seg([['0', 'Aus'], ['3', '3'], ['6', '6'], ['10', '10']], String(sprechRowsMax()), 'sbrows')}</div>` : ''}
      <h4>Meldungen</h4>
      <div class="lst-s-row"><span>Grüne Erfolgsmeldung<div class="lst-s-hint">„… wurden erfolgreich informiert“ nach dem Alarmieren. Fehlermeldungen bleiben immer sichtbar.</div></span>${seg([['0', 'Zeigen'], ['1', 'Ausblenden']], hideOkOn() ? '1' : '0', 'hideok')}</div>
      ${APP ? '' : `<h4>Design</h4>
      <div class="lst-s-row"><span>Aussehen</span>${seg([['leitstelle', 'Leitstelle'], ['klassisch', 'Klassisch']], state.theme, 'theme')}</div>`}
      <h4>Lücken-Melder${gaps.length ? ` (${gaps.length})` : ''}</h4>
      <div class="lst-s-hint">Anforderungen, die der Einsatzhelfer noch nicht kennt und deshalb nicht auswählen kann.</div>
      ${gaps.slice(0, 15).map(x => `<div class="lst-gap"><b>${esc(x.name)}</b><small>${x.n}× · zuletzt ${new Date(x.last).toLocaleDateString('de-DE')} bei „${esc(x.mission)}“</small></div>`).join('') || '<div class="lst-gap">Keine Lücken gefunden ✓</div>'}
      ${gaps.length ? `<div class="lst-s-row" style="justify-content:flex-end"><button type="button" data-act="gaps:copy">📋 ${gapCopied || 'Kopieren'}</button><button type="button" data-act="gaps:clear">Liste leeren</button></div>` : ''}
      <h4>Performance-Diagnose</h4>
      <div class="lst-s-row"><span>Messung in diesem Fenster</span>${onoff(diagnosticsOn, 'diagnostics')}</div>
      ${diagnosticsHtml()}
      ${diagnosticsOn ? '<button type="button" data-act="diagnostics-refresh">Messwerte anzeigen</button>' : ''}
      <h4>Version</h4>
      <div class="lst-s-row"><span>Läuft<div class="lst-s-hint">${runningFromUpdate ? 'nachgeladenes Update' : 'eingebaute Fassung'}</div></span><b>${SELF_VERSION}</b></div>
      <div class="lst-s-row"><span>Neueste auf GitHub<div class="lst-s-hint">${esc(updInfo.status)}</div></span><b>${updInfo.latest ? esc(updInfo.latest) : '–'}</b></div>
      <div class="lst-s-row" style="flex-wrap:wrap;justify-content:flex-end">
        <button type="button" data-act="upd:check">🔍 Prüfen</button>
        ${updInfo.latest && cmpVer(updInfo.latest, SELF_VERSION) > 0 ? '<button type="button" class="lst-on" data-act="upd:load">⬇️ Update laden</button>' : ''}
        ${runningFromUpdate ? '<button type="button" data-act="upd:reset">↩︎ Eingebaute Fassung</button>' : ''}
        <button type="button" data-act="reload">🔄 Neu laden</button>
      </div>
    </div>`;
  }
  settingsEl.addEventListener('click', e => {
    const b = e.target.closest('button[data-act]');
    if (!b) return;
    const [act, arg] = b.dataset.act.split(':');
    const v = b.dataset.v;
    if (act === 'close') { settingsEl.classList.remove('lst-open'); return; }
    if (act === 'test') { playTone(arg, true); return; }
    if (act === 'reload') { location.reload(); return; }
    if (act === 'gaps') {
      if (arg === 'clear') { lsDel(GAP_KEY); renderSettings(); return; }
      copyText(gapText()).then(ok => {
        gapCopied = ok ? 'Kopiert ✓' : 'Kopieren nicht möglich';
        renderSettings();
        setTimeout(() => { gapCopied = ''; if (settingsEl.classList.contains('lst-open')) renderSettings(); }, 2500);
      });
      return;
    }
    if (act === 'upd') {
      if (arg === 'check') checkUpdate();
      else if (arg === 'load') loadUpdate();
      else if (arg === 'reset') { lsDel(UPD.code); lsDel(UPD.ver); lsDel(UPD.fail); lsDel(UPD.bad); location.reload(); }
      return;
    }
    if (act === 'diagnostics') {
      diagnosticsOn = v === '1';
      safeSet('lst-diagnostics', v);
      for (const samples of Object.values(diagnostics)) samples.length = 0;
    }
    if (act === 'vol') { state.soundIdx = Number(v); safeSet(KEYS.sound, String(state.soundIdx)); updateSoundBtn(); if (state.soundIdx > 0) playTone('verband', true); }
    else if (act === 'kind') safeSet('lst-snd-' + arg, v);
    else if (act === 'gmute') { safeSet('lst-gamemute', v); applyGameMute(); updateGmuteBtn(); }
    else if (act === 'maxdist') safeSet('lst-maxdist', v);
    else if (act === 'sbrows') { safeSet('lst-sbrows', v); updateSprechBar(); }
    else if (act === 'hideok') { safeSet('lst-hide-ok', v); hideOkEverywhere(); }
    else if (act === 'theme') { state.theme = v; safeSet(KEYS.theme, v); applyTheme(); }
    renderSettings();
  });

  // ===========================================================================
  // Töne (WebAudio, keine Dateien)
  // ===========================================================================
  let audioCtx = null;
  const lastTone = {};
  // Originaltöne des Spiels stumm schalten: In den Apps standardmäßig an (PC-App: Einstellung in der App), sonst per Knopf
  function gameMuted() {
    if (APP && typeof APP.muteGame === 'function') { try { return !!APP.muteGame(); } catch (_) { /* weiter */ } }
    const v = safeGet('lst-gamemute');
    if (v === '1') return true;
    if (v === '0') return false;
    return /LSSLeitstelleApp/.test(navigator.userAgent || '');
  }
  function applyGameMute() {
    const m = gameMuted();
    try { document.querySelectorAll('audio, video').forEach(el => { if (el.muted !== m) el.muted = m; }); } catch (_) { /* egal */ }
    installGameMute();
  }
  // Mehrfach abgesichert: (1) Spiel-Funktion play() (Sprechwunsch fms5, Funk, Gong), (2) Audio-Konstruktor, (3) alle Medienelemente beim Abspielen
  function installGameMute() {
    try {
      if (typeof window.play === 'function' && !window.play.__lstMute) {
        const origGamePlay = window.play;
        const wrapped = function () { let m = false; try { m = gameMuted(); } catch (_) { /* egal */ } if (m) return true; return origGamePlay.apply(this, arguments); };
        wrapped.__lstMute = true;
        window.play = wrapped;
      }
    } catch (_) { /* egal */ }
    try {
      const NA = window.Audio;
      if (typeof NA === 'function' && !NA.__lstMute) {
        const WA = function () { const el = new (Function.prototype.bind.apply(NA, [null].concat(Array.prototype.slice.call(arguments))))(); try { if (gameMuted()) el.muted = true; } catch (_) { /* egal */ } return el; };
        WA.prototype = NA.prototype; WA.__lstMute = true;
        window.Audio = WA;
      }
    } catch (_) { /* egal */ }
    try {
      const proto = window.HTMLMediaElement && window.HTMLMediaElement.prototype;
      if (proto && !proto.__lstMute) {
        const origPlay = proto.play;
        proto.play = function () { try { if (gameMuted()) this.muted = true; } catch (_) { /* egal */ } return origPlay.apply(this, arguments); };
        proto.__lstMute = true;
      }
    } catch (_) { /* egal */ }
  }
  document.addEventListener('play', event => {
    const media = event.target;
    if (media.matches?.('audio, video')) media.muted = gameMuted();
  }, true);

  function getAudio() {
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      audioCtx = new AC();
    }
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    return audioCtx;
  }
  // Chrome erlaubt Ton erst nach einer Nutzeraktion – beim ersten Klick freischalten
  window.addEventListener('pointerdown', () => { if (state.soundIdx > 0) getAudio(); }, { once: true, capture: true });

  const TONES = {
    notfall: [[660, 0, .22], [880, .26, .22], [660, .52, .22], [880, .78, .22]], // Tatü-tata
    verband: [[1000, 0, .08], [1000, .14, .08], [1000, .28, .08]],
    sprechwunsch: [[520, 0, .14], [520, .22, .14]],
    ktp: [[440, 0, .18]],
    wecker: [[784, 0, .12], [988, .16, .12], [1175, .32, .2]],
  };
  function playTone(kind, preview) {
    if (!preview && !toneKindOn(kind)) return;
    const vol = (CFG.soundLevels[state.soundIdx] || 0) * (APP ? APP.volume(kind) : 1);
    if (!vol || !TONES[kind]) return;
    const now = Date.now();
    if (lastTone[kind] && now - lastTone[kind] < 1500) return;
    lastTone[kind] = now;
    const ctx = getAudio();
    if (!ctx) return;
    const t0 = ctx.currentTime + 0.02;
    TONES[kind].forEach(([freq, start, dur]) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0, t0 + start);
      gain.gain.linearRampToValueAtTime(vol, t0 + start + 0.01);
      gain.gain.setValueAtTime(vol, t0 + start + dur - 0.03);
      gain.gain.linearRampToValueAtTime(0, t0 + start + dur);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t0 + start);
      osc.stop(t0 + start + dur + 0.02);
    });
  }
  // Ton nur aus dem Hauptfenster (Dispo bzw. 1 Bildschirm), sonst doppelt bei zwei Fenstern
  function notify(kind, detail) {
    if (!PRIMARY_MODES.includes(state.mode)) return;
    playTone(kind);
    if (APP) { try { APP.notify(kind, detail || {}); } catch (_) { /* egal */ } }
  }
  function appStat(name) { if (APP && PRIMARY_MODES.includes(state.mode)) { try { APP.stat(name); } catch (_) { /* egal */ } } }

  // ===========================================================================
  // Alarmfenster (Lightbox)
  // ===========================================================================
  // lightboxOpen umhüllen: Im Dispo-Modus Größe an den festen Bereich rechts anpassen,
  // bevor die Seite im iframe lädt (manche Fenster lesen iframeWidth/iframeHeight aus).
  if (typeof window.lightboxOpen === 'function' && !window.lightboxOpen.__lst) {
    const origOpen = window.lightboxOpen;
    const wrappedOpen = function (url) {
      // Kartenfenster: Einsatz-Klick auf der Karte im Dispo-Fenster öffnen (falls eines offen ist)
      if (state.mode === 'karte' && missionIdFromUrl(url) && !wrappedOpen.__local) {
        const args = arguments, self = this;
        askDispoToOpen(String(url), () => { wrappedOpen.__local = true; try { wrappedOpen.apply(self, args); } finally { wrappedOpen.__local = false; } });
        return undefined;
      }
      const ret = origOpen.apply(this, arguments);
      // Dispo-Fenster: Kartenfenster auf den geöffneten Einsatz zentrieren
      try { if (state.mode === 'dispo') { const id = missionIdFromUrl(url); if (id) sendFocus(id); } } catch (_) { /* egal */ }
      try { const id = missionIdFromUrl(url); if (id) enrouteOpened.set(id, Date.now()); } catch (_) { /* egal */ }
      try {
        if (PRIMARY_MODES.includes(state.mode)) {
          const box = document.getElementById('lightbox_box');
          const w = box.clientWidth;
          const h = Math.max(200, box.clientHeight - 34);
          box.setAttribute('iframeWidth', w);
          box.setAttribute('iframeHeight', h);
          const frames = box.querySelectorAll('iframe.lightbox_iframe');
          const f = frames[frames.length - 1];
          if (f) { f.style.width = w + 'px'; f.style.height = h + 'px'; }
        }
      } catch (_) { /* nie das Spiel stören */ }
      return ret;
    };
    wrappedOpen.__lst = true;
    window.lightboxOpen = wrappedOpen;
  }

  // ---------------------------------------------------------------------------
  // Fenster-Kopplung Dispo <-> Karte (BroadcastChannel, gleiche Domain, kein Server)
  //   Dispo öffnet Einsatz  -> Karte zentriert darauf und lässt ihn pulsieren
  //   Klick auf Einsatz in der Karte -> Dispo öffnet das Alarmfenster (sonst lokal)
  // ---------------------------------------------------------------------------
  function missionIdFromUrl(url) { const m = String(url || '').match(/\/missions\/(\d+)/); return m ? m[1] : null; }
  const channel = typeof window.BroadcastChannel === 'function' ? new window.BroadcastChannel('lst-leitstelle') : null;
  const pendingOpen = new Map(); // nonce -> Fallback-Timer

  function missionLatLng(id) {
    const el = document.getElementById('mission_' + id);
    const lat = el && parseFloat(el.getAttribute('latitude'));
    const lng = el && parseFloat(el.getAttribute('longitude'));
    if (isFinite(lat) && isFinite(lng)) return [lat, lng];
    try {
      const mk = window.mission_markers_per_id && window.mission_markers_per_id.get(Number(id));
      if (mk && typeof mk.getLatLng === 'function') { const ll = mk.getLatLng(); return [ll.lat, ll.lng]; }
    } catch (_) { /* egal */ }
    return null;
  }

  function sendFocus(id, ll) {
    if (!channel) return;
    channel.postMessage({ t: 'focus', id: id ? String(id) : null, ll: ll || (id ? missionLatLng(id) : null) });
  }

  // Dispo: Klick auf Einsatznamen/Adresse (Spiel-Links "map_position_mover") -> Kartenfenster zentriert
  document.addEventListener('click', e => {
    if (state.mode !== 'dispo') return;
    const a = e.target.closest && e.target.closest('.map_position_mover');
    if (!a) return;
    const lat = parseFloat(a.getAttribute('data-latitude')), lng = parseFloat(a.getAttribute('data-longitude'));
    const id = (String(a.id || '').match(/^mission_caption_(\d+)$/) || [])[1] || null;
    sendFocus(id, isFinite(lat) && isFinite(lng) ? [lat, lng] : null);
  }, true);

  function askDispoToOpen(url, fallback) {
    if (!channel) { fallback(); return; }
    const nonce = Math.random().toString(36).slice(2);
    pendingOpen.set(nonce, setTimeout(() => { pendingOpen.delete(nonce); fallback(); }, 600));
    channel.postMessage({ t: 'open', url, nonce });
  }

  let pulseLayer = null;
  // Ausgangsansicht vor dem ersten Zentrieren – beim Schließen des Alarmfensters zurück dorthin.
  // Hat man die Karte zwischendurch selbst bewegt, bleibt sie, wo sie ist.
  let homeView = null, userMoved = false, focusHooked = false;
  function hookUserMoves(m) {
    if (focusHooked) return;
    focusHooked = true;
    try { m.on('dragstart', () => { userMoved = true; }); } catch (_) { /* egal */ }
    const c = document.getElementById('map');
    if (c) ['wheel', 'dblclick'].forEach(ev => c.addEventListener(ev, () => { userMoved = true; }, { passive: true }));
  }
  function gotoStandard() {
    const m = window.map;
    const v = loadJson(KEYS.homeView + state.mode, null);
    if (!m || !v || !isFinite(v.lat)) return false;
    try { m.setView([v.lat, v.lng], v.z, { animate: true }); } catch (_) { return false; }
    return true;
  }
  function restoreHome() {
    const m = window.map;
    if (gotoStandard()) { homeView = null; userMoved = false; return; }
    if (m && homeView && !userMoved) {
      try { m.setView(homeView.c, homeView.z, { animate: true }); } catch (_) { /* egal */ }
    }
    homeView = null;
    userMoved = false;
  }
  function focusMission(id, llFromDispo) {
    const m = window.map;
    const ll = (id && missionLatLng(id)) || llFromDispo;
    if (!m || !ll || typeof m.setView !== 'function') return;
    hookUserMoves(m);
    if (!homeView || userMoved) {
      try { const c = m.getCenter(); homeView = { c: [c.lat, c.lng], z: m.getZoom() }; } catch (_) { homeView = null; }
      userMoved = false;
    }
    try { m.setView(ll, CFG.focusZoom, { animate: true }); } catch (_) { return; }
    try {
      const L = window.L;
      if (!L || !L.marker || !L.divIcon) return;
      if (pulseLayer) { m.removeLayer(pulseLayer); pulseLayer = null; }
      pulseLayer = L.marker(ll, { interactive: false, keyboard: false, zIndexOffset: -1000,
        icon: L.divIcon({ className: 'lst-pulse-icon', html: '<div class="lst-pulse"></div>', iconSize: [70, 70], iconAnchor: [35, 35] }) }).addTo(m);
      const layer = pulseLayer;
      setTimeout(() => { if (pulseLayer === layer) { m.removeLayer(layer); pulseLayer = null; } }, CFG.focusPulseMs);
    } catch (_) { /* Pulsieren ist nur Kosmetik */ }
  }

  if (channel) {
    channel.addEventListener('message', ev => {
      const msg = ev.data || {};
      try {
        if (msg.t === 'focus' && state.mode === 'karte') focusMission(msg.id, msg.ll);
        else if (msg.t === 'unfocus' && state.mode === 'karte') restoreHome();
        else if (msg.t === 'open' && state.mode === 'dispo' && missionIdFromUrl(msg.url)) {
          channel.postMessage({ t: 'ack', nonce: msg.nonce });
          window.lightboxOpen(msg.url);
          try { window.focus(); } catch (_) { /* egal */ }
        } else if (msg.t === 'ack' && pendingOpen.has(msg.nonce)) {
          clearTimeout(pendingOpen.get(msg.nonce));
          pendingOpen.delete(msg.nonce);
        }
      } catch (err) { console.warn('[LSS-Leitstelle] Fenster-Kopplung', err); }
    });
  }

  function setupIframe(ifr) {
    if (!ifr.dataset.lstHooked) {
      ifr.dataset.lstHooked = '1';
      ifr.addEventListener('load', () => onIframeLoad(ifr));
    }
    onIframeLoad(ifr);
  }

  function onIframeLoad(ifr) {
    let doc;
    try { doc = ifr.contentDocument; } catch (_) { return; }
    if (!doc || !doc.head || !doc.body) return;
    hideOkAlerts(doc);
    if (!doc.__lstSuccessObserver) {
      doc.__lstSuccessObserver = true;
      observeSuccessAlerts(doc);
    }
    const dark = !!state.mode && state.theme === 'leitstelle';
    // Dunkles Design
    let s = doc.getElementById('lst-iframe-style');
    if (dark) {
      if (!s) { s = doc.createElement('style'); s.id = 'lst-iframe-style'; doc.head.appendChild(s); }
      s.textContent = iframeDarkCss;
    } else if (s) {
      s.remove();
    }
    doc.body.classList.toggle('lst-dark', dark);
    // Fahrzeugmarkt: neues Kaufkästchen (Bezahlknöpfe + Mengenfeld) verdeckt in schmalen Spalten den Credits-Knopf
    if (!doc.getElementById('lst-market-fix') && doc.querySelector('.vehicle_type')) {
      const mf = doc.createElement('style');
      mf.id = 'lst-market-fix';
      mf.textContent = `
        .vehicle_type *:has(.payments):has(.stepper) { grid-template-columns: 1fr !important; }
        .vehicle_type .payments { flex-wrap: wrap !important; }
        .vehicle_type .payments .pay { flex: 1 1 100% !important; min-width: 0; }
        .vehicle_type .stepper { max-width: 140px; }`;
      doc.head.appendChild(mf);
    }
    // Einsatzhelfer
    if (CFG.helper && /^\/missions\/\d+/.test(ifr.contentWindow.location.pathname)) {
      if (!doc.getElementById('lst-helper-style')) {
        const hs = doc.createElement('style');
        hs.id = 'lst-helper-style';
        hs.textContent = iframeHelperCss;
        doc.head.appendChild(hs);
      }
      initHelper(ifr.contentWindow, doc);
    }
    // Sprechwunsch: bestes Krankenhaus / beste Zelle hervorheben
    if (CFG.helper && /^\/vehicles\/\d+\/?$/.test(ifr.contentWindow.location.pathname)) {
      if (!doc.getElementById('lst-helper-style')) {
        const hs = doc.createElement('style');
        hs.id = 'lst-helper-style';
        hs.textContent = iframeHelperCss;
        doc.head.appendChild(hs);
      }
      try { initTransportHelper(doc); } catch (err) { console.warn('[LSS-Leitstelle] Transport-Helfer', err); }
    }
  }

  function updateEmpty() {
    const box = document.getElementById('lightbox_box');
    const open = box && getComputedStyle(box).display !== 'none';
    empty.style.visibility = open ? 'hidden' : 'visible';
  }

  const lbBox = document.getElementById('lightbox_box');
  let lbWasOpen = false;
  if (lbBox) {
    new MutationObserver(muts => {
      muts.forEach(m => m.addedNodes.forEach(n => { if (n.tagName === 'IFRAME') setupIframe(n); }));
      updateEmpty();
      // Dispo: Alarmfenster geschlossen -> Kartenfenster zurück in die Ausgangsansicht
      const open = getComputedStyle(lbBox).display !== 'none' && !!lbBox.querySelector('iframe');
      if (lbWasOpen && !open && state.mode === 'dispo' && channel) channel.postMessage({ t: 'unfocus' });
      lbWasOpen = open;
    }).observe(lbBox, { childList: true, attributes: true, attributeFilter: ['style'] });
  }

  // ===========================================================================
  // Einsatzhelfer
  // ===========================================================================
  const helpCache = new Map(); // URL der Hilfeseite -> Promise<Anforderungen>
  const IGNORED_ATTRS = new Set(['type', 'value', 'class', 'id', 'name', 'fms', 'building_id', 'custom_', 'tractive_random',
    'ignore_aao', 'vehicle_type_ignore_default_aao', 'tractive_vehicle_id', 'tractive_building_random', 'trailer_vehicle_id',
    'at_staging_area', 'autocomplete', 'possible_tractive', 'vehicle_type_id', 'checked', 'style', 'disabled']);

  // ---------- Mindestpersonal und Pumpenleistung ----------
  const PERS_LABEL = { fire: 'Feuerwehrleute', pol: 'Polizisten', thw: 'THW-Kräfte', rd: 'Rettungsdienst' };
  function persCat(txt) {
    if (/feuerwehr/i.test(txt)) return 'fire';
    if (/polizei|polizist/i.test(txt)) return 'pol';
    if (/thw/i.test(txt)) return 'thw';
    if (/rettungsdienst/i.test(txt)) return 'rd';
    return null;
  }
  const RD_TYPES = new Set([28, 29, 31, 38, 55, 56, 58, 59, 60, 73, 74, 97]);
  const catOfBuildingType = t => ([0, 18].includes(t) ? 'fire' : [6, 11, 13, 17, 19].includes(t) ? 'pol' : t === 9 ? 'thw' : [2, 5, 12, 20].includes(t) ? 'rd' : null);
  function catOfVehicle(vid, type) {
    if (RD_TYPES.has(Number(type))) return 'rd';
    const bCat = v => { const b = v && state.buildings.find(x => x.id === v.building); return b ? catOfBuildingType(b.building_type) : null; };
    const own = bCat(state.vehicles.get(Number(vid)));
    if (own) return own;
    // Fremdes Fahrzeug (Verband): wie ein eigenes desselben Typs, sonst laut Fahrzeugmarkt
    for (const v of state.vehicles.values()) if (v.type === Number(type)) { const c = bCat(v); if (c) return c; }
    const m = bld.meta && bld.meta.types && bld.meta.types[type];
    return m && m.bts ? m.bts.map(catOfBuildingType).find(Boolean) || null : null;
  }
  // Personal vor Ort / auf Anfahrt / gewählt, getrennt nach Organisation
  function crewSum(doc) {
    const sum = {};
    const add = (cat, key, n) => { if (!cat || !n) return; const o = sum[cat] || (sum[cat] = { on: 0, drv: 0, sel: 0 }); o[key] += n; };
    ['mission_vehicle_at_mission', 'mission_vehicle_driving'].forEach(id => {
      const table = doc.getElementById(id);
      if (!table) return;
      const col = [...table.querySelectorAll('thead th')].findIndex(th => th.querySelector('img[title="Besatzung"]'));
      table.querySelectorAll('tbody tr').forEach(tr => {
        const a = tr.querySelector('a[href^="/vehicles/"][vehicle_type_id]');
        if (!a) return;
        const vid = Number((a.getAttribute('href').match(/\d+/) || [])[0]);
        const cell = col >= 0 && tr.children[col] ? parseInt(tr.children[col].textContent, 10) : NaN;
        const own = state.vehicles.get(vid);
        const n = isNaN(cell) ? (own && own.crew) || 0 : cell;
        const f = tr.querySelector('.building_list_fms');
        add(catOfVehicle(vid, a.getAttribute('vehicle_type_id')), f && /building_list_fms_3\b/.test(f.className) ? 'drv' : 'on', n);
      });
    });
    doc.querySelectorAll('.vehicle_checkbox:checked').forEach(cb => {
      const v = state.vehicles.get(Number(cb.value));
      add(catOfVehicle(cb.value, cb.getAttribute('vehicle_type_id')), 'sel', (v && v.crew) || 0);
    });
    return sum;
  }
  function persNeeds(doc, help, crew) {
    const needs = new Map();
    ((help.info && help.info.pers) || []).forEach(x => needs.set(x.cat, { ...x }));
    // Ausdrückliche Nachforderung: vor Ort + was laut Spiel noch fehlt
    const mt = doc.getElementById('missing_text');
    const m = mt && mt.textContent.replace(/\s+/g, ' ').match(/Fehlendes Personal:\s*(.+?)(?:Fehlende |Uns fehlt|Fehlendes Material|$)/i);
    const live = new Set();
    if (m) m[1].split(',').map(x => x.trim().match(/^(\d+)x?\s+(.+?)\.?$/)).filter(Boolean).forEach(x => {
      if (!GENERIC_PERSONNEL.test(x[2].trim())) return;
      const cat = persCat(x[2]);
      if (!cat) return;
      live.add(cat);
      needs.set(cat, { cat, n: ((crew[cat] || {}).on || 0) + Number(x[1]), live: true });
    });
    // Schon Kräfte vor Ort und das Spiel fordert keine weiteren → reicht
    needs.forEach((x, cat) => { const on = (crew[cat] || {}).on || 0; if (!live.has(cat) && on && on < x.n) { x.n = on; x.enough = true; } });
    return [...needs.values()];
  }
  // Leistung einer Schmutzwasserpumpe in l/min (Anh SwPu, Anh 7)
  function pumpOf(a) { return !a ? 0 : Number(a.water_damage_pump_value_only_pumps) || (a.vt_101 ? 15000 : a.vt_102 ? 12400 : 0); }

  function parseHelpPage(html) {
    const d = new DOMParser().parseFromString(html, 'text/html');
    const rows = [];
    d.querySelectorAll('table tr').forEach(tr => {
      const td = tr.querySelectorAll('td');
      if (td.length >= 2) rows.push([td[0].textContent.replace(/\s+/g, ' ').trim(), td[1].textContent.replace(/\s+/g, ' ').trim()]);
    });
    const res = { reqs: [], probs: {}, info: {}, flags: {}, unknownRows: [] };
    // Zeilen der Hilfeseite mit Zahl, die keine Fahrzeuge sind (Voraussetzungen, Patienten, Wasser …)
    const NO_VEHICLE = /^(Benötigte|Voraussetzung|Min\.|Max\.|Mindest|Maximale|Anzahl an|Wahrscheinlichkeit|Betroffene|Fachzug |Fachgruppe |Dauer|Durchschnittliche|Credits|Wasser|Sonderlöschmittelbedarf|Erstversorger)|Anforderungswahrscheinlichkeit$/i;
    const num = v => { const n = parseInt(String(v).replace(/\./g, ''), 10); return isNaN(n) ? null : n; };
    rows.forEach(([label, value]) => {
      // Mindestpersonal: "Benötigte Minimum Feuerwehrleute: Zwischen 25 und 75" bzw. "Durchschnittliche min. Personalanzahl (THW): 18".
      // Den genauen Bedarf verrät das Spiel erst vor Ort – geplant wird mit der Mitte der Spanne.
      if (/^Benötigte Minimum|^Durchschnittliche min\. Personal/i.test(label)) {
        const cat = persCat(label), z = (value.match(/\d[\d.]*/g) || []).map(x => Number(x.replace(/\./g, '')));
        if (cat && z.length) (res.info.pers = res.info.pers || []).push({ cat, n: Math.ceil((z[0] + z[z.length - 1]) / 2), range: z.length > 1 ? `${z[0]}–${z[1]}` : '' });
        else res.info.personnel = value;
        return;
      }
      if (/^Min\. Pumpenleistung/i.test(label)) { res.info.pumpMin = num(value); return; }
      // Diese Fahrzeuge nennt die Hilfeseite ohne "Benötigte" davor
      if (/^(LKW K ?9|BRmG R|Anhänger Drucklufterzeugung|Anh DLE)$/i.test(label)) {
        const n = num(value);
        if (n) res.reqs.push({ name: label, n });
        return;
      }
      if (/^Benötigte /i.test(label)) {
        const name = label.replace(/^Benötigte\s+/i, '');
        // Gebäude-Voraussetzungen (z. B. "Benötigte Autobahnpolizeiwachen") sind keine Fahrzeuge
        if (/wachen$|^Fahrzeuge und Personal/i.test(name)) return;
        const n = num(value);
        if (n) res.reqs.push({ name, n });
        return;
      }
      if (/Anforderungswahrscheinlichkeit$/i.test(label)) {
        res.probs[label.replace(/\s*Anforderungswahrscheinlichkeit$/i, '')] = num(value);
        return;
      }
      if (/^Wasserbedarf/i.test(label)) res.info.water = num(value);
      else if (/^Sonderlöschmittelbedarf/i.test(label)) res.info.foam = num(value);
      else if (/^Wasser abzupumpen/i.test(label)) res.info.pump = num(value);
      else if (/^Credits im Durchschnitt/i.test(label)) res.info.credits = num(value);
      else if (/^Maximale Patientenanzahl/i.test(label)) res.info.patMax = num(value);
      else if (/^Mindest Patientenanzahl/i.test(label)) res.info.patMin = num(value);
      else if (/^Wahrscheinlichkeit, dass ein Patient transportiert/i.test(label)) res.info.transport = num(value);
      else if (/^Maximale Anzahl an Gefangene/i.test(label)) res.info.prisoners = num(value);
      else if (/^KTW Typ B kann RTW ersetzen/i.test(label)) { if (/ja/i.test(value)) res.flags.ktwBForRtw = true; }
      else if (/kann RTW ersetzen/i.test(label) && /ja/i.test(value)) res.flags.ktwForRtw = true;
      else if (/^Dauer/i.test(label)) res.info.duration = value;
      if (/^\d[\d.]*$/.test(value) && !NO_VEHICLE.test(label)) res.unknownRows.push(label);
    });
    // Regel und Wahrscheinlichkeit je Anforderung zuordnen
    res.reqs.forEach(r => {
      r.rule = REQ_RULES.find(x => x.re.test(r.name)) || null;
      if (r.rule && r.rule.short === 'RTW' && res.flags.ktwForRtw) r.attrs = ['rtw', 'ktw_or_rtw'];
      else r.attrs = r.rule ? r.rule.attrs : null;
      // KTW Typ B nur als Ersatz: erst nehmen, wenn sonst nichts Passendes frei ist
      if (r.rule && r.rule.short === 'RTW' && res.flags.ktwBForRtw) { r.prefer = r.attrs; r.attrs = r.attrs.concat('ktw_b'); }
      r.label = r.rule ? r.rule.short : r.name;
      for (const [pName, p] of Object.entries(res.probs)) {
        const pRule = REQ_RULES.find(x => x.re.test(pName));
        if (pRule && r.rule && pRule === r.rule && p !== null && p < 100) { r.prob = p; break; }
      }
    });
    // Wahrscheinlichkeiten ohne eigene Anforderungszeile (z. B. NEF, RTH bei Patienten)
    res.extraProbs = Object.entries(res.probs)
      .filter(([pName]) => !res.reqs.some(r => r.rule && REQ_RULES.find(x => x.re.test(pName)) === r.rule))
      .map(([pName, p]) => ({ name: pName, p }));
    return res;
  }

  // Lücken-Melder: Anforderungen, für die der Einsatzhelfer keine Regel hat, werden im ⚙️-Menü gesammelt
  const GAP_KEY = 'lst-gaps';
  const isGapName = n => !!n && !/erweiterungen?$|^Erstversorger /i.test(n);   // Erstversorger-Zeile ist ein Prozentwert
  const gapKnown = n => REQ_RULES.some(r => r.re.test(n));
  function gapList() {
    const g = loadJson(GAP_KEY, {}) || {};
    // Nach einem Update bekannte Namen fallen von selbst heraus
    return Object.entries(g).filter(([n]) => isGapName(n) && !gapKnown(n)).map(([name, x]) => ({ name, ...x })).sort((a, b) => b.last - a.last);
  }
  function logGaps(names, mid, mission) {
    const list = [...new Set(names)].filter(n => isGapName(n) && !gapKnown(n));
    if (!list.length) return;
    const g = loadJson(GAP_KEY, {}) || {};
    let changed = false;
    list.forEach(n => {
      const x = g[n] || (g[n] = { n: 0, mids: [] });
      if (x.mids.includes(mid)) return;            // je Einsatz nur einmal zählen
      x.n += 1; x.last = Date.now(); x.mission = mission; x.mids = x.mids.concat(mid).slice(-20);
      changed = true;
    });
    if (!changed) return;
    const keep = Object.entries(g).sort((a, b) => b[1].last - a[1].last).slice(0, 60);
    safeSet(GAP_KEY, JSON.stringify(Object.fromEntries(keep)));
  }
  function gapText() {
    return `Lücken im Einsatzhelfer (Version ${SELF_VERSION})\n` + gapList().map(x => `- ${x.name}: ${x.n}x, zuletzt ${new Date(x.last).toLocaleDateString('de-DE')} bei „${x.mission}“`).join('\n');
  }

  function getHelp(url) {
    if (!helpCache.has(url)) {
      helpCache.set(url, fetch(url, { credentials: 'same-origin' })
        .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); })
        .then(parseHelpPage)
        .catch(err => { helpCache.delete(url); throw err; }));
    }
    return helpCache.get(url);
  }

  function attrsFromCheckbox(cb) {
    const out = {};
    for (const a of cb.attributes) {
      if (IGNORED_ATTRS.has(a.name) || a.name.startsWith('data-')) continue;
      if (a.value === '' || a.value === '0') continue;
      out[a.name] = a.value;
    }
    // Fahrzeugtyp zusätzlich als eigenes Merkmal (für Anforderungen nach genauem Typ, z. B. FuStW (AP))
    const vt = cb.getAttribute('vehicle_type_id');
    if (vt) out['vt_' + vt] = 1;
    if (typeof isItwCheckbox === 'function' && cb.closest && isItwCheckbox(cb)) out.vt_itw = 1;
    // GRTW sicher erkennen, auch falls die Checkbox keinen vehicle_type_id hat
    if (!out.vt_73) {
      const tr = cb.closest && cb.closest('tr');
      const cap = [cb.getAttribute('vehicle_type'), tr && tr.getAttribute('vehicle_type'), (state.vehicles.get(Number(cb.value)) || {}).caption,
        tr && (tr.querySelector('a[href^="/vehicles/"]') || {}).textContent].filter(Boolean).join(' ');
      if (/(^|\W)GRTW(\W|$)/i.test(cap) || (state.vehicles.get(Number(cb.value)) || {}).type === 73) out.vt_73 = 1;
    }
    return out;
  }

  // Fahrzeugtyp -> Eigenschaften lernen (für Fahrzeuge, die schon unterwegs/vor Ort sind)
  function learnTypes(doc) {
    let changed = false;
    doc.querySelectorAll('.vehicle_checkbox[vehicle_type_id]').forEach(cb => {
      const t = cb.getAttribute('vehicle_type_id');
      if (!state.typeAttrs[t]) { state.typeAttrs[t] = attrsFromCheckbox(cb); changed = true; }
      const pv = 'water_damage_pump_value_only_pumps';
      if (Number(cb.getAttribute(pv)) > 0 && !state.typeAttrs[t][pv]) { state.typeAttrs[t][pv] = cb.getAttribute(pv); changed = true; }
      if (Number(cb.getAttribute('foam_amount')) > 0 && !state.typeAttrs[t].foam_amount) { state.typeAttrs[t].foam_amount = cb.getAttribute('foam_amount'); changed = true; }
    });
    if (changed) safeSet(KEYS.typeAttrs, JSON.stringify(state.typeAttrs));
  }

  // ITW nur nehmen, wenn nichts anderes passt – wird für Intensivverlegungen gebraucht
  function isItwCheckbox(cb) {
    const tr = cb.closest('tr');
    const a = tr && tr.querySelector('a[href^="/vehicles/"]');
    const txt = [cb.getAttribute('vehicle_type'), tr && tr.getAttribute('vehicle_type'), a && a.textContent,
      (state.vehicles.get(Number(cb.value)) || {}).caption].filter(Boolean).join(' ');
    return /(^|\W)ITW(\W|$)/i.test(txt);
  }
  function hasAny(attrs, keys) { return !!attrs && keys.some(k => attrs[k] && attrs[k] !== '0'); }

  const VT_ONLY_TYPES = new Set(['184', '41', '98', '95', '73', '125', '126', '128', '129', '178', '141', '138', '140', '176', '177', '101', '102', '109', '181', '182', '183', '144', '145', '146', '147', '148', '103']); // Typen, die der Helfer allein über die Typnummer erkennt
  function collectVehicles(doc) {
    const onScene = [], driving = [], selected = [];
    doc.querySelectorAll('#mission_vehicle_at_mission tbody tr, #mission_vehicle_driving tbody tr').forEach(tr => {
      const a = tr.querySelector('a[vehicle_type_id]');
      if (!a) return;
      const fmsEl = tr.querySelector('.building_list_fms');
      const m = fmsEl && fmsEl.className.match(/building_list_fms_(\d+)/);
      const fms = m ? Number(m[1]) : 4;
      const t = a.getAttribute('vehicle_type_id');
      const base = state.typeAttrs[t] || DEFAULT_TYPE_ATTRS[t] || null;
      let attrs = base ? Object.assign({}, base, { ['vt_' + t]: 1 }) : (VT_ONLY_TYPES.has(String(t)) ? { ['vt_' + t]: 1 } : null);
      if (/(^|\W)ITW(\W|$)/.test(a.textContent)) attrs = Object.assign({}, attrs || {}, { vt_itw: 1 });
      (fms === 3 ? driving : onScene).push(attrs);
    });
    doc.querySelectorAll('.vehicle_checkbox:checked').forEach(cb => selected.push(attrsFromCheckbox(cb)));
    return { onScene, driving, selected };
  }

  // GRTW (Typ 73) deckt mehrere Patienten ab: 7 Leichtverletzte, bzw. 3 bei Notarztbedarf (Betriebsart Schwerverletzt)
  const GRTW_TYPE = '73';
  function reqCount(r, list) {
    return list.reduce((s, a) => s + (a && hasAny(a, r.attrs) ? (r.wt ? r.wt(a) : 1) : 0), 0);
  }
  function sumAttr(list, key) { return list.reduce((s, a) => s + (a && a[key] ? Number(a[key]) || 0 : 0), 0); }

  function renderHelper(doc, help, box) {
    const v = collectVehicles(doc);
    const unknown = [...v.onScene, ...v.driving].filter(a => a === null).length;
    const ar = allReqs(doc, help);
    const persHtml = personnelHelpHtml(doc);
    const items = ar.reqs.map(r => {
      if (!r.attrs) return { r, cls: 'lst-h-unk', detail: '' };
      const count = list => reqCount(r, list);
      const onS = count(v.onScene), drv = count(v.driving), sel = count(v.selected);
      const have = onS + drv;
      let cls = 'lst-h-miss';
      if (have >= r.n) cls = 'lst-h-ok';
      else if (have + sel >= r.n) cls = 'lst-h-sel';
      const parts = [];
      if (onS) parts.push(`vor Ort ${onS}`);
      if (drv) parts.push(`Anfahrt ${drv}`);
      if (sel) parts.push(`gewählt ${sel}`);
      const missing = r.n - have - sel;
      if (missing > 0) parts.push(`fehlt ${missing}`);
      return { r, cls, detail: parts.join(' · '), missing };
    });

    // Engpass: fehlt etwas und ist auch nichts Passendes frei? Dann sagen, wo die Fahrzeuge gerade stecken.
    const missionId = (String(doc.defaultView && doc.defaultView.location.pathname).match(/\/missions\/(\d+)/) || [])[1] || null;
    const engLines = items
      .filter(i => i.missing > 0 && i.r.attrs && !(i.r.prob && i.r.prob < 50) && freeMatching(doc, i.r.attrs) === 0)
      .map(i => bottleneckLine(i.r, missionId, i.missing, doc));

    // Wasser
    let waterHtml = '';
    const wNeed = waterNeed(doc, help, v);
    if (wNeed) {
      const have = sumAttr(v.onScene, 'wasser_amount') + sumAttr(v.driving, 'wasser_amount');
      const sel = sumAttr(v.selected, 'wasser_amount');
      const mod = sumAttr([...v.onScene, ...v.driving, ...v.selected], 'water_modifier');
      const total = Math.round((have + sel) * (1 + mod / 100));
      const cls = have * (1 + mod / 100) >= wNeed ? 'lst-h-ok' : (total >= wNeed ? 'lst-h-sel' : 'lst-h-miss');
      waterHtml = `<span class="lst-h-item ${cls}" title="Wasser vor Ort/Anfahrt + gewählt${mod ? ' (inkl. +' + mod + ' % durch SW/AB)' : ''}">
        Wasser <span class="lst-h-n">${fmtNum(wNeed)} l</span><small>${fmtNum(total)} l</small></span>`;
    }

    // Sonderlöschmittel
    const fNeed = Number(help.info.foam) || 0;
    let foamMissing = false;
    if (fNeed) {
      const have = sumAttr(v.onScene, 'foam_amount') + sumAttr(v.driving, 'foam_amount');
      const total = have + sumAttr(v.selected, 'foam_amount');
      foamMissing = total < fNeed;
      const cls = have >= fNeed ? 'lst-h-ok' : (foamMissing ? 'lst-h-miss' : 'lst-h-sel');
      waterHtml += `<span class="lst-h-item ${cls}" title="Sonderlöschmittel vor Ort/Anfahrt + gewählt">
        Sonderlöschmittel <span class="lst-h-n">${fmtNum(fNeed)} l</span><small>${fmtNum(total)} l</small></span>`;
    }

    // Pumpenleistung (nur Schmutzwasserpumpen)
    let extraMissing = false;
    const pNeed = Number(help.info.pumpMin) || 0;
    if (pNeed) {
      const sumP = l => l.reduce((x, a) => x + pumpOf(a), 0);
      const have = sumP(v.onScene) + sumP(v.driving), total = have + sumP(v.selected);
      if (total < pNeed) extraMissing = true;
      waterHtml += `<span class="lst-h-item ${have >= pNeed ? 'lst-h-ok' : total >= pNeed ? 'lst-h-sel' : 'lst-h-miss'}" title="Leistung der Schmutzwasserpumpen vor Ort/Anfahrt + gewählt">
        Pumpenleistung <span class="lst-h-n">${fmtNum(pNeed)} l/min</span><small>${fmtNum(total)} l/min</small></span>`;
    }
    // Mindestpersonal
    const crew = crewSum(doc);
    persNeeds(doc, help, crew).forEach(x => {
      const c = crew[x.cat] || { on: 0, drv: 0, sel: 0 }, have = c.on + c.drv, total = have + c.sel;
      if (total < x.n) extraMissing = true;
      const parts = [];
      if (c.on) parts.push(`vor Ort ${c.on}`);
      if (c.drv) parts.push(`Anfahrt ${c.drv}`);
      if (c.sel) parts.push(`gewählt ${c.sel}`);
      if (total < x.n) parts.push(`fehlt ${x.n - total}`);
      waterHtml += `<span class="lst-h-item ${have >= x.n ? 'lst-h-ok' : total >= x.n ? 'lst-h-sel' : 'lst-h-miss'}" title="${x.live ? 'Vom Spiel nachgefordert' : x.enough ? 'Personal vor Ort reicht dem Spiel' : 'Das Spiel verlangt eine Zahl aus dieser Spanne – geplant wird mit der Mitte' + (x.range ? ' (' + x.range + ')' : '')}">
        <span class="lst-h-n">${x.live || x.enough ? '' : 'ca. '}${x.n}×</span> ${PERS_LABEL[x.cat]}${x.live ? ' <small>(nachgef.)</small>' : x.range && !x.enough ? ` <small>(${x.range})</small>` : ''}${parts.length ? ` <small>${parts.join(' · ')}</small>` : ''}</span>`;
    });

    const meta = [];
    if (help.info.credits) meta.push(`<b>${fmtNum(help.info.credits)}</b> Credits`);
    if (help.info.patMax) meta.push(`Patienten ${help.info.patMin ? help.info.patMin + '–' : 'bis '}<b>${help.info.patMax}</b>`);
    help.extraProbs.forEach(p => { if (p.p !== null) meta.push(`${esc(p.name)} <b>${p.p} %</b>`); });
    if (help.info.transport) meta.push(`Transport <b>${help.info.transport} %</b>`);
    if (ar.other.length) meta.push(`Patienten fordern: <b>${esc(ar.other.join(', '))}</b>`);
    if (help.info.prisoners) meta.push(`Gefangene bis <b>${help.info.prisoners}</b>`);
    if (help.info.personnel) meta.push(`Personal ${esc(help.info.personnel)}`);
    if (help.info.pump) meta.push(`Abpumpen <b>${fmtNum(help.info.pump)} l</b>`);
    if (help.info.duration) meta.push(`Dauer ${esc(help.info.duration)}`);

    const grid = items.map(({ r, cls, detail }, idx) =>
      `<span class="lst-h-item ${cls}${r.prob ? ' lst-h-opt' : ''}${r.attrs ? ' lst-h-click' : ''}"${r.attrs ? ` data-lst-chip="${idx}"` : ''} title="${esc(r.name)}${r.fromPatients ? ' – aus den Patienten abgeleitet' : ''}${r.prob ? ' – nur mit ' + r.prob + ' % Wahrscheinlichkeit' : ''}${r.attrs ? ' – Klick: nächstes freies Fahrzeug auswählen (nochmal klicken: wieder abwählen, Umschalt+Klick: alle fehlenden)' : ''}">
        <span class="lst-h-n">${r.n}×</span> ${esc(r.label)}${r.prob ? ` <small>(${r.prob} %)</small>` : ''}${r.live ? ' <small title="Vom Spiel nachgefordert">(nachgef.)</small>' : ''}${detail ? ` <small>${detail}</small>` : ''}</span>`
    ).join('') + waterHtml;

    const anyMissing = foamMissing || extraMissing || items.some(i => i.cls === 'lst-h-miss' && !(i.r.prob && i.r.prob < 50));
    const btn = `<button type="button" class="lst-h-btn" data-lst-select="1"${anyMissing ? '' : ' disabled'}
      title="Hakt die fehlenden Fahrzeuge an (jeweils das nächste passende). Alarmieren musst du selbst.">Fehlendes auswählen</button>`
      + ` <button type="button" class="lst-h-btn lst-h-reset" data-lst-hreset="1"${doc.querySelector('.vehicle_checkbox:checked') ? '' : ' disabled'}
      title="Alle angehakten Fahrzeuge wieder abwählen – dann selbst planen">Auswahl zurücksetzen</button>`;
    const msg = box.__lstMsg ? `<span class="lst-h-err">${esc(box.__lstMsg)}</span>` : '';
    const html = `<div class="lst-h-head"><span class="lst-h-title">Einsatzhelfer</span>${btn}<span class="lst-h-meta">${meta.join(' · ')}</span>${msg}</div>
      <div class="lst-h-grid">${grid || '<span class="lst-h-item lst-h-ok">Keine Fahrzeuganforderung</span>'}</div>
      ${engLines.length ? `<div class="lst-h-eng">${engLines.join('')}</div>` : ''}
      ${persHtml}
      <div class="lst-h-foot">grün = reicht · blau = reicht mit Auswahl · rot = fehlt · gestrichelt = nur mit Wahrscheinlichkeit · Feld anklicken = nächstes freies Fahrzeug wählen (Umschalt: alle fehlenden)${unknown
        ? ` · <span class="lst-h-err">${unknown} Fahrzeug(e) vor Ort/Anfahrt unbekannten Typs – nicht mitgezählt</span>` : ''}</div>`;
    if (box.__lstHtml !== html) { box.innerHTML = html; box.__lstHtml = html; }
  }

  // Fehlendes Personal mit Lehrgang ("Fehlendes Personal: 1 GW-Gefahrgut") -> passende Fahrzeuge vorschlagen
  const GENERIC_PERSONNEL = /^(feuerwehrleute|feuerwehrmann|feuerwehrkräfte|thw-kräfte|rettungsdienstler|rettungsdienst|polizisten|polizist|thwler|thw-helfer|helfer|personal)$/i;
  // Bezeichnungen im Einsatz ("1 Einsatzleiter 2") -> Lehrgangsname am Personal
  const PERSONNEL_ALIAS = [
    [/einsatzleiter\s*2|elw\s*2/i, 'ELW 2'], [/höhenrett/i, 'Höhenrettung'], [/gefahrgut/i, 'GW-Gefahrgut'],
    [/messtechni/i, 'GW-Messtechnik'], [/notarzt/i, 'Notarzt'], [/wechsellader/i, 'Wechsellader'], [/dekon/i, 'Dekon-P'],
    [/taucher/i, 'GW-Taucher'], [/wasserrett/i, 'GW-Wasserrettung'], [/werkfeuerwehr/i, 'Werkfeuerwehr'], [/kran/i, 'Feuerwehrkran'],
  ];
  const trainingOf = label => { const a = PERSONNEL_ALIAS.find(([re]) => re.test(label)); return a ? a[1] : label; };
  function personnelHelpHtml(doc) {
    const mt = doc.getElementById('missing_text');
    const txt = mt ? mt.textContent.replace(/\s+/g, ' ') : '';
    const m = txt.match(/Fehlendes Personal:\s*(.+?)(?:Fehlende |Uns fehlt|Fehlendes Material|$)/i);
    if (!m) return '';
    const needs = m[1].split(',').map(x => x.trim().match(/^(\d+)x?\s+(.+?)\.?$/)).filter(Boolean)
      .map(x => ({ n: Number(x[1]), t: x[2].trim() })).filter(x => !GENERIC_PERSONNEL.test(x.t));
    if (!needs.length) return '';
    if (!bld.personalsAt) {
      return `<div class="lst-h-pers">👤 Fehlt: <b>${esc(needs.map(x => x.n + '× ' + x.t).join(', '))}</b>
        ${bld.loadingPers ? ` – ${esc(bld.progress || 'lade Personal …')}` : '<button type="button" data-lst-loadpers="1">Personal einlesen und Vorschläge zeigen</button>'}</div>`;
    }

    if (!bld.meta && !bld.loadingMeta) loadVehicleMeta(false);
    // Wer ist schon mit passender Ausbildung unterwegs? (Das Spiel zählt nur Personal vor Ort.)
    const T = bld.meta ? bld.meta.types : {};
    const driving = [...doc.querySelectorAll('#mission_vehicle_driving tbody tr')].map(tr => {
      const a = tr.querySelector('a[href^="/vehicles/"][vehicle_type_id]') || tr.querySelector('a[href^="/vehicles/"]');
      const vid = a ? Number((a.getAttribute('href').match(/\/vehicles\/(\d+)/) || [])[1]) : 0;
      const fm = tr.querySelector('.building_list_fms');
      const fms = fm ? Number((fm.className.match(/building_list_fms_(\d+)/) || [])[1]) : 3;
      return vid && fms === 3 ? { vid, caption: a.textContent.trim(), type: a.getAttribute('vehicle_type_id') } : null;
    }).filter(Boolean);
    const comingWith = training => driving.map(d => {
      const m = T[d.type];
      // Fahrzeug, das genau diese Ausbildung voraussetzt: Besatzung ist ausgebildet
      if (m && m.training && sameTraining(m.training, training)) return { caption: d.caption, n: m.max || 1 };
      const n = bld.persons.filter(p => p.fixedId === d.vid && p.trainings.some(t => sameTraining(t, training))).length;
      return n ? { caption: d.caption, n } : null;
    }).filter(Boolean);
    return needs.map(x => {
      const coming = comingWith(trainingOf(x.t));
      const nComing = coming.reduce((s2, c) => s2 + c.n, 0);
      const comingTxt = coming.map(c => `<b>${esc(c.caption)}</b>${c.n > 1 ? ' (' + c.n + ')' : ''}`).join(', ');
      if (nComing >= x.n) {
        return `<div class="lst-h-pers lst-h-pers-ok">✓ <b>${x.n}× ${esc(x.t)}</b> kommt mit ${comingTxt} (Anfahrt) – das Spiel zählt sie erst bei Ankunft.</div>`;
      }
      const sg = personnelSuggestions(trainingOf(x.t));
      const sure = sg.sure.slice(0, 4).map(e => {
        const cb = doc.querySelector(`.vehicle_checkbox[value="${e.vid}"]`);
        return `<b>${esc(e.caption)}</b> (${esc(e.names.join(', '))})${cb && !cb.checked ? `<button type="button" data-lst-pick="${e.vid}">auswählen</button>` : cb && cb.checked ? ' ✓' : ''}`;
      }).join(' · ');
      const maybe = sg.maybe.slice(0, 3).map(e => `${esc(bName(e.bid))} (${e.names.length}, z. B. ${esc(shortCaption(e.free[0].caption))})`).join(' · ');
      return `<div class="lst-h-pers">👤 Fehlt <b>${x.n - nComing}× ${esc(x.t)}</b>${nComing ? ` <small>(${nComing} kommt schon mit ${comingTxt})</small>` : ''}${sg.total ? '' : ' – niemand ausgebildet'}<br>
        ${sure ? `✔ Sicher: ${sure}<br>` : ''}${maybe ? `≈ Wahrscheinlich: ${maybe}` : (!sure && sg.total ? 'Gerade niemand frei verfügbar.' : '')}</div>`;
    }).join('');
  }

  function freeMatching(doc, attrs) {
    return [...doc.querySelectorAll('.vehicle_checkbox:not(:checked):not(:disabled)')]
      .filter(cb => hasAny(attrsFromCheckbox(cb), attrs)).length;
  }

  function attrsOfType(t) { return state.typeAttrs[t] || DEFAULT_TYPE_ATTRS[t] || null; }

  function fmtLeft(sec) {
    if (sec <= 0) return 'gleich fertig';
    const m = Math.round(sec / 60);
    return m < 60 ? `ca. ${Math.max(1, m)} Min.` : `ca. ${Math.floor(m / 60)} Std. ${m % 60} Min.`;
  }

  // Nachalarmieren: Fahrzeug vormerken – sobald es wieder frei ist (S1/S2), wird es automatisch zum Einsatz alarmiert.
  // Läuft nur im Hauptfenster (Dispo / 1 Bildschirm), damit nicht doppelt alarmiert wird.
  const QUEUE_KEY = 'lst-queue';
  const queue = loadJson(QUEUE_KEY, {}); // vehicleId -> { mid, mname, caption, at }
  const saveQueue = () => { safeSet(QUEUE_KEY, JSON.stringify(queue)); if (typeof updateQueueBtn === 'function') updateQueueBtn(); };
  function queueVehicle(vid, mid) {
    const v = state.vehicles.get(Number(vid));
    const cap = document.getElementById('mission_caption_' + mid);
    queue[vid] = { mid: String(mid), mname: cap ? cap.textContent.replace(/\s+/g, ' ').trim().replace(/,.*$/, '') : 'Einsatz ' + mid,
      caption: v ? v.caption : String(vid), at: Date.now() };
    saveQueue();
  }
  const queueRunning = new Set();
  async function runQueued(vid) {
    const q = queue[vid];
    if (!q || queueRunning.has(vid) || !PRIMARY_MODES.includes(state.mode)) return;
    queueRunning.add(vid);
    try {
      // Einsatz schon erledigt? Dann vergessen.
      if (!document.getElementById('mission_' + q.mid)) { delete queue[vid]; saveQueue(); return; }
      const html = await fetch('/missions/' + q.mid, { credentials: 'same-origin' }).then(r => r.text());
      const d = new DOMParser().parseFromString(html, 'text/html');
      const f = d.getElementById('mission-form');
      if (!f) { delete queue[vid]; saveQueue(); return; }
      const fd = new FormData();
      fd.set('utf8', '✓');
      fd.set('authenticity_token', (f.querySelector('[name="authenticity_token"]') || {}).value || '');
      fd.set('commit', 'Alarmieren');
      fd.set('next_mission', '0');
      fd.append('vehicle_ids[]', String(vid));
      const r = await fetch(f.getAttribute('action'), { method: 'POST', body: fd, credentials: 'same-origin', redirect: 'manual' });
      if (r.ok || r.type === 'opaqueredirect') {
        console.info('[LSS-Leitstelle] Nachalarmiert:', q.caption, '→', q.mname);
        delete queue[vid];
        saveQueue();
        setTimeout(loadVehicles, 2000);
      }
    } catch (err) {
      console.warn('[LSS-Leitstelle] Nachalarmieren fehlgeschlagen', err);
    } finally { queueRunning.delete(vid); }
  }
  function checkQueue() {
    if (!state.vehiclesAt || !PRIMARY_MODES.includes(state.mode)) return;
    Object.keys(queue).forEach(vid => {
      const v = state.vehicles.get(Number(vid));
      if (!v) { delete queue[vid]; saveQueue(); return; }
      if (v.fms === 1 || v.fms === 2) runQueued(vid);
    });
  }


  // Weiteralarmieren: Fahrzeuge, die gerade zu einem anderen Einsatz fahren (Spiel-Tab "Weiteralarmieren")
  const occCache = new Map(); // missionId -> { at, list, loading }
  function loadOccupied(missionId) {
    const c = occCache.get(missionId);
    if (c && (c.loading || Date.now() - c.at < 30000)) return;
    occCache.set(missionId, Object.assign(c || { list: [] }, { loading: true }));
    fetch(`/missions/${missionId}/occupied`, { credentials: 'same-origin' }).then(r => r.text()).then(html => {
      const d = new DOMParser().parseFromString(html, 'text/html');
      const list = [...d.querySelectorAll('.vehicle_checkbox')].map(cb => {
        const tr = cb.closest('tr');
        const ma = tr && tr.querySelector('a[href^="/missions/"]');
        const own = state.vehicles.get(Number(cb.value));
        const va = tr && tr.querySelector('a[href^="/vehicles/"]');
        // Entfernung: data-distance, sonst "x,y km" in der Zeile, sonst unbekannt (null)
        let dist = parseFloat(cb.getAttribute('data-distance'));
        if (isNaN(dist) && tr) {
          const km = /([\d.,]+)\s*km/.exec(tr.textContent);
          if (km) dist = parseFloat(km[1].replace(/\./g, '').replace(',', '.'));
        }
        let from = ma ? { id: (ma.getAttribute('href').match(/\d+/) || [])[0], name: ma.textContent.trim() } : null;
        if (!from && own && own.mission) {
          const capEl = document.getElementById('mission_caption_' + own.mission);
          from = { id: own.mission, name: capEl ? capEl.textContent.replace(/\s+/g, ' ').trim().replace(/,.*$/, '') : 'anderer Einsatz' };
        }
        return {
          id: cb.value, attrs: attrsFromCheckbox(cb), dist: isNaN(dist) ? null : dist,
          caption: (tr && tr.getAttribute('vehicle_caption')) || (own && own.caption) || (va && va.textContent.trim()) || '',
          from,
        };
      }).filter(x => !x.from || x.from.id !== String(missionId));
      occCache.set(missionId, { at: Date.now(), list, loading: false });
    }).catch(() => occCache.set(missionId, { at: Date.now(), list: [], loading: false }));
  }
  function redirectHtml(r, missionId, missing, doc) {
    if (!missionId) return '';
    loadOccupied(missionId);
    const c = occCache.get(missionId);
    if (!c || !c.list.length) return '';
    const itw = x => /(^|\W)ITW(\W|$)/i.test(String(x.caption || ''));
    const cands = c.list.filter(x => hasAny(x.attrs, r.attrs))
      .sort((a, b) => (itw(a) - itw(b)) || ((a.dist === null ? 999 : a.dist) - (b.dist === null ? 999 : b.dist))).slice(0, Math.max(2, missing));
    if (!cands.length) return '';
    return `<div style="margin:2px 0 4px 18px">↪ <b>umleiten möglich:</b>${cands.map(x => {
      const cb = doc && doc.getElementById('vehicle_checkbox_' + x.id);
      const picked = cb && cb.checked;
      const info = [x.dist !== null ? x.dist.toLocaleString('de-DE') + ' km' : '', x.from ? 'fährt zu „' + esc(x.from.name) + '“' : ''].filter(Boolean).join(', ');
      return `<div class="lst-h-li">• <b>${esc(String(x.caption || '?').trim())}</b>${info ? ' <small>(' + info + ')</small>' : ''}${
        picked ? ' ✓' : ` <button type="button" data-lst-redirect="${x.id}" title="Bricht die Fahrt zum anderen Einsatz ab und fährt sofort hierher">abziehen &amp; umleiten</button>`}</div>`;
    }).join('')}</div>`;
  }

  let vehiclesByType;
  function indexVehiclesByType() {
    vehiclesByType = new Map();
    let order = 0;
    state.vehicles.forEach((v, id) => {
      if (v.type === null) return;
      if (!vehiclesByType.has(v.type)) vehiclesByType.set(v.type, []);
      vehiclesByType.get(v.type).push({ id, v, order: order++ });
    });
  }

  function bottleneckLine(r, missionId, missing, doc) {
    // Daten bei Bedarf auffrischen (asynchron, die Anzeige aktualisiert sich jede Sekunde)
    if (Date.now() - state.vehiclesAt > 30000) loadVehicles();
    loadMissionEnds();
    const own = [];
    if (!vehiclesByType) indexVehiclesByType();
    for (const [type, group] of vehiclesByType) {
      const match = hasAny(attrsOfType(type), r.attrs);
      if (!match && !r.attrs.includes('vt_itw')) continue;
      for (const { id, v, order } of group) {
        if (match || /(^|\W)ITW(\W|$)/.test(String(v.caption || ''))) own.push({ id, ...v, order });
      }
    }
    // Die bisherige Reihenfolge für gleichwertige Fahrzeuge beibehalten.
    own.sort((a, b) => a.order - b.order);
    const label = `<b>${esc(r.label)}</b>`;
    if (!own.length) return `<div>⚠ ${label}: hast du nicht – ggf. kaufen (Gebäude → Lehrgänge → Kaufberater).</div>`;
    const now = Date.now() / 1000;
    // Frei (S1/S2), aber nicht in der Fahrzeugliste dieses Einsatzes – bereits angehakte zählen nicht
    const inList = id => !!(doc && doc.getElementById('vehicle_checkbox_' + id));
    const idle = own.filter(v => (v.fms === 1 || v.fms === 2) && v.mission !== missionId && !inList(v.id));
    if (idle.length) {
      const names = idle.slice(0, 6).map(v => esc(String(v.caption || '?').trim())).join(', ') + (idle.length > 6 ? ` +${idle.length - 6}` : '');
      return `<div>⚠ ${label}: <b>${idle.length} frei</b>, aber nicht in der Fahrzeugliste dieses Einsatzes (${names}).
        Meist sind sie weiter weg und die Liste ist nur teilweise geladen.
        <button type="button" data-lst-loadmore="1" title="Klickt „Weitere Fahrzeuge laden“ und wählt danach automatisch das Fehlende aus">weitere laden &amp; auswählen</button>
        <small>Hilft das nicht: im Alarmfenster „Maximale Entfernung“ erhöhen oder an der Wache Personal/Ausbildung prüfen.</small></div>`;
    }
    const busy = own.filter(v => v.mission !== missionId).map(v => {
      const end = v.mission ? state.missionEnds.get(v.mission) : null;
      const capEl = v.mission ? document.getElementById('mission_caption_' + v.mission) : null;
      const where = capEl ? capEl.textContent.replace(/\s+/g, ' ').trim().replace(/,.*$/, '') : (FMS[v.fms] ? FMS[v.fms].text : 'unterwegs');
      return { v, end, where, left: end ? end - now : null };
    }).sort((a, b) => (a.left === null) - (b.left === null) || (a.left || 0) - (b.left || 0));
    const shown = busy.slice(0, 3).map(x => {
      const q = queue[x.v.id];
      const btn = q && q.mid === String(missionId)
        ? ` ✓ vorgemerkt <button type="button" data-lst-unqueue="${x.v.id}">abbrechen</button>`
        : (missionId ? ` <button type="button" data-lst-queue="${x.v.id}" title="Sobald das Fahrzeug wieder frei ist, wird es automatisch hierher alarmiert">danach hierher</button>` : '');
      return `<div class="lst-h-li">• <b>${esc(String(x.v.caption || '?').trim())}</b> – ${esc(x.where)}${x.left !== null ? ' (' + fmtLeft(x.left) + ')' : ''}${btn}</div>`;
    }).join('');
    return `<div>⚠ ${label}: keiner frei (${own.length} vorhanden)${shown}</div>${redirectHtml(r, missionId, missing || 1, doc)}`;
  }

  // Fehlende Fahrzeuge in der Liste "Freie Fahrzeuge" anhaken – jeweils das nächstgelegene passende.
  // Alarmieren bleibt Sache des Nutzers. Anforderungen unter 50 % Wahrscheinlichkeit werden übersprungen.
  // ---------------------------------------------------------------------------
  // Patienten-Einsätze: Das Spiel nennt dort keine festen Fahrzeuge, der Bedarf ergibt sich aus den Patienten.
  //   je Patient 1 RTW (Krankentransport: 1 KTW), NEF ab 50 % Wahrscheinlichkeit gleich mit,
  //   dazu alles, was ein Patient ausdrücklich fordert ("Wir benötigen: NEF, LNA").
  // ---------------------------------------------------------------------------
  const PATIENT_DEMANDS = {
    NEF: { attrs: ['nef', 'naw'], label: 'NEF' },
    LNA: { attrs: ['kdow_lna'], label: 'KdoW-LNA', perMission: true },
    ORGL: { attrs: ['kdow_orgl'], label: 'KdoW-OrgL', perMission: true },
  };
  function patientReqs(doc, help) {
    const pats = [...doc.querySelectorAll('.mission_patient')];
    // Patienten erscheinen oft erst, wenn jemand vor Ort ist – dann die Mindestzahl aus der Einsatzhilfe nehmen
    const nPat = pats.length || (help.info && help.info.patMin) || 0;
    if (!nPat) return { reqs: [], other: [] };
    const covered = attrs => help.reqs.some(r => r.attrs && r.attrs.some(a => attrs.includes(a)));
    const h1 = doc.getElementById('missionH1');
    const ktp = !!(h1 && /krankentransport/i.test(h1.textContent));
    const reqs = [];
    // Ausdrückliche Forderungen der Patienten zählen
    const demand = {}, other = new Set();
    pats.forEach(pt => {
      const al = pt.querySelector('.alert-danger, .alert');
      const m = al && al.textContent.match(/benötigen:\s*(.+)/i);
      if (!m) return;
      m[1].split(/,|\bund\b/).map(x => x.trim()).filter(Boolean).forEach(tok => {
        const key = tok.toUpperCase().replace(/\s+/g, '');
        if (key === 'RTW' || key === 'KTW') return;          // über die Patientenzahl abgedeckt
        if (PATIENT_DEMANDS[key]) demand[key] = (demand[key] || 0) + 1;
        else other.add(tok);
      });
    });
    const itwOnly = !!(h1 && /intensivverlegung/i.test(h1.textContent));
    if (itwOnly) {
      // Intensivverlegung: nur ein ITW darf den Patienten übernehmen
      if (!covered(['vt_itw'])) reqs.push({ name: 'ITW', label: 'ITW', n: nPat, attrs: ['vt_itw'], fromPatients: true });
      return { reqs, other: [] };
    }
    const base = ktp ? { label: 'KTW', attrs: ['ktw', 'ktw_or_rtw'], prefer: ['ktw'] } : { label: 'RTW', attrs: ['rtw', 'naw', 'vt_' + GRTW_TYPE] };
    // Notarztbedarf (gefordert oder >= 50 %) → GRTW zählt nur 3, sonst 7
    const nefNeeded = !ktp && (pats.some(pt => /NEF|Notarzt|NAW/i.test(pt.textContent))
      || Object.entries(help.probs || {}).some(([k, p]) => /^nef/i.test(k) && Number(p) >= 50));
    const grtwCap = nefNeeded ? 3 : 7;
    if (!covered(base.attrs)) reqs.push({ name: base.label, label: base.label, n: nPat, attrs: base.attrs, prefer: base.prefer, fromPatients: true,
      wt: a => (a && a['vt_' + GRTW_TYPE] ? grtwCap : 1), grtwCap });
    // NEF: ausdrücklich gefordert oder Wahrscheinlichkeit >= 50 % (dann je Patient anteilig, aufgerundet)
    if (!ktp && !covered(PATIENT_DEMANDS.NEF.attrs)) {
      const pEntry = Object.entries(help.probs || {}).find(([k]) => /^nef/i.test(k));
      const p = pEntry ? pEntry[1] : null;
      const byProb = p !== null && p >= 50 ? Math.ceil(nPat * p / 100) : 0;
      const n = Math.max(demand.NEF || 0, byProb);
      if (n) reqs.push({ name: 'NEF', label: 'NEF', n, attrs: PATIENT_DEMANDS.NEF.attrs, fromPatients: true });
    }
    ['LNA', 'ORGL'].forEach(k => {
      if (demand[k] && !covered(PATIENT_DEMANDS[k].attrs)) {
        reqs.push({ name: PATIENT_DEMANDS[k].label, label: PATIENT_DEMANDS[k].label, n: 1, attrs: PATIENT_DEMANDS[k].attrs, fromPatients: true });
      }
    });
    return { reqs, other: [...other] };
  }
  // Wasserbedarf: Hilfeseite oder – falls höher – laut Spiel "Uns fehlt: X l Wasser" + was schon vor Ort ist
  function waterNeed(doc, help, v) {
    let need = Number(help.info.water) || 0;
    const mt = doc.getElementById('missing_text');
    const m = mt && mt.textContent.replace(/\s+/g, ' ').match(/Uns fehlt:[^.]*?([\d.]+)\s*l\.?\s*Wasser/i);
    if (m) {
      const os = (v || collectVehicles(doc)).onScene;
      const have = sumAttr(os, 'wasser_amount') * (1 + sumAttr(os, 'water_modifier') / 100);
      need = Math.max(need, Math.round(have + Number(m[1].replace(/\./g, ''))));
    }
    return need;
  }

  function allReqs(doc, help) {
    const pr = patientReqs(doc, help);
    const reqs = help.reqs.map(r => Object.assign({}, r)).concat(pr.reqs);
    // Nachforderungen: Das Spiel ergänzt "Fehlende Fahrzeuge" im laufenden Einsatz (z. B. Radlader, LKW Kipper).
    // Bedarf = was schon vor Ort ist + was laut Spiel noch fehlt. Fahrzeuge auf Anfahrt zieht das Spiel nicht ab.
    const mt = doc.getElementById('missing_text');
    const live = mt ? parseMissingVehicles(mt.textContent) : [];
    if (live.length) {
      const onScene = collectVehicles(doc).onScene;
      live.forEach(it => {
        if (!it.rule) return;
        const ex = reqs.find(r => r.attrs && r.attrs.some(a => it.rule.attrs.includes(a)));
        const have = reqCount(ex || { attrs: it.rule.attrs }, onScene);
        const total = have + it.n;
        // Mehr als geplant ODER eine Wahrscheinlichkeits-Anforderung (z. B. GW-A 10 %), die das Spiel jetzt ausdrücklich fordert → sicher nötig
        if (ex) { if (total > ex.n || (ex.prob && it.n > 0)) { ex.n = Math.max(ex.n, total); ex.live = true; delete ex.prob; } }
        else reqs.push({ name: it.label, label: it.rule.short, n: total, attrs: it.rule.attrs, live: true });
      });
    }
    return { reqs, other: pr.other };
  }

  // Anhänger brauchen ihr Zugfahrzeug von derselben Wache – fehlt es in der Auswahl, wird das nächste passende dazugenommen
  const TRAILER_TRACTIVE = { 178: [176], 141: [140, 138], 110: [41], 112: [122], 101: [123, 100], 102: [123, 100], 44: [41, 39, 45], 43: [42], 183: [181], 146: [145], 92: [93], 66: [65], 67: [65], 68: [65] };
  // Fahrzeuge, die nur zusammen Sinn ergeben: Logistik-Verpflegung = LKW + Anhänger + MTW mit dem Rest des Trupps
  const COMPANIONS = { 176: [177], 178: [177] };
  function vehicleCandidates(doc) {
    const sorted = [...doc.querySelectorAll('.vehicle_checkbox')].map(cb => {
      const distance = parseFloat(cb.getAttribute('data-distance'));
      return { cb, attrs: attrsFromCheckbox(cb), dist: distance || 999, known: !isNaN(distance),
        trailer: cb.getAttribute('trailer') === '1', itw: isItwCheckbox(cb) };
    }).sort((a, b) => (a.trailer - b.trailer) || (a.itw - b.itw) || (a.dist - b.dist));
    const byAttribute = new Map();
    sorted.forEach((candidate, rank) => {
      candidate.rank = rank;
      for (const [key, value] of Object.entries(candidate.attrs)) {
        if (!value || value === '0') continue;
        if (!byAttribute.has(key)) byAttribute.set(key, []);
        byAttribute.get(key).push(candidate);
      }
    });
    const grouped = new WeakMap();
    return keys => {
      let matches = sorted;
      if (keys && keys.length === 1) matches = byAttribute.get(keys[0]) || [];
      else if (keys) {
        if (!grouped.has(keys)) grouped.set(keys, [...new Set(keys.flatMap(key => byAttribute.get(key) || []))].sort((a, b) => a.rank - b.rank));
        matches = grouped.get(keys);
      }
      return matches.filter(c => !c.cb.checked && !c.cb.disabled && c.cb.isConnected);
    };
  }
  function ensureTractives(doc) {
    const all = [...doc.querySelectorAll('.vehicle_checkbox')];
    const bOf = cb => String(cb.getAttribute('building_id') || '').split('_')[0];
    const byStationAndType = new Map();
    const key = (station, type) => station + ':' + type;
    for (const cb of all) {
      const id = key(bOf(cb), cb.getAttribute('vehicle_type_id'));
      if (!byStationAndType.has(id)) byStationAndType.set(id, []);
      byStationAndType.get(id).push(cb);
    }
    const atStation = (cb, type) => byStationAndType.get(key(bOf(cb), type)) || [];
    all.filter(cb => cb.checked && COMPANIONS[cb.getAttribute('vehicle_type_id')]).forEach(v => {
      COMPANIONS[v.getAttribute('vehicle_type_id')].map(String).forEach(t => {
        const same = atStation(v, t);
        if (same.some(cb => cb.checked)) return;
        const pick = same.find(cb => !cb.disabled);
        if (pick) pick.click();
      });
    });
    const claimed = new Set(); // jedes Zugfahrzeug zieht nur einen Anhänger
    all.filter(cb => cb.checked && TRAILER_TRACTIVE[cb.getAttribute('vehicle_type_id')]).forEach(tr => {
      const fixed = tr.getAttribute('tractive_vehicle_id');
      if (fixed && fixed !== '0') {
        const f = doc.getElementById('vehicle_checkbox_' + fixed);
        if (f) { if (!f.checked && !f.disabled) f.click(); claimed.add(f); }
        return;
      }
      const types = TRAILER_TRACTIVE[tr.getAttribute('vehicle_type_id')].map(String);
      const same = types.flatMap(type => atStation(tr, type)).filter(cb => !claimed.has(cb));
      let tractor = same.find(cb => cb.checked);
      if (!tractor) {
        // Reihenfolge der Typliste = Vorrang (z. B. LKW 7 vor MLW 4), dann Entfernung
        const rank = cb => types.indexOf(cb.getAttribute('vehicle_type_id'));
        tractor = same.filter(cb => !cb.disabled).sort((a, z) => (rank(a) - rank(z)) || ((parseFloat(a.getAttribute('data-distance')) || 999) - (parseFloat(z.getAttribute('data-distance')) || 999)))[0];
        if (tractor) tractor.click();
      }
      if (tractor) claimed.add(tractor);
    });
  }

  // Klick auf ein Feld im Einsatzhelfer: nächstes freies passendes Fahrzeug anhaken (auch bei "nur mit x % Wahrscheinlichkeit").
  // Ist die Anforderung schon durch die eigene Auswahl gedeckt, nimmt der Klick ein gewähltes Fahrzeug wieder heraus.
  // Umschalt+Klick: alle fehlenden dieser Art auf einmal. Gibt eine kurze Meldung zurück ('' = alles gut).
  function chipPick(doc, help, idx, all) {
    const r = allReqs(doc, help).reqs[idx];
    if (!r || !r.attrs) return '';
    const label = r.label || r.name;
    const candidates = vehicleCandidates(doc);
    const cands = () => candidates(r.attrs);
    const state0 = () => { const v = collectVehicles(doc); return { have: reqCount(r, v.onScene) + reqCount(r, v.driving), sel: reqCount(r, v.selected) }; };
    let st = state0();
    // Durch die eigene Auswahl gedeckt → ein gewähltes Fahrzeug (das am weitesten entfernte) wieder abwählen
    if (!all && st.sel > 0 && st.have + st.sel >= r.n) {
      const chosen = [...doc.querySelectorAll('.vehicle_checkbox:checked')]
        .filter(cb => hasAny(attrsFromCheckbox(cb), r.attrs))
        .sort((a, b) => (parseFloat(b.getAttribute('data-distance')) || 0) - (parseFloat(a.getAttribute('data-distance')) || 0));
      if (chosen[0]) { chosen[0].click(); return ''; }
    }
    let picked = 0;
    for (let guard = 0; guard < 80; guard++) {
      st = state0();
      if (all && st.have + st.sel >= r.n) break;
      const pref = r.prefer ? cands().find(c => hasAny(c.attrs, r.prefer)) : null;
      const c = pref || cands()[0];
      if (!c) break;
      c.cb.click(); picked++;
      if (!all) break;
    }
    try { ensureTractives(doc); } catch (_) { /* egal */ }
    if (!picked) return all && st.have + st.sel >= r.n ? '' : `${label}: keiner frei`;
    return '';
  }

  const PERS_FILL = { fire: ['fire'], pol: ['grukw', 'fustw'], thw: ['gkw', 'thw_mzkw'], rd: ['rtw', 'ktw'] };
  function selectMissing(doc, help) {
    try { return selectMissingInner(doc, help); } finally { try { ensureTractives(doc); } catch (_) { /* egal */ } }
  }
  function selectMissingInner(doc, help) {
    const usable = allReqs(doc, help).reqs.filter(r => r.attrs && !(r.prob && r.prob < 50));
    const limit = maxDistKm();
    const freeAll = vehicleCandidates(doc);
    // Höchstentfernung: zu weit entfernte Fahrzeuge werden nicht automatisch gewählt (unbekannte Entfernung bleibt erlaubt)
    const free = keys => freeAll(keys).filter(c => !limit || !c.known || c.dist <= limit);
    const notAvailable = new Set();
    const farInfo = new Map();
    for (let guard = 0; guard < 60; guard++) {
      const v = collectVehicles(doc);
      const count = (r, list) => reqCount(r, list);
      const open = usable.find(r => !notAvailable.has(r) &&
        count(r, v.onScene) + count(r, v.driving) + count(r, v.selected) < r.n);
      if (open) {
        const remaining = open.n - (count(open, v.onScene) + count(open, v.driving) + count(open, v.selected));
        const isGrtw = c => !!c.attrs['vt_' + GRTW_TYPE];
        // Viele Patienten: erst den GRTW, sonst normal (GRTW nicht für 1–2 Patienten verbrauchen)
        // Krankentransport: echte KTW zuerst, RTW/NAW nur als Ersatz, wenn kein KTW mehr frei ist (RTW bleiben für Notfälle)
        const matching = free(open.attrs);
        const pref = open.prefer ? matching.find(c => hasAny(c.attrs, open.prefer)) : null;
        const cand = pref || (open.wt && remaining >= 3 && matching.find(isGrtw))
          || matching.find(c => !(open.wt && isGrtw(c) && remaining < 3))
          || matching[0];
        if (cand) cand.cb.click();
        else {
          notAvailable.add(open);
          const far = limit ? freeAll(open.attrs).find(c => c.known && c.dist > limit) : null;
          if (far) farInfo.set(open, 'nächster frei ' + String(Math.round(far.dist * 10) / 10).replace('.', ',') + ' km');
        }
        continue;
      }
      // Wasser auffüllen
      const wNeed = waterNeed(doc, help, v);
      if (wNeed) {
        const all = [...v.onScene, ...v.driving, ...v.selected];
        const water = sumAttr(all, 'wasser_amount') * (1 + sumAttr(all, 'water_modifier') / 100);
        if (water < wNeed) {
          const cand = free().find(c => Number(c.attrs.wasser_amount) > 0);
          if (cand) { cand.cb.click(); continue; }
          notAvailable.add({ label: 'Wasser' });
        }
      }
      // Sonderlöschmittel auffüllen: das nächste Fahrzeug, das den Rest allein deckt, sonst das mit dem größten Vorrat
      const fNeed = Number(help.info.foam) || 0;
      if (fNeed) {
        const rest = fNeed - sumAttr([...v.onScene, ...v.driving, ...v.selected], 'foam_amount');
        if (rest > 0) {
          const f = free().filter(c => Number(c.attrs.foam_amount) > 0);
          const cand = f.find(c => Number(c.attrs.foam_amount) >= rest) || f.sort((a, b) => Number(b.attrs.foam_amount) - Number(a.attrs.foam_amount))[0];
          if (cand) { cand.cb.click(); continue; }
          notAvailable.add({ label: 'Sonderlöschmittel' });
        }
      }
      // Pumpenleistung auffüllen (nächste Pumpe, die den Rest deckt, sonst die stärkste)
      const pRest = (Number(help.info.pumpMin) || 0) - [...v.onScene, ...v.driving, ...v.selected].reduce((x, a) => x + pumpOf(a), 0);
      if (help.info.pumpMin && pRest > 0) {
        const f = free().filter(c => pumpOf(c.attrs) > 0);
        const cand = f.find(c => pumpOf(c.attrs) >= pRest) || f.sort((a, b) => pumpOf(b.attrs) - pumpOf(a.attrs))[0];
        if (cand) { cand.cb.click(); continue; }
        notAvailable.add({ label: `Pumpenleistung (es fehlen ${fmtNum(pRest)} l/min)` });
      }
      // Mindestpersonal auffüllen – mit den nächsten Mannschaftsfahrzeugen, höchstens 10 zusätzliche je Organisation
      const added = {};
      for (let g = 0; g < 45; g++) {
        const crew = crewSum(doc);
        const miss = persNeeds(doc, help, crew).map(x => { const c = crew[x.cat] || { on: 0, drv: 0, sel: 0 }; return { cat: x.cat, rest: x.n - c.on - c.drv - c.sel }; }).filter(x => x.rest > 0);
        const next = miss.map(x => {
          const crewOf = c => (state.vehicles.get(Number(c.cb.value)) || {}).crew || 0;
          const f = (added[x.cat] || 0) >= 10 ? [] : free(PERS_FILL[x.cat]).filter(c => !c.trailer && !c.itw && crewOf(c) > 0 && catOfVehicle(c.cb.value, c.cb.getAttribute('vehicle_type_id')) === x.cat);
          const pick = f.find(c => crewOf(c) >= 6) || f[0];
          return pick ? { cat: x.cat, cb: pick.cb } : null;
        }).find(Boolean);
        if (next) { next.cb.click(); added[next.cat] = (added[next.cat] || 0) + 1; continue; }
        miss.forEach(x => notAvailable.add({ label: `${PERS_LABEL[x.cat]} (es fehlen ${x.rest})` }));
        break;
      }
      break;
    }
    return [...notAvailable].map(r => r.label + (farInfo.has(r) ? ' (' + farInfo.get(r) + ')' : ''));
  }

  // ---------- THW-Fachgruppen als Ganzes alarmieren (alle Fahrzeuge der Gruppe von EINER Wache) ----------
  // Typ-IDs laut Fahrzeugmarkt; opt = Anhänger, die mitfahren, wenn vorhanden
  const THW_GROUPS = [
    { name: 'Zugtrupp', parts: [{ t: 40 }] },
    { name: 'Bergungsgruppe', parts: [{ t: 39 }, { t: 44, opt: true }] },
    { name: 'Notversorgung', parts: [{ t: 41 }, { t: 110, opt: true }] },
    { name: 'Räumen', parts: [{ t: 42 }, { t: 43 }, { t: 45 }] },
    { name: 'Wasserschaden/Pumpen', parts: [{ t: 100 }, { t: 123 }, { t: 101, opt: true }, { t: 102, opt: true }] },
    { name: 'Elektroversorgung', parts: [{ t: 122 }, { t: 112 }] },
    { name: 'Logistik-Verpflegung', parts: [{ t: 177 }, { t: 176 }, { t: 178 }] },
    { name: 'Unbemannte Luftfahrtsysteme', parts: [{ t: 125 }] },
    { name: 'Schwere Bergung', parts: [{ t: 109 }] },
    { name: 'Brückenbau', parts: [{ t: 181 }, { t: 182 }, { t: 183, opt: true }] },
    { name: 'Führung und Kommunikation', parts: [{ t: 144 }, { t: 145 }, { t: 147 }, { t: 148 }, { t: 146, opt: true }] },
    { name: 'Ortung', parts: [{ t: 93 }, { t: 92, opt: true }] },
    { name: 'Wassergefahren', parts: [{ t: 65 }, { t: 66, opt: true }, { t: 67, opt: true }, { t: 68, opt: true }] },
    { name: 'Bergungstaucher', parts: [{ t: 69 }] },
    { name: 'Ortsverband', parts: [{ t: 124 }] },
  ];
  const THW_TYPES = new Set(THW_GROUPS.flatMap(g => g.parts.map(p => String(p.t))));

  function thwCandidates(doc) {
    return [...doc.querySelectorAll('.vehicle_checkbox')].filter(cb => !cb.disabled && THW_TYPES.has(cb.getAttribute('vehicle_type_id')))
      .map(cb => ({ cb, t: Number(cb.getAttribute('vehicle_type_id')), b: String(cb.getAttribute('building_id') || '').split('_')[0],
        d: parseFloat(cb.getAttribute('data-distance')) || 999, tractive: cb.getAttribute('tractive_vehicle_id') || '0' }));
  }
  // Beste Wache für eine Fachgruppe: vollständig (alle Pflichtteile frei, nicht schon gewählt), sonst die mit den meisten Teilen
  function planThwGroup(doc, g) {
    const byB = new Map();
    thwCandidates(doc).filter(c => !c.cb.checked).forEach(c => { if (!byB.has(c.b)) byB.set(c.b, []); byB.get(c.b).push(c); });
    let best = null;
    byB.forEach((list, b) => {
      const pick = [];
      let need = 0, have = 0;
      g.parts.forEach(p => {
        const c = list.filter(x => x.t === p.t && !pick.includes(x)).sort((a, z) => a.d - z.d)[0];
        if (!p.opt) need += 1;
        if (c) { pick.push(c); if (!p.opt) have += 1; }
      });
      if (!have) return;
      const dist = Math.max(...pick.map(x => x.d));
      const score = (have === need ? 1000 : 0) + have * 10 - dist / 1000;
      if (!best || score > best.score) best = { b, pick, complete: have === need, have, need, score };
    });
    return best;
  }
  function renderThwAao(doc) {
    let el = doc.getElementById('lst-thw');
    const known = THW_GROUPS.filter(g => g.parts.some(p => !p.opt && [...doc.querySelectorAll(`.vehicle_checkbox[vehicle_type_id="${p.t}"]`)].length));
    if (!known.length) { if (el) el.remove(); return; }
    if (!el) {
      // direkt unter den Einsatzhelfer, über die AAO des Spiels
      const anchor = doc.getElementById('lst-helper') || doc.querySelector('#mission-aao-group');
      if (!anchor || !anchor.parentNode) return;
      el = doc.createElement('div');
      el.id = 'lst-thw';
      anchor.parentNode.insertBefore(el, anchor.nextSibling);
      el.addEventListener('click', e => {
        const btn = e.target.closest('[data-lst-thw]');
        if (!btn) return;
        e.preventDefault();
        const g = THW_GROUPS[Number(btn.dataset.lstThw)];
        const plan = planThwGroup(doc, g);
        if (!plan) { el.__msg = `${g.name}: gerade nichts frei`; renderThwAao(doc); return; }
        plan.pick.forEach(c => {
          if (!c.cb.checked) c.cb.click();
          // Anhänger mit festem Zugfahrzeug: Zugfahrzeug mitnehmen
          if (c.tractive !== '0') { const tr = doc.getElementById('vehicle_checkbox_' + c.tractive); if (tr && !tr.checked && !tr.disabled) tr.click(); }
        });
        const bname = (plan.pick[0].cb.closest('tr') || {}).getAttribute ? plan.pick[0].cb.closest('tr').getAttribute('building') : '';
        el.__msg = `${g.name}${bname ? ' von ' + esc(bname) : ''}: ${plan.pick.length} Fahrzeug${plan.pick.length === 1 ? '' : 'e'} gewählt`
          + (plan.complete ? '' : ` – unvollständig (${plan.have}/${plan.need})`);
        renderThwAao(doc);
      });
    }
    const html = `<div class="lst-thw-row"><span class="lst-thw-title">THW</span>` + known.map(g => {
      const i = THW_GROUPS.indexOf(g);
      const plan = planThwGroup(doc, g);
      const cls = !plan ? 'lst-thw-none' : (plan.complete ? '' : 'lst-thw-part');
      const tip = !plan ? 'Keine Fahrzeuge dieser Fachgruppe frei' : (plan.complete ? 'Vollständig frei – Klick wählt die ganze Fachgruppe von einer Wache' : `Nur teilweise frei (${plan.have}/${plan.need})`);
      return `<button type="button" class="${cls}" data-lst-thw="${i}" title="${tip}">${g.name}</button>`;
    }).join('') + `</div>` + (el.__msg ? `<div class="lst-thw-msg">${el.__msg}</div>` : '');
    if (el.__html !== html) { el.innerHTML = html; el.__html = html; }
  }

  function initHelper(win, doc) {
    if (doc.getElementById('lst-helper')) return;
    const helpLink = doc.querySelector('#mission_help');
    if (!helpLink) return;
    const anchor = doc.querySelector('#mission-aao-group') || doc.querySelector('#missing_text');
    if (!anchor || !anchor.parentNode) return;
    const box = doc.createElement('div');
    box.id = 'lst-helper';
    box.innerHTML = '<div class="lst-h-head"><span class="lst-h-title">Einsatzhelfer</span><span class="lst-h-meta">lädt …</span></div>';
    anchor.parentNode.insertBefore(box, anchor);
    learnTypes(doc);

    getHelp(helpLink.getAttribute('href')).then(help => {
      const update = () => {
        try { renderHelper(doc, help, box); } catch (err) { console.warn('[LSS-Leitstelle] Einsatzhelfer', err); }
        try { renderThwAao(doc); } catch (err) { console.warn('[LSS-Leitstelle] THW-AAO', err); }
      };
      update();
      const reportGaps = () => {
        try {
          const mt = doc.getElementById('missing_text');
          const live = mt ? parseMissingVehicles(mt.textContent).filter(x => !x.rule).map(x => x.label) : [];
          const mid = (win.location.pathname.match(/\/missions\/(\d+)/) || [])[1] || '?';
          const h1 = doc.getElementById('missionH1');
          logGaps([...help.reqs.filter(r => !r.attrs).map(r => r.name), ...help.unknownRows, ...live], mid, h1 ? h1.textContent.replace(/\s+/g, ' ').trim().slice(0, 60) : 'Einsatz ' + mid);
        } catch (err) { console.warn('[LSS-Leitstelle] Lücken-Melder', err); }
      };
      reportGaps();
      win.setInterval(reportGaps, 10000);   // Nachforderungen kommen oft erst später
      // Automatisch auswählen, sobald die Fahrzeugliste da ist (nur einmal pro geöffnetem Einsatz)
      if (CFG.autoSelect && !doc.__lstAutoSel) {
        doc.__lstAutoSel = true;
        const tryAuto = n => {
          if (!doc.querySelector('.vehicle_checkbox')) { if (n < 25) win.setTimeout(() => tryAuto(n + 1), 200); return; }
          if (doc.querySelector('.vehicle_checkbox:checked')) return; // schon etwas gewählt (z. B. von Hand) – nicht reinpfuschen
          try {
            const notAvail = selectMissing(doc, help);
            const n2 = doc.querySelectorAll('.vehicle_checkbox:checked').length;
            box.__lstMsg = (n2 ? `Automatisch ausgewählt: ${n2} Fahrzeug${n2 === 1 ? '' : 'e'} – prüfen & alarmieren` : '')
              + (notAvail.length ? (n2 ? ' · ' : '') + 'Nicht frei verfügbar: ' + notAvail.join(', ') : '');
          } catch (err) { console.warn('[LSS-Leitstelle] Auto-Auswahl', err); }
          update();
        };
        win.setTimeout(() => tryAuto(0), 150);
      }
      box.addEventListener('click', e => {
        if (e.target.closest('[data-lst-loadmore]')) {
          e.preventDefault();
          const before = doc.querySelectorAll('.vehicle_checkbox').length;
          const more = [...doc.querySelectorAll('a, button')].find(x => /weitere fahrzeuge|fahrzeuge nachladen|mehr fahrzeuge/i.test(x.textContent) && !x.closest('#lst-helper'));
          if (!more) { box.__lstMsg = '„Weitere Fahrzeuge laden“ nicht gefunden – bitte „Maximale Entfernung“ erhöhen'; update(); return; }
          more.click();
          box.__lstMsg = 'lade weitere Fahrzeuge …'; update();
          const wait = n => {
            if (doc.querySelectorAll('.vehicle_checkbox').length > before || n > 40) {
              const notAvail = selectMissing(doc, help);
              const n2 = doc.querySelectorAll('.vehicle_checkbox:checked').length;
              box.__lstMsg = `Ausgewählt: ${n2} Fahrzeug${n2 === 1 ? '' : 'e'}` + (notAvail.length ? ' · Nicht frei verfügbar: ' + notAvail.join(', ') : '');
              update(); return;
            }
            win.setTimeout(() => wait(n + 1), 250);
          };
          wait(0);
          return;
        }
        if (e.target.closest('[data-lst-hreset]')) {
          e.preventDefault();
          doc.querySelectorAll('.vehicle_checkbox:checked').forEach(cb => cb.click());
          box.__lstMsg = 'Auswahl zurückgesetzt';
          update();
          return;
        }
        const pick = e.target.closest('[data-lst-pick]');
        if (pick) {
          e.preventDefault();
          const cb = doc.querySelector(`.vehicle_checkbox[value="${pick.dataset.lstPick}"]`);
          if (cb && !cb.checked) cb.click();
          update();
          return;
        }
        const qb = e.target.closest('[data-lst-queue],[data-lst-unqueue]');
        if (qb) {
          e.preventDefault();
          const mid = (win.location.pathname.match(/\/missions\/(\d+)/) || [])[1];
          if (qb.dataset.lstQueue && mid) queueVehicle(qb.dataset.lstQueue, mid);
          if (qb.dataset.lstUnqueue) { delete queue[qb.dataset.lstUnqueue]; saveQueue(); }
          update();
          return;
        }
        const red = e.target.closest('[data-lst-redirect]');
        if (red) {
          e.preventDefault();
          red.disabled = true;
          const vid = red.dataset.lstRedirect;
          const tick = (n) => {
            const cb = doc.getElementById('vehicle_checkbox_' + vid);
            if (cb && doc.getElementById('occupied') && doc.getElementById('occupied').contains(cb)) { if (!cb.checked) cb.click(); update(); return; }
            if (n === 0) { const tab = doc.querySelector('a[tabload="occupied"]'); if (tab) tab.click(); }
            if (n < 25) win.setTimeout(() => tick(n + 1), 200); else { box.__lstMsg = 'Weiteralarmieren-Liste konnte nicht geladen werden'; update(); }
          };
          tick(0);
          return;
        }
        const chip = e.target.closest('[data-lst-chip]');
        if (chip) {
          e.preventDefault();
          let msg = '';
          try { msg = chipPick(doc, help, Number(chip.dataset.lstChip), !!e.shiftKey); } catch (err) { console.warn('[LSS-Leitstelle] Feld-Auswahl', err); }
          box.__lstMsg = msg;
          update();
          return;
        }
        if (e.target.closest('[data-lst-loadpers]')) { e.preventDefault(); loadPersonals().then(update); update(); return; }
        if (!e.target.closest('[data-lst-select]')) return;
        e.preventDefault();
        const notAvail = selectMissing(doc, help);
        box.__lstMsg = notAvail.length ? 'Nicht frei verfügbar: ' + notAvail.join(', ') : '';
        update();
      });
      // Live aktualisieren: Auswahl per Klick und per AAO-Button
      doc.addEventListener('change', e => { if (e.target.classList && e.target.classList.contains('vehicle_checkbox')) update(); }, true);
      doc.addEventListener('click', () => win.setTimeout(update, 50), true);
      // Nur neu zeichnen, wenn sich im Alarmfenster etwas ändert (Fahrzeuglisten, Patienten, Fehlend-Text) –
      // eigene Änderungen im Einsatzhelfer zählen nicht. Dazu alle 10 s für Restzeiten.
      let pend = 0;
      const MO = win.MutationObserver || MutationObserver;
      new MO(muts => {
        if (pend) return;
        if (muts.every(m => box.contains(m.target))) return;
        pend = win.setTimeout(() => { pend = 0; update(); }, 250);
      }).observe(doc.body, { childList: true, subtree: true, characterData: true });
      win.setInterval(update, 10000); // endet automatisch mit dem Dokument des iframes
    }).catch(err => {
      box.innerHTML = `<div class="lst-h-head"><span class="lst-h-title">Einsatzhelfer</span>
        <span class="lst-h-meta lst-h-err">Hilfeseite konnte nicht geladen werden (${esc(err.message)})</span></div>`;
    });
  }

  // ===========================================================================
  // Fahrzeuge & Gebäude
  // ===========================================================================
  // Gleichzeitige GETs im Fenster und im selben Spielkonto zusammenführen.
  const apiPending = new Map();
  function readGameApi(name, maxAge) {
    if (!apiPending.has(name)) {
      apiPending.set(name, sharedGameApi(name, maxAge).finally(() => apiPending.delete(name)));
    }
    return apiPending.get(name);
  }

  async function sharedGameApi(name, maxAge) {
    if (APP && typeof APP.readApi === 'function') {
      const response = await APP.readApi(name, maxAge);
      if (response.network) recordDiagnostic('api');
      return response;
    }
    const url = '/api/' + name;
    async function download() {
      const startedAt = Date.now();
      recordDiagnostic('api');
      const response = await fetch(url, {
        credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout?.(20000),
      });
      if (!response.ok) throw new Error(url + ' antwortet mit ' + response.status);
      const data = await response.json();
      if (name === 'credits' ? !data || (data.credits_user_current == null && data.credits_user_total == null) : !Array.isArray(data)) {
        throw new Error('Unerwartete Antwort von ' + url);
      }
      return { data, at: Date.now(), startedAt };
    }
    const user = String(window.user_id || '');
    if (!/^[1-9]\d*$/.test(user) || !navigator.locks || !window.caches) return download();
    const cacheKey = '/lst-api-cache/' + user + '/' + name;
    return navigator.locks.request(cacheKey, async () => {
      let cache;
      try {
        cache = await caches.open('lst-api-v1');
        const hit = await cache.match(cacheKey);
        if (hit) {
          const value = await hit.json();
          if (Date.now() - value.at < maxAge) return value;
        }
      } catch (_) { /* Speicher kann im WebView deaktiviert sein */ }
      const value = await download();
      if (cache) {
        try { await cache.put(cacheKey, new Response(JSON.stringify(value))); } catch (_) { /* Speicher voll */ }
      }
      return value;
    });
  }

  let vehiclesLoading = null;
  function loadVehicles(maxAge = 1500) {
    if (!vehiclesLoading) {
      vehiclesLoading = refreshVehicles(maxAge).finally(() => { vehiclesLoading = null; });
    }
    return vehiclesLoading;
  }

  async function refreshVehicles(maxAge) {
    try {
      const { data: list, at, startedAt } = await readGameApi('vehicles', maxAge);
      if (at <= state.vehiclesAt) return;
      const prev = new Map(state.vehicles);
      const nowMs = Date.now();
      state.vehicles.clear();
      list.forEach(v => {
        const p = prev.get(v.id), st = sinceStore[v.id];
        if (p && p.radioAt >= startedAt) {
          state.vehicles.set(v.id, p);
          return;
        }
        const since = p && p.fms === v.fms_real && p.since ? p.since : (st && st[0] === v.fms_real ? st[1] : nowMs);
        sinceStore[v.id] = [v.fms_real, since];
        state.vehicles.set(v.id, {
          type: v.vehicle_type, fms: v.fms_real, building: v.building_id, caption: v.caption, since,
          crew: v.assigned_personnel_count > 0 ? Number(v.assigned_personnel_count) : (v.max_personnel_override === null || v.max_personnel_override === undefined ? null : Number(v.max_personnel_override)),
          mission: v.target_type === 'mission' && v.target_id ? String(v.target_id) : null,
        });
      });
      Object.keys(sinceStore).forEach(k => { if (!state.vehicles.has(Number(k))) delete sinceStore[k]; });
      safeSet(SINCE_KEY, JSON.stringify(sinceStore));
      updateStuckBtn();
      if (covIdx) drawCoverage();
      state.vehiclesAt = at;
      const previousSprech = new Map(state.sprech);
      state.sprech.clear();
      state.vehicles.forEach((v, id) => {
        const mid = v.radioAt >= startedAt ? previousSprech.get(id) : v.mission;
        if (v.fms === 5 && mid) state.sprech.set(id, mid);
      });
      missionIndex = null;
      vehiclesByType = null;
      scheduleSweep();
      renderAll();
      updateNamesBtn();
    } catch (err) {
      console.warn('[LSS-Leitstelle] Fahrzeuge konnten nicht geladen werden', err);
    }
  }

  let buildingsLoadedAt = 0;
  async function loadBuildings(force) {
    if (!force && Date.now() - buildingsLoadedAt < CFG.buildingRefreshMs) return;
    try {
      const { data, at } = await readGameApi('buildings', force ? 3000 : CFG.buildingRefreshMs);
      if (at <= buildingsLoadedAt) return;
      state.buildings = data;
      buildingsLoadedAt = at;
      scanReminders();
      renderCounts();
      renderStations();
      updateNamesBtn();
      if (bldVisible() && bld.tab === 'gebaeude') scheduleBldRender();
    } catch (err) {
      console.warn('[LSS-Leitstelle] Gebäude konnten nicht geladen werden', err);
    }
  }

  // ---------------------------------------------------------------------------
  // Nur EIN Fenster fordert Einsätze an und spielt die Spiel-Töne.
  // Das Spiel fragt in jedem offenen Fenster per Timer neue Einsätze an (missionRequest)
  // und spielt in jedem Fenster seine Töne (play). Bei zwei Fenstern käme sonst alles doppelt.
  // Zuständig ist das Dispo-Fenster bzw. die Normalansicht; Karte & Gebäude bleiben still.
  // ---------------------------------------------------------------------------
  const isSecondaryWindow = () => state.mode === 'karte' || state.mode === 'gebaeude';

  if (typeof window.missionRequest === 'function' && !window.missionRequest.__lst) {
    const origRequest = window.missionRequest;
    const wrappedRequest = function () {
      if (isSecondaryWindow()) {
        // Nichts anfordern, aber den Takt am Leben halten (falls das Fenster später auf Dispo wechselt)
        setTimeout(window.missionRequest, 30000);
        return;
      }
      return origRequest.apply(this, arguments);
    };
    wrappedRequest.__lst = true;
    window.missionRequest = wrappedRequest;
  }

  if (typeof window.play === 'function' && !window.play.__lst) {
    const origPlay = window.play;
    const wrappedPlay = function () {
      if (isSecondaryWindow()) return true;
      return origPlay.apply(this, arguments);
    };
    wrappedPlay.__lst = true;
    window.play = wrappedPlay;
  }

  // Live-Updates über die Funkmeldungen des Spiels
  if (typeof window.radioMessage === 'function' && !window.radioMessage.__lst) {
    const orig = window.radioMessage;
    const wrapped = function (msg) {
      try {
        // Hinweismeldungen ("additionalText", z. B. mit Button "Verstanden") stellt das Spiel nur als S5 dar –
        // das Fahrzeug selbst ist dann nicht im Sprechwunsch. Solche Meldungen ändern unseren Status nicht.
        const info = msg && msg.additionalText !== undefined && msg.additionalText !== null && msg.additionalText !== '';
        if (msg && msg.type === 'vehicle_fms' && String(msg.user_id) === String(window.user_id) && !info) {
          const fms = Number(msg.fms_real);
          const vid = Number(msg.id);
          const v = state.vehicles.get(vid);
          const before = v ? v.fms : null;
          const previousMission = v?.mission;
          const previousSprech = state.sprech.get(vid);
          if (v && v.fms !== fms) { if (fms === 3 && (v.fms === 1 || v.fms === 2)) statsAlarm(v.building); v.since = Date.now(); }
          if (v) { v.fms = fms; v.radioAt = Date.now(); } else { state.vehicles.set(vid, { type: null, fms, building: null, caption: msg.caption || '', mission: null }); scheduleVehicleReload(); }
          if (v && (fms === 1 || fms === 2)) { v.mission = null; if (queue[vid]) setTimeout(() => runQueued(String(vid)), 1500); }
          if (v && msg.mission_id > 0 && (fms === 3 || fms === 4)) v.mission = String(msg.mission_id);
          if (msg.mission_id > 0 && (fms === 3 || fms === 4) && queue[vid] && queue[vid].mid === String(msg.mission_id)) { delete queue[vid]; saveQueue(); updateQueueBtn(); }
          if (fms === 5 && before !== 5) {
            notify('sprechwunsch', { title: 'Sprechwunsch', body: (v && v.caption) || msg.caption || 'Fahrzeug', missionId: msg.mission_id > 0 ? String(msg.mission_id) : null, vehicleId: vid });
            appStat('sprech');
          }
          // Sprechwunsch je Einsatz merken (für die Sortierung der Einsatzliste)
          if (fms === 5 && msg.mission_id > 0) state.sprech.set(vid, String(msg.mission_id));
          else if (fms === 5) scheduleVehicleReload();
          else state.sprech.delete(vid);
          const vehicle = state.vehicles.get(vid);
          updateMissionIndex(vid, previousMission, vehicle);
          scheduleRender();
          scheduleSweep([previousMission, vehicle?.mission, previousSprech, state.sprech.get(vid)].filter(Boolean));
        }
      } catch (_) { /* nie das Spiel stören */ }
      return orig.apply(this, arguments);
    };
    wrapped.__lst = true;
    window.radioMessage = wrapped;
  }

  // Einsatzende merken (für die Engpass-Warnung im Einsatzhelfer)
  if (typeof window.missionTimerStart === 'function' && !window.missionTimerStart.__lst) {
    const origTimer = window.missionTimerStart;
    const wrappedTimer = function (e) {
      try { if (e && e.id && e.date_end > 0) state.missionEnds.set(String(e.id), Number(e.date_end)); } catch (_) { /* egal */ }
      return origTimer.apply(this, arguments);
    };
    wrappedTimer.__lst = true;
    window.missionTimerStart = wrappedTimer;
  }
  // Einsätze, die schon vor dem Script geladen wurden: Ende einmalig aus der Startseite lesen
  let endsLoadedAt = 0, endsLoading = false;
  async function loadMissionEnds() {
    if (endsLoading || Date.now() - endsLoadedAt < 60000) return;
    endsLoading = true;
    try {
      const html = await fetch('/', { credentials: 'same-origin' }).then(r => r.text());
      const re = /missionMarkerAdd(?:Single)?\(\s*\{/g;
      let m;
      while ((m = re.exec(html))) {
        const start = m.index + m[0].length - 1;
        let depth = 0, inStr = false, j = start;
        for (; j < html.length; j++) {
          const c = html[j];
          if (inStr) { if (c === '\\') j++; else if (c === '"') inStr = false; continue; }
          if (c === '"') inStr = true; else if (c === '{') depth++; else if (c === '}' && --depth === 0) break;
        }
        try {
          const o = JSON.parse(html.slice(start, j + 1));
          if (o.id && o.date_end > 0 && !state.missionEnds.has(String(o.id))) state.missionEnds.set(String(o.id), Number(o.date_end));
        } catch (_) { /* einzelner Eintrag kaputt – egal */ }
      }
      endsLoadedAt = Date.now();
    } catch (err) {
      console.warn('[LSS-Leitstelle] Einsatzenden konnten nicht geladen werden', err);
    } finally { endsLoading = false; }
  }

  // Beendete Einsätze entfernt das Spiel nicht aus der Seite, es versteckt sie nur (Klasse mission_deleted)
  const LIVE_ENTRY = '.missionSideBarEntry:not(.mission_deleted)';
  const OWN_LISTS = ['mission_list', 'mission_list_krankentransporte', 'mission_list_sicherheitswache'];
  function entryCredits(entry) {
    try { return Number(JSON.parse(entry.getAttribute('data-sortable-by') || '{}').average_credits) || 0; } catch (_) { return 0; }
  }

  // Krankenhäuser: Betten = 10 + Stufe (+10 mit Großkrankenhaus)
  function hospitalBeds(b) {
    const big = (b.extensions || []).some(e => /großkrankenhaus/i.test(e.caption) && e.available !== false);
    return 10 + (Number(b.level) || 0) + (big ? 10 : 0);
  }
  function hospitals() {
    return state.buildings.filter(b => b.building_type === 4 && b.patient_count !== undefined)
      .map(b => ({ b, n: Number(b.patient_count) || 0, max: hospitalBeds(b) }));
  }
  function hospitalHtml() {
    const list = hospitals();
    if (!list.length) return '';
    const parts = list.map(h => {
      const cls = h.n >= h.max ? 'lst-kh-full' : (h.max - h.n <= CFG.hospitalWarnFree ? 'lst-kh-warn' : '');
      return `<b class="${cls}" title="${esc(String(h.b.caption).trim())}: ${h.n} von ${h.max} Betten belegt">${h.n}/${h.max}</b>`;
    }).join(' ·');
    const full = list.every(h => h.n >= h.max);
    return ` &nbsp; <span class="lst-kh${full ? ' lst-alert' : ''}" title="Bettenbelegung deiner Krankenhäuser">KH${parts}</span>`;
  }

  document.addEventListener('pointerdown', e => {
    if (e.button !== 0 || !e.target.closest || !e.target.closest('#lst-bar .lst-s5')) return;
    e.preventDefault();
    // Sprechwünsche gesammelt abarbeiten (Liste mit Zielvorschlag je Fahrzeug)
    if (namesBox.classList.contains('lst-open') && namesBox.dataset.kind === 'sprech') { namesBox.classList.remove('lst-open'); return; }
    openSprechBox();
  });

  function countMissions(ids) {
    return ids.reduce((sum, id) => {
      const el = document.getElementById(id);
      return sum + (el ? el.querySelectorAll(LIVE_ENTRY).length : 0);
    }, 0);
  }

  let missionTotals;
  function collectMissionTotals() {
    const missions = Object.entries(MISSION_LISTS).map(([label, ids]) => ({ label, n: countMissions(ids) }));
    let sum = 0;
    OWN_LISTS.forEach(id => {
      const el = document.getElementById(id);
      if (el) el.querySelectorAll(LIVE_ENTRY).forEach(e => { sum += entryCredits(e); });
    });
    return { missions, sum };
  }
  function renderCounts(refreshMissions = false) {
    if (refreshMissions === true || !missionTotals) missionTotals = collectMissionTotals();
    const { missions, sum } = missionTotals;
    const byFms = {};
    const byType = new Map();
    for (const v of state.vehicles.values()) {
      byFms[v.fms] = (byFms[v.fms] || 0) + 1;
      let group = byType.get(v.type);
      if (!group) byType.set(v.type, group = { total: 0, avail: 0 });
      group.total++;
      if (v.fms === 1 || v.fms === 2) group.avail++;
    }
    const s5 = byFms[5] || 0;
    const countsHtml =
      missions.map(m => `<span class="lst-cnt">${m.label}<b>${m.n}</b></span>`).join(' &nbsp; ') +
      ` &nbsp; <span class="lst-cnt lst-s5${s5 ? ' lst-alert' : ''}" style="cursor:pointer;${s5 ? 'color:#ff5252' : ''}" title="Klick: Sprechwünsche gesammelt abarbeiten">Sprechw.<b>${s5}</b></span>` +
      (sum ? ` &nbsp; <span class="lst-sum" title="Summe der durchschnittlichen Credits aller eigenen laufenden Einsätze">Σ<b>${fmtNum(sum)}</b> Cr</span>` : '') +
      hospitalHtml();
    const countsEl = document.getElementById('lst-counts');
    if (countsEl.__lstHtml !== countsHtml) { countsEl.innerHTML = countsHtml; countsEl.__lstHtml = countsHtml; } // nicht unnötig neu zeichnen (sonst gehen Klicks verloren)
    updateTabBadges(missions, s5);
    if (APP && PRIMARY_MODES.includes(state.mode)) {
      const nf = (missions.find(m => m.label === 'Notfall') || {}).n || 0;
      if (renderCounts.__app !== nf + '|' + s5) { renderCounts.__app = nf + '|' + s5; try { APP.counts({ notfall: nf, sprech: s5 }); } catch (_) { /* egal */ } }
    }

    const free = FREE_COUNTERS.map(c => {
      let total = 0, avail = 0;
      for (const type of c.types) {
        const group = byType.get(type);
        if (!group) continue;
        total += group.total;
        avail += group.avail;
      }
      return { ...c, total, avail };
    }).filter(c => c.total > 0);

    const statusHtml =
      Object.entries(FMS).map(([code, f]) => {
        const n = byFms[code] || 0;
        const cls = ['lst-chip', n ? '' : 'lst-zero', code === '5' && n ? 'lst-alert' : ''].join(' ');
        return `<span class="${cls}" title="${f.text}"><span class="lst-fms" style="background:${f.color}">${code}</span><b>${n}</b></span>`;
      }).join('') +
      '<span style="width:1px;align-self:stretch;margin:8px 4px;background:currentColor;opacity:.3"></span>' +
      free.map(c => {
        const warn = c.avail === 0 ? 'color:#ff5252' : '';
        return `<span class="lst-chip" title="${c.label} frei / gesamt"><span>${c.label} frei</span><b style="${warn}">${c.avail}/${c.total}</b></span>`;
      }).join('');
    if (statusBar.__lstHtml !== statusHtml) {
      statusBar.innerHTML = statusHtml;
      statusBar.__lstHtml = statusHtml;
    }
  }

  // ---------- Wachenübersicht ----------
  stationsPanel.addEventListener('click', e => {
    const f = e.target.closest('[data-lst-filter]');
    if (f) {
      state.stationFilter = f.dataset.lstFilter;
      safeSet(KEYS.stationFilter, state.stationFilter);
      updateStationsBtn();
      renderStations();
      return;
    }
    const head = e.target.closest('[data-lst-lat]');
    if (head && window.map) {
      try { window.map.setView([Number(head.dataset.lstLat), Number(head.dataset.lstLng)], Math.max(window.map.getZoom(), 14)); } catch (_) { /* egal */ }
    }
  });

  function renderStations() {
    if (!showsMap() || !state.stationsOpen) return;
    const list = document.getElementById('lst-st-list');
    if (!state.buildings.length) { list.innerHTML = '<div style="padding:10px;opacity:.7">Lade Wachen …</div>'; return; }
    const byBuilding = new Map();
    state.vehicles.forEach((v, id) => {
      if (!v.building) return;
      if (!byBuilding.has(v.building)) byBuilding.set(v.building, []);
      byBuilding.get(v.building).push({ id, ...v });
    });
    const allowed = STATION_GROUPS[state.stationFilter] || null;
    const groupOrder = t => { for (const [i, g] of Object.values(STATION_GROUPS).entries()) if (g.includes(t)) return i; return 9; };
    const rows = state.buildings
      .filter(b => byBuilding.has(b.id))
      .filter(b => !allowed || allowed.includes(b.building_type))
      .sort((a, b) => groupOrder(a.building_type) - groupOrder(b.building_type) || String(a.caption).localeCompare(String(b.caption), 'de'))
      .map(b => {
        const vs = byBuilding.get(b.id).sort((x, y) => String(x.caption).localeCompare(String(y.caption), 'de'));
        const free = vs.filter(v => v.fms === 1 || v.fms === 2).length;
        const chips = vs.map(v => {
          const f = FMS[v.fms] || { color: '#555', text: '?' };
          return `<span class="lst-veh" title="${esc(v.caption)} – ${f.text}"><i style="background:${f.color}">${v.fms}</i>${esc(shortCaption(v.caption))}</span>`;
        }).join('');
        return `<div class="lst-st"><div class="lst-st-head" data-lst-lat="${b.latitude}" data-lst-lng="${b.longitude}" title="Auf Karte zeigen">
            <span>${esc(String(b.caption).trim())}</span><span class="lst-st-free${free ? '' : ' lst-empty-st'}">${free}/${vs.length} frei</span></div>
            <div class="lst-st-veh">${chips}</div></div>`;
      });
    list.innerHTML = rows.join('') || '<div style="padding:10px;opacity:.7">Keine Wachen in diesem Filter.</div>';
  }

  // ===========================================================================
  // Fahrzeug-Benennung nach Schema "<Typ> - <Nr> <Kürzel>"
  // ===========================================================================
  function buildingPrefix(b) {
    const cap = String(b.caption || '').trim();
    if (NAME_PREFIX_OVERRIDES[cap]) return NAME_PREFIX_OVERRIDES[cap];
    const ort = cap.replace(/^(Feuerwehr|Feuerwache|FW|Rettungswache|Rettung|RW|Polizeiwache|Polizei|THW-Ortsverband|THW|Technisches Hilfswerk)\s+/i, '').trim() || cap;
    if (b.building_type === 0 || b.building_type === 18) return 'Fw ' + ort;
    if (b.building_type === 9) return 'THW ' + ort;
    return ort;
  }

  function namingProposals() {
    if (!state.buildings.length || !state.vehicles.size) return [];
    const ignore = new Set(loadJson(KEYS.nameIgnore, []).map(String));
    const byB = new Map();
    state.vehicles.forEach((v, id) => {
      if (!v.building) return;
      if (!byB.has(v.building)) byB.set(v.building, []);
      byB.get(v.building).push({ id, ...v });
    });
    const out = [];
    byB.forEach((vs, bid) => {
      const b = state.buildings.find(x => x.id === bid);
      if (!b) return;
      const prefix = buildingPrefix(b);
      const used = {}; // Typ -> Set(Nummern)
      vs.forEach(v => {
        const m = String(v.caption).match(NAMED_RE);
        if (m) (used[m[1].trim()] = used[m[1].trim()] || new Set()).add(Number(m[2]));
      });
      vs.filter(v => !NAMED_RE.test(String(v.caption)) && !ignore.has(String(v.id)))
        .sort((a, c) => a.id - c.id)
        .forEach(v => {
          const raw = String(v.caption).replace(/\s+/g, ' ').trim();
          const base = (raw.includes(' - ') ? raw.split(' - ')[0] : raw).trim() || '?';
          const label = NAME_LABEL_FIX[base] || base;
          const set = used[label] = used[label] || new Set();
          let n = 1;
          while (set.has(n)) n++;
          set.add(n);
          out.push({ id: v.id, from: v.caption, to: `${label} - ${n} ${prefix}`, building: String(b.caption).trim() });
        });
    });
    return out;
  }

  let namesList = [];
  function updateNamesBtn() {
    const btn = bar.querySelector('#lst-btn-names');
    namesList = state.mode ? namingProposals() : [];
    btn.style.display = namesList.length ? '' : 'none';
    if (namesBox.dataset.kind && namesBox.dataset.kind !== 'names' && namesBox.classList.contains('lst-open')) return;
    btn.textContent = isCompact() ? `✎ ${namesList.length}` : `✎ ${namesList.length} ${namesList.length === 1 ? 'Fahrzeug' : 'Fahrzeuge'} benennen`;
    if (!namesList.length && (namesBox.dataset.kind || 'names') === 'names') namesBox.classList.remove('lst-open');
  }

  function openNamesBox(msg) {
    updateNamesBtn();
    if (!namesList.length && !msg) return;
    namesBox.dataset.kind = 'names';
    namesBox.innerHTML = `<div class="lst-n-head">Neue Fahrzeuge benennen</div>
      <div class="lst-n-list">${namesList.map(n => `<div class="lst-n-row" data-lst-nid="${n.id}">
          <div class="lst-n-old" title="${esc(n.from)}">${esc(n.from)}<small>${esc(n.building)}</small></div>
          <input type="text" value="${esc(n.to)}" maxlength="40">
          <button type="button" data-lst-nignore="${n.id}" title="Dieses Fahrzeug nicht mehr vorschlagen">Ignorieren</button>
        </div>`).join('') || '<div style="padding:8px 0">Alles benannt. 👍</div>'}</div>
      <div class="lst-n-foot"><span>${esc(msg || 'Vorschlag nach deinem Schema – du kannst die Namen vorher anpassen.')}</span>
        <button type="button" data-lst-nclose="1">Schließen</button>
        ${namesList.length ? '<button type="button" class="lst-primary" data-lst-napply="1">Alle übernehmen</button>' : ''}</div>`;
    namesBox.classList.add('lst-open');
  }

  async function renameVehicle(id, caption) {
    const html = await fetch(`/vehicles/${id}/edit`, { credentials: 'same-origin' }).then(r => r.text());
    const d = new DOMParser().parseFromString(html, 'text/html');
    const form = [...d.forms].find(f => f.querySelector('[name="vehicle[caption]"]'));
    if (!form) throw new Error('Formular nicht gefunden');
    const fd = new FormData(form);
    fd.set('vehicle[caption]', caption);
    const res = await fetch(form.getAttribute('action'), { method: 'POST', body: fd, credentials: 'same-origin', redirect: 'manual' });
    if (!(res.type === 'opaqueredirect' || res.ok)) throw new Error('HTTP ' + res.status);
  }

  namesBox.addEventListener('click', async e => {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.dataset.lstNclose) { namesBox.classList.remove('lst-open'); return; }
    if (t.dataset.lstNignore) {
      const ig = loadJson(KEYS.nameIgnore, []);
      ig.push(String(t.dataset.lstNignore));
      safeSet(KEYS.nameIgnore, JSON.stringify(ig));
      openNamesBox();
      return;
    }
    if (t.dataset.lstNapply) {
      const rows = [...namesBox.querySelectorAll('[data-lst-nid]')]
        .map(r => ({ id: Number(r.dataset.lstNid), to: r.querySelector('input').value.replace(/\s+/g, ' ').trim() }))
        .filter(r => r.to);
      namesBox.querySelectorAll('button, input').forEach(el => { el.disabled = true; });
      let ok = 0;
      const errors = [];
      for (const r of rows) {
        namesBox.querySelector('.lst-n-foot span').textContent = `Benenne … ${ok + errors.length + 1}/${rows.length}`;
        try {
          await renameVehicle(r.id, r.to);
          const v = state.vehicles.get(r.id);
          if (v) v.caption = r.to;
          ok++;
        } catch (err) { errors.push(r.to + ' (' + err.message + ')'); }
        await new Promise(res => setTimeout(res, 400));
      }
      openNamesBox(errors.length ? `${ok} umbenannt, Fehler bei: ${errors.join(', ')}` : `${ok} Fahrzeug(e) umbenannt.`);
      renderAll();
      setTimeout(loadVehicles, 1500);
    }
  });

  // ===========================================================================
  // Gebäude- & Lehrgangsübersicht (Ansicht #gebaeude)
  // ===========================================================================
  const BLD_TYPE = {
    0: ['FW', '#c62828'], 18: ['FW', '#c62828'], 2: ['RD', '#ef6c00'], 20: ['RD', '#ef6c00'], 5: ['RTH', '#ef6c00'],
    6: ['POL', '#1565c0'], 19: ['POL', '#1565c0'], 11: ['BePol', '#1565c0'], 13: ['POL', '#1565c0'], 17: ['POL', '#1565c0'],
    9: ['THW', '#283593'], 4: ['KH', '#6a1b9a'], 7: ['LST', '#455a64'], 12: ['SEG', '#ef6c00'], 15: ['WR', '#00838f'],
    1: ['Schule', '#546e7a'], 3: ['Schule', '#546e7a'], 8: ['Schule', '#546e7a'], 10: ['Schule', '#546e7a'],
  };
  const SLOT_TYPES = new Set([0, 18, 2, 20, 6, 19]);         // Stellplätze = Stufe + 1
  const SCHOOL_TYPES = new Set([1, 3, 8, 10]);
  const META_KEY = 'lst-vmeta2';
  const BASE_TYPE = { 0: 0, 18: 0, 2: 2, 20: 2, 6: 6, 19: 6, 9: 9 }; // Kleinwachen kaufen wie ihre große Wache
  const META_MAX_AGE = 7 * 24 * 3600 * 1000;

  const bld = {
    tab: 'gebaeude', filter: 'ALLE', search: '', sort: { key: 'name', dir: 1 },
    meta: loadJson(META_KEY, null),     // { at, types: { id: { name, max, min, training } } }
    personals: new Map(),               // buildingId -> { total, school, trainings: { name: n } }
    personalsAt: 0, loadingPers: false, loadingMeta: false, progress: '',
    persons: [],                        // { name, bid, trainings[], fixed, fixedId, status }
    courses: [],                        // { name, days, schoolId, school }
    pTraining: '', pStation: '',        // Filter im Personal-Tab
  };
  const PERS_KEY = 'lst-persons';
  const stationPersonalsAt = new Map();
  const stationPersonalsPending = new Map();
  const stationPersonalsFailed = new Set();
  const PERS_MAX_AGE = 60 * 60 * 1000;   // nach 1 Stunde automatisch neu einlesen, wenn gebraucht

  const personStatus = st => /unterricht|lehrgang|ausbildung|schule/i.test(st) ? 'school'
    : /verfügbar|frei/i.test(st) ? 'free' : 'busy';

  // Zusammenfassung je Wache aus der Personenliste bilden (für Lehrgänge-Tab & Kaufberater)
  function rebuildPersonals() {
    bld.personals = new Map();
    bld.persons.forEach(p => {
      const info = bld.personals.get(p.bid) || { total: 0, school: 0, trainings: {} };
      info.total++;
      if (personStatus(p.status) === 'school') info.school++;
      p.trainings.forEach(t => { info.trainings[t] = (info.trainings[t] || 0) + 1; });
      bld.personals.set(p.bid, info);
    });
  }
  (function restorePersons() {
    const c = loadJson(PERS_KEY, null);
    if (!c || !Array.isArray(c.persons)) return;
    bld.persons = c.persons;
    bld.courses = c.courses || [];
    bld.personalsAt = c.v >= 2 ? c.at || 0 : 0;
    const dates = c.v >= 3 ? c.stations || [] : [...new Set(c.persons.map(p => p.bid))].map(id => [id, bld.personalsAt]);
    dates.forEach(([id, at]) => stationPersonalsAt.set(Number(id), at));
    rebuildPersonals();
  })();
  function savePersonals() {
    safeSet(PERS_KEY, JSON.stringify({
      v: 3, at: bld.personalsAt, stations: [...stationPersonalsAt], persons: bld.persons, courses: bld.courses,
    }));
  }

  function normTraining(s) { return String(s || '').toLowerCase().replace(/lehrgang|ausbildung|fortbildung|schulung|[\s\-()]/g, ''); }
  function sameTraining(a, b) {
    const x = normTraining(a), y = normTraining(b);
    if (!x || !y) return false;
    if (x.includes(y) || y.includes(x)) return true;
    // Spiel benennt Lehrgang und Ausbildung teils unterschiedlich ("Kriminalpolizei" ↔ "Kriminalpolizist"):
    // langer gemeinsamer Wortanfang zählt als gleich
    let i = 0;
    while (i < x.length && i < y.length && x[i] === y[i]) i++;
    return i >= 8 && i >= Math.min(x.length, y.length) - 3;
  }

  // Besatzung & Lehrgang je Fahrzeugtyp aus dem Fahrzeugmarkt lesen (eine Wache je Gebäudeart)
  async function loadVehicleMeta(force) {
    if (bld.loadingMeta) return;
    if (!force && bld.meta && bld.meta.v === 2 && Date.now() - bld.meta.at < META_MAX_AGE) return;
    bld.loadingMeta = true;
    const types = {};
    try {
      const sample = [0, 2, 6, 9, 4, 12, 15].map(t => state.buildings.find(b => b.building_type === t)).filter(Boolean);
      for (const b of sample) {
        const html = await fetch(`/buildings/${b.id}/vehicles/new`, { credentials: 'same-origin' }).then(r => r.text());
        const d = new DOMParser().parseFromString(html, 'text/html');
        d.querySelectorAll('.vehicle_type').forEach(el => {
          const link = el.querySelector('a.buy-vehicle-btn[href*="/credits"]');
          const m = link && link.getAttribute('href').match(/\/vehicle\/\d+\/(\d+)\/credits/);
          if (!m) return;
          const txt = el.textContent.replace(/\s+/g, ' ');
          const max = txt.match(/Max\. Personen:\s*(\d+)/);
          const min = txt.match(/Min\. Personen:\s*(\d+)/);
          const tr = txt.match(/Sonderausbildung an der Schule:\s*\(([^)]+)\)/);
          if (types[m[1]]) { if (!types[m[1]].bts.includes(b.building_type)) types[m[1]].bts.push(b.building_type); return; }
          const price = txt.match(/([\d.]+)\s*Credits/);
          // "(Zugtrupp)" = ganze Besatzung, "2x Verpflegungshelfer 1x Logistik-Verpflegung" = einzelne Leute
          const multi = (txt.match(/Sonderausbildung an der Schule:\s*(\d+x .+)$/) || [])[1];
          const needs = tr ? [{ t: tr[1].trim(), n: 0 }] : multi ? [...multi.matchAll(/(\d+)x\s+(.+?)(?=\s+\d+x\s|\s*$)/g)].map(x => ({ t: x[2].trim(), n: Number(x[1]) })) : [];
          types[m[1]] = {
            name: (el.querySelector('h3, h4') || {}).textContent?.trim() || '',
            needs, max: max ? Number(max[1]) : 0, min: min ? Number(min[1]) : 0, training: tr ? tr[1].trim() : null,
            price: price ? Number(price[1].replace(/\./g, '')) : null, bts: [b.building_type],
          };
        });
        await new Promise(r => setTimeout(r, 200));
      }
      if (Object.keys(types).length) {
        bld.meta = { v: 2, at: Date.now(), types };
        safeSet(META_KEY, JSON.stringify(bld.meta));
      }
    } catch (err) {
      console.warn('[LSS-Leitstelle] Fahrzeugdaten konnten nicht geladen werden', err);
    } finally {
      bld.loadingMeta = false;
    }
  }

  // Ausbildungen aller Mitarbeiter je Wache lesen (für den Lehrgänge-Tab)
  // Die Personalliste kürzt THW-Ausbildungen ab ("FGr SB", "FGr E", "Tr UL"); der Schlüssel in data-filterable-by ist eindeutig
  const FULL_BY_KEY = { heavy_rescue: 'Fachgruppe Schwere Bergung', thw_energy_supply: 'Fachgruppe Elektroversorgung',
    thw_drone: 'Trupp Unbemannte Luftfahrtsysteme', thw_command: 'Fachzug Führung und Kommunikation' };
  function rowTrainings(tr, text) {
    let keys = [];
    try { keys = JSON.parse(tr.getAttribute('data-filterable-by') || '[]') || []; } catch (_) { /* nur Text */ }
    const full = keys.map(k => FULL_BY_KEY[k]).filter(Boolean);
    const names = text.split(',').map(x => x.trim()).filter(Boolean);
    return full.length ? names.filter(n => !/^(FGr|Tr|FZ)\s/.test(n) && !full.includes(n)).concat(full) : names;
  }
  function loadStationPersonal(id, force = false, batch = false) {
    id = Number(id);
    const building = state.buildings.find(b => b.id === id && b.personal_count > 0);
    if (!building) return Promise.resolve(false);
    if (stationPersonalsPending.has(id)) return stationPersonalsPending.get(id);
    if (!force && Date.now() - (stationPersonalsAt.get(id) || 0) < PERS_MAX_AGE) return Promise.resolve(true);
    stationPersonalsFailed.delete(id);
    const request = fetchStationPersonal(id).then(persons => {
      bld.persons = bld.persons.filter(p => p.bid !== id).concat(persons);
      stationPersonalsAt.set(id, Date.now());
      if (!batch) {
        rebuildPersonals();
        savePersonals();
      }
      return true;
    }).catch(err => {
      stationPersonalsFailed.add(id);
      console.warn('[LSS] Personal der Wache konnte nicht geladen werden', id, err);
      return false;
    }).finally(() => {
      stationPersonalsPending.delete(id);
      if (!batch || bld.tab === 'personal' && Number(bld.pStation) === id) renderBuildingsView();
    });
    stationPersonalsPending.set(id, request);
    return request;
  }

  async function fetchStationPersonal(id) {
    const response = await fetch('/buildings/' + id + '/personals', { credentials: 'same-origin', signal: AbortSignal.timeout?.(20000) });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    const doc = new DOMParser().parseFromString(await response.text(), 'text/html');
    if (!doc.querySelector('table')) throw new Error('Personalliste fehlt');
    const vehicleIds = new Map();
    state.vehicles.forEach((v, vid) => {
      if (v.building === id && !vehicleIds.has(v.caption)) vehicleIds.set(v.caption, vid);
    });
    const text = el => el.textContent.replace(/\s+/g, ' ').trim();
    return [...doc.querySelectorAll('table tbody tr')].flatMap(row => {
      const td = row.querySelectorAll('td');
      if (td.length < 5) return [];
      const fixed = text(td[3]);
      const link = td[3].querySelector('a[href*="/vehicles/"]');
      const fixedId = Number(link?.getAttribute('href').match(/\/vehicles\/(\d+)/)?.[1]) || (fixed && vehicleIds.get(fixed)) || null;
      return [{ name: text(td[1]), bid: id, fixed, fixedId, status: text(td[4]),
        trainings: rowTrainings(row, text(td[2])), pid: row.innerHTML.match(/\/personals\/(\d+)/)?.[1] || '' }];
    });
  }

  async function loadPersonals(force = false) {
    if (bld.loadingPers) return;
    bld.loadingPers = true;
    const list = state.buildings.filter(b => b.personal_count > 0);
    let complete = true;
    try {
      for (const [index, building] of list.entries()) {
        bld.progress = 'Lade Personal … ' + (index + 1) + '/' + list.length;
        const needsFetch = force || Date.now() - (stationPersonalsAt.get(building.id) || 0) >= PERS_MAX_AGE;
        if (needsFetch) renderBuildingsView();
        if (!await loadStationPersonal(building.id, force, true)) complete = false;
        if (needsFetch) await new Promise(resolve => setTimeout(resolve, 150));
      }
      const activeIds = new Set(list.map(b => b.id));
      bld.persons = bld.persons.filter(p => activeIds.has(p.bid));
      for (const id of stationPersonalsAt.keys()) if (!activeIds.has(id)) stationPersonalsAt.delete(id);
      bld.personalsAt = complete ? Date.now() : 0;
      rebuildPersonals();
      await loadCourses(force);
      savePersonals();
    } catch (err) {
      console.warn('[LSS-Leitstelle] Personal konnte nicht geladen werden', err);
    } finally {
      bld.loadingPers = false;
      bld.progress = '';
      renderBuildingsView();
    }
  }

  // Lehrgänge der eigenen Schulen mit Dauer (für die Ausbildungs-Empfehlung)
  let coursesAt = 0;
  async function loadCourses(force) {
    if (!force && Date.now() - coursesAt < PERS_MAX_AGE) return;
    const out = [];
    let complete = true;
    for (const s of state.buildings.filter(b => SCHOOL_TYPES.has(b.building_type))) {
      try {
        const response = await fetch('/buildings/' + s.id, { credentials: 'same-origin', signal: AbortSignal.timeout?.(20000) });
        if (!response.ok) throw new Error('HTTP ' + response.status);
        const d = new DOMParser().parseFromString(await response.text(), 'text/html');
        d.querySelectorAll('select[name="education_select"] option').forEach(o => {
          const m = o.textContent.trim().match(/^(.+?)\s*\((\d+)\s*Tag/);
          if (o.value && m) out.push({ name: m[1].trim(), key: o.value.split(':')[0], days: Number(m[2]), schoolId: s.id, school: String(s.caption).trim() });
        });
      } catch (_) {
        complete = false;
        out.push(...bld.courses.filter(course => course.schoolId === s.id));
      }
      await new Promise(r => setTimeout(r, 150));
    }
    bld.courses = out;
    if (complete) coursesAt = Date.now();
  }
  const courseFor = t => bld.courses.find(c => sameTraining(c.name, t)) || null;

  // Wer mit Lehrgang X ist wo – und wie bekommt man ihn zum Einsatz?
  function personnelSuggestions(training, excludeMission) {
    const cands = bld.persons.filter(p => p.trainings.some(t => sameTraining(t, training)));
    const sure = new Map(), maybe = new Map();
    let busy = 0, school = 0;
    cands.forEach(p => {
      const st = personStatus(p.status);
      if (st === 'school') { school++; return; }
      const v = p.fixedId ? state.vehicles.get(p.fixedId) : null;
      if (v && (v.fms === 1 || v.fms === 2) && st === 'free') {
        const e = sure.get(p.fixedId) || { vid: p.fixedId, caption: v.caption, bid: p.bid, names: [] };
        e.names.push(p.name);
        sure.set(p.fixedId, e);
      } else if (!p.fixedId && st === 'free') {
        const e = maybe.get(p.bid) || { bid: p.bid, names: [] };
        e.names.push(p.name);
        maybe.set(p.bid, e);
      } else busy++;
    });
    const freeVeh = bid => {
      const out = [];
      state.vehicles.forEach((v, id) => { if (v.building === bid && (v.fms === 1 || v.fms === 2)) out.push({ id, caption: v.caption }); });
      return out;
    };
    const maybeList = [...maybe.values()].map(e => ({ ...e, free: freeVeh(e.bid) })).filter(e => e.free.length);
    return { total: cands.length, sure: [...sure.values()], maybe: maybeList, busy, school };
  }
  const bName = bid => { const b = state.buildings.find(x => x.id === bid); return b ? String(b.caption).trim() : '?'; };

  async function openBuildingsView() {
    renderBuildingsView();
    await loadBuildings(true);
    await loadVehicleMeta(false);
    renderBuildingsView();
    if (bld.tab === 'personal' && bld.pStation) loadStationPersonal(bld.pStation);
    if (bld.tab === 'ausbau') loadCredits();
  }

  function vehiclesByBuilding() {
    const map = new Map();
    state.vehicles.forEach((v, id) => {
      if (!v.building) return;
      if (!map.has(v.building)) map.set(v.building, []);
      map.get(v.building).push({ id, ...v });
    });
    return map;
  }

  function buildingRows() {
    const vb = vehiclesByBuilding();
    const T = bld.meta ? bld.meta.types : {};
    return state.buildings.map(b => {
      const vs = (vb.get(b.id) || []).sort((x, y) => String(x.caption).localeCompare(String(y.caption), 'de'));
      const known = vs.every(v => T[v.type]);
      const soll = vs.reduce((s, v) => s + (T[v.type] ? T[v.type].max : 0), 0);
      const slots = SLOT_TYPES.has(b.building_type) ? b.level + 1 : null;
      const exts = {};
      (b.extensions || []).forEach(e => {
        const k = e.caption + (e.available === false ? ' (im Bau)' : '') + (e.enabled === false ? ' (aus)' : '');
        exts[k] = (exts[k] || 0) + 1;
      });
      return {
        b, vs, soll, known, slots,
        ist: b.personal_count || 0,
        ziel: b.personal_count_target || 0,
        type: (BLD_TYPE[b.building_type] || ['?', '#555'])[0],
        color: (BLD_TYPE[b.building_type] || ['?', '#555'])[1],
        hiring: b.hiring_phase > 0 ? 'läuft' : (b.hiring_automatic ? 'auto' : 'aus'),
        persMissing: soll > 0 && (b.personal_count || 0) < soll,
        freeSlot: slots !== null && vs.length < slots,
        ext: Object.entries(exts).map(([k, n]) => (n > 1 ? `${n}× ` : '') + k).join(', '),
        beds: b.building_type === 4 ? { n: Number(b.patient_count) || 0, max: hospitalBeds(b) } : null,
      };
    });
  }

  function groupOf(row) {
    for (const [g, types] of Object.entries(STATION_GROUPS)) if (types.includes(row.b.building_type)) return g;
    return 'SONST';
  }

  function renderBuildingsView() {
    if (!bldVisible()) return;
    const top = `<div class="lst-b-top">
        <button type="button" data-lst-btab="gebaeude" class="${bld.tab === 'gebaeude' ? 'lst-on' : ''}">Gebäude</button>
        <button type="button" data-lst-btab="lehrgaenge" class="${bld.tab === 'lehrgaenge' ? 'lst-on' : ''}">Lehrgänge</button>
        <button type="button" data-lst-btab="personal" class="${bld.tab === 'personal' ? 'lst-on' : ''}">Personal</button>
        <button type="button" data-lst-btab="ausbau" class="${bld.tab === 'ausbau' ? 'lst-on' : ''}">Ausbau${extOpenCount() ? ` (${extOpenCount()})` : ''}</button>
        <button type="button" data-lst-btab="statistik" class="${bld.tab === 'statistik' ? 'lst-on' : ''}">Statistik</button>
        <button type="button" data-lst-breload="1" title="Gebäude, Fahrzeuge und Personal neu vom Spiel laden" ${bld.reloading ? 'disabled' : ''}>${bld.reloading ? '⏳ lädt …' : '↻ Aktualisieren'}</button>
        <small class="lst-muted" title="Gebäude werden jede Minute, Fahrzeuge alle 2 Minuten automatisch neu geladen">${buildingsLoadedAt ? 'Stand ' + new Date(buildingsLoadedAt).toLocaleTimeString('de-DE') : ''}</small>
        <span class="lst-b-spacer"></span>
        ${bld.tab === 'gebaeude' ? ['ALLE', 'FW', 'RD', 'POL', 'THW', 'SONST'].map(f =>
          `<button type="button" data-lst-bfilter="${f}" class="${bld.filter === f ? 'lst-on' : ''}">${{ ALLE: 'Alle', SONST: 'Sonstige' }[f] || f}</button>`).join('') : ''}
        ${bld.tab === 'personal' ? personalFilters() : ''}
        <input type="search" id="lst-b-search" placeholder="${bld.tab === 'personal' ? 'Name suchen …' : 'Suchen …'}" value="${esc(bld.search)}">
      </div>`;
    const active = document.activeElement && document.activeElement.id === 'lst-b-search';
    bldView.innerHTML = top + (bld.tab === 'gebaeude' ? renderBuildingsTab() : bld.tab === 'personal' ? renderPersonalTab()
      : bld.tab === 'statistik' ? renderStatsTab() : bld.tab === 'ausbau' ? renderExtTab() : renderTrainingsTab());
    if (active) { const s = document.getElementById('lst-b-search'); s.focus(); s.setSelectionRange(s.value.length, s.value.length); }
  }

  function renderBuildingsTab() {
    if (!state.buildings.length) return '<div class="lst-b-body">Lade Gebäude …</div>';
    let rows = buildingRows();
    const all = rows;
    // Hinweis-Kacheln
    const persMiss = all.filter(r => r.persMissing);
    const free = all.filter(r => r.freeSlot);
    const hireOff = all.filter(r => r.persMissing && r.hiring === 'aus');
    const khs = all.filter(r => r.beds);
    const khFull = khs.filter(r => r.beds.n >= r.beds.max);
    const totVeh = all.reduce((s, r) => s + r.vs.length, 0);
    const totIst = all.reduce((s, r) => s + r.ist, 0);
    const totSoll = all.reduce((s, r) => s + r.soll, 0);
    const totZiel = all.reduce((s, r) => s + r.ziel, 0);
    const link = list => list.map(r => `<a data-lst-bopen="${r.b.id}">${esc(String(r.b.caption).trim())}</a>`).join(', ');
    const tiles = `<div class="lst-b-tiles">
      <div class="lst-b-tile"><b>${all.length}</b><small>Gebäude · ${totVeh} Fahrzeuge</small></div>
      <div class="lst-b-tile"><b class="${totIst < totZiel ? 'lst-warn' : 'lst-ok'}">${fmtNum(totIst)}${totZiel ? ' / ' + fmtNum(totZiel) : ''}</b><small>Personal / Soll im Spiel${totZiel > totIst ? ` · ${fmtNum(totZiel - totIst)} werden noch eingestellt` : ''}<br>Besatzung aller Fahrzeuge: ${fmtNum(totSoll)}${persMiss.length ? ` (${persMiss.length} Wachen zu knapp)` : ' – reicht überall'}</small></div>
      <div class="lst-b-tile"><b class="${persMiss.length ? 'lst-warn' : 'lst-ok'}">${persMiss.length}</b><small>Besatzung reicht nicht${persMiss.length ? ': ' + link(persMiss) : ''}</small></div>
      <div class="lst-b-tile"><b class="${hireOff.length ? 'lst-warn' : 'lst-ok'}">${hireOff.length}</b><small>Personal fehlt, Werbung aus${hireOff.length ? ': ' + link(hireOff) : ''}</small></div>
      <div class="lst-b-tile"><b>${free.length}</b><small>freie Stellplätze${free.length ? ': ' + link(free) : ''}</small></div>
      ${khs.length ? `<div class="lst-b-tile"><b class="${khFull.length ? 'lst-warn' : 'lst-ok'}">${khs.reduce((x, r) => x + r.beds.n, 0)} / ${khs.reduce((x, r) => x + r.beds.max, 0)}</b>
        <small>KH-Betten belegt${khFull.length ? ' · voll: ' + link(khFull) : ''} · +1 Bett je Ausbaustufe</small></div>` : ''}
    </div>`;
    // Filter, Suche, Sortierung
    if (bld.filter !== 'ALLE') rows = rows.filter(r => groupOf(r) === bld.filter);
    if (bld.search) {
      const q = bld.search.toLowerCase();
      rows = rows.filter(r => String(r.b.caption).toLowerCase().includes(q) || r.vs.some(v => String(v.caption).toLowerCase().includes(q)));
    }
    const key = {
      name: r => String(r.b.caption).trim().toLowerCase(), type: r => r.type + String(r.b.caption).trim().toLowerCase(),
      level: r => r.b.level, slots: r => (r.slots === null ? -1 : r.slots - r.vs.length),
      pers: r => (r.persMissing ? -1e6 : 0) + r.ist - (r.ziel || r.soll), hiring: r => r.hiring, veh: r => r.vs.length,
    }[bld.sort.key] || (r => r.b.caption);
    rows.sort((a, c) => { const x = key(a), y = key(c); return (x > y ? 1 : x < y ? -1 : 0) * bld.sort.dir; });
    const th = (k, label) => `<th data-lst-bsort="${k}">${label}${bld.sort.key === k ? (bld.sort.dir > 0 ? ' ▲' : ' ▼') : ''}</th>`;
    const body = rows.map(r => {
      const chips = r.vs.map(v => {
        const f = FMS[v.fms] || { color: '#555', text: '?' };
        return `<span class="lst-veh" title="${esc(v.caption)} – ${f.text}"><i style="background:${f.color}">${v.fms}</i>${esc(shortCaption(v.caption))}</span>`;
      }).join(' ');
      const zielTxt = r.ziel ? ` / ${r.ziel}` : '';
      const pers = (r.soll || r.ziel) ? `<span class="${r.persMissing ? 'lst-warn' : r.ist < r.ziel ? '' : 'lst-ok'}" title="Personal ${r.ist} · Soll im Spiel ${r.ziel || '–'} · volle Besatzung aller Fahrzeuge ${r.soll}">${r.ist}${zielTxt}</span>`
          + (r.soll ? ` <small class="${r.persMissing ? 'lst-warn' : 'lst-muted'}">Bes. ${r.soll}${r.known ? '' : '?'}</small>` : '')
        : (r.ist ? `${r.ist}` : '<span class="lst-muted">–</span>');
      const slots = r.beds ? `<span class="${r.beds.n >= r.beds.max ? 'lst-warn' : ''}" title="Betten belegt">🛏 ${r.beds.n} / ${r.beds.max}</span>`
        : r.slots === null ? `<span class="lst-muted">${r.vs.length || '–'}</span>`
        : `<span class="${r.freeSlot ? 'lst-warn' : ''}">${r.vs.length} / ${r.slots}</span>`;
      const hire = (!r.soll && !r.ist) ? '<span class="lst-muted">–</span>' : r.hiring === 'läuft' ? '<span class="lst-ok">läuft</span>'
        : (r.hiring === 'auto' ? 'auto' : (r.persMissing ? '<span class="lst-warn">aus</span>' : '<span class="lst-muted">aus</span>'));
      return `<tr>
        <td><span class="lst-b-type" style="background:${r.color}">${r.type}</span><span class="lst-b-name" data-lst-bopen="${r.b.id}" title="Gebäude öffnen">${esc(String(r.b.caption).trim())}</span></td>
        <td class="lst-num">${r.b.level}</td><td class="lst-num">${slots}</td><td class="lst-num">${pers}${r.ist ? ` <button type="button" data-lst-station-personal="${r.b.id}" title="Personal dieser Wache anzeigen">Personal</button>` : ''}</td><td>${hire}</td>
        <td>${chips || '<span class="lst-muted">–</span>'}</td><td><small>${esc(r.ext) || '<span class="lst-muted">–</span>'}</small></td></tr>`;
    }).join('');
    return tiles + `<div class="lst-b-body"><table><thead><tr>${th('name', 'Gebäude')}${th('level', 'Stufe')}${th('slots', 'Stellplätze')}
      ${th('pers', 'Personal / Soll · Besatzung')}${th('hiring', 'Werbung')}${th('veh', 'Fahrzeuge')}<th class="lst-nosort">Erweiterungen</th></tr></thead>
      <tbody>${body || '<tr><td colspan="7">Keine Gebäude in diesem Filter.</td></tr>'}</tbody></table>
      ${bld.meta ? '' : '<p class="lst-muted">Besatzungsstärken werden geladen …</p>'}</div>`;
  }

  // ---------- Personal-Tab: Suche nach Lehrgang / Wache / Name ----------
  function allTrainings() {
    const set = new Set();
    bld.persons.forEach(p => p.trainings.forEach(t => set.add(t)));
    return [...set].sort((a, c) => a.localeCompare(c, 'de'));
  }
  function personalFilters() {
    const stations = state.buildings.filter(b => b.personal_count > 0).map(b => ({ id: b.id, n: bName(b.id) })).sort((a, c) => a.n.localeCompare(c.n, 'de'));
    return `<select id="lst-p-training" title="Lehrgang"><option value="">Alle Lehrgänge</option>${allTrainings().map(t =>
        `<option${t === bld.pTraining ? ' selected' : ''}>${esc(t)}</option>`).join('')}<option value="__none"${bld.pTraining === '__none' ? ' selected' : ''}>– ohne Lehrgang –</option></select>
      <select id="lst-p-station" title="Wache"><option value="">Alle Wachen</option>${stations.map(x =>
        `<option value="${x.id}"${String(x.id) === String(bld.pStation) ? ' selected' : ''}>${esc(x.n)}</option>`).join('')}</select>`;
  }
  const STATUS_TXT = { free: 'verfügbar', busy: 'im Einsatz', school: 'im Lehrgang' };
  function suggestionHtml(sg, withPick) {
    const sure = sg.sure.slice(0, 8).map(e => `<span class="lst-chip"><b>${esc(e.caption)}</b> <small>(${esc(e.names.join(', '))})</small>${
      withPick ? `<button type="button" data-lst-pick="${e.vid}">auswählen</button>` : ''}</span>`).join(' ');
    const maybe = sg.maybe.slice(0, 6).map(e => `<span class="lst-chip"><b>${esc(bName(e.bid))}</b> <small>${e.names.length} ohne festes Fahrzeug · frei z. B. ${
      esc(e.free.slice(0, 2).map(v => shortCaption(v.caption)).join(', '))}</small></span>`).join(' ');
    return `${sure ? `<div><b class="lst-p-h">✔ Sicher:</b> ${sure}</div>` : ''}${maybe ? `<div><b class="lst-p-h">≈ Wahrscheinlich:</b> ${maybe}</div>` : ''}${
      !sure && !maybe ? '<div>Gerade niemand frei verfügbar.</div>' : ''}${sg.busy || sg.school ? `<div class="lst-muted">${sg.busy} im Einsatz · ${sg.school} im Lehrgang</div>` : ''}`;
  }
  // Besatzungs-Check (v1.16): Fahrzeuge mit Sonderausbildung – reicht das ausgebildete Personal der Wache?
  function crewCheck() {
    const T = bld.meta ? bld.meta.types : {};
    const out = [];
    state.vehicles.forEach((v, vid) => {
      const m = T[v.type];
      if (!m || !m.training) return;
      const seats = m.max || 1;
      const trained = bld.persons.filter(p => p.bid === v.building && p.trainings.some(t => sameTraining(t, m.training)));
      const fixedHere = trained.filter(p => p.fixedId === vid).length;
      const fixedOther = trained.filter(p => p.fixedId && p.fixedId !== vid).length;
      const loose = trained.length - fixedHere - fixedOther;          // ausgebildet, ohne festes Fahrzeug
      const avail = fixedHere + loose;                                  // kann dieses Fahrzeug besetzen
      const lvl = avail < 1 ? 'red' : (avail < seats + 1 || fixedHere < Math.min(seats, avail)) ? 'yellow' : 'green';
      const hint = avail < 1 ? `niemand mit „${m.training}“ an der Wache${fixedOther ? ` (${fixedOther} fest auf anderen Fahrzeugen)` : ''} → Lehrgang für ${seats + 1} Leute`
        : avail < seats ? `nur ${avail} von ${seats} Plätzen besetzbar → Lehrgang für ${seats + 1 - avail}`
        : avail < seats + 1 ? 'kein Ersatz an der Wache'
        : fixedHere < seats ? `${seats - fixedHere} Platz/Plätze nicht fest zugewiesen` : 'voll besetzt, Ersatz vorhanden';
      out.push({ vid, v, training: m.training, seats, fixedHere, loose, avail, lvl, hint });
    });
    const rank = { red: 0, yellow: 1, green: 2 };
    return out.sort((a, c) => rank[a.lvl] - rank[c.lvl] || String(a.v.caption).localeCompare(String(c.v.caption), 'de'));
  }
  function crewCheckHtml() {
    if (!bld.meta) return '';
    const list = crewCheck();
    if (!list.length) return '';
    const red = list.filter(x => x.lvl === 'red').length, yel = list.filter(x => x.lvl === 'yellow').length;
    const dot = { red: '🔴', yellow: '🟡', green: '🟢' };
    const rows = list.map(x => `<tr><td>${dot[x.lvl]}</td><td><b>${esc(x.v.caption)}</b><br><small class="lst-muted">${esc(bName(x.v.building))}</small></td>
      <td>${esc(x.training)}</td><td>${x.fixedHere} / ${x.seats}</td><td>${x.loose}</td><td>${esc(x.hint)}</td></tr>`).join('');
    return `<details class="lst-crew" ${red || yel ? 'open' : ''}><summary><b>Besatzungs-Check:</b>
        ${red ? `<span class="lst-warn">${red} fährt nicht</span> · ` : ''}${yel ? `<span style="color:#fbc02d">${yel} knapp</span> · ` : ''}${list.length - red - yel} gut
        <button type="button" data-lst-assist="*" title="Freie Ausgebildete fest auf Fahrzeuge mit freien Plätzen setzen">Freie Plätze zuweisen</button></summary>
      <table><thead><tr><th class="lst-nosort"></th><th class="lst-nosort">Fahrzeug</th><th class="lst-nosort">braucht</th>
        <th class="lst-nosort">fest besetzt</th><th class="lst-nosort">Ausgebildete frei an der Wache</th><th class="lst-nosort">Hinweis</th></tr></thead>
      <tbody>${rows}</tbody></table></details>`;
  }

  // ---------- Ausbau-Assistent: Welche Fahrzeuge gehören zu einer Erweiterung, was fehlt, reicht das Personal? ----------
  // Schlüssel: Gebäudetyp → type_id der Erweiterung; Zuordnung laut Fahrzeugmarkt des Spiels.
  // all = alle gehören dazu, opt = zusätzlich möglich, any = mindestens eines davon
  const EXT_VEHICLES = {
    9: {
      0: { all: [41, 110] }, 5: { all: [41, 110] }, 1: { all: [40] }, 6: { all: [40] }, 4: { all: [39] },
      2: { all: [42, 43, 45], opt: [44] }, 3: { all: [65, 66, 67, 68], opt: [69] }, 7: { all: [93], opt: [92] },
      8: { all: [100, 101, 123, 102] }, 9: { all: [109] }, 10: { all: [122, 112] }, 11: { all: [124] }, 12: { all: [125] },
      13: { all: [144, 145, 146, 147, 148] }, 14: { all: [177, 176, 178] }, 15: { all: [181, 182, 183] },
    },
    6: { 10: { any: [94] }, 11: { any: [98] }, 16: { any: [184] } },
    12: { 0: { any: [59] }, 1: { any: [60] } },
    0: { 13: { any: [83, 84, 85, 86] }, 16: { any: [114] }, 25: { any: [162, 163] } },
  };
  const EXT_BASE = { 9: { all: [39] } };   // 1. Technischer Zug: Bergungsgruppe ist von Anfang an dabei
  function extPlan() {
    const T = bld.meta ? bld.meta.types : {};
    const vb = vehiclesByBuilding(), out = [];
    state.buildings.forEach(b => {
      const map = EXT_VEHICLES[b.building_type === 18 ? 0 : b.building_type];
      if (!map) return;
      const own = {};
      (vb.get(b.id) || []).forEach(v => { own[v.type] = (own[v.type] || 0) + 1; });
      const take = t => { if (own[t] > 0) { own[t]--; return true; } return false; };
      const exts = (b.extensions || []).filter(e => map[e.type_id]).map(e => {
        const end = e.available === false ? Date.parse(e.available_at) || 0 : 0;
        return { caption: e.caption, end, off: e.enabled === false, spec: map[e.type_id] };
      });
      if (EXT_BASE[b.building_type]) exts.unshift({ caption: '1. Technischer Zug: Bergungsgruppe', end: 0, off: false, spec: EXT_BASE[b.building_type] });
      exts.sort((a, c) => a.end - c.end);
      // Leute der Wache ohne festes Fahrzeug, wenige Lehrgänge zuerst – Mehrfach-Ausgebildete bleiben möglichst lange übrig
      const here = bld.persons.filter(p => p.bid === b.id);
      const pool = here.filter(p => !p.fixed && personStatus(p.status) !== 'school').sort((a, c) => a.trainings.length - c.trainings.length);
      const inSchool = here.filter(p => personStatus(p.status) === 'school').length;
      const untrained = pool.filter(p => !p.trainings.length).length;
      const pull = (f, n) => { const got = []; for (let i = 0; i < pool.length && got.length < n;) { if (f(pool[i])) got.push(pool.splice(i, 1)[0]); else i++; } return got; };
      const cards = [];
      exts.forEach(x => {
        const missing = (x.spec.all || []).filter(t => !take(t));
        if (x.spec.any && !x.spec.any.some(t => own[t])) missing.push(...x.spec.any);
        const opt = (x.spec.opt || []).filter(t => !take(t));
        if (!missing.length) return;
        const veh = missing.map(t => {
          const m = T[t] || { name: 'Typ ' + t, max: 0, min: 0, needs: [], price: null };
          return { t, m, seats: m.max || 0, min: m.min || 1, needs: m.needs || [], crew: [], ok: true };
        });
        cards.push({ b, ...x, any: !!x.spec.any, veh, opt, untrained, inSchool, lack: {} });
      });
      // 1. Runde: Plätze mit Lehrgang für alle Erweiterungen, 2. Runde: einfache Plätze mit dem Rest
      cards.forEach(c => c.veh.forEach(v => v.needs.forEach(nd => {
        if (!v.seats) return;
        const n = nd.n || v.seats, got = pull(p => p.trainings.some(q => sameTraining(q, nd.t)), n);
        v.crew.push(...got);
        if (got.length < n) c.lack[nd.t] = (c.lack[nd.t] || 0) + n - got.length;
        if (got.length < (nd.n || v.min)) v.ok = false;
      })));
      cards.forEach(c => c.veh.forEach(v => {
        if (!v.seats || v.needs.some(nd => !nd.n)) return;
        v.crew.push(...pull(() => true, v.seats - v.crew.length));
      }));
      cards.forEach(c => {
        c.veh.forEach(v => { v.lvl = !v.seats ? 'none' : v.ok && v.crew.length >= v.seats ? 'green' : v.ok && v.crew.length >= v.min ? 'yellow' : 'red'; });
        // Ausgebildete, die fest auf einem Fahrzeug sitzen, das diesen Lehrgang gar nicht braucht
        c.lack = Object.entries(c.lack).map(([t, n]) => ({ t, n, elsewhere: here.filter(p => {
          if (!p.fixed || !p.trainings.some(q => sameTraining(q, t))) return false;
          const v = p.fixedId && state.vehicles.get(p.fixedId), m = v && T[v.type];
          return !!m && !(m.needs || []).length;
        }) }));
        out.push(c);
      });
    });
    return out.sort((a, c) => a.end - c.end);
  }
  function extOpenCount() { return bld.meta && state.vehicles.size ? extPlan().filter(x => !x.end).length : 0; }
  async function loadCredits() {
    try { bld.credits = Number(((await readGameApi('credits', 30000)).data).credits_user_current); } catch (_) { return; }
    if (bld.tab === 'ausbau') renderBuildingsView();
  }
  function renderExtTab() {
    if (!bld.meta || !state.buildings.length) return '<div class="lst-b-body">Lade Fahrzeugdaten …</div>';
    const q = bld.search.toLowerCase();
    const plan = extPlan().filter(x => !q || (x.caption + ' ' + x.b.caption).toLowerCase().includes(q));
    const cost = l => l.filter(x => !x.any).reduce((s, x) => s + x.veh.reduce((y, v) => y + (v.m.price || 0), 0), 0);
    const off = state.buildings.filter(b => EXT_VEHICLES[b.building_type]).flatMap(b => (b.extensions || []).filter(e => e.available !== false && e.enabled === false).map(e => ({ b, e })));
    const now = plan.filter(x => !x.end), later = plan.filter(x => x.end);
    const havePers = !!bld.personalsAt;
    const dot = { red: '🔴', yellow: '🟡', green: '🟢', none: '⚪' };
    const day = 24 * 3600 * 1000;
    const COURSE_MAX = 10;   // Teilnehmer je Lehrgang laut Schule
    const lackHtml = (x, l) => {
      const c = courseFor(l.t), who = l.elsewhere;
      let txt = '';
      if (c) {
        const sch = state.buildings.find(b => b.id === c.schoolId) || {};
        const rooms = 1 + (sch.extensions || []).filter(e => /klassenraum/i.test(e.caption) && e.available !== false).length;
        const courses = Math.ceil(l.n / COURSE_MAX), days = Math.ceil(courses / rooms) * c.days, running = (sch.schoolings || []).length;
        const latest = x.end - days * day;
        txt = `${courses > 1 ? `${courses} Lehrgänge (je höchstens ${COURSE_MAX} Leute, ${c.days} Tage)${days > c.days ? `, nacheinander ${days} Tage` : ''}` : `Lehrgang ${c.days} Tage`}, `
          + (x.end && latest > Date.now() ? `spätestens starten: ${fmtWhen(latest)}` : `bei Start jetzt fertig am ${fmtWhen(Date.now() + days * day)}`)
          + (running >= rooms ? ' · Schule gerade belegt' : '') + ` · <a data-lst-bopen="${c.schoolId}">Schule öffnen</a>`;
      }
      return `<div><span class="lst-warn">Es fehlen ${l.n} mit „${esc(l.t)}“</span>${txt ? `<br><small>${txt}</small>` : ''}${
        who.length ? `<br><small>${who.length} mit diesem Lehrgang ${who.length > 1 ? 'sitzen' : 'sitzt'} fest auf Fahrzeugen, die ihn nicht brauchen: ${who.map(p => `${esc(p.name)}${p.pid ? ` (${p.pid})` : ''} – ${esc(p.fixed)}`).join(', ')}</small>` : ''}</div>`;
    };
    const card = x => {
      const rows = x.veh.map(v => {
        const who = v.crew.map(p => esc(p.name) + (p.pid ? ` (${p.pid})` : '')).join(', ');
        const crew = !v.seats ? 'Anhänger, ohne eigene Besatzung' : !havePers ? `${v.seats} Plätze` : `${dot[v.lvl]} ${v.crew.length} von ${v.seats} Plätzen besetzbar`;
        return `<div class="lst-x-veh"><div><b>${esc(v.m.name)}</b>${v.m.price ? ` <small class="lst-muted">${fmtNum(v.m.price)} Cr</small>` : ''}</div><div>${crew}${
          havePers && v.crew.length ? `<details><summary>Vorschlag Besatzung</summary><small>${who}</small></details>` : ''}</div></div>`;
      }).join('') + (havePers ? x.lack.map(l => lackHtml(x, l)).join('') : '');
      const lackAny = havePers && (x.lack.length || x.veh.some(v => v.seats && v.crew.length < v.seats));
      return `<div class="lst-x-card ${x.end ? '' : 'lst-x-now'}"><div class="lst-x-head"><span><b>${esc(x.caption)}</b><br><small class="lst-b-name" data-lst-bopen="${x.b.id}">${esc(String(x.b.caption).trim())}</small></span>
          <span>${x.end ? '⏳ fertig ' + fmtWhen(x.end) : '✅ fertig'}</span></div>
        ${x.any && x.veh.length > 1 ? '<small class="lst-muted">Eines dieser Fahrzeuge genügt:</small>' : ''}${rows}
        ${x.opt.length ? `<small class="lst-muted">Zusätzlich möglich: ${x.opt.map(t => esc((bld.meta.types[t] || {}).name || 'Typ ' + t)).join(', ')}</small>` : ''}
        ${lackAny ? `<small class="lst-muted">An der Wache frei und ohne Lehrgang: ${x.untrained}${x.inSchool ? ` · gerade im Lehrgang: ${x.inSchool}` : ''}</small>` : ''}
        ${x.off && !x.end ? '<small class="lst-warn">Die Erweiterung ist im Spiel ausgeschaltet.</small>' : ''}
        ${x.end ? '' : `<div><button type="button" data-lst-market="${x.b.id}">Fahrzeugmarkt öffnen</button></div>`}</div>`;
    };
    return `<div class="lst-b-tiles">
        <div class="lst-b-tile"><b class="${now.length ? 'lst-warn' : 'lst-ok'}">${now.length}</b><small>fertige Erweiterungen ohne vollständige Fahrzeuge${now.length ? ` · ${fmtNum(cost(now))} Cr` : ''}</small></div>
        <div class="lst-b-tile"><b>${later.length}</b><small>noch im Bau${later.length ? ` · danach ${fmtNum(cost(later))} Cr für Fahrzeuge` : ''}</small></div>
        ${bld.credits !== undefined ? `<div class="lst-b-tile"><b>${fmtNum(bld.credits)}</b><small>Credits auf dem Konto</small></div>` : ''}
      </div>
      <div class="lst-b-body">
        ${havePers ? '' : `<p>${bld.loadingPers ? esc(bld.progress) : 'Für die Besatzung wird das Personal einmal eingelesen. <button type="button" data-lst-bpers="1">Jetzt einlesen</button>'}</p>`}
        ${now.length ? `<h3>Jetzt kaufen</h3><div class="lst-x-grid">${now.map(card).join('')}</div>` : ''}
        ${later.length ? `<h3>Als Nächstes fertig</h3><div class="lst-x-grid">${later.map(card).join('')}</div>` : ''}
        ${plan.length ? '' : '<p class="lst-ok">Alles erledigt: Zu jeder fertigen Erweiterung sind die Fahrzeuge da.</p>'}
        ${off.length ? `<h3>Im Spiel ausgeschaltet</h3><p>${off.map(o => `<span class="lst-b-name" data-lst-bopen="${o.b.id}">${esc(String(o.b.caption).trim())}</span>: ${esc(o.e.caption)}`).join('<br>')}</p>` : ''}
        <p class="lst-muted">Kaufen und zuweisen musst du selbst. Leute werden der Reihe nach verplant, niemand doppelt. Neue Fahrzeuge danach mit
          <button type="button" data-lst-assist="*">Zuweisungs-Assistent</button> besetzen.</p>
      </div>`;
  }

  function renderPersonalTab() {
    const station = Number(bld.pStation);
    const loadedAt = station ? stationPersonalsAt.get(station) : bld.personalsAt;
    const loading = station ? stationPersonalsPending.has(station) : bld.loadingPers;
    if (!loadedAt) {
      const hint = station ? (loading ? 'Lade Personal der Wache …' :
        stationPersonalsFailed.has(station) ? 'Personal konnte nicht geladen werden.' : 'Personal dieser Wache einlesen.') :
        (loading ? bld.progress : stationPersonalsFailed.size ? 'Nicht alle Wachen konnten geladen werden. Bereits geladene Wachen kannst du einzeln anzeigen.' : 'Wähle eine Wache oder lade das Personal aller Wachen für die Gesamtsuche.');
      return `<div class="lst-b-body"><p>${esc(hint)}</p>
        ${loading ? '' : '<button type="button" data-lst-bpers="1">' + (station ? 'Personal der Wache laden' : 'Personal aller Wachen laden') + '</button>'}</div>`;
    }
    const q = bld.search.toLowerCase();
    let list = bld.persons;
    if (bld.pTraining === '__none') list = list.filter(p => !p.trainings.length);
    else if (bld.pTraining) list = list.filter(p => p.trainings.some(t => sameTraining(t, bld.pTraining)));
    if (bld.pStation) list = list.filter(p => String(p.bid) === String(bld.pStation));
    if (q) list = list.filter(p => p.name.toLowerCase().includes(q));
    const order = { free: 0, busy: 1, school: 2 };
    list = list.slice().sort((a, c) => (order[personStatus(a.status)] - order[personStatus(c.status)]) || bName(a.bid).localeCompare(bName(c.bid), 'de') || a.name.localeCompare(c.name, 'de'));
    const reco = bld.pTraining && bld.pTraining !== '__none'
      ? `<div class="lst-p-reco"><b>So bekommst du jemanden mit „${esc(bld.pTraining)}“ zum Einsatz:</b>${suggestionHtml(personnelSuggestions(bld.pTraining), false)}</div>` : '';
    const rows = list.slice(0, 400).map(p => {
      const st = personStatus(p.status);
      const v = p.fixedId ? state.vehicles.get(p.fixedId) : null;
      return `<tr><td><b>${esc(p.name)}</b></td><td><span class="lst-b-name" data-lst-bopen="${p.bid}">${esc(bName(p.bid))}</span></td>
        <td>${p.trainings.map(t => `<span class="lst-chip">${esc(t)}</span>`).join('') || '<span class="lst-muted">–</span>'}</td>
        <td>${p.fixed ? esc(p.fixed) + (v ? ` <small class="lst-muted">S${v.fms}</small>` : '') : '<span class="lst-muted">–</span>'}</td>
        <td class="${st === 'free' ? 'lst-ok' : st === 'school' ? 'lst-muted' : ''}">${esc(STATUS_TXT[st])}<br><small class="lst-muted">${esc(p.status)}</small></td></tr>`;
    }).join('');
    const age = Math.round((Date.now() - loadedAt) / 60000);
    return `<div class="lst-b-tiles">
        <div class="lst-b-tile"><b>${list.length}</b><small>Treffer von ${bld.persons.length} Personen</small></div>
        <div class="lst-b-tile"><b>${list.filter(p => personStatus(p.status) === 'free').length}</b><small>davon verfügbar</small></div>
        <div class="lst-b-tile"><b>${age} min</b><small>seit dem Einlesen · <a data-lst-bpers="1">neu einlesen</a></small></div></div>
      <div class="lst-b-body">${station ? '' : crewCheckHtml() + reco}
        <table><thead><tr><th class="lst-nosort">Name</th><th class="lst-nosort">Wache</th><th class="lst-nosort">Lehrgänge</th>
          <th class="lst-nosort">Fest auf Fahrzeug</th><th class="lst-nosort">Status</th></tr></thead>
        <tbody>${rows || '<tr><td colspan="5">Keine Treffer.</td></tr>'}</tbody></table>
        ${list.length > 400 ? '<p class="lst-muted">Nur die ersten 400 Treffer – Filter enger setzen.</p>' : ''}
      </div>`;
  }

  function renderTrainingsTab() {
    if (!bld.meta) return '<div class="lst-b-body">Lade Fahrzeugdaten …</div>';
    if (!bld.personalsAt) {
      return `<div class="lst-b-body"><p>${bld.loadingPers ? esc(bld.progress) :
        'Für die Lehrgangsübersicht wird das Personal aller Wachen einmal eingelesen.'}</p>
        ${bld.loadingPers ? '' : '<button type="button" data-lst-bpers="1">Personal jetzt einlesen</button>'}</div>`;
    }
    const T = bld.meta.types;
    const vb = vehiclesByBuilding();
    // Bedarf je Wache & Lehrgang
    const needRows = [];
    const sum = {};
    const addSum = (name, k, n) => { sum[name] = sum[name] || { need: 0, have: 0, school: 0, stations: 0 }; sum[name][k] += n; };
    state.buildings.forEach(b => {
      const vs = vb.get(b.id) || [];
      const per = bld.personals.get(b.id) || { trainings: {}, school: 0 };
      const need = {};
      vs.forEach(v => {
        const m = T[v.type];
        if (!m || !m.training) return;
        need[m.training] = need[m.training] || { n: 0, veh: [] };
        need[m.training].n += m.max || m.min || 1;
        need[m.training].veh.push(shortCaption(v.caption));
      });
      Object.entries(need).forEach(([tName, x]) => {
        const have = Object.entries(per.trainings).filter(([t]) => sameTraining(t, tName)).reduce((s, [, n]) => s + n, 0);
        needRows.push({ b, tName, need: x.n, have, veh: x.veh });
        addSum(tName, 'need', x.n); addSum(tName, 'have', have); addSum(tName, 'stations', 1);
      });
    });
    // Ausgebildete ohne passendes Fahrzeug an der Wache
    const spare = [];
    bld.personals.forEach((per, bid) => {
      const b = state.buildings.find(x => x.id === bid);
      if (!b) return;
      Object.entries(per.trainings).forEach(([t, n]) => {
        if (!needRows.some(r => r.b.id === bid && sameTraining(t, r.tName))) spare.push({ b, t, n });
      });
    });
    const inSchool = [...bld.personals.entries()].filter(([, p]) => p.school > 0)
      .map(([bid, p]) => ({ b: state.buildings.find(x => x.id === bid), n: p.school })).filter(x => x.b);
    const schools = state.buildings.filter(b => SCHOOL_TYPES.has(b.building_type));
    const q = bld.search.toLowerCase();
    const match = s => !q || String(s).toLowerCase().includes(q);

    const sumRows = Object.entries(sum).filter(([t]) => match(t)).sort((a, c) => (c[1].need - c[1].have) - (a[1].need - a[1].have))
      .map(([t, s]) => {
        const miss = Math.max(0, s.need - s.have);
        return `<tr><td><b>${esc(t)}</b></td><td class="lst-num">${s.stations}</td><td class="lst-num">${s.need}</td>
          <td class="lst-num">${s.have}</td><td class="lst-num ${miss ? 'lst-warn' : 'lst-ok'}">${miss ? 'fehlt ' + miss : 'ok'}</td></tr>`;
      }).join('');
    const detRows = needRows.filter(r => match(r.tName) || match(r.b.caption))
      .sort((a, c) => (c.need - c.have) - (a.need - a.have) || String(a.b.caption).localeCompare(String(c.b.caption), 'de'))
      .map(r => {
        const miss = Math.max(0, r.need - r.have);
        return `<tr><td><span class="lst-b-name" data-lst-bopen="${r.b.id}">${esc(String(r.b.caption).trim())}</span></td><td>${esc(r.tName)}</td>
          <td><small>${esc(r.veh.join(', '))}</small></td><td class="lst-num ${miss ? 'lst-warn' : 'lst-ok'}">${r.have} / ${r.need}</td></tr>`;
      }).join('');
    const spareRows = spare.filter(s => match(s.t) || match(s.b.caption))
      .map(s => `<tr><td><span class="lst-b-name" data-lst-bopen="${s.b.id}">${esc(String(s.b.caption).trim())}</span></td><td>${esc(s.t)}</td><td class="lst-num">${s.n}</td></tr>`).join('');
    const schoolHtml = schools.map(s => {
      const rooms = 1 + (s.extensions || []).filter(e => /klassenraum/i.test(e.caption) && e.available !== false).length;
      const running = (s.schoolings || []).length;
      return `<div class="lst-b-tile"><b>${running} laufend</b><small><a data-lst-bopen="${s.id}">${esc(String(s.caption).trim())}</a> · ${rooms} ${rooms > 1 ? 'Klassenräume' : 'Klassenraum'}</small></div>`;
    }).join('');
    // Kaufberater: Wo kann ein Fahrzeug mit Lehrgangspflicht sofort (oder nach Ausbau) besetzt werden?
    const rowsByB = new Map(buildingRows().map(r => [r.b.id, r]));
    const advice = Object.entries(T).filter(([, m]) => m.training && (m.bts || []).length).map(([tid, m]) => {
      const crew = m.min || m.max || 1;
      const now = [], later = [];
      state.buildings.forEach(b => {
        if (!(m.bts || []).includes(BASE_TYPE[b.building_type])) return;
        const per = bld.personals.get(b.id);
        if (!per) return;
        const have = Object.entries(per.trainings).filter(([t]) => sameTraining(t, m.training)).reduce((x, [, n]) => x + n, 0);
        const need = needRows.filter(r => r.b.id === b.id && sameTraining(r.tName, m.training)).reduce((x, r) => x + r.need, 0);
        const spare = have - need;
        if (spare < crew) return;
        const row = rowsByB.get(b.id);
        const item = { b, spare };
        (row && row.freeSlot ? now : later).push(item);
      });
      const sortF = (a, c) => c.spare - a.spare;
      return { tid, m, crew, now: now.sort(sortF), later: later.sort(sortF) };
    }).filter(a => a.now.length || a.later.length)
      .filter(a => match(a.m.name) || match(a.m.training))
      .sort((a, c) => String(a.m.name).localeCompare(String(c.m.name), 'de'));
    const stList = list => list.map(x => `<span class="lst-b-name" data-lst-bopen="${x.b.id}">${esc(String(x.b.caption).trim())}</span> <small class="lst-muted">(${x.spare} frei)</small>`).join(', ');
    const adviceRows = advice.map(a => `<tr><td><b>${esc(a.m.name)}</b>${a.m.price ? `<br><small class="lst-muted">${fmtNum(a.m.price)} Credits</small>` : ''}</td>
        <td>${esc(a.m.training)}</td><td class="lst-num">${a.m.min && a.m.max && a.m.min !== a.m.max ? a.m.min + '–' + a.m.max : a.crew}</td>
        <td>${a.now.length ? stList(a.now) : '<span class="lst-muted">–</span>'}</td>
        <td>${a.later.length ? stList(a.later) : '<span class="lst-muted">–</span>'}</td></tr>`).join('');

    // Fähigkeiten-Matrix: Wachen × Lehrgänge (ausgebildet / Bedarf)
    const trainCols = [...new Set([...Object.keys(sum), ...allTrainings()])].filter(t => match(t) || !q)
      .sort((a, c) => ((sum[c] ? sum[c].need : 0) - (sum[a] ? sum[a].need : 0)) || a.localeCompare(c, 'de'));
    const haveAt = (bid, t) => { const per = bld.personals.get(bid); return per ? Object.entries(per.trainings).filter(([x]) => sameTraining(x, t)).reduce((s2, [, n]) => s2 + n, 0) : 0; };
    const needAt = (bid, t) => needRows.filter(r => r.b.id === bid && sameTraining(r.tName, t)).reduce((s2, r) => s2 + r.need, 0);
    const mStations = state.buildings.filter(b => bld.personals.has(b.id) && !SCHOOL_TYPES.has(b.building_type))
      .sort((a, c) => String(a.caption).localeCompare(String(c.caption), 'de'));
    const matrixRows = mStations.filter(b => !q || match(b.caption) || trainCols.length).map(b => {
      const cells = trainCols.map(t => {
        const h = haveAt(b.id, t), n = needAt(b.id, t);
        if (!h && !n) return '<td class="lst-m-none">·</td>';
        const cls = !n ? '' : h >= n ? 'lst-m-ok' : h >= Math.ceil(n / 2) ? 'lst-m-low' : 'lst-m-miss';
        return `<td class="${cls}" title="${esc(String(b.caption).trim())} – ${esc(t)}: ${h} ausgebildet${n ? ', Bedarf ' + n : ''}">${h}${n ? `<small class="lst-muted">/${n}</small>` : ''}</td>`;
      }).join('');
      return `<tr><td><span class="lst-b-name" data-lst-bopen="${b.id}">${esc(String(b.caption).trim())}</span></td>${cells}</tr>`;
    }).join('');
    const matrixHead = trainCols.map(t => { const c = courseFor(t); return `<th class="lst-nosort">${esc(t)}${c ? `<small>${c.days} Tg.</small>` : ''}</th>`; }).join('');

    // Am sinnvollsten ausbilden
    const freeUntrained = (bid, t) => bld.persons.filter(p2 => p2.bid === bid && !p2.fixed && personStatus(p2.status) === 'free' && !p2.trainings.some(x => sameTraining(x, t)))
      .sort((a, c) => a.trainings.length - c.trainings.length);
    const todo = [];
    needRows.forEach(r => {
      const miss = r.need - r.have;
      if (miss > 0) todo.push({ prio: 1, b: r.b, t: r.tName, miss, why: `${r.veh.join(', ')} nicht voll besetzbar (${r.have}/${r.need})` });
    });
    Object.entries(sum).forEach(([t, x]) => {
      const at = mStations.filter(b => haveAt(b.id, t) > 0);
      if (x.need > 0 && at.length === 1 && !todo.some(d => sameTraining(d.t, t))) {
        todo.push({ prio: 2, b: null, t, miss: 0, why: `nur in ${esc(String(at[0].caption).trim())} vorhanden – fällt die Wache aus, fehlt der Lehrgang überall` });
      }
    });
    todo.sort((a, c) => a.prio - c.prio || c.miss - a.miss);
    const todoRows = todo.filter(d => match(d.t) || (d.b && match(d.b.caption))).slice(0, 15).map(d => {
      const c = courseFor(d.t);
      const cands = d.b ? freeUntrained(d.b.id, d.t).slice(0, Math.min(10, Math.max(d.miss, 2))) : [];
      return `<tr><td>${d.prio === 1 ? '<span class="lst-warn">fehlt</span>' : '<span class="lst-m-low">Risiko</span>'}</td>
        <td><b>${esc(d.t)}</b>${c ? `<br><small class="lst-muted">${c.days} Tage · <a data-lst-bopen="${c.schoolId}">${esc(c.school)}</a></small>` : ''}</td>
        <td>${d.b ? `<span class="lst-b-name" data-lst-bopen="${d.b.id}">${esc(String(d.b.caption).trim())}</span>` : '<span class="lst-muted">andere Wache wählen</span>'}</td>
        <td><small>${d.why}</small></td>
        <td>${cands.length ? cands.map(p2 => `<span class="lst-chip">${esc(p2.name)}</span>`).join('') : '<span class="lst-muted">–</span>'}</td></tr>`;
    }).join('');

    const age = Math.round((Date.now() - bld.personalsAt) / 60000);
    return `<div class="lst-b-tiles">${schoolHtml}
        <div class="lst-b-tile"><b>${inSchool.reduce((s, x) => s + x.n, 0)}</b><small>Personen gerade im Lehrgang${inSchool.length ? ': ' +
          inSchool.map(x => `<a data-lst-bopen="${x.b.id}">${esc(String(x.b.caption).trim())}</a> (${x.n})`).join(', ') : ''}</small></div>
        <div class="lst-b-tile"><b>${age} min</b><small>seit dem Einlesen · <a data-lst-bpers="1">neu einlesen</a></small></div></div>
      <div class="lst-b-body">
        <h3>Am sinnvollsten ausbilden</h3>
        <table><thead><tr><th class="lst-nosort"></th><th class="lst-nosort">Lehrgang</th><th class="lst-nosort">Wache</th><th class="lst-nosort">Warum</th>
          <th class="lst-nosort">Vorschlag (frei, ohne festes Fahrzeug)</th></tr></thead>
        <tbody>${todoRows || '<tr><td colspan="5">Alles gut besetzt – kein dringender Lehrgang. 👍</td></tr>'}</tbody></table>
        <h3>Fähigkeiten je Wache</h3>
        <div style="overflow-x:auto"><table class="lst-matrix"><thead><tr><th class="lst-nosort">Wache</th>${matrixHead}</tr></thead>
        <tbody>${matrixRows || '<tr><td>–</td></tr>'}</tbody></table></div>
        <p class="lst-muted">Zahl = ausgebildete Personen, „/n“ = Bedarf der Fahrzeuge mit diesem Lehrgang an der Wache. Grün = reicht, orange = mindestens die Hälfte, rot = weniger.</p>
        <h3>Lehrgänge gesamt</h3>
        <table><thead><tr><th class="lst-nosort">Lehrgang</th><th class="lst-nosort">Wachen</th><th class="lst-nosort">Bedarf</th><th class="lst-nosort">Ausgebildet</th><th class="lst-nosort">Status</th></tr></thead>
        <tbody>${sumRows || '<tr><td colspan="5">Keine Fahrzeuge mit Lehrgangspflicht.</td></tr>'}</tbody></table>
        <h3>Je Wache</h3>
        <table><thead><tr><th class="lst-nosort">Wache</th><th class="lst-nosort">Lehrgang</th><th class="lst-nosort">Fahrzeuge</th><th class="lst-nosort">Ausgebildet / Bedarf</th></tr></thead>
        <tbody>${detRows || '<tr><td colspan="4">–</td></tr>'}</tbody></table>
        <h3>Kaufberater: Fahrzeuge mit Lehrgang</h3>
        <table><thead><tr><th class="lst-nosort">Fahrzeug</th><th class="lst-nosort">Lehrgang</th><th class="lst-nosort">Besatzung</th>
          <th class="lst-nosort">Sofort kaufbar (Stellplatz frei)</th><th class="lst-nosort">Erst Wache ausbauen</th></tr></thead>
        <tbody>${adviceRows || '<tr><td colspan="5">Keine Wache hat gerade genug freie Ausgebildete für ein weiteres Lehrgangsfahrzeug.</td></tr>'}</tbody></table>
        <p class="lst-muted">„frei“ = Ausgebildete, die nicht schon für ein vorhandenes Fahrzeug mit diesem Lehrgang gebraucht werden. Kleinwachen können nicht jedes Fahrzeug aufnehmen.</p>
        <h3>Ausgebildet ohne passendes Fahrzeug an der Wache</h3>
        <table><thead><tr><th class="lst-nosort">Wache</th><th class="lst-nosort">Ausbildung</th><th class="lst-nosort">Personen</th></tr></thead>
        <tbody>${spareRows || '<tr><td colspan="3">–</td></tr>'}</tbody></table>
        <p class="lst-muted">Bedarf = volle Besatzung der Fahrzeuge mit Lehrgangspflicht (laut Fahrzeugmarkt). Lehrgänge startest du in der Schule – Klick auf den Schulnamen oben.</p>
      </div>`;
  }

  bldView.addEventListener('click', e => {
    const t = e.target.closest('[data-lst-btab],[data-lst-bfilter],[data-lst-bsort],[data-lst-bopen],[data-lst-breload],[data-lst-bpers],[data-lst-market],[data-lst-station-personal]');
    if (!t) return;
    e.preventDefault();
    if (t.dataset.lstBtab) {
      bld.tab = t.dataset.lstBtab;
      renderBuildingsView();
      if (bld.tab === 'personal' && bld.pStation) loadStationPersonal(bld.pStation);
      if (bld.tab === 'ausbau') { loadCredits(); loadVehicles(); }
    } else if (t.dataset.lstBfilter) { bld.filter = t.dataset.lstBfilter; renderBuildingsView(); }
    else if (t.dataset.lstBsort) {
      const k = t.dataset.lstBsort;
      bld.sort = { key: k, dir: bld.sort.key === k ? -bld.sort.dir : 1 };
      renderBuildingsView();
    } else if (t.dataset.lstBopen) {
      if (typeof window.lightboxOpen === 'function') window.lightboxOpen('/buildings/' + t.dataset.lstBopen);
    } else if (t.dataset.lstMarket) {
      if (typeof window.lightboxOpen === 'function') window.lightboxOpen('/buildings/' + t.dataset.lstMarket + '/vehicles/new');
    } else if (t.dataset.lstBreload) {
      if (bld.reloading) return;
      bld.reloading = true; renderBuildingsView();
      Promise.all([loadBuildings(true), loadVehicles(), loadVehicleMeta(true)]).finally(() => {
        bld.reloading = false;
        renderBuildingsView();
        if (bld.tab === 'personal' && bld.pStation) loadStationPersonal(bld.pStation, true);
      });
    } else if (t.dataset.lstBpers) {
      if (bld.tab === 'personal' && bld.pStation) {
        loadStationPersonal(bld.pStation, stationPersonalsAt.has(Number(bld.pStation)));
        renderBuildingsView();
      } else loadPersonals(!!bld.personalsAt);
    } else if (t.dataset.lstStationPersonal) {
      bld.tab = 'personal';
      bld.pStation = t.dataset.lstStationPersonal;
      bld.search = '';
      loadStationPersonal(bld.pStation);
      renderBuildingsView();
    }
  });
  bldView.addEventListener('input', e => {
    if (e.target.id === 'lst-b-search') { bld.search = e.target.value; renderBuildingsView(); }
  });
  bldView.addEventListener('change', e => {
    if (e.target.id === 'lst-p-training') { bld.pTraining = e.target.value; renderBuildingsView(); }
    else if (e.target.id === 'lst-p-station') {
      bld.pStation = e.target.value;
      if (bld.pStation) loadStationPersonal(bld.pStation);
      renderBuildingsView();
    }
  });

  const scheduleBldRender = throttleRaf(renderBuildingsView);
  // Sprechwünsche rechts in der Funkleiste: eigene Fahrzeuge im Status 5, ältester zuerst. Live über den Spiel-Funk, alle 20 s Abgleich.
  const swColActive = () => state.mode === 'dispo' || state.mode === 'einzel';
  let swColHtml = '';
  function renderSwCol() {
    if (!swColActive()) return;
    const ro = document.getElementById('radio_outer');
    if (!ro) return;
    let col = document.getElementById('lst-sw-col');
    if (!col) {
      col = document.createElement('div');
      col.id = 'lst-sw-col';
      col.innerHTML = '<div class="lst-sw-head"></div><div class="lst-sw-list"></div>';
      ro.appendChild(col);
      swColHtml = '';
      col.addEventListener('click', e => {
        if (e.target.closest('[data-lst-sw-ziel]')) { e.stopPropagation(); openSprechBox(); return; }
        const row = e.target.closest('.lst-sw-row');
        if (!row || typeof window.lightboxOpen !== 'function') return;
        window.lightboxOpen(row.dataset.mid ? '/missions/' + row.dataset.mid : '/vehicles/' + row.dataset.vid);
      });
    }
    const now = Date.now();
    const rows = [];
    state.vehicles.forEach((v, vid) => { if (v.fms === 5) rows.push({ vid, caption: v.caption, mid: state.sprech.get(vid) || v.mission || null, since: v.since || now }); });
    rows.sort((a, b) => a.since - b.since);
    const html = `${rows.length}|` + (rows.map(r => {
      const mins = Math.max(0, Math.floor((now - r.since) / 60000));
      return `<div class="lst-sw-row${mins >= 5 ? ' lst-sw-old' : ''}" data-vid="${r.vid}"${r.mid ? ` data-mid="${esc(r.mid)}"` : ''} title="Klick: ${r.mid ? 'Einsatz' : 'Fahrzeug'} öffnen">
        <b>${esc(r.caption)}</b><span class="lst-sw-m">${r.mid ? esc(missionCaption(r.mid)) : 'ohne Einsatz'}</span><small>${mins < 1 ? 'neu' : mins + ' Min.'}</small>
        <button type="button" data-lst-sw-ziel="1" title="Transportziel wählen (Krankenhaus)">Ziel</button></div>`;
    }).join('') || '<div class="lst-sw-empty">Keine Sprechwünsche</div>');
    if (html === swColHtml) return;
    swColHtml = html;
    col.classList.toggle('lst-sw-has', rows.length > 0);
    col.querySelector('.lst-sw-head').textContent = `📻 Sprechwünsche (${rows.length})`;
    col.querySelector('.lst-sw-list').innerHTML = html.slice(html.indexOf('|') + 1);
  }


  function renderAll() { renderCounts(); renderStations(); renderSwCol(); if (bldVisible() && bld.tab === 'gebaeude') scheduleBldRender(); }
  const scheduleRender = throttleRaf(renderAll);

  // ===========================================================================
  // Einsatzliste: Credits, "fehlt"-Markierung, neue Einsätze
  // ===========================================================================
  const seenMissions = new Set();
  let listReady = false;

  function enhanceEntry(entry) {
    if (!entry.dataset.lstDone) {
      entry.dataset.lstDone = '1';
      const heading = entry.querySelector('.panel-heading');
      if (heading) {
        const credits = entryCredits(entry);
        const soon = document.createElement('span');
        soon.className = 'lst-soon-badge';
        soon.textContent = 'BEGINNT GLEICH';
        heading.insertBefore(soon, heading.firstChild);
        const miss = document.createElement('span');
        miss.className = 'lst-missing-badge';
        miss.textContent = 'FEHLT';
        heading.insertBefore(miss, heading.firstChild);
        const tg = document.createElement('span');
        tg.className = 'lst-entry-toggle';
        tg.dataset.lstEntrytoggle = '1';
        tg.title = 'Einsatz auf-/zuklappen (fehlende Fahrzeuge, Patienten, Anfahrt)';
        heading.insertBefore(tg, heading.firstChild);
        const sw = document.createElement('span');
        sw.className = 'lst-sw-badge';
        sw.textContent = 'SPRECHWUNSCH';
        heading.insertBefore(sw, heading.firstChild);
        if (credits > 0) {
          const c = document.createElement('span');
          c.className = 'lst-credits';
          c.textContent = fmtNum(credits) + ' Cr';
          heading.insertBefore(c, heading.firstChild);
        }
      }
    }
    const id = entry.getAttribute('mission_id');
    const collapsed = id ? (entryOpen.has(id) ? !entryOpen.get(id) : CFG.missionsCollapsed) : false;
    entry.classList.toggle('lst-collapsed', collapsed);
    const tgl = entry.querySelector('.lst-entry-toggle');
    if (tgl) { const t = collapsed ? '▸' : '▾'; if (tgl.textContent !== t) tgl.textContent = t; }
    updateReinforcementBadge(entry, id);
  }

  // Reihenfolge: Sprechwunsch (-2) vor neuen Einsätzen ohne Fahrzeuge (-1) vor dem Rest (0, Spiel-Sortierung)
  function prioritize(entry, sprechMissions) {
    const id = entry.getAttribute('mission_id');
    const sw = !!id && sprechMissions.has(id);
    const isNew = !!entry.querySelector('.mission_panel_red') || entry.classList.contains('lst-soon');
    entry.classList.toggle('lst-sw', sw);
    const order = sw ? '-2' : (isNew ? '-1' : '');
    if (entry.style.order !== order) entry.style.order = order;
  }

  let sweepPending = false;
  let fullSweepPending = false;
  const dirtyMissions = new Set();
  function scheduleSweep(ids) {
    if (ids) ids.forEach(id => dirtyMissions.add(id));
    else fullSweepPending = true;
    if (sweepPending || (!fullSweepPending && !dirtyMissions.size)) return;
    sweepPending = true;
    requestAnimationFrame(() => {
      const full = fullSweepPending;
      const entries = [...dirtyMissions].map(id => document.getElementById('mission_' + id)).filter(Boolean);
      fullSweepPending = sweepPending = false;
      dirtyMissions.clear();
      if (full || entries.length) sweepMissionList(full ? null : entries);
    });
  }

  let vehicleReloadTimer = null;
  function scheduleVehicleReload() {
    clearTimeout(vehicleReloadTimer);
    vehicleReloadTimer = setTimeout(loadVehicles, 2000);
  }

  // Wecker: geplante Einsätze kurz vor Beginn hervorheben und einmal melden
  const wokenUp = new Set();
  function checkPlanned(entry, id) {
    const cd = id && document.getElementById('mission_overview_countdown_' + id);
    const left = cd ? Number(cd.getAttribute('timeleft')) || 0 : 0;
    const soon = left > 0 && left <= CFG.plannedAlarmMs;
    entry.classList.toggle('lst-soon', soon);
    if (soon && !wokenUp.has(id)) {
      wokenUp.add(id);
      if (listReady) notify('wecker', { title: 'Geplanter Einsatz beginnt gleich', body: missionCaption(id), missionId: id });
    }
  }

  function missionCaption(id) {
    const c = document.getElementById('mission_caption_' + id);
    return c ? c.textContent.replace(/\s+/g, ' ').replace(/,\s*$/, '').trim() : 'Einsatz ' + id;
  }
  // Eigene Einsätze, die aus der Liste verschwinden = abgeschlossen (für die Tageszusammenfassung der PC-App)
  let ownOpen = new Set();
  function trackDone() {
    const now = new Set([...document.querySelectorAll('#mission_list ' + LIVE_ENTRY)].map(e => e.getAttribute('mission_id')).filter(Boolean));
    // Das Spiel öffnet einen beendeten Einsatz manchmal nach 1 s wieder – deshalb erst nach 3 s als erledigt zählen
    if (listReady) ownOpen.forEach(id => { if (!now.has(id)) setTimeout(() => { if (!ownOpen.has(id)) appStat('done'); }, 3000); });
    ownOpen = now;
  }

  let lastFullSweep = 0;
  function sweepMissionList(entries = null) {
    const started = diagnosticsOn ? performance.now() : 0;
    if (!entries) {
      lastFullSweep = Date.now();
      trackDone();
      renderCounts(true);
    }
    const sprechMissions = new Set(state.sprech.values());
    if (!entries && enrouteOpen.size) {
      enrouteOpen.forEach((_, mid) => { if (!document.getElementById('mission_' + mid)) enrouteOpen.delete(mid); });
    }
    if (!entries && entryOpen.size) {
      entryOpen.forEach((_, mid) => { if (!document.getElementById('mission_' + mid)) entryOpen.delete(mid); });
    }
    (entries || document.querySelectorAll('.missionSideBarEntry')).forEach(entry => {
      enhanceEntry(entry);
      const id = entry.getAttribute('mission_id');
      checkPlanned(entry, id);
      prioritize(entry, sprechMissions);
      renderEnroute(entry, id);
      applyOpenFilter(entry, id, sprechMissions);
      if (!id || seenMissions.has(id)) return;
      seenMissions.add(id);
      if (!listReady) return;
      // Neuer Einsatz
      entry.classList.add('lst-new');
      applyOpenFilter(entry, id, sprechMissions);
      setTimeout(() => { entry.classList.remove('lst-new'); scheduleSweep([id]); }, CFG.newMissionFlashMs);
      const list = entry.closest('[id^="mission_list"]');
      const kind = list && LIST_SOUND[list.id];
      if (kind) notify(kind, { title: kind === 'notfall' ? 'Neuer Einsatz' : (kind === 'ktp' ? 'Neuer Krankentransport' : 'Neuer Verbandseinsatz'), body: missionCaption(id), missionId: id });
      if (list && list.id === 'mission_list') appStat('new');
    });
    updateOpenFilterBar();
    if (diagnosticsOn) recordDiagnostic(entries ? 'partial' : 'full', performance.now() - started);
  }

  // ---------------------------------------------------------------------------
  // Umschalter "Nur offene" (v1.12): blendet Einsätze aus, bei denen gerade nichts zu tun ist
  // (alles unterwegs/vor Ort, nichts fehlt). Sichtbar bleiben: rot (nichts alarmiert), FEHLT,
  // offene Patientenforderung, Sprechwunsch, geplanter Einsatz kurz vor Beginn, neue Einsätze.
  // ---------------------------------------------------------------------------
  const OPEN_FILTER_KEY = 'lst-onlyopen';
  let onlyOpen = safeGet(OPEN_FILTER_KEY) !== '0';
  let onlyReinforcements = safeGet('lst-only-reinforcements') === '1';
  let hiddenCount = 0;
  function needsAction(entry, id, sprechMissions) {
    if (entry.querySelector('.mission_panel_red, [class*="mission_panel_red"]')) return true;
    if (entry.classList.contains('lst-missing') || entry.classList.contains('lst-soon') || entry.classList.contains('lst-new')) return true;
    if (id && sprechMissions.has(id)) return true;
    const pat = [...entry.querySelectorAll('.mission_patient .alert-danger, .mission_patient .alert')].some(a => /benötigen/i.test(a.textContent));
    if (pat) return true;
    return false;
  }
  function applyOpenFilter(entry, id, sprechMissions) {
    const hide = onlyReinforcements ? !entry.classList.contains('lst-missing') : onlyOpen && !needsAction(entry, id, sprechMissions);
    if (entry.classList.contains('lst-hidden-done') === hide) return;
    entry.classList.toggle('lst-hidden-done', hide);
  }
  function updateOpenFilterBar() {
    const body = document.getElementById('missions-panel-body');
    if (!body) return;
    hiddenCount = onlyOpen || onlyReinforcements ? body.querySelectorAll(LIVE_ENTRY + '.lst-hidden-done').length : 0;
    let bar = document.getElementById('lst-openfilter');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'lst-openfilter';
      body.insertBefore(bar, body.firstChild);
      bar.innerHTML = `<button type="button" data-lst-onlyopen="1"
        title="Nur Einsätze zeigen, bei denen etwas zu tun ist">Nur offene</button>
        <button type="button" data-lst-reinforcements title="Zeigt Nachforderungen, die noch durch Alarmieren gedeckt werden müssen">Nachforderung offen</button>
        <button type="button" data-lst-show-all title="Wieder alle Einsätze zeigen" hidden></button>`;
    }
    const sync = (selector, active) => {
      const button = bar.querySelector(selector);
      button.classList.toggle('lst-on', active);
      if (button.getAttribute('aria-pressed') !== String(active)) button.setAttribute('aria-pressed', String(active));
    };
    sync('[data-lst-onlyopen]', onlyOpen && !onlyReinforcements);
    sync('[data-lst-reinforcements]', onlyReinforcements);
    const all = bar.querySelector('[data-lst-show-all]');
    all.hidden = !hiddenCount;
    const label = hiddenCount + ' ausgeblendet';
    if (all.textContent !== label) all.textContent = label;
  }
  function setMissionFilter(action) {
    const openWasActive = onlyOpen && !onlyReinforcements;
    const reinforcementsWereActive = onlyReinforcements;
    onlyOpen = action === 'open' && !openWasActive;
    onlyReinforcements = action === 'reinforcements' && !reinforcementsWereActive;
    safeSet(OPEN_FILTER_KEY, onlyOpen ? '1' : '0');
    safeSet('lst-only-reinforcements', onlyReinforcements ? '1' : '0');
    const sprechMissions = new Set(state.sprech.values());
    document.querySelectorAll('.missionSideBarEntry').forEach(entry => {
      applyOpenFilter(entry, entry.getAttribute('mission_id'), sprechMissions);
    });
    updateOpenFilterBar();
  }
  document.addEventListener('click', e => {
    const t = e.target.closest?.('#lst-openfilter button');
    if (!t) return;
    e.preventDefault(); e.stopPropagation();
    if (t.hasAttribute('data-lst-reinforcements')) setMissionFilter('reinforcements');
    else if (t.hasAttribute('data-lst-onlyopen')) setMissionFilter('open');
    else setMissionFilter('all');
  }, true);

  // ---------------------------------------------------------------------------
  // Anfahrt (v1.9.4): Zeile "x unterwegs · y vor Ort" und Abgleich mit "Fehlende Fahrzeuge".
  // Das Spiel zieht Fahrzeuge auf Anfahrt bei "Fehlende Fahrzeuge" NICHT ab – erst bei Ankunft.
  // Zählung aus state.vehicles (eigene Fahrzeuge, live über den Funk). Für Einsätze mit
  // fehlenden Fahrzeugen wird die Einsatzseite gelesen: Typ + Ankunftszeit (auch Verbandsfahrzeuge).
  // ---------------------------------------------------------------------------
  const enrouteCache = new Map(); // Einsatz-ID -> { sig, at, list:[{vid,type,caption,arrive,later,from}] }
  const enrouteQueue = [];
  document.addEventListener('click', e => {
    const t = e.target.closest && e.target.closest('[data-lst-entrytoggle]');
    if (!t) return;
    e.preventDefault(); e.stopPropagation();
    const entry = t.closest('.missionSideBarEntry');
    const id = entry && entry.getAttribute('mission_id');
    if (!id) return;
    entryOpen.set(id, entry.classList.contains('lst-collapsed'));
    enhanceEntry(entry);
    renderEnroute(entry, id);
  }, true);
  document.addEventListener('click', e => {
    const t = e.target.closest && e.target.closest('[data-lst-ertoggle]');
    if (!t) return;
    e.preventDefault(); e.stopPropagation();
    const id = t.dataset.lstErtoggle;
    const entry = t.closest('.missionSideBarEntry');
    const isOpen = t.querySelector('.lst-er-arrow') && t.querySelector('.lst-er-arrow').textContent === '▾';
    enrouteOpen.set(id, !isOpen);
    if (entry) renderEnroute(entry, id);
  }, true);
  let enrouteBusy = false;

  // Fahrzeuge einmal pro Durchlauf nach Einsatz gruppieren (statt je Einsatz alle Fahrzeuge zu durchsuchen)
  let missionIndex = null;
  function buildMissionIndex() {
    missionIndex = new Map();
    state.vehicles.forEach((v, vid) => updateMissionIndex(vid, null, v));
    return missionIndex;
  }
  function updateMissionIndex(vid, previousMission, v) {
    if (!missionIndex) return;
    if (previousMission) {
      const entry = missionIndex.get(previousMission);
      if (entry) {
        entry.drive.delete(vid);
        entry.scene.delete(vid);
        if (!entry.drive.size && !entry.scene.size) missionIndex.delete(previousMission);
      }
    }
    if (!v?.mission || (v.fms !== 3 && v.fms !== 4)) return;
    let entry = missionIndex.get(v.mission);
    if (!entry) {
      entry = { drive: new Map(), scene: new Set() };
      missionIndex.set(v.mission, entry);
    }
    if (v.fms === 3) entry.drive.set(vid, { vid: String(vid), type: v.type, caption: v.caption, arrive: 0 });
    else entry.scene.add(vid);
  }
  function ownAtMission(id) {
    const e = (missionIndex || buildMissionIndex()).get(id);
    return e ? { drive: [...e.drive.values()], scene: [...e.scene] } : { drive: [], scene: [] };
  }

  function vehicleRequirementRows(text) {
    return text.split(/,\s*(?=\d+\s*[x×]?\s)/i).map(row => {
      const match = row.trim().replace(/\.$/, '').match(/^(\d+)\s*[x×]?\s+(.+)$/i);
      if (!match || !Number.isSafeInteger(Number(match[1])) || Number(match[1]) < 1) return null;
      const label = match[2].trim();
      const paren = (label.match(/\(([^)]+)\)/) || [])[1] || '';
      const rule = REQ_RULES.find(r => r.re.test(label)) || (paren && REQ_RULES.find(r => r.re.test(paren.trim()))) || null;
      return { n: Number(match[1]), label, rule };
    });
  }

  function matchIncomingVehicles(needs, vehicles) {
    // Jedes Fahrzeug darf nur eine Anforderung decken. Flexible Fahrzeuge
    // können bei Bedarf einem anderen Bedarf zugeordnet werden.
    const candidates = [...new Map(vehicles.filter(v => v.type != null).map(v => [String(v.vid), v])).values()]
      .sort((a, b) => (a.arrive || Infinity) - (b.arrive || Infinity));
    const attrs = candidates.map(v => attrsWithVt(v.type));
    const fits = needs.map(need => need?.rule ? attrs.flatMap((a, i) => hasAny(a, need.rule.attrs) ? [i] : []) : []);
    const assigned = new Map();
    function findVehicle(slot, seen) {
      for (const i of fits[slot.need]) {
        if (seen.has(i)) continue;
        seen.add(i);
        if (!assigned.has(i) || findVehicle(assigned.get(i), seen)) {
          assigned.set(i, slot);
          return true;
        }
      }
      return false;
    }
    needs.forEach((need, index) => {
      for (let n = 0; n < Math.min(need?.n || 0, fits[index].length); n++) {
        if (!findVehicle({ need: index }, new Set())) break;
      }
    });
    const matches = needs.map(() => []);
    assigned.forEach((slot, i) => matches[slot.need].push(candidates[i]));
    return matches;
  }

  function coveredOnRoute(text, drive) {
    if (!drive.length) return false;
    const match = text.match(/^Fehlende Fahrzeuge:\s*(.+)$/i);
    // Personal, Wasser, Material und unlesbare Zusatzanforderungen bleiben offen.
    if (!match || /:|\bfehlend(?:e[smnr]?|er)|\bfehlt\b/i.test(match[1])) return false;
    const needs = vehicleRequirementRows(match[1]);
    if (needs.some(need => !need?.rule) || needs.reduce((sum, need) => sum + need.n, 0) > drive.length) return false;
    return matchIncomingVehicles(needs, drive).every((list, i) => list.length === needs[i].n);
  }

  function updateReinforcementBadge(entry, id) {
    const text = id ? document.getElementById('mission_missing_' + id)?.textContent.replace(/\s+/g, ' ').trim() || '' : '';
    const covered = /^Fehlende Fahrzeuge:/i.test(text) && coveredOnRoute(text, incomingForMission(id).drive);
    entry.classList.toggle('lst-missing', !!text && !covered);
    entry.classList.toggle('lst-covered-on-route', covered);
    const badge = entry.querySelector('.lst-missing-badge');
    if (badge) {
      const label = covered ? 'ANFAHRT' : 'FEHLT';
      const title = covered ? 'Die angeforderten Fahrzeuge sind bereits auf Anfahrt. ' + text : text;
      if (badge.textContent !== label) badge.textContent = label;
      if (badge.title !== title) badge.title = title;
    }
  }

  function parseMissingVehicles(txt) {
    const m = String(txt || '').replace(/\s+/g, ' ').match(/Fehlende Fahrzeuge:\s*(.+?)(?=Fehlendes Personal:|Uns fehlt:|Fehlende |$)/i);
    if (!m) return [];
    return vehicleRequirementRows(m[1]).filter(Boolean);
  }

  function attrsWithVt(t) {
    const base = attrsOfType(t);
    return base ? Object.assign({}, base, { ['vt_' + t]: 1 }) : { ['vt_' + t]: 1 };
  }

  function fmtEta(ms) {
    if (!ms) return '';
    const s = Math.round((ms - Date.now()) / 1000);
    if (s <= 30) return 'gleich da';
    return 'in ' + Math.max(1, Math.round(s / 60)) + ' Min.';
  }

  function queueEnrouteFetch(id) {
    if (isSecondaryWindow() || enrouteQueue.includes(id)) return;
    enrouteQueue.push(id);
    if (!enrouteBusy) runEnrouteQueue();
  }

  async function runEnrouteQueue() {
    enrouteBusy = true;
    while (enrouteQueue.length) {
      const id = enrouteQueue.shift();
      const sig = ownAtMission(id).drive.map(d => d.vid).sort().join(',');
      try {
        const res = await fetch('/missions/' + id, { credentials: 'same-origin' });
        if (res.ok) {
          const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
          const html = doc.documentElement.innerHTML;
          // Zeilen von Fahrzeugen, die erst nach ihrem laufenden Einsatz kommen, haben keine id="vehicle_row_…"
          const list = [...doc.querySelectorAll('#mission_vehicle_driving tbody tr')].map(tr => {
            const a = tr.querySelector('a[vehicle_type_id][href^="/vehicles/"]') || tr.querySelector('a[vehicle_type_id]');
            const hm = a && /\/vehicles\/(\d+)/.exec(a.getAttribute('href') || '');
            const vid = tr.id && tr.id.startsWith('vehicle_row_') ? tr.id.replace('vehicle_row_', '') : (hm ? hm[1] : '');
            if (!vid) return null;
            const t = new RegExp('registerVehicleTimer\\(\\s*' + vid + '\\s*,\\s*\\d+\\s*,\\s*(\\d+)').exec(html);
            const fmsEl = tr.querySelector('.building_list_fms');
            const fm = fmsEl && /building_list_fms_(\d+)/.exec(fmsEl.className);
            const fms = fm ? Number(fm[1]) : 3;
            // Status ≠ 3: Fahrzeug ist noch in einem anderen Einsatz und kommt danach (Spalte nennt den Einsatz)
            const from = fms !== 3 ? (tr.querySelector('td a[href^="/missions/"]') || tr.cells[3] || null) : null;
            return { vid, type: a ? Number(a.getAttribute('vehicle_type_id')) : null, caption: a ? a.textContent.trim() : '', arrive: t && fms === 3 ? Number(t[1]) : 0,
              later: fms !== 3, from: from ? from.textContent.replace(/\s+/g, ' ').trim().split('Diesen Einsatz')[0].trim() : '' };
          }).filter(Boolean);
          enrouteCache.set(id, { sig, at: Date.now(), list });
          scheduleSweep([id]);
        } else {
          enrouteCache.set(id, { sig, at: Date.now(), list: null });
        }
      } catch (_) {
        enrouteCache.set(id, { sig, at: Date.now(), list: null });
      }
      await new Promise(r => setTimeout(r, 400));
    }
    enrouteBusy = false;
  }

  function incomingForMission(id, requestDetails = false) {
    const own = ownAtMission(id);
    const sig = own.drive.map(d => d.vid).sort().join(',');
    const cached = enrouteCache.get(id);
    const maxAge = Date.now() - (enrouteOpened.get(id) || 0) < 600000 ? 15000 : 60000;
    const fresh = cached && cached.sig === sig && Date.now() - cached.at <= maxAge;
    if (requestDetails && !fresh) queueEnrouteFetch(id);
    if (!fresh || !cached.list) return { drive: own.drive, scene: own.scene, later: [] };

    const changedSince = (d, matches) => {
      const vehicle = state.vehicles.get(Number(d.vid));
      return !!vehicle && (vehicle.radioAt || 0) > cached.at && !matches(vehicle);
    };
    const drive = new Map();
    for (const d of cached.list) {
      if (!d.later && (!d.arrive || d.arrive > Date.now() - 60000) &&
          !changedSince(d, v => v.mission === id && v.fms === 3)) drive.set(d.vid, d);
    }
    for (const d of own.drive) if (!drive.has(d.vid)) drive.set(d.vid, d);
    const later = cached.list.filter(d => d.later && !drive.has(d.vid))
      .filter(d => { const v = state.vehicles.get(Number(d.vid)); return !v || v.mission !== id || v.fms !== 4; })
      .filter(d => !changedSince(d, v => v.fms === 4 || v.fms === 3 && v.mission !== id));
    return { drive: [...drive.values()], scene: own.scene, later };
  }

  function renderEnroute(entry, id) {
    if (!id || entry.classList.contains('lst-collapsed')) return;
    const missEl = document.getElementById('mission_missing_' + id);
    const needs = missEl ? parseMissingVehicles(missEl.textContent) : [];
    const { drive, scene, later } = incomingForMission(id, needs.length > 0);
    // Eigene Warteschlange des Skripts ("danach hierher")
    Object.keys(queue).forEach(vid => {
      const q = queue[vid];
      if (q.mid !== id || later.some(l => l.vid === vid) || drive.some(d => d.vid === vid)) return;
      const v = state.vehicles.get(Number(vid));
      if (v && v.mission === id) return; // schon unterwegs/vor Ort hier
      const cap = v && v.mission && document.getElementById('mission_caption_' + v.mission);
      later.push({ vid, type: v ? v.type : null, caption: q.caption || (v && v.caption) || vid, arrive: 0, later: true,
        from: cap ? cap.textContent.replace(/\s+/g, ' ').trim().replace(/,.*$/, '') : '' });
    });
    let html = '';
    const tally = { ok: 0, later: 0, miss: 0 };
    let rowsHtml = '';
    let rowCount = 0;
    if (needs.length) {
      const incoming = matchIncomingVehicles(needs, drive);
      const laterMatches = matchIncomingVehicles(needs.map((nd, i) => ({ ...nd, n: nd.n - incoming[i].length })), later);
      rowCount = needs.length;
      rowsHtml = needs.map((nd, i) => {
        if (!nd.rule) {
          tally.miss += nd.n;
          return `<div class="lst-er-row lst-er-unk">${nd.n}× ${esc(nd.label)}: ${drive.length ? 'Zuordnung unbekannt' : 'nichts unterwegs'}</div>`;
        }
        const hits = incoming[i];
        const lat = laterMatches[i];
        const all = hits.length + lat.length;
        tally.ok += hits.length; tally.later += lat.length; tally.miss += Math.max(0, nd.n - all);
        const cls = hits.length >= nd.n ? 'lst-er-ok' : all >= nd.n ? 'lst-er-later' : all ? 'lst-er-part' : 'lst-er-none';
        const who = hits.map(h => `${esc(h.caption)}${h.arrive ? ' (' + fmtEta(h.arrive) + ')' : ''}`)
          .concat(lat.map(h => `${esc(h.caption)} (danach${h.from ? ', noch bei ' + esc(h.from) : ''})`)).join(', ');
        const head = hits.length >= nd.n ? `✓ ${nd.n}× ${esc(nd.rule.short)} kommt`
          : all >= nd.n ? `⏭ ${nd.n}× ${esc(nd.rule.short)} kommt ${hits.length ? 'teils ' : ''}nach dem laufenden Einsatz`
          : all ? `◐ ${all} von ${nd.n}× ${esc(nd.rule.short)} kommt – ${nd.n - all} fehlt noch`
          : `✗ ${nd.n}× ${esc(nd.rule.short)} – noch nichts alarmiert`;
        return `<div class="lst-er-row ${cls}">${head}${who ? ': ' + who : ''}</div>`;
      }).join('');
    }
    if (drive.length || scene.length || later.length || rowCount) {
      const parts = [];
      if (drive.length) parts.push(`🚨 ${drive.length} unterwegs`);
      if (scene.length) parts.push(`📍 ${scene.length} vor Ort`);
      if (later.length) parts.push(`⏭ ${later.length} danach`);
      if (rowCount) {
        // Ampel über die fehlenden Fahrzeuge
        const amp = [];
        if (tally.ok) amp.push(`<span class="lst-er-c-ok">✓ ${tally.ok} kommen</span>`);
        if (tally.later) amp.push(`<span class="lst-er-c-later">⏭ ${tally.later} danach</span>`);
        if (tally.miss) amp.push(`<span class="lst-er-c-miss">✗ ${tally.miss} fehlen</span>`);
        if (amp.length) parts.push(amp.join(' · '));
      }
      // Einklappen: ab 3 Zeilen standardmäßig zu, sonst offen; Klick merkt sich den Zustand je Einsatz
      const collapsible = rowCount > 0;
      const open = collapsible ? (enrouteOpen.has(id) ? enrouteOpen.get(id) : rowCount < CFG.enrouteCollapseFrom) : true;
      const arrow = collapsible ? `<span class="lst-er-arrow">${open ? '▾' : '▸'}</span> ` : '';
      const cls = 'lst-er-sum' + (collapsible ? ' lst-er-toggle' : '') + (tally.miss ? ' lst-er-sum-miss' : '');
      html += `<div class="${cls}"${collapsible ? ` data-lst-ertoggle="${id}" title="${open ? 'Einklappen' : 'Details aufklappen'}"` : ''}>${arrow}${parts.join(' · ')}</div>`;
      if (open) html += rowsHtml;
    }
    let box = entry.querySelector('.lst-enroute');
    if (!html) { if (box) box.remove(); return; }
    if (!box) {
      box = document.createElement('div');
      box.className = 'lst-enroute';
      if (missEl && missEl.parentNode) missEl.parentNode.insertBefore(box, missEl.nextSibling);
      else (entry.querySelector('.panel-body') || entry.querySelector('.panel') || entry).appendChild(box);
    }
    if (box.__lstHtml !== html) { box.innerHTML = html; box.__lstHtml = html; }
  }

  const missionsBody = document.getElementById('missions-panel-body');
  if (missionsBody) {
    const updateListTotals = throttleRaf(() => { trackDone(); renderCounts(true); });
    const updateMissionStats = throttleRaf(trackMissions);
    const wrapper = '.lst-enroute,.lst-entry-toggle,.lst-credits,.lst-missing-badge,.lst-soon-badge,.lst-sw-badge,#lst-openfilter';
    const countdown = '[id^="mission_overview_countdown_"],[timeleft]';
    const missionEntry = '.missionSideBarEntry';
    const gameClasses = value => String(value || '').split(/\s+/).filter(c => c && !c.startsWith('lst-')).join(' ');
    new MutationObserver(records => {
      const ids = new Set();
      let structural = false, totalsChanged = false, statusChanged = false;
      for (const record of records) {
        const node = record.target.nodeType === 1 ? record.target : record.target.parentElement;
        if (!node || node.closest(wrapper) || node.closest(countdown)) continue;
        if (record.type === 'attributes') {
          if (record.attributeName === 'class') {
            const before = gameClasses(record.oldValue).split(' ');
            const after = gameClasses(node.getAttribute('class')).split(' ');
            if (before.join(' ') === after.join(' ')) continue;
            const changed = key => before.includes(key) !== after.includes(key);
            if (changed('mission_deleted')) totalsChanged = true;
            if (changed('mission_panel_yellow') || changed('mission_panel_green')) statusChanged = true;
          }
          if (record.attributeName === 'style' && !node.id.startsWith('mission_missing_')) continue;
          if (record.attributeName === 'data-sortable-by') totalsChanged = true;
        }
        if (record.type === 'childList' &&
            [...record.addedNodes, ...record.removedNodes].every(child => child.nodeType === 1 && child.matches(wrapper))) continue;
        const id = node.closest(missionEntry)?.getAttribute('mission_id');
        if (id) ids.add(id);
        if (record.type === 'childList') {
          const changed = [...record.addedNodes, ...record.removedNodes];
          if (changed.some(child => child.nodeType === 1 && (child.matches(missionEntry) || child.querySelector(missionEntry)))) structural = true;
          if (id && changed.some(child => child.nodeType === 1 &&
              (child.matches('.mission_panel_yellow,.mission_panel_green') || child.querySelector('.mission_panel_yellow,.mission_panel_green')))) statusChanged = true;
        }
      }
      if (structural || ids.size) scheduleSweep(structural ? null : ids);
      if (totalsChanged && !structural) updateListTotals();
      if (structural || totalsChanged || statusChanged) updateMissionStats();
    }).observe(missionsBody, { childList: true, subtree: true, characterData: true,
      attributes: true, attributeFilter: ['class', 'style', 'data-sortable-by'], attributeOldValue: true });
  }


  // ===========================================================================
  // v1.9 – Wartezeit, Erinnerungen, Zuweisungs-Assistent, Statistik, Abdeckung
  // ===========================================================================

  // ---------- Statistik: Daten sammeln (nur im Hauptfenster, sonst doppelt) ----------
  const STATS_KEY = 'lst-stats';
  const stats = loadJson(STATS_KEY, null) || { credits: [], missions: [], alarms: {} };
  const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  // Nur eigene Änderungen auf den jeweils letzten Speicherstand anwenden.
  const pendingStats = { credits: [], missions: [], alarms: [] };
  let statsDirty = false;
  function saveStats() {
    if (!statsDirty) return;
    let next;
    try {
      next = JSON.parse(localStorage.getItem(STATS_KEY)) || { credits: [], missions: [], alarms: {} };
      const cut = Date.now() - CFG.statsKeepDays * 86400000;
      next.credits = next.credits.concat(pendingStats.credits).filter(c => c[0] >= cut).sort((a, b) => a[0] - b[0]);
      next.missions = next.missions.concat(pendingStats.missions).filter(m => m[0] >= cut).sort((a, b) => a[0] - b[0]).slice(-5000);
      for (const [day, bid] of pendingStats.alarms) {
        const counts = next.alarms[day] || (next.alarms[day] = {});
        counts[bid] = (counts[bid] || 0) + 1;
      }
      const cutDay = dayKey(new Date(cut));
      Object.keys(next.alarms).forEach(k => { if (k < cutDay) delete next.alarms[k]; });
      if (!safeSet(STATS_KEY, JSON.stringify(next))) throw new Error('Speicher nicht verfügbar');
    } catch (err) {
      console.warn('[LSS] Statistik wird später erneut gespeichert', err);
      return;
    }
    Object.assign(stats, next);
    for (const entries of Object.values(pendingStats)) entries.length = 0;
    statsDirty = false;
  }
  function scheduleStatsSave() {
    if (statsDirty && navigator.locks) navigator.locks.request(STATS_KEY, saveStats).catch(() => saveStats());
    else saveStats();
  }
  setInterval(scheduleStatsSave, 30000);
  window.addEventListener('pagehide', saveStats);
  window.addEventListener('beforeunload', saveStats);

  async function sampleCredits() {
    if (!PRIMARY_MODES.includes(state.mode)) return;
    try {
      const c = (await readGameApi('credits', 30000)).data;
      if (c && c.credits_user_total !== undefined) {
        const sample = [Date.now(), Number(c.credits_user_total)];
        stats.credits.push(sample);
        pendingStats.credits.push(sample);
        statsDirty = true;
      }
    } catch (_) { /* egal */ }
  }
  setInterval(sampleCredits, 5 * 60000);
  setTimeout(sampleCredits, 10000);

  function statsAlarm(bid) {
    if (!bid || !PRIMARY_MODES.includes(state.mode)) return;
    const k = dayKey();
    pendingStats.alarms.push([k, bid]);
    stats.alarms[k] = stats.alarms[k] || {};
    stats.alarms[k][bid] = (stats.alarms[k][bid] || 0) + 1;
    statsDirty = true;
  }

  // Erledigte eigene Einsätze: verschwindet ein Einsatz aus der eigenen Liste, wird er mit Ø-Credits gezählt
  const ownMissions = new Map(); // id -> { caption, credits, seen }
  function trackMissions() {
    if (!PRIMARY_MODES.includes(state.mode) || !listReady) return;
    const now = new Set();
    OWN_LISTS.forEach(lid => {
      const el = document.getElementById(lid);
      if (!el) return;
      el.querySelectorAll(LIVE_ENTRY).forEach(e => {
        const id = e.getAttribute('mission_id');
        if (!id) return;
        now.add(id);
        if (!ownMissions.has(id)) {
          const cap = document.getElementById('mission_caption_' + id);
          ownMissions.set(id, {
            caption: cap ? cap.textContent.replace(/\s+/g, ' ').trim().replace(/,.*$/, '') : '?',
            credits: entryCredits(e), started: false,
          });
        }
        // Erst zählen, wenn wirklich jemand dran war (Fortschritt/Fahrzeuge), sonst ist es nur verschwunden
        const o = ownMissions.get(id);
        if (!o.started && e.querySelector('.mission_panel_yellow, .mission_panel_green')) o.started = true;
      });
    });
    ownMissions.forEach((o, id) => {
      if (now.has(id)) return;
      if (o.started) {
        const entry = [Date.now(), o.caption, o.credits];
        stats.missions.push(entry);
        pendingStats.missions.push(entry);
        statsDirty = true;
      }
      ownMissions.delete(id);
    });
  }


  // ---------- Wartezeit: Fahrzeuge, die ungewöhnlich lange in S3/S4 hängen ----------
  const SINCE_KEY = 'lst-since';
  const sinceStore = loadJson(SINCE_KEY, {});
  // Einsatzende unbekannt (z. B. Karte nicht geladen): einmal auf der Einsatzseite die Restzeit nachsehen
  const missionEndTried = new Map();   // Einsatz-ID -> Zeitpunkt des letzten Versuchs
  const missionEndPending = new Set();
  function fetchMissionEnd(mid) {
    const last = missionEndTried.get(mid) || 0;
    if (Date.now() - last < 10 * 60000) return;
    missionEndTried.set(mid, Date.now());
    missionEndPending.add(mid);
    fetch('/missions/' + mid, { credentials: 'same-origin' }).then(r => (r.ok ? r.text() : '')).then(html => {
      const m = html.match(/Restzeit:?\s*(?:<[^>]*>\s*)*(\d+):(\d{2}):(\d{2})/);
      if (m) state.missionEnds.set(String(mid), Math.round(Date.now() / 1000) + (+m[1]) * 3600 + (+m[2]) * 60 + (+m[3]));
    }).catch(() => {}).finally(() => { missionEndPending.delete(mid); updateStuckBtn(); });
  }

  function stuckVehicles() {
    const now = Date.now(), nowS = now / 1000, out = [];
    state.vehicles.forEach((v, id) => {
      const lim = CFG.stuckMinutes[v.fms];
      if (!lim || !v.since) return;
      const mins = (now - v.since) / 60000;
      if (mins < lim) return;
      const end = v.mission ? state.missionEnds.get(v.mission) : null;
      if (v.fms === 4 && end && end > nowS) return; // Einsatz läuft planmäßig – kein Problem
      if (v.fms === 4 && v.mission) {
        // Geplante Einsätze (Sicherheitswachen) dauern Stunden – kein Hängen
        const entry = document.querySelector(`.missionSideBarEntry[mission_id="${v.mission}"]`);
        if (entry && entry.closest('[id^="mission_list_sicherheitswache"]')) return;
        if (!end) { fetchMissionEnd(v.mission); if (missionEndPending.has(v.mission)) return; }
      }
      out.push({ id, v, mins: Math.round(mins) });
    });
    return out.sort((a, c) => c.mins - a.mins);
  }
  function updateStuckBtn() {
    const btn = bar.querySelector('#lst-btn-stuck');
    const n = state.mode ? stuckVehicles().length : 0;
    btn.style.display = n ? '' : 'none';
    btn.textContent = isCompact() ? `⏱ ${n}` : `⏱ ${n} hängen`;
  }


  function openStuckBox(msg) {
    loadMissionEnds();
    const list = stuckVehicles();
    const missionName = mid => {
      const el = mid && document.getElementById('mission_caption_' + mid);
      return el ? el.textContent.replace(/\s+/g, ' ').trim().replace(/,.*$/, '') : (mid ? 'Einsatz ' + mid : '–');
    };
    namesBox.dataset.kind = 'stuck';
    namesBox.innerHTML = `<div class="lst-n-head">Fahrzeuge, die lange hängen</div>
      <div class="lst-n-list">${list.map(x => `<div class="lst-n-row">
          <div class="lst-n-old"><b>${esc(x.v.caption)}</b><small>S${x.v.fms} seit ${x.mins} min · ${esc(missionName(x.v.mission))}</small></div>
          <div>${x.v.mission ? `<button type="button" data-lst-sopen="${x.v.mission}">Einsatz öffnen</button>` : ''}</div>
          <button type="button" data-lst-back="${x.id}">Rückalarmieren</button></div>`).join('') || '<div style="padding:8px 0">Nichts hängt. 👍</div>'}</div>
      <div class="lst-n-foot"><span>${esc(msg || `Grenzen: S3 ab ${CFG.stuckMinutes[3]} min, S4 ab ${CFG.stuckMinutes[4]} min (nur ohne bekanntes Einsatzende).`)}</span>
        <button type="button" data-lst-nclose="1">Schließen</button></div>`;
    namesBox.classList.add('lst-open');
  }
  async function backalarm(id) {
    const r = await fetch(`/vehicles/${id}/backalarm?return=mission`, { credentials: 'same-origin', redirect: 'manual' });
    if (!(r.ok || r.type === 'opaqueredirect')) throw new Error('HTTP ' + r.status);
  }

  // ---------- Vorgemerkte Nachalarmierungen ----------
  function updateQueueBtn() {
    const btn = bar.querySelector('#lst-btn-queue');
    const n = Object.keys(queue).length;
    btn.style.display = state.mode && n ? '' : 'none';
    btn.textContent = isCompact() ? `⏭ ${n}` : `⏭ ${n} vorgemerkt`;
  }
  function openQueueBox() {
    namesBox.dataset.kind = 'queue';
    const rows = Object.entries(queue).map(([vid, q]) => {
      const v = state.vehicles.get(Number(vid));
      return `<div class="lst-n-row"><div class="lst-n-old"><b>${esc(q.caption)}</b><small>jetzt S${v ? v.fms : '?'} · danach → ${esc(q.mname)}</small></div>
        <div><button type="button" data-lst-sopen="${q.mid}">Einsatz öffnen</button></div>
        <button type="button" data-lst-qdel="${vid}">abbrechen</button></div>`;
    }).join('');
    namesBox.innerHTML = `<div class="lst-n-head">Nachalarmierung vorgemerkt</div>
      <div class="lst-n-list">${rows || '<div style="padding:8px 0">Nichts vorgemerkt.</div>'}</div>
      <div class="lst-n-foot"><span>Sobald ein Fahrzeug wieder frei ist, wird es automatisch alarmiert (nur bei offenem Dispo-/1-Bildschirm-Fenster). Ist der Einsatz vorher erledigt, entfällt es.</span>
        <button type="button" data-lst-nclose="1">Schließen</button></div>`;
    namesBox.classList.add('lst-open');
  }

  // ---------- Sprechwünsche gesammelt abarbeiten (v1.11) ----------
  // Je Fahrzeug im Status 5 wird die Fahrzeugseite gelesen: Krankenhäuser (…/patient/<id>) bzw.
  // Zellen (…/gefangener/<id>) mit Entfernung, freien Plätzen, Fachabteilung. Vorschlag nur eigene Ziele;
  // Verbandsziele (Gebühr) stehen in der Auswahl, müssen aber ausdrücklich gewählt werden.
  const sprechBox = { rows: [], busy: false, done: {} };

  function parseTransportTargets(doc, vid) {
    // Ziel-Links: …/patient/<KH> (RTW/KTW) und für Gefangene …/gefangener/<Wache> – sicherheitshalber jeder
    // Link /vehicles/<id>/<wort>/<zahl> in einer Tabellenzeile mit "km", außer bekannten Nicht-Zielen
    const SKIP = /^(edit|backalarm|zuweisung|zuweisungDo|stats|patient_entlassen|delete|move|destroy|alarm)$/i;
    const links = [...doc.querySelectorAll(`a[href*="/vehicles/${vid}/"]`)].filter(a => {
      const m = new RegExp(`/vehicles/${vid}/([A-Za-z_]+)/(-?\\d+)`).exec(a.getAttribute('href') || '');
      if (!m || SKIP.test(m[1])) return false;
      if (/^(patient|gefangener|prisoner)/i.test(m[1])) return true;
      const tr = a.closest('tr');
      return !!(tr && /km/.test(tr.textContent));
    });
    const out = [];
    links.forEach(a => {
      const href = a.getAttribute('href');
      const m = /\/vehicles\/\d+\/([A-Za-z_]+)\/(-?\d+)/.exec(href);
      if (!m || Number(m[2]) < 0) return; // -1 = entlassen/freilassen – nie automatisch
      m[1] = /patient/i.test(m[1]) ? 'patient' : 'gefangener';
      const tr = a.closest('tr');
      const table = a.closest('table');
      const heads = table ? [...((table.querySelector('thead tr') || table.querySelector('tr')) || { children: [] }).children]
        .map(th => th.textContent.replace(/\s+/g, ' ').trim().toLowerCase()) : [];
      const td = tr ? [...tr.children] : [];
      const col = re => heads.findIndex(h => re.test(h));
      const cell = i => (i >= 0 && td[i] ? td[i].textContent.replace(/\s+/g, ' ').trim() : '');
      const rowTxt = tr ? tr.textContent.replace(/\s+/g, ' ').trim() : a.textContent;
      const num = t => { const x = parseFloat(String(t).replace(/[^\d,.-]/g, '').replace(',', '.')); return isNaN(x) ? NaN : x; };
      let dist = num(cell(col(/entfernung/)));
      if (isNaN(dist)) { const dm = /([\d.,]+)\s*km/.exec(rowTxt); dist = dm ? num(dm[1]) : NaN; }
      // "Freie Betten: 1 / 18" → 1 (nur die erste Zahl, nicht "118")
      const firstInt = t => { const x = /-?\d+/.exec(String(t)); return x ? Number(x[0]) : NaN; };
      const fm = /frei\w*\s*(?:betten|zellen|plätze)?\s*:?\s*(-?\d+)/i.exec(rowTxt);
      const free = fm ? Number(fm[1]) : firstInt(cell(col(/frei|betten|zellen|plätze/)));
      const depM = /fachabteilung\s*:?\s*(ja|nein)/i.exec(rowTxt);
      const depTxt = cell(col(/abteilung|fachrichtung|passend/)).toLowerCase();
      const dep = depM ? depM[1].toLowerCase() === 'ja' : col(/abteilung|fachrichtung|passend/) < 0 ? null
        : (/^ja|✓|yes|vorhanden/.test(depTxt) || !!(td[col(/abteilung|fachrichtung|passend/)].querySelector('.label-success,.glyphicon-ok')));
      // Verband? Container-ID, Überschrift davor oder Gebühr in der Zeile
      let alliance = false;
      for (let n = table; n && n !== doc.body; n = n.parentElement) { if (/alliance|verband/i.test(n.id || '')) { alliance = true; break; } }
      if (!alliance && table) {
        let prev = table.previousElementSibling;
        for (let k = 0; prev && k < 3; k++, prev = prev.previousElementSibling) {
          if (/verband/i.test(prev.textContent)) { alliance = true; break; }
          if (/eigene/i.test(prev.textContent)) break;
        }
      }
      const feeM = /(\d+)\s*%/.exec(cell(col(/abgabe|gebühr|%/)) || '');
      if (feeM && Number(feeM[1]) > 0) alliance = true;
      const nameCell = td.find(x => !x.querySelector('a[href*="/patient/"],a[href*="/gefangener/"]') && x.textContent.trim()) || td[0];
      const rawName = nameCell ? nameCell.textContent.replace(/\s+/g, ' ').trim() : a.textContent.trim();
      out.push({ href, kind: m[1], tid: m[2], name: rawName.split(/\s+-?[\d.,]+\s*km\b|\s+Freie\s|\s+Fachabteilung/i)[0].trim() || rawName,
        dist, free, dep, alliance, fee: feeM ? Number(feeM[1]) : 0 });
    });
    // Zellen für Gefangene baut das Spiel per JavaScript: erb_prisons.push({...}) mit href_perfix …/gefangener/-1
    const html = doc.documentElement ? doc.documentElement.innerHTML : '';
    const pref = (/href_perfix\s*=\s*"([^"]*\/gefangener\/)-1"/.exec(html) || [])[1];
    if (pref) {
      const re = /erb_prisons\.push\((\{.*?\})\);/g;
      let mm;
      while ((mm = re.exec(html))) {
        let o; try { o = JSON.parse(mm[1]); } catch (_) { continue; }
        if (!o || o.id === undefined) continue;
        const href = pref + o.id;
        if (out.some(t => t.href === href)) continue;
        out.push({ href, kind: 'gefangener', tid: String(o.id), name: o.name || o.caption || String(o.id),
          dist: parseFloat(String(o.distance_in_km || '').replace(',', '.')),
          free: Number(o.free_cells), dep: null, alliance: !!o.is_alliance, fee: 0 });
      }
    }
    // Abrollbehälter/Anhänger: "Welches Zugfahrzeug soll zum Transport genutzt werden?" → …/alarm?vehicle_ids[]=<WLF>
    doc.querySelectorAll(`a[href*="/vehicles/${vid}/alarm?"]`).forEach(a => {
      const href = a.getAttribute('href');
      const zid = (/vehicle_ids(?:%5B%5D|\[\])=(\d+)/.exec(href) || [])[1];
      if (!zid || out.some(t => t.href === href)) return;
      const tr = a.closest('tr');
      const td = tr ? [...tr.children] : [];
      const km = tr && /([\d.,]+)\s*km/.exec(tr.textContent);
      out.push({ href, kind: 'zug', tid: 'z' + zid, name: (td[1] ? td[1].textContent : a.textContent).replace(/\s+/g, ' ').trim(),
        dist: km ? parseFloat(km[1].replace(/\./g, '').replace(',', '.')) : NaN, free: NaN, dep: null, alliance: false, fee: 0,
        same: !!(tr && /gleiches gebäude/i.test(tr.textContent)) });
    });
    // doppelte Links (z. B. Mobil/Desktop) zusammenfassen
    const seen = new Set();
    return out.filter(t => (seen.has(t.href) ? false : (seen.add(t.href), true)));
  }

  function pickTarget(row, reserved) {
    const ok = row.targets.filter(t => !t.alliance && (isNaN(t.free) || t.free - (reserved[t.tid] || 0) > 0) && t.dep !== false);
    ok.sort((a, b) => (isNaN(a.dist) ? 999 : a.dist) - (isNaN(b.dist) ? 999 : b.dist));
    return ok[0] || null;
  }

  function targetLabel(t, reserved) {
    const free = isNaN(t.free) ? '' : ` · ${Math.max(0, t.free - (reserved[t.tid] || 0))} frei`;
    const dep = t.dep === true ? ' · Fachabt. ✓' : t.dep === false ? ' · ohne Fachabt.' : '';
    if (t.kind === 'zug') return `Zugfahrzeug ${t.name}${isNaN(t.dist) ? '' : ' · ' + String(t.dist).replace('.', ',') + ' km'}${t.same ? ' · gleiche Wache' : ''}`;
    return `${t.alliance ? '⚠ Verband – ' : ''}${t.name}${isNaN(t.dist) ? '' : ' · ' + String(t.dist).replace('.', ',') + ' km'}${free}${dep}${t.alliance && t.fee ? ' · ' + t.fee + ' % Gebühr' : ''}`;
  }

  async function openSprechBox() {
    namesBox.dataset.kind = 'sprech';
    namesBox.innerHTML = `<div class="lst-n-head">Sprechwünsche abarbeiten</div><div class="lst-n-list"><div style="padding:8px 0">Lade Fahrzeuge …</div></div>`;
    namesBox.classList.add('lst-open');
    await loadVehicles();
    const s5 = [];
    state.vehicles.forEach((v, vid) => { if (v.fms === 5) s5.push({ vid: String(vid), caption: v.caption, mission: state.sprech.get(vid) || v.mission || null }); });
    s5.sort((a, b) => String(a.caption).localeCompare(String(b.caption), 'de'));
    sprechBox.rows = s5.map(r => ({ ...r, targets: null, sel: '', state: 'lädt' }));
    sprechBox.done = {};
    renderSprechBox();
    for (const r of sprechBox.rows) {
      if (namesBox.dataset.kind !== 'sprech') return;
      try {
        const res = await fetch('/vehicles/' + r.vid, { credentials: 'same-origin', cache: 'no-store' });
        const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
        r.targets = parseTransportTargets(doc, r.vid);
        r.state = r.targets.length ? '' : 'keine Ziele';
      } catch (_) { r.targets = []; r.state = 'Fehler beim Laden'; }
      // Vorschläge neu verteilen (Betten/Zellen werden mitgezählt)
      const reserved = {};
      sprechBox.rows.forEach(x => {
        if (!x.targets || !x.targets.length || x.state === 'gesendet') return;
        if (!x.userSel) { const t = pickTarget(x, reserved); x.sel = t ? t.href : ''; }
        const t = x.targets.find(y => y.href === x.sel);
        if (t) reserved[t.tid] = (reserved[t.tid] || 0) + 1;
      });
      renderSprechBox();
    }
  }

  function renderSprechBox() {
    if (namesBox.dataset.kind !== 'sprech') return;
    const reserved = {};
    const rowsHtml = sprechBox.rows.map((r, i) => {
      const kindIcon = r.targets && r.targets[0] ? ({ gefangener: '🚓', zug: '🚛' }[r.targets[0].kind] || '🚑') : '📻';
      let right;
      if (r.state === 'gesendet') right = '<span class="lst-ok">✓ losgeschickt</span>';
      else if (r.state === 'lädt') right = '<span class="lst-muted">lade Ziele …</span>';
      else if (!r.targets || !r.targets.length) right = `<span class="lst-warn">${esc(r.state || 'kein Transportziel erkannt')}</span>`;
      else {
        const opts = ['<option value="">– nicht losschicken –</option>'].concat(r.targets.slice()
          .sort((a, b) => (a.alliance - b.alliance) || ((isNaN(a.dist) ? 999 : a.dist) - (isNaN(b.dist) ? 999 : b.dist)))
          .map(t => `<option value="${esc(t.href)}"${t.href === r.sel ? ' selected' : ''}>${esc(targetLabel(t, reserved))}</option>`)).join('');
        right = `<select data-lst-s5sel="${i}" style="width:100%">${opts}</select>`;
        const t = r.targets.find(y => y.href === r.sel);
        if (t) reserved[t.tid] = (reserved[t.tid] || 0) + 1;
        if (!r.sel) right += `<small class="lst-warn">kein passendes eigenes Ziel – bitte selbst wählen</small>`;
      }
      return `<div class="lst-n-row lst-n-srow" style="grid-template-columns:1fr 1.6fr auto">
        <div class="lst-n-old" style="opacity:1"><b>${kindIcon} ${esc(r.caption)}</b></div>
        <div>${right}</div>
        <div>${r.mission ? `<button type="button" data-lst-sopen="${r.mission}" title="Einsatz öffnen">Einsatz</button>` : ''}
          <button type="button" data-lst-vopen="${r.vid}" title="Fahrzeug öffnen">Fzg</button></div></div>`;
    }).join('');
    const n = sprechBox.rows.filter(r => r.sel && r.state !== 'gesendet').length;
    namesBox.innerHTML = `<div class="lst-n-head">Sprechwünsche abarbeiten (${sprechBox.rows.length})</div>
      <div class="lst-n-list">${rowsHtml || '<div style="padding:8px 0">Kein Fahrzeug im Status 5.</div>'}</div>
      <div class="lst-n-foot"><span><i class="lst-n-long" style="font-style:normal">Vorschlag: nächstes eigenes Ziel mit freiem Platz (KH mit passender Fachabteilung, Zelle bzw. nächstes Zugfahrzeug für Abrollbehälter). </i>Verbandsziele kosten Gebühr und werden nur genommen, wenn du sie auswählst.</span>
        <button type="button" data-lst-s5reload="1">↻</button>
        <button type="button" data-lst-s5go="1" ${n && !sprechBox.busy ? '' : 'disabled'}>${sprechBox.busy ? 'schicke …' : `${n} losschicken`}</button>
        <button type="button" data-lst-nclose="1">Schließen</button></div>`;
  }

  namesBox.addEventListener('change', e => {
    const s = e.target.closest('[data-lst-s5sel]');
    if (!s) return;
    const r = sprechBox.rows[Number(s.dataset.lstS5sel)];
    if (r) { r.sel = s.value; r.userSel = true; renderSprechBox(); }
  });

  namesBox.addEventListener('click', async e => {
    const t = e.target.closest('button');
    if (!t || namesBox.dataset.kind !== 'sprech') return;
    if (t.dataset.lstS5reload) { openSprechBox(); return; }
    if (t.dataset.lstVopen) { if (typeof window.lightboxOpen === 'function') window.lightboxOpen('/vehicles/' + t.dataset.lstVopen); return; }
    if (!t.dataset.lstS5go || sprechBox.busy) return;
    sprechBox.busy = true; renderSprechBox();
    for (const r of sprechBox.rows) {
      if (!r.sel || r.state === 'gesendet') continue;
      try {
        const res = await fetch(r.sel, { credentials: 'same-origin' });
        r.state = res.ok ? 'gesendet' : 'Fehler ' + res.status;
        if (res.ok) { const v = state.vehicles.get(Number(r.vid)); if (v) { v.fms = 7; v.since = Date.now(); } state.sprech.delete(Number(r.vid)); }
      } catch (_) { r.state = 'Fehler beim Senden'; }
      renderSprechBox();
      await new Promise(res => setTimeout(res, 400));
    }
    sprechBox.busy = false;
    renderSprechBox();
    renderCounts();
    setTimeout(loadVehicles, 2500);
  });

  // ---------- Erinnerungen: Lehrgänge & Ausbauten ----------
  const REMIND_KEY = 'lst-remind';
  const remind = loadJson(REMIND_KEY, null) || { items: {}, done: {} };
  const EDU_NAMES = {
    gw_gefahrgut: 'GW-Gefahrgut', gw_messtechnik: 'GW-Messtechnik', gw_hoehenrettung: 'Höhenrettung', elw2: 'ELW 2',
    wechsellader: 'Wechsellader', dekon_p: 'Dekon-P', fwk: 'Feuerwehrkran', notarzt: 'Notarzt', werkfeuerwehr: 'Werkfeuerwehr',
    fire_drone: 'Drohnen-Schulung', arff: 'Flugfeldlöschfahrzeug', gw_taucher: 'GW-Taucher', gw_wasserrettung: 'GW-Wasserrettung',
    energy_supply: 'NEA200', railway_fire: 'Bahnrettung', wildfire: 'Waldbrand', intensive_care: 'Intensivpflege', rettungstreppe: 'Rettungstreppe',
    criminal_investigation: 'Kriminalpolizei', highway_police: 'Autobahnpolizei', police_motorcycle: 'Motorradstaffel',
    k9: 'Hundeführer (Schutzhund)', police_service_group_leader: 'Dienstgruppenleitung', police_einsatzleiter: 'Zugführer (leBefKw)',
    police_fukw: 'Hundertschaftsführer (FüKW)', police_firefighting: 'Brandbekämpfung', police_horse: 'Reiterstaffel',
    // THW
    thw_zugtrupp: 'Zugtrupp', thw_raumen: 'Fachgruppe Räumen', water_damage_pump: 'Fachgruppe Wasserschaden/Pumpen',
    heavy_rescue: 'Fachgruppe Schwere Bergung', thw_energy_supply: 'Fachgruppe Elektroversorgung', thw_rescue_dogs: 'Rettungshundeführer',
    thw_command: 'Fachzug Führung und Kommunikation', thw_drone: 'Trupp Unbemannte Luftfahrtsysteme', thw_care_service: 'Logistik-Verpflegung',
    care_service_equipment: 'Verpflegungshelfer', thw_bridge_construction: 'Fachgruppe Brückenbau', thw_bridge_construction_crane: 'Kranführer',
    // Rettungsdienst
    lna: 'LNA', orgl: 'OrgL', seg_elw: 'SEG-Einsatzleitung', seg_gw_san: 'GW-San', care_service: 'Betreuungsdienst',
  };
  function eduName(key) {
    if (EDU_NAMES[key]) return EDU_NAMES[key];
    const c = bld.courses.find(x => x.key === key);
    return c ? c.name.replace(/\s*(Lehrgang|Ausbildung|Fortbildung|Schulung)$/i, '') : key;
  }
  function scanReminders() {
    if (!state.buildings.length) return;
    const now = Date.now(), current = {};
    state.buildings.forEach(b => {
      (b.schoolings || []).forEach(s => {
        current['s' + s.id] = { kind: 'schooling', what: 'Lehrgang ' + eduName(s.education), edu: s.education,
          where: String(b.caption).trim(), bid: b.id, end: Date.parse(s.education_end_time) || 0 };
      });
      (b.extensions || []).filter(e => e.available === false && e.available_at).forEach((e, i) => {
        current[`e${b.id}_${e.type_id}_${i}`] = { kind: 'extension', what: e.caption, where: String(b.caption).trim(), bid: b.id, end: Date.parse(e.available_at) || 0 };
      });
    });
    // Was vorher lief und jetzt fertig ist (Zeit abgelaufen oder aus der Liste verschwunden)
    const doneBefore = new Set(Object.keys(remind.done));
    Object.entries(remind.items).forEach(([k, it]) => {
      if ((!current[k] || it.end <= now) && !remind.done[k]) remind.done[k] = Object.assign({}, it, { at: now });
    });
    Object.entries(current).forEach(([k, it]) => { if (it.end <= now && !remind.done[k]) remind.done[k] = Object.assign({}, it, { at: now }); });
    Object.entries(remind.done).forEach(([k, it]) => {
      if (doneBefore.has(k) || !APP || !PRIMARY_MODES.includes(state.mode)) return;
      const isEdu = it.kind === 'schooling';
      try {
        APP.notify(isEdu ? 'lehrgang' : 'erweiterung', {
          title: isEdu ? 'Lehrgang fertig' : 'Erweiterung fertig',
          body: (isEdu ? it.what.replace(/^Lehrgang (\w+)$/, (m, key) => 'Lehrgang ' + eduName(key)) : it.what) + ' – ' + it.where,
        });
      } catch (_) { /* egal */ }
    });
    remind.items = Object.fromEntries(Object.entries(current).filter(([, it]) => it.end > now));
    safeSet(REMIND_KEY, JSON.stringify(remind));
    updateRemindBtn();
  }
  function updateRemindBtn() {
    const btn = bar.querySelector('#lst-btn-remind');
    const done = Object.keys(remind.done).length;
    const next = Object.values(remind.items).sort((a, c) => a.end - c.end)[0];
    btn.style.display = state.mode && (done || next) ? '' : 'none';
    btn.classList.toggle('lst-alert', done > 0);
    btn.textContent = done ? `🔔 ${done}${isCompact() ? '' : ' fertig'}` : '🔔';
    btn.title = (done ? `${done} fertig. ` : '') + (next ? `Als Nächstes: ${next.what} (${next.where}) – ${fmtWhen(next.end)}` : '');
  }
  function fmtWhen(ts) {
    const d = new Date(ts), today = new Date();
    const time = d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    if (d.toDateString() === today.toDateString()) return 'heute ' + time;
    return d.toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' }) + ' ' + time;
  }
  setInterval(scanReminders, 60000);

  function openRemindBox(msg) {
    const done = Object.entries(remind.done).sort((a, c) => c[1].end - a[1].end);
    const next = Object.entries(remind.items).sort((a, c) => a[1].end - c[1].end);
    namesBox.dataset.kind = 'remind';
    namesBox.innerHTML = `<div class="lst-n-head">Lehrgänge & Ausbauten</div>
      <div class="lst-n-list">
        ${done.length ? `<div class="lst-n-rhead"><span>Fertig</span>${done.length > 1 ? '<button type="button" data-lst-rdoneall="1">Alle erledigt</button>' : ''}</div>` : ''}
        ${done.map(([k, it]) => `<div class="lst-n-row lst-n-rrow"><div class="lst-n-old"><b>✔ ${esc(it.what.replace(/^Lehrgang (\w+)$/, (m, key) => 'Lehrgang ' + eduName(key)))}</b><small>${esc(it.where)} · fertig ${fmtWhen(it.at && it.at < it.end ? it.at : it.end)}</small></div>
          <div>${it.kind === 'schooling' ? `<button type="button" class="lst-primary" data-lst-assist="${esc(it.edu)}">Zuweisen …</button>` : ''}</div>
          <button type="button" data-lst-rdone="${k}">Erledigt</button></div>`).join('')}
        ${next.length ? '<div style="padding:8px 0 4px;font-weight:700">Läuft noch</div>' : ''}
        ${next.map(([, it]) => `<div class="lst-n-row lst-n-rrow"><div class="lst-n-old">${esc(it.what)}<small>${esc(it.where)}</small></div><div>${fmtWhen(it.end)}</div><div></div></div>`).join('')}
        ${!done.length && !next.length ? '<div style="padding:8px 0">Nichts offen.</div>' : ''}
      </div>
      <div class="lst-n-foot"><span>${esc(msg || 'Nach einem Lehrgang weist „Zuweisen …“ die frisch Ausgebildeten passenden Fahrzeugen fest zu.')}</span>
        <button type="button" data-lst-assist="*">Zuweisungs-Assistent</button>
        <button type="button" data-lst-nclose="1">Schließen</button></div>`;
    namesBox.classList.add('lst-open');
  }

  // ---------- Zuweisungs-Assistent ----------
  // Fahrzeuge mit Lehrgangspflicht, die weniger feste Besatzung haben als Plätze, bekommen passende Leute
  // der eigenen Wache (ohne festes Fahrzeug, verfügbar). Leute mit mehr Lehrgängen zuerst.
  function assignPlan(trainingFilter) {
    const T = bld.meta ? bld.meta.types : {};
    const fixedCount = new Map();
    bld.persons.forEach(p => { if (p.fixedId) fixedCount.set(p.fixedId, (fixedCount.get(p.fixedId) || 0) + 1); });
    const used = new Set(), plan = [];
    state.vehicles.forEach((v, vid) => {
      const m = T[v.type];
      if (!m || !m.training) return;
      const free = (m.max || 1) - (fixedCount.get(vid) || 0);
      if (free <= 0) return;
      // Mit Filter (z. B. nach einem GW-Gefahrgut-Lehrgang): nur Leute, die den neuen Lehrgang UND den des Fahrzeugs haben
      // – so landen frisch ausgebildete Gefahrgut-Leute mit Wechsellader-Schein auf dem WLF.
      const has = (p, t) => p.trainings.some(x => sameTraining(x, t));
      const cands = bld.persons.filter(p => p.bid === v.building && !p.fixedId && personStatus(p.status) === 'free'
          && has(p, m.training) && (!trainingFilter || has(p, trainingFilter)) && !used.has(p.bid + '|' + p.name))
        .sort((a, c) => c.trainings.length - a.trainings.length).slice(0, free);
      if (!cands.length) return;
      cands.forEach(p => used.add(p.bid + '|' + p.name));
      plan.push({ vid, v, training: m.training + (trainingFilter && !sameTraining(m.training, trainingFilter) ? ' + ' + trainingFilter : ''), free, cands });
    });
    return plan.sort((a, c) => String(a.v.caption).localeCompare(String(c.v.caption), 'de'));
  }
  async function openAssistBox(edu) {
    namesBox.dataset.kind = 'assist';
    namesBox.innerHTML = '<div class="lst-n-head">Zuweisungs-Assistent</div><div class="lst-n-list"><div style="padding:8px 0">Lade Personal …</div></div>';
    namesBox.classList.add('lst-open');
    await loadVehicleMeta(false);
    await loadPersonals();
    const training = edu && edu !== '*' ? eduName(edu) : null;
    const plan = assignPlan(training);
    namesBox._plan = plan;
    namesBox.innerHTML = `<div class="lst-n-head">Zuweisungs-Assistent${training ? ' – ' + esc(training) : ''}</div>
      <div class="lst-n-list">${plan.map((x, i) => `<div class="lst-n-row">
          <div class="lst-n-old"><b>${esc(x.v.caption)}</b><small>${esc(x.training)} · ${x.free} Platz/Plätze frei</small></div>
          <div><small>${x.cands.map(p => esc(p.name) + (p.trainings.length > 1 ? ` <span class="lst-muted">(+${p.trainings.length - 1})</span>` : '')).join(', ')}</small></div>
          <button type="button" class="lst-primary" data-lst-doassign="${i}">${x.cands.length} zuweisen</button></div>`).join('')
        || '<div style="padding:8px 0">Nichts zuzuweisen – alle Lehrgangsfahrzeuge sind voll besetzt oder es fehlen freie Ausgebildete an der Wache.</div>'}</div>
      <div class="lst-n-foot"><span>Feste Zuweisung: Das Fahrzeug fährt dann nur noch mit diesen Leuten.</span>
        ${plan.length > 1 ? '<button type="button" class="lst-primary" data-lst-doassign="all">Alle zuweisen</button>' : ''}
        <button type="button" data-lst-nclose="1">Schließen</button></div>`;
  }
  async function doAssign(items) {
    const tok = (document.querySelector('meta[name="csrf-token"]') || {}).content;
    let ok = 0, fail = 0;
    for (const x of items) {
      const z = new DOMParser().parseFromString(await fetch(`/vehicles/${x.vid}/zuweisung`, { credentials: 'same-origin' }).then(r => r.text()), 'text/html');
      for (const p of x.cands) {
        // Person über den Namen in der Zuweisungsliste finden (dort steht die Personal-ID)
        const row = [...z.querySelectorAll('tr')].find(tr => tr.querySelector('a[personal_id]') && tr.textContent.replace(/\s+/g, ' ').trim().startsWith(p.name));
        const a = row && row.querySelector('a[personal_id]');
        if (!a || !/zuweisungDo/.test(a.getAttribute('href'))) { fail++; continue; }
        const r = await fetch(a.getAttribute('href'), { method: 'POST', credentials: 'same-origin',
          headers: { 'X-CSRF-Token': tok || '', 'X-Requested-With': 'XMLHttpRequest' } });
        if (r.ok) { ok++; p.fixed = x.v.caption; p.fixedId = x.vid; } else fail++;
        await new Promise(res => setTimeout(res, 350));
      }
    }
    savePersonals();
    return { ok, fail };
  }

  namesBox.addEventListener('click', async e => {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.dataset.lstBack) {
      t.disabled = true;
      try { await backalarm(t.dataset.lstBack); t.textContent = '✓ zurück'; const v = state.vehicles.get(Number(t.dataset.lstBack)); if (v) { v.fms = 1; v.since = Date.now(); } }
      catch (err) { t.textContent = 'Fehler'; }
      setTimeout(loadVehicles, 2000);
    } else if (t.dataset.lstSopen) {
      if (typeof window.lightboxOpen === 'function') window.lightboxOpen('/missions/' + t.dataset.lstSopen);
    } else if (t.dataset.lstQdel) {
      delete queue[t.dataset.lstQdel];
      saveQueue();
      openQueueBox();
    } else if (t.dataset.lstRdoneall) {
      remind.done = {};
      safeSet(REMIND_KEY, JSON.stringify(remind));
      updateRemindBtn();
      openRemindBox();
    } else if (t.dataset.lstRdone) {
      delete remind.done[t.dataset.lstRdone];
      safeSet(REMIND_KEY, JSON.stringify(remind));
      updateRemindBtn();
      openRemindBox();
    } else if (t.dataset.lstAssist) {
      openAssistBox(t.dataset.lstAssist);
    } else if (t.dataset.lstDoassign) {
      const plan = namesBox._plan || [];
      const items = t.dataset.lstDoassign === 'all' ? plan : [plan[Number(t.dataset.lstDoassign)]].filter(Boolean);
      namesBox.querySelectorAll('button').forEach(b => { b.disabled = true; });
      const r = await doAssign(items);
      namesBox.querySelector('.lst-n-foot span').textContent = `${r.ok} Person(en) zugewiesen${r.fail ? `, ${r.fail} nicht gefunden` : ''}.`;
      namesBox.querySelectorAll('[data-lst-nclose]').forEach(b => { b.disabled = false; });
    }
  });

  // ---------- Abdeckung: Erreichbarkeit je Fahrzeugart auf der Karte ----------
  const COVERAGE = [
    { key: '', label: 'aus' },
    { key: 'LF', label: 'LF', attrs: ['fire'], speed: CFG.coverageSpeed.LF },
    { key: 'RTW', label: 'RTW', attrs: ['rtw', 'naw'], speed: CFG.coverageSpeed.RTW },
    { key: 'NEF', label: 'NEF', attrs: ['nef', 'naw'], speed: CFG.coverageSpeed.NEF },
    { key: 'FuStW', label: 'FuStW', attrs: ['fustw', 'vt_184'], speed: CFG.coverageSpeed.FuStW },
  ];
  let covIdx = 0, covLayer = null;
  function drawCoverage() {
    const m = window.map, L = window.L;
    if (covLayer && m) { try { m.removeLayer(covLayer); } catch (_) { /* egal */ } covLayer = null; }
    const c = COVERAGE[covIdx];
    const btn = bar.querySelector('#lst-btn-cov');
    btn.textContent = c.key ? `📡 ${c.label}` : (isCompact() ? '📡' : '📡 Abdeckung');
    btn.classList.toggle('lst-on', !!c.key);
    if (!c.key || !m || !L || !L.circle || !showsMap()) return;
    const stations = new Map();
    state.vehicles.forEach((v, id) => {
      const a = attrsOfType(v.type);
      const attrs = a ? Object.assign({}, a, { ['vt_' + v.type]: 1 }) : { ['vt_' + v.type]: 1 };
      if (hasAny(attrs, c.attrs)) stations.set(v.building, (stations.get(v.building) || 0) + 1);
    });
    covLayer = L.layerGroup();
    const [m1, m2] = CFG.coverageMinutes;
    stations.forEach((n, bid) => {
      const b = state.buildings.find(x => x.id === bid);
      if (!b) return;
      const r = mins => c.speed * mins / 60 * 1000;
      L.circle([b.latitude, b.longitude], { radius: r(m2), color: '#ffa726', weight: 1, opacity: .5, fillColor: '#ffa726', fillOpacity: .08, interactive: false }).addTo(covLayer);
      L.circle([b.latitude, b.longitude], { radius: r(m1), color: '#43a047', weight: 1, opacity: .7, fillColor: '#43a047', fillOpacity: .16, interactive: false }).addTo(covLayer);
    });
    covLayer.addTo(m);
  }

  // ---------- Statistik-Tab (Gebäude-Ansicht) ----------
  function renderStatsTab() {
    const now = Date.now();
    const cr = stats.credits;
    const creditsSince = ts => {
      if (cr.length < 2) return null;
      const first = cr.find(c => c[0] >= ts) || null, last = cr[cr.length - 1];
      return first && last[0] > first[0] ? { v: last[1] - first[1], h: (last[0] - first[0]) / 3600000 } : null;
    };
    const midnight = new Date(); midnight.setHours(0, 0, 0, 0);
    const h1 = creditsSince(now - 3600000), today = creditsSince(midnight.getTime()), week = creditsSince(now - 7 * 86400000);
    const perH = x => (x && x.h > 0.2 ? fmtNum(Math.round(x.v / x.h)) : '–');
    const weekMissions = stats.missions.filter(m => m[0] >= now - 7 * 86400000);
    const todayMissions = stats.missions.filter(m => m[0] >= midnight.getTime());
    const byType = {};
    weekMissions.forEach(([, cap, c]) => { byType[cap] = byType[cap] || { n: 0, c: 0 }; byType[cap].n++; byType[cap].c += c || 0; });
    const typeRows = Object.entries(byType).sort((a, c) => c[1].c - a[1].c).slice(0, 25)
      .map(([cap, x]) => `<tr><td>${esc(cap)}</td><td class="lst-num">${x.n}</td><td class="lst-num">${fmtNum(x.c)}</td><td class="lst-num">${fmtNum(Math.round(x.c / x.n))}</td></tr>`).join('');
    const days = Object.keys(stats.alarms).sort();
    const tk = dayKey(), alarmsByB = {};
    days.filter(d => d >= dayKey(new Date(now - 7 * 86400000))).forEach(d => Object.entries(stats.alarms[d]).forEach(([bid, n]) => {
      alarmsByB[bid] = alarmsByB[bid] || { week: 0, today: 0 };
      alarmsByB[bid].week += n;
      if (d === tk) alarmsByB[bid].today += n;
    }));
    const stRows = Object.entries(alarmsByB).sort((a, c) => c[1].week - a[1].week)
      .map(([bid, x]) => `<tr><td><span class="lst-b-name" data-lst-bopen="${bid}">${esc(bName(Number(bid)))}</span></td><td class="lst-num">${x.today}</td><td class="lst-num">${x.week}</td></tr>`).join('');
    const since = cr.length ? new Date(cr[0][0]).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : 'jetzt';
    return `<div class="lst-b-tiles">
        <div class="lst-b-tile"><b>${perH(h1)}</b><small>Credits pro Stunde (letzte Stunde)</small></div>
        <div class="lst-b-tile"><b>${today ? fmtNum(today.v) : '–'}</b><small>Credits heute · Ø ${perH(today)}/h</small></div>
        <div class="lst-b-tile"><b>${week ? fmtNum(week.v) : '–'}</b><small>Credits 7 Tage · Ø ${perH(week)}/h</small></div>
        <div class="lst-b-tile"><b>${todayMissions.length}</b><small>erledigte Einsätze heute (${weekMissions.length} in 7 Tagen)</small></div></div>
      <div class="lst-b-body">
        <h3>Einträglichste Einsatzarten (7 Tage)</h3>
        <table><thead><tr><th class="lst-nosort">Einsatz</th><th class="lst-nosort">Anzahl</th><th class="lst-nosort">Σ Credits (Ø-Werte)</th><th class="lst-nosort">Ø je Einsatz</th></tr></thead>
        <tbody>${typeRows || '<tr><td colspan="4">Noch keine Daten – wird ab jetzt gesammelt.</td></tr>'}</tbody></table>
        <h3>Alarmierungen je Wache</h3>
        <table><thead><tr><th class="lst-nosort">Wache</th><th class="lst-nosort">Heute</th><th class="lst-nosort">7 Tage</th></tr></thead>
        <tbody>${stRows || '<tr><td colspan="3">Noch keine Daten – wird ab jetzt gesammelt.</td></tr>'}</tbody></table>
        <p class="lst-muted">Gesammelt im Dispo- bzw. 1-Bildschirm-Fenster, solange es offen ist (seit ${esc(since)}, ${CFG.statsKeepDays} Tage aufbewahrt).
          Einsatz-Credits sind die Ø-Werte aus der Einsatzliste, Credits/Stunde kommen aus dem echten Kontostand.</p>
      </div>`;
  }

  // ---------- Krankenhaus/Zelle: beste Wahl beim Sprechwunsch hervorheben ----------
  function initTransportHelper(doc) {
    if (doc.getElementById('lst-transport')) return;
    // Tabellen mit Ziel-Auswahl erkennen: Kopfzeile mit "Entfernung" und Buttons/Links pro Zeile
    const tables = [...doc.querySelectorAll('table')].filter(t => {
      const head = (t.querySelector('thead') || t.querySelector('tr') || { textContent: '' }).textContent;
      return /entfernung/i.test(head) && /(betten|plätze|zellen|frei)/i.test(head);
    });
    if (!tables.length) return;
    const rows = [];
    tables.forEach((t, ti) => {
      const heads = [...(t.querySelector('thead tr') || t.querySelector('tr')).children].map(th => th.textContent.replace(/\s+/g, ' ').trim().toLowerCase());
      const col = re => heads.findIndex(h => re.test(h));
      const cDist = col(/entfernung/), cFree = col(/frei|betten|plätze/), cDep = col(/abteilung|fachrichtung|passend/), cFee = col(/abgabe|gebühr|kosten|%/);
      const before = (t.previousElementSibling ? t.previousElementSibling.textContent : '') + ' ' + (t.closest('div') ? t.closest('div').id : '');
      const own = ti === 0 || /eigen|own/i.test(before);
      t.querySelectorAll('tbody tr').forEach(tr => {
        const td = tr.children;
        const go = tr.querySelector('a.btn, a[href*="/vehicles/"], button');
        if (!go || td.length < 2) return;
        const num = i => (i >= 0 && td[i] ? parseFloat(td[i].textContent.replace(/[^\d,.-]/g, '').replace(',', '.')) : NaN);
        const depTxt = cDep >= 0 && td[cDep] ? td[cDep].textContent.trim().toLowerCase() : '';
        rows.push({ tr, go, own, name: td[0].textContent.replace(/\s+/g, ' ').trim(), dist: num(cDist), free: num(cFree),
          dep: cDep < 0 ? null : (/ja|✓|yes|vorhanden/.test(depTxt) || !!td[cDep].querySelector('.glyphicon-ok, .label-success')),
          fee: num(cFee) });
        const last = rows[rows.length - 1];
        const rt = tr.textContent.replace(/\s+/g, ' ');
        const fm2 = /frei\w*\s*(?:betten|zellen|plätze)?\s*:?\s*(-?\d+)/i.exec(rt);
        if (fm2) last.free = Number(fm2[1]);
        else if (cFree >= 0 && td[cFree]) { const x = /-?\d+/.exec(td[cFree].textContent); last.free = x ? Number(x[0]) : NaN; }
        const dm2 = /fachabteilung\s*:?\s*(ja|nein)/i.exec(rt);
        if (dm2) last.dep = dm2[1].toLowerCase() === 'ja';
      });
    });
    const usable = rows.filter(r => !(r.free <= 0));
    if (!usable.length) return;
    const score = r => (r.dep === false ? 1000 : 0) + (r.own ? 0 : 100) + (isNaN(r.fee) ? 0 : r.fee) + (isNaN(r.dist) ? 50 : r.dist);
    const best = usable.slice().sort((a, c) => score(a) - score(c))[0];
    best.tr.style.outline = '2px solid #43a047';
    const box = doc.createElement('div');
    box.id = 'lst-transport';
    box.className = 'lst-h-pers';
    box.innerHTML = `⭐ <b>Empfehlung:</b> ${esc(best.name)} – ${isNaN(best.dist) ? '' : best.dist + ' km · '}${best.own ? 'eigenes Haus' : 'Verband'}${
      best.dep === true ? ' · Fachabteilung ✓' : best.dep === false ? ' · <b>ohne</b> passende Abteilung' : ''}${isNaN(best.free) ? '' : ' · frei ' + best.free}
      <button type="button" id="lst-transport-go">Hinfahren</button>`;
    tables[0].parentNode.insertBefore(box, tables[0]);
    box.querySelector('#lst-transport-go').addEventListener('click', e => { e.preventDefault(); best.go.click(); });
  }

  // ===========================================================================
  // Uhr
  // ===========================================================================
  const clockEl = document.getElementById('lst-clock');
  const dateEl = document.getElementById('lst-date');
  const dateFmt = new Intl.DateTimeFormat('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' });
  function tick() {
    const d = new Date();
    clockEl.textContent = d.toLocaleTimeString('de-DE');
    dateEl.textContent = dateFmt.format(d);
  }
  let clockTimer;
  function updateClock() {
    clearInterval(clockTimer);
    if (!state.mode || document.visibilityState !== 'visible') return;
    tick();
    clockTimer = setInterval(tick, 1000);
  }

  let lastMaintenance = 0;
  let lastVehicleCheck = 0;
  let lastQueueCheck = 0;
  let lastBuildingCheck = 0;
  function maintainView() {
    const now = Date.now();
    const visible = document.visibilityState === 'visible';
    const activeRadio = visible && swColActive();
    const vehicleAge = activeRadio ? CFG.swColRefreshMs : CFG.vehicleRefreshMs;
    if ((visible || PRIMARY_MODES.includes(state.mode)) &&
        now - Math.max(state.vehiclesAt, lastVehicleCheck) >= vehicleAge - 1000) {
      lastVehicleCheck = now;
      loadVehicles(vehicleAge - 2000);
    }
    if (visible && now - lastMaintenance >= 14000) {
      lastMaintenance = now;
      if (state.mode === 'handy') updateSprechBar();
      if (activeRadio) renderSwCol();
      updateStuckBtn();
      // Die Uhrzeit betrifft geplante Einsätze und sichtbare Anfahrten.
      if (now - lastFullSweep >= 60000) sweepMissionList();
      else {
        const timed = new Set();
        document.querySelectorAll('[id^="mission_overview_countdown_"], .lst-enroute').forEach(node => {
          const entry = node.closest('.missionSideBarEntry');
          if (entry && (!node.classList.contains('lst-enroute') || !entry.classList.contains('lst-collapsed'))) timed.add(entry);
        });
        if (timed.size) sweepMissionList(timed);
      }
    }
    if (visible && now - Math.max(buildingsLoadedAt, lastBuildingCheck) >= CFG.buildingRefreshMs) {
      lastBuildingCheck = now;
      loadBuildings(false);
    }
    if (now - lastQueueCheck >= 19000) {
      lastQueueCheck = now;
      checkQueue();
    }
  }

  // ===========================================================================
  // Start
  // ===========================================================================
  observeSuccessAlerts(document);
  new MutationObserver(fixCookieBar).observe(document.body, { childList: true });
  // Auf dem Handy ohne gewählte Ansicht direkt die Handy-Ansicht öffnen
  if (!modeFromHash() && isPhone() && safeGet('lst-nohandy') !== '1') history.replaceState(null, '', location.pathname + location.search + '#handy');
  applyMode();
  updateClock();
  window.addEventListener('hashchange', updateClock);
  updateEmpty();
  sweepMissionList();
  // Erst nach dem ersten Laden der Liste neue Einsätze melden
  setTimeout(() => { sweepMissionList(); listReady = true; trackMissions(); }, 5000);
  lastVehicleCheck = lastBuildingCheck = Date.now();
  loadVehicles(15000);
  loadBuildings(false);
  setInterval(maintainView, 10000);
  document.addEventListener('visibilitychange', () => {
    updateClock();
    if (document.visibilityState === 'visible') maintainView();
  });
})();
