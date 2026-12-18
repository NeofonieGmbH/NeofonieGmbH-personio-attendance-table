// ==UserScript==
// @name         Personio – Projektzeiten-Tabelle
// @namespace    neofonie.personio.projektzeiten
// @version      2.11
// @description  Öffnet automatisch den heutigen Tag und ergänzt eine nach Elternprojekt gruppierte Projekttabelle (Beginn/Ende/Kommentar), die per Klick ins Personio-Formular übertragen und gespeichert wird.
// @match        https://*.app.personio.com/attendance/*
// @grant        unsafeWindow
// @run-at       document-start
// @updateURL    https://raw.githubusercontent.com/NeofonieGmbH/NeofonieGmbH-personio-attendance-table/main/attendance.user.js
// @downloadURL  https://raw.githubusercontent.com/NeofonieGmbH/NeofonieGmbH-personio-attendance-table/main/attendance.user.js
// ==/UserScript==

(function () {
  'use strict';

  // ---------- Einstellungen ----------
  // Einstellungen werden über das Zahnrad (⚙) im Panel geändert und im Browser gespeichert.
  // Diese Werte sind nur die Standardwerte.
  const SETTINGS_DEFAULT = {
    autoOpen: true,   // heutigen Tag automatisch aufklappen
    autoSave: true,   // nach dem Übertragen automatisch "Speichern" klicken
  };
  // Personio nutzt "persisted queries": statt Query-Text wird ein Hash geschickt.
  // Operation und Hash stehen bewusst nicht im Skript. Es liest sie aus Personios
  // eigener Anfrage mit (oder sie werden im ⚙-Panel manuell eingetragen).

  const LS_PROJECTS = 'pz-projects-v2';
  const LS_GQL = 'pz-gql-v1';
  const LS_COLLAPSED = 'pz-collapsed-v1';
  const LS_DRAFT = 'pz-draft-v2-';   // + Datum
  const LS_SETTINGS = 'pz-settings-v1';
  const LS_GQL_MANUAL = 'pz-gql-manual-v1';
  const LS_LAST = 'pz-last-v1';       // zuletzt offener Reiter/Tag/Woche
  const LAST_TTL = 60 * 60 * 1000;    // so lange wird beim Neuladen dorthin zurückgesprungen

  const W = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;

  // ---------- Hilfsfunktionen ----------
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const tid = (id) => `[data-test-id="${id}"]`;
  const ls = {
    get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* egal */ } },
  };
  async function waitFor(fn, timeout = 4000, step = 80) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) { const r = fn(); if (r) return r; await sleep(step); }
    return null;
  }
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const toMin = (t) => { const m = /^(\d{1,2}):(\d{2})$/.exec(t || ''); return m && +m[1] < 24 && +m[2] < 60 ? (+m[1]) * 60 + (+m[2]) : null; };
  const fmtDur = (min) => `${Math.floor(min / 60)}h ${String(min % 60).padStart(2, '0')}m`;
  const cmp = (a, b) => a.localeCompare(b, 'de');
  const settings = () => ({ ...SETTINGS_DEFAULT, ...ls.get(LS_SETTINGS, {}) });
  const setSetting = (k, v) => ls.set(LS_SETTINGS, { ...ls.get(LS_SETTINGS, {}), [k]: v });
  // GraphQL-Konfiguration: manuell > aus Personios Anfrage mitgelesen
  function gqlConfig() {
    const manual = ls.get(LS_GQL_MANUAL, null);
    if (manual?.op && manual?.hash) return { ...manual, source: 'manuell eingetragen' };
    const cap = ls.get(LS_GQL, null);
    if (cap?.op && cap?.hash) return { op: cap.op, hash: cap.hash, source: `von Personio mitgelesen${cap.at ? ' am ' + new Date(cap.at).toLocaleString('de-DE') : ''}` };
    return { op: '', hash: '', source: 'noch nicht bekannt' };
  }

  // ---------- Projekte (GraphQL) ----------
  // Projekt: { id, name, parentId, parentName, label: 'Eltern: Kind' }
  function projectsFromGraphQL(json) {
    const list = json?.data?.trackableProjects?.projectsList;
    if (!Array.isArray(list)) return null;
    const byId = new Map(list.map((p) => [p.id?.id, p]));
    const hasChildren = new Set(list.map((p) => p.parentProjectId?.id).filter(Boolean));
    const nameOf = (p) => p?.localizedNameList?.[0]?.name || p?.name || '';
    return list
      .filter((p) => !hasChildren.has(p.id?.id)) // nur buchbare Blätter
      .map((p) => {
        const parent = byId.get(p.parentProjectId?.id);
        const name = nameOf(p);
        const parentName = parent ? nameOf(parent) : '';
        return { id: String(p.id.id), name, parentId: parent ? String(parent.id.id) : '', parentName, label: parentName ? `${parentName}: ${name}` : name };
      })
      .sort((a, b) => cmp(a.parentName, b.parentName) || cmp(a.name, b.name));
  }
  const personIdFromUrl = () => (/\/employee\/(\d+)/.exec(location.pathname) || [])[1] || '';
  function requirePersonId() {
    const id = personIdFromUrl() || ls.get(LS_GQL, {}).personId;
    if (!id) throw new Error('Personen-ID nicht gefunden (weder in der Adresse noch in Personios Anfragen).');
    return id;
  }

  // Personios eigene Anfrage mitlesen: aktuelle Op/Hash merken und Projektliste übernehmen
  function captureTrackable(bodyText, respJson) {
    try {
      const b = JSON.parse(String(bodyText || '{}'));
      if (b.operationName && b.query) ls.set(LS_GQL, { op: b.operationName, hash: b.query, personId: b.variables?.personId?.id || '', at: Date.now() });
      const projects = projectsFromGraphQL(respJson);
      if (projects?.length) { ls.set(LS_PROJECTS, projects); W.dispatchEvent(new CustomEvent('pz-projects')); }
    } catch { /* nie die Seite stören */ }
  }
  (function hookXhr() {
    const X = W.XMLHttpRequest?.prototype;
    if (!X || X.__pzHooked) return;
    const open = X.open, send = X.send;
    X.open = function (m, u) { this.__pzUrl = String(u || ''); return open.apply(this, arguments); };
    X.send = function (body) {
      if (/TrackableProjects/.test(this.__pzUrl || '')) {
        this.addEventListener('load', () => { try { captureTrackable(body, JSON.parse(this.responseText)); } catch { /* egal */ } });
      }
      return send.apply(this, arguments);
    };
    X.__pzHooked = true;
  })();
  (function hookFetch() {
    const orig = W.fetch;
    if (!orig || orig.__pzHooked) return;
    const hooked = async function (input, init) {
      const res = await orig.apply(this, arguments);
      try {
        const url = typeof input === 'string' ? input : input?.url || '';
        if (/TrackableProjects/.test(url)) {
          let body = init?.body;
          if (!body && input instanceof Request) body = await input.clone().text();
          captureTrackable(body, await res.clone().json());
        }
      } catch { /* nie die Seite stören */ }
      return res;
    };
    hooked.__pzHooked = true;
    W.fetch = hooked;
  })();

  async function fetchProjects() {
    const g = gqlConfig();
    if (!g.op || !g.hash) throw new Error('GraphQL-Werte noch unbekannt – bitte die Seite neu laden oder einen Tag in Personio aufklappen, dann „Projekte aktualisieren“.');
    const personId = requirePersonId();
    const res = await fetch(`/graphql?op=${encodeURIComponent(g.op)}`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ query: g.hash, operationName: g.op, variables: { personId: { id: personId } } }),
    });
    if (!res.ok) throw new Error(`GraphQL ${res.status}`);
    const json = await res.json();
    if (json?.errors?.length) throw new Error(`GraphQL-Fehler: ${json.errors[0].message || 'unbekannt'} – evtl. ist der Hash veraltet (⚙ Einstellungen).`);
    const projects = projectsFromGraphQL(json);
    if (!projects?.length) throw new Error('GraphQL lieferte keine Projekte.');
    return projects;
  }

  // ---------- Personio-DOM ----------
  const cards = () => $$(tid('timesheet-timecard'));
  const todayCard = () => $(tid('timesheet-timecard') + '[data-is-today="true"]');
  const openCard = () => cards().find((c) => c.getAttribute('aria-expanded') === 'true');
  const cardDate = (c) => c?.querySelector('time')?.getAttribute('datetime') || '';
  // Personio kann mehrere Tage gleichzeitig aufgeklappt haben – daher alles auf den
  // Bereich (aria-controls) des jeweiligen Tages beschränken.
  const cardFor = (date) => cards().find((c) => cardDate(c) === date);
  const regionOf = (card) => (card ? document.getElementById(card.getAttribute('aria-controls')) : null);
  const formIn = (R) => (R ? $(tid('time-entry-form'), R) : null);
  const rowsIn = (R) => (R ? $$(tid('timeEntryRow'), R) : []);
  const rowType = (row) => row.querySelector('select')?.value || 'work';
  const rowIndex = (row) => {
    const g = row.querySelector('[data-test-id$=".start"]');
    return g ? +g.getAttribute('data-test-id').split('.')[1] : -1;
  };
  const pickerTrigger = (row) => row.querySelector(tid('time-period-row-project-picker-trigger'));

  async function ensureDayOpen(card) {
    if (!card) throw new Error('Tag nicht gefunden.');
    if (card.getAttribute('aria-expanded') !== 'true') card.click();
    const R = await waitFor(() => { const r = regionOf(card); return formIn(r) ? r : null; });
    if (!R) throw new Error('Formular des Tages ließ sich nicht öffnen.');
    await waitFor(() => rowsIn(R).length, 2000);
    return R;
  }

  const readTime = (group) => $$('[role="spinbutton"]', group).map((s) => s.innerText.trim()).join(':');
  const sameTime = (a, b) => toMin(a) != null && toMin(a) === toMin(b);

  // Uhrzeit setzen und danach nachlesen. Bevorzugt per Einfügen ("HH:MM" als Paste-Event
  // aufs Stundenfeld): Personios Zeitfeld übernimmt dann Stunde und Minute in einem
  // Schritt. Früher wurde Ziffer für Ziffer getippt; dabei gingen sporadisch Tastendrücke
  // verloren (alter Wert blieb stehen). Tippen bleibt nur als Rückfalllösung.
  // getGroup liefert die Feldgruppe jedes Mal frisch, falls React sie ersetzt hat.
  const segsOf = (group) => (group ? group.querySelectorAll('[role="spinbutton"]') : []);
  async function pasteTime(seg, hhmm) {
    seg.focus(); await sleep(40);
    const dt = new DataTransfer();
    dt.setData('text/plain', hhmm);
    seg.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    await sleep(60);
  }
  async function typeTime(getGroup, want, pause) {
    for (let s = 0; s < 2; s++) {
      const seg = segsOf(getGroup())[s];
      if (!seg) continue;
      seg.focus(); await sleep(pause);
      for (const ch of want[s]) { document.execCommand('insertText', false, ch); await sleep(pause); }
    }
  }
  async function setTime(getGroup, hhmm) {
    const want = hhmm.split(':').map((x) => x.padStart(2, '0'));
    const text = want.join(':');
    if (sameTime(readTime(getGroup()), text)) return;
    for (let attempt = 0; attempt < 5; attempt++) {
      const pause = 40 + attempt * 60;
      const seg = segsOf(getGroup())[0];
      if (!seg) throw new Error('Zeitfeld im Formular nicht gefunden.');
      if (attempt < 3) await pasteTime(seg, text);
      else await typeTime(getGroup, want, pause);
      document.activeElement?.blur(); await sleep(pause + 60);
      if (sameTime(readTime(getGroup()), text)) return;
      console.warn(`[Projektzeiten] ${text} nicht übernommen (Versuch ${attempt + 1}), Formular zeigt ${readTime(getGroup())}`);
    }
    throw new Error(`Uhrzeit ${text} ließ sich nicht eintragen (Formular zeigt ${readTime(getGroup()) || 'nichts'}). Es wurde nichts gespeichert.`);
  }

  function setInputValue(input, value) {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  async function openPicker(row) {
    const trig = await waitFor(() => row.isConnected && pickerTrigger(row), 3000);
    if (!trig) throw new Error('Projektauswahl in der Zeile nicht gefunden – bitte nochmal versuchen.');
    trig.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'mouse', button: 0 }));
    trig.click();
    const dlg = await waitFor(() => $(tid('time-period-row-project-picker-content')));
    if (!dlg) throw new Error('Projektauswahl ließ sich nicht öffnen.');
    await sleep(150);
    return dlg;
  }
  async function closePicker() {
    document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await waitFor(() => !$(tid('time-period-row-project-picker-content')), 1500);
  }

  // Projekt in einer Formularzeile auswählen (Suche nach Name, Treffer über die Projekt-ID)
  async function selectProject(row, p) {
    const trig = await waitFor(() => pickerTrigger(row), 3000);
    if (!trig) throw new Error(`Projektauswahl für „${p.label}“ nicht gefunden.`);
    if (trig.getAttribute('aria-label') === p.label) return;
    const dlg = await openPicker(row);
    const inp = dlg.querySelector('input[role="combobox"]');
    if (inp) { setInputValue(inp, p.name); await sleep(450); }
    const opt = await waitFor(() => $$('[role="option"]', dlg).find((o) => {
      if (p.id && o.id === p.id) return true;
      const parts = o.innerText.split('\n').map((s) => s.trim()).filter(Boolean);
      return parts[parts.length - 1] === p.name && (!p.parentName || parts[0] === p.parentName);
    }), 2500);
    if (!opt) { await closePicker(); throw new Error(`Projekt nicht gefunden: ${p.label}`); }
    opt.click();
    await waitFor(() => !$(tid('time-period-row-project-picker-content')), 1500);
    if (trig.getAttribute('aria-label') !== p.label) await closePicker();
  }

  // ---------- Projekte verwalten ----------
  const getProjects = () => ls.get(LS_PROJECTS, []);
  const projectById = (id) => getProjects().find((p) => p.id === id);
  const projectByLabel = (label) => getProjects().find((p) => p.label === label);

  async function loadProjectList() {
    const projects = await fetchProjects();
    ls.set(LS_PROJECTS, projects);
    return projects;
  }

  // Einträge aus dem offenen Formular lesen
  function readFormEntries(R) {
    return rowsIn(R).filter((r) => rowType(r) === 'work').map((r) => {
      const i = rowIndex(r);
      const label = pickerTrigger(r)?.getAttribute('aria-label') || '';
      const p = projectByLabel(label);
      return {
        pid: p?.id || '',
        label,
        start: readTime($(tid(`periods.${i}.start`), R)),
        end: readTime($(tid(`periods.${i}.end`), R)),
        comment: $(`input[name="periods.${i}.comment"]`, R)?.value || '',
      };
    }).filter((e) => {
      // leere Platzhalterzeile von Personio (kein Projekt, 00:00–00:00, kein Kommentar) ignorieren
      const noTime = (!e.start || e.start === '00:00') && (!e.end || e.end === '00:00');
      return e.pid || !noTime || e.comment.trim();
    }).map((e) => (e.pid ? e : { ...e, label: projectByLabel(e.label) ? e.label : '' }));
  }

  // Einträge ins Formular schreiben (ersetzt alle Arbeits-Zeiträume, Pausen bleiben)
  async function writeFormEntries(R, entries) {
    let work = rowsIn(R).filter((r) => rowType(r) === 'work');
    while (work.length < entries.length) {
      const n = rowsIn(R).length;
      $(tid('timecard-add-work'), R).click();
      await waitFor(() => rowsIn(R).length > n);
      work = rowsIn(R).filter((r) => rowType(r) === 'work');
    }
    for (let k = 0; k < entries.length; k++) {
      const e = entries[k];
      const row = work[k];
      const i = rowIndex(row);
      const p = projectById(e.pid) || projectByLabel(e.label);
      if (!p) throw new Error(`Unbekanntes Projekt: ${e.label}`);
      setStatus(`Übertrage ${k + 1}/${entries.length}: ${p.label}`);
      await setTime(() => $(tid(`periods.${i}.start`), R), e.start);
      await setTime(() => $(tid(`periods.${i}.end`), R), e.end);
      await selectProject(row, p);
      const c = $(`input[name="periods.${i}.comment"]`, R);
      if (c) setInputValue(c, e.comment || '');
      await sleep(80);
    }
    for (let k = work.length - 1; k >= entries.length; k--) {
      work[k].querySelector('[data-test-id^="timecard-delete-period-"]')?.click();
      await sleep(150);
    }
  }

  // Formular nach dem Übertragen mit der Tabelle vergleichen. Liefert eine Liste der
  // Abweichungen (leer = alles stimmt). Gespeichert wird nur, wenn sie leer ist.
  function diffForm(R, entries) {
    const labelOf = (e) => (projectById(e.pid) || projectByLabel(e.label))?.label || e.label;
    const byStart = (a, b) => (toMin(a.start) ?? -1) - (toMin(b.start) ?? -1);
    const want = [...entries].sort(byStart);
    const got = readFormEntries(R).sort(byStart);
    const fmt = (e) => `${e.start}–${e.end} ${labelOf(e) || '(kein Projekt)'} „${(e.comment || '').trim()}“`;
    const diffs = [];
    for (let k = 0; k < Math.max(want.length, got.length); k++) {
      const w = want[k], g = got[k];
      if (!w) { diffs.push(`zusätzlich im Formular: ${fmt(g)}`); continue; }
      if (!g) { diffs.push(`fehlt im Formular: ${fmt(w)}`); continue; }
      const ok = sameTime(w.start, g.start) && sameTime(w.end, g.end)
        && labelOf(w) === g.label && (w.comment || '').trim() === (g.comment || '').trim();
      if (!ok) diffs.push(`erwartet ${fmt(w)}, im Formular ${fmt(g)}`);
    }
    return diffs;
  }

  // ---------- Panel ----------
  let state = { date: '', lines: [] }; // lines: {pid,label,start,end,comment}
  let panel;

  const css = `
  #pz-panel{margin:16px 0 20px;border:1px solid #d9d9e0;border-radius:12px;background:#fff;font:14px/1.4 system-ui,sans-serif;color:#1d1d21}
  #pz-panel header{display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:12px 16px;border-bottom:1px solid #ececf0}
  #pz-panel h3{margin:0 auto 0 0;font-size:16px}
  #pz-panel button{border:1px solid #c9c9d2;background:#f6f6f8;border-radius:8px;padding:5px 10px;cursor:pointer;font:inherit}
  #pz-panel button.pz-primary{background:#3c3c44;color:#fff;border-color:#3c3c44}
  #pz-panel button:disabled{opacity:.5;cursor:default}
  #pz-panel input[type=search]{border:1px solid #c9c9d2;border-radius:8px;padding:5px 8px;font:inherit;min-width:160px}
  #pz-panel table{width:100%;border-collapse:collapse}
  #pz-panel th,#pz-panel td{padding:5px 10px;border-bottom:1px solid #f0f0f3;text-align:left;vertical-align:middle}
  #pz-panel th{font-size:12px;color:#6b6b76;font-weight:600;background:#fafafb;position:sticky;top:0;z-index:1}
  #pz-panel tr.pz-group td{background:#f4f4f7;font-weight:600;cursor:pointer;user-select:none;border-top:1px solid #e4e4ea}
  #pz-panel tr.pz-group .pz-caret{display:inline-block;width:14px;color:#6b6b76;transition:transform .15s}
  #pz-panel tr.pz-group.pz-closed .pz-caret{transform:rotate(-90deg)}
  #pz-panel tr.pz-group .pz-gsum{float:right;font-weight:500;color:#4a4a55;font-variant-numeric:tabular-nums}
  #pz-panel td.pz-proj{padding-left:30px;max-width:320px}
  #pz-panel tr.pz-filled td{background:#f3f8ff}
  #pz-panel tr.pz-empty input{opacity:.55}
  #pz-panel tr.pz-empty input:focus,#pz-panel tr.pz-empty:hover input{opacity:1}
  #pz-panel .pz-time{display:inline-flex;align-items:center;border:1px solid #d0d0d8;border-radius:6px;padding:0 6px;background:#fff}
  #pz-panel .pz-time:focus-within{border-color:#3c3c44;box-shadow:0 0 0 1px #3c3c44}
  #pz-panel .pz-time input{width:3ch;border:none;outline:none;font:inherit;text-align:center;padding:3px 0;background:transparent;font-variant-numeric:tabular-nums}
  #pz-panel .pz-time.pz-bad{border-color:#b00020}
  #pz-panel input.pz-c{width:100%;min-width:180px;font:inherit;padding:3px 6px;border:1px solid #d0d0d8;border-radius:6px}
  #pz-panel .pz-dur{white-space:nowrap;color:#4a4a55;font-variant-numeric:tabular-nums}
  #pz-panel .pz-x{border:none;background:none;padding:2px 6px;color:#8a8a94}
  #pz-panel tr.pz-hl td{background:#fff6d6;transition:background .3s}
  #pz-scroll{overflow-x:auto}
  #pz-foot{display:flex;gap:12px;align-items:center;padding:10px 16px;flex-wrap:wrap}
  #pz-status{color:#6b6b76;margin-right:auto}
  #pz-status.pz-err{color:#b00020}
  #pz-sum{font-weight:600}
  #pz-settings{padding:12px 16px;border-bottom:1px solid #ececf0;background:#fbfbfc}
  #pz-settings h4{margin:0 0 6px;font-size:13px;color:#4a4a55}
  #pz-settings label{display:flex;gap:6px;align-items:center;margin:4px 0}
  #pz-settings .pz-sgrid{display:grid;grid-template-columns:minmax(260px,1fr) 2fr;gap:20px}
  #pz-settings .pz-kv td{border:none;padding:2px 10px 2px 0;vertical-align:top}
  #pz-settings .pz-kv td:first-child{color:#6b6b76;white-space:nowrap}
  #pz-settings .pz-kv code{font-size:12px;word-break:break-all}
  #pz-settings .pz-srow{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:8px}
  #pz-settings .pz-srow input[type=text]{width:min(560px,70vw);font:12px monospace;padding:4px 6px;border:1px solid #c9c9d2;border-radius:6px}
  #pz-settings details{margin-top:10px}
  #pz-settings summary{cursor:pointer;color:#4a4a55}
  #pz-s-result.ok{color:#1b7a3a} #pz-s-result.err{color:#b00020}
  #pz-gear{padding:4px 9px;margin-left:auto}
  #pz-gear.on{background:#3c3c44;color:#fff;border-color:#3c3c44}
  #pz-daynav{display:inline-flex;align-items:center;gap:6px;margin-left:6px;font-size:14px}
  #pz-daynav button{padding:2px 9px;font-weight:400}
  #pz-panel .pz-tabs{display:flex;gap:0;margin-right:8px}
  #pz-panel .pz-tabs button{border-radius:0}
  #pz-panel .pz-tabs button:first-child{border-radius:8px 0 0 8px}
  #pz-panel .pz-tabs button:last-child{border-radius:0 8px 8px 0;border-left:none}
  #pz-panel .pz-tabs button.on{background:#3c3c44;color:#fff;border-color:#3c3c44}
  #pz-panel .pz-tools{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
  #pz-week .pz-wbar{display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:10px 16px;border-bottom:1px solid #ececf0}
  #pz-week .pz-wlabel{font-weight:600;min-width:210px;text-align:center}
  #pz-week .pz-wsum{padding:8px 16px;color:#4a4a55;display:flex;gap:16px;flex-wrap:wrap;border-bottom:1px solid #ececf0}
  #pz-week .pz-wsum .pz-bad{color:#b00020;font-weight:600}
  #pz-week td{vertical-align:top}
  #pz-week tr.pz-day td{background:#f4f4f7;font-weight:600;border-top:1px solid #e4e4ea}
  #pz-week tr.pz-day td>div{display:flex;align-items:center;gap:12px}
  #pz-week tr.pz-day .pz-dstatus{font-weight:400;color:#6b6b76}
  #pz-week tr.pz-day .pz-dinfo{font-weight:400;color:#6b6b76;margin-left:auto;font-variant-numeric:tabular-nums}
  #pz-week tr.pz-day button{padding:2px 10px;font-weight:400}
  #pz-week tr.pz-dsum td{font-weight:600;border-bottom:1px solid #e4e4ea}
  #pz-week tr.pz-total td{font-weight:700;background:#ececf2;border-top:2px solid #c9c9d2}
  #pz-week td.pz-wc{white-space:pre-wrap;word-break:break-word;min-width:260px}
  #pz-week td.pz-num{white-space:nowrap;font-variant-numeric:tabular-nums}
  #pz-week tr.pz-break td{color:#8a8a94;font-style:italic}
  #pz-week tr.pz-warn td{background:#fff4f4}
  #pz-week .pz-badge{display:inline-block;background:#b00020;color:#fff;border-radius:4px;padding:0 6px;font-size:11px;font-style:normal;margin-left:4px}
  #pz-week .pz-muted{color:#8a8a94;font-weight:400}
  #pz-week .pz-orange{color:#b25e00}
  #pz-week .pz-pen{border:none;background:none;padding:0 4px;color:#6b6b76}
  #pz-week .pz-pen:hover{color:#1d1d21}
  `;

  function setStatus(msg, err = false) {
    const s = panel?.querySelector('#pz-status');
    if (s) { s.textContent = msg; s.classList.toggle('pz-err', err); }
  }
  function saveDraft() { if (state.date) ls.set(LS_DRAFT + state.date, state.lines); }
  const lineDur = (l) => { const a = toMin(l.start), b = toMin(l.end); return a != null && b != null && b > a ? b - a : 0; };
  const lineKey = (l) => l.pid || `label:${l.label}`;

  function buildPanel() {
    panel = document.createElement('section');
    panel.id = 'pz-panel';
    panel.innerHTML = `
      <style>${css}</style>
      <header>
        <div class="pz-tabs"><button data-tab="edit" class="on">Erfassen</button><button data-tab="week">Wochenübersicht</button></div>
        <h3>Projektzeiten <span id="pz-daynav"><button id="pz-dprev" title="Vortag">‹</button><span id="pz-date" style="font-weight:400;color:#6b6b76"></span><button id="pz-dnext" title="Folgetag">›</button><button id="pz-dtoday" title="Heute">Heute</button></span></h3>
        <div class="pz-tools" id="pz-edit-tools">
        <input type="search" id="pz-filter" placeholder="Projekt filtern …">
        <label style="display:flex;gap:4px;align-items:center"><input type="checkbox" id="pz-only"> nur ausgefüllte</label>
        <button id="pz-toggle" title="Alle Gruppen auf- bzw. zuklappen">Alle auf/zu</button>
        <button id="pz-load" title="Einträge des geöffneten Tages in die Tabelle laden">Aus Personio laden</button>
        <button id="pz-reload" title="Projektliste neu von Personio abrufen">Projekte aktualisieren</button>
        <button id="pz-clear">Leeren</button>
        </div>
        <button id="pz-gear" title="Einstellungen und Verbindungsdaten">⚙</button>
      </header>
      <div id="pz-settings" hidden>
        <div class="pz-sgrid">
          <div>
            <h4>Einstellungen</h4>
            <label><input type="checkbox" id="pz-s-autoopen"> Heutigen Tag beim Laden automatisch aufklappen</label>
            <label><input type="checkbox" id="pz-s-autosave"> Nach dem Übertragen automatisch speichern</label>
          </div>
          <div>
            <h4>Verbindung zu Personio</h4>
            <table class="pz-kv"><tbody id="pz-s-info"></tbody></table>
          </div>
        </div>
        <details class="pz-manual">
          <summary>GraphQL-Werte manuell setzen (nur nötig, wenn das Laden der Projekte fehlschlägt)</summary>
          <div class="pz-srow"><label>Operation <input type="text" id="pz-s-op" placeholder="TM_TrackableProjects_v…"></label></div>
          <div class="pz-srow"><label>Hash <input type="text" id="pz-s-hash" placeholder="64 Zeichen"></label></div>
          <div class="pz-srow"><button id="pz-s-save">Manuell speichern</button><button id="pz-s-reset">Auf automatisch zurücksetzen</button></div>
        </details>
        <div class="pz-srow"><button id="pz-s-test">Verbindung testen</button><button id="pz-s-copy">Werte kopieren</button><span id="pz-s-result"></span></div>
      </div>
      <div id="pz-edit">
      <div id="pz-scroll"><table>
        <thead><tr><th>Projekt</th><th>Beginn</th><th>Ende</th><th>Dauer</th><th>Kommentar</th><th></th></tr></thead>
        <tbody></tbody>
      </table></div>
      <div id="pz-foot">
        <span id="pz-status">Bereit.</span>
        <span id="pz-sum"></span>
        <button id="pz-apply" class="pz-primary">${settings().autoSave ? 'Übertragen & speichern' : 'Ins Formular übertragen'}</button>
      </div>
      </div>
      <div id="pz-week" hidden>
        <div class="pz-wbar">
          <button id="pz-wprev" title="Vorherige Woche">‹</button>
          <span class="pz-wlabel" id="pz-wlabel"></span>
          <button id="pz-wnext" title="Nächste Woche">›</button>
          <button id="pz-wlast">Letzte Woche</button>
          <button id="pz-wthis">Diese Woche</button>
          <button id="pz-wreload">Aktualisieren</button>
          <label style="display:flex;gap:4px;align-items:center"><input type="checkbox" id="pz-wbreaks"> Pausen anzeigen</label>
        </div>
        <div class="pz-wsum" id="pz-wsum"></div>
        <div style="overflow-x:auto"><table>
          <thead><tr><th>Projekt</th><th>Unterprojekt</th><th>Beschreibung</th><th>Start</th><th>Ende</th><th>Dauer</th><th></th></tr></thead>
          <tbody id="pz-wbody"></tbody>
        </table></div>
      </div>`;

    panel.querySelector('#pz-filter').addEventListener('input', render);
    panel.querySelector('#pz-only').addEventListener('change', render);
    panel.querySelector('#pz-toggle').addEventListener('click', () => {
      const groups = [...new Set(getProjects().map((p) => p.parentName))];
      const collapsed = ls.get(LS_COLLAPSED, []);
      ls.set(LS_COLLAPSED, collapsed.length >= groups.length ? [] : groups);
      render();
    });
    panel.querySelector('#pz-clear').addEventListener('click', () => {
      if (!confirm('Alle Zeiten in der Tabelle leeren?')) return;
      state.lines = []; saveDraft(); render();
    });
    panel.querySelector('#pz-load').addEventListener('click', () => guarded(async () => {
      const d = state.date;
      const lines = await fetchDayEntries(d);
      if (state.date !== d) return;
      state.lines = lines; saveDraft(); render();
      setStatus(`${state.lines.length} Einträge aus Personio geladen.`);
    }));
    panel.querySelector('#pz-reload').addEventListener('click', () => guarded(async () => {
      setStatus('Rufe Projektliste ab …');
      const list = await loadProjectList(); render();
      setStatus(`${list.length} Projekte geladen.`);
    }));
    panel.querySelector('#pz-apply').addEventListener('click', () => guarded(apply));

    panel.querySelectorAll('.pz-tabs button').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));
    initWeek();
    initSettings();
    const jump = (fn) => { if (busy || !state.date) return; gotoDay(fn(state.date), false).catch((e) => setStatus(e.message || String(e), true)); };
    panel.querySelector('#pz-dprev').addEventListener('click', () => jump((d) => ymd(addDays(parseYmd(d), -1))));
    panel.querySelector('#pz-dnext').addEventListener('click', () => jump((d) => ymd(addDays(parseYmd(d), 1))));
    panel.querySelector('#pz-dtoday').addEventListener('click', () => jump(() => ymd(new Date())));

    const tb = panel.querySelector('#pz-scroll tbody');
    tb.addEventListener('input', (ev) => {
      const t = ev.target;
      if (t.dataset.part) { const clean = t.value.replace(/\D/g, '').slice(0, 2); if (clean !== t.value) t.value = clean; }
      if (t.dataset.new !== undefined) { if (!t.value) return; promoteEmptyRow(t.closest('tr')); }
      const i = +t.dataset.i; if (Number.isNaN(i)) return;
      const line = state.lines[i]; if (!line) return;
      line[t.dataset.f] = t.dataset.part ? timeValue(t.closest('.pz-time')) : t.value;
      saveDraft(); updateDurations();
    });
    // beim Verlassen einstellige Werte auffüllen (9 -> 09) und ungültige Zeiten markieren
    tb.addEventListener('focusout', (ev) => {
      const t = ev.target; if (!t.dataset.part) return;
      const span = t.closest('.pz-time');
      const n = normPart(t.value);
      if (n !== t.value) { t.value = n; t.dispatchEvent(new Event('input', { bubbles: true })); }
      const v = timeValue(span);
      span.classList.toggle('pz-bad', !!v && toMin(v) === null && !span.contains(ev.relatedTarget));
    });
    // Klick in eine leere Startzeit: letzte Endzeit des Tages übernehmen, sonst aktuelle Stunde
    tb.addEventListener('click', (ev) => {
      const t = ev.target;
      if (t.dataset?.f !== 'start' || !t.dataset.part) return;
      const span = t.closest('.pz-time');
      if (timeValue(span)) return;
      const ends = state.lines.map((l) => toMin(l.end)).filter((x) => x != null);
      let h, m;
      if (ends.length) { const e = Math.max(...ends); h = Math.floor(e / 60); m = e % 60; }
      else { h = new Date().getHours(); m = 0; }
      const [hh, mm] = span.querySelectorAll('input');
      hh.value = String(h).padStart(2, '0'); mm.value = String(m).padStart(2, '0');
      hh.dispatchEvent(new Event('input', { bubbles: true }));
      t.select();
    });
    tb.addEventListener('click', (ev) => {
      const g = ev.target.closest('tr.pz-group');
      if (g && !ev.target.closest('button')) {
        const name = g.dataset.group;
        const collapsed = new Set(ls.get(LS_COLLAPSED, []));
        collapsed.has(name) ? collapsed.delete(name) : collapsed.add(name);
        ls.set(LS_COLLAPSED, [...collapsed]); render(); return;
      }
      const b = ev.target.closest('button'); if (!b) return;
      if (b.dataset.add) {
        const p = projectById(b.dataset.add);
        state.lines.push({ pid: b.dataset.add, label: p?.label || '', start: '', end: '', comment: '' });
        saveDraft(); render();
        panel.querySelector(`input[data-i="${state.lines.length - 1}"][data-f="start"]`)?.focus();
      }
      if (b.dataset.del !== undefined) { state.lines.splice(+b.dataset.del, 1); saveDraft(); render(); }
    });
    return panel;
  }

  // Eine Tabellenzeile. i === null -> leere Zeile, die beim ersten Eintippen zum Eintrag wird.
  function lineRowHtml(p, i, l, showName) {
    const attr = i === null ? `data-new="${esc(p.id)}"` : `data-i="${i}"`;
    return `<tr class="${i === null ? 'pz-empty' : 'pz-filled'}">
      <td class="pz-proj">${showName ? esc(p.name) : ''}</td>
      <td>${timeHtml(attr, 'start', l?.start)}</td>
      <td>${timeHtml(attr, 'end', l?.end)}</td>
      <td class="pz-dur" ${i === null ? '' : `data-dur="${i}"`}></td>
      <td><input class="pz-c" type="text" ${attr} data-f="comment" value="${esc(l?.comment)}" placeholder="Kommentar"></td>
      <td>${i === null ? '' : `<button class="pz-x" tabindex="-1" data-del="${i}" title="Zeile entfernen">✕</button>`}</td></tr>`;
  }

  // Uhrzeit als zwei einfache Felder (Stunde/Minute): kein automatisches Weiterspringen,
  // kein Uhr-Symbol – Tab geht Start-Std → Start-Min → Ende-Std → Ende-Min → Kommentar.
  function timeHtml(attr, f, value) {
    const [h = '', m = ''] = (value || '').split(':');
    const inp = (part, v, ph) => `<input type="text" inputmode="numeric" maxlength="2" autocomplete="off" ${attr} data-f="${f}" data-part="${part}" value="${esc(v)}" placeholder="${ph}">`;
    return `<span class="pz-time">${inp('h', h, 'hh')}:${inp('m', m, 'mm')}</span>`;
  }
  // aktuellen Wert "hh:mm" aus den beiden Feldern bilden
  function timeValue(span) {
    const [h, m] = [...span.querySelectorAll('input')].map((x) => x.value);
    if (!h && !m) return '';
    return `${h}:${m}`;
  }
  const normPart = (v) => (v === '' ? '' : v.padStart(2, '0'));

  // leere Zeile in einen echten Eintrag umwandeln und darunter eine neue leere Zeile anhängen
  function promoteEmptyRow(tr) {
    const pid = tr.querySelector('[data-new]').dataset.new;
    const p = projectById(pid) || { id: pid, name: '', label: '' };
    const i = state.lines.length;
    state.lines.push({ pid: p.id.startsWith('label:') ? '' : p.id, label: p.label, start: '', end: '', comment: '' });
    tr.className = 'pz-filled';
    tr.querySelectorAll('[data-new]').forEach((el) => { el.removeAttribute('data-new'); el.dataset.i = i; });
    tr.querySelector('.pz-dur').dataset.dur = i;
    tr.lastElementChild.innerHTML = `<button class="pz-x" tabindex="-1" data-del="${i}" title="Zeile entfernen">✕</button>`;
    tr.insertAdjacentHTML('afterend', lineRowHtml(p, null, null, false));
    return i;
  }

  function render() {
    if (!panel) return;
    // komplett leere Einträge aufräumen (die leere Zeile kommt beim Rendern ohnehin dazu)
    state.lines = state.lines.filter((l) => {
      const noTime = (!l.start || l.start === '00:00') && (!l.end || l.end === '00:00');
      const known = projectById(l.pid) || projectByLabel(l.label);
      return (l.comment || '').trim() || (known ? (l.start || l.end) : !noTime);
    });
    const f = panel.querySelector('#pz-filter').value.toLowerCase();
    const only = panel.querySelector('#pz-only').checked;
    const collapsed = new Set(ls.get(LS_COLLAPSED, []));
    panel.querySelector('#pz-date').textContent = state.date ? `${new Date(state.date + 'T12:00').toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' })}` : '';

    // Projektliste + evtl. unbekannte Projekte aus den Einträgen
    const projects = [...getProjects()];
    for (const l of state.lines) {
      if (!projects.some((p) => lineKey(l) === p.id || l.label === p.label)) {
        projects.push({ id: lineKey(l), name: l.label || '(unbekannt)', parentName: 'Sonstige', label: l.label });
      }
    }
    const groups = new Map();
    for (const p of projects) {
      if (!groups.has(p.parentName)) groups.set(p.parentName, []);
      groups.get(p.parentName).push(p);
    }

    let html = '';
    if (!projects.length) html = `<tr><td colspan="6">Noch keine Projektliste – klick auf „Projekte aktualisieren“.</td></tr>`;
    for (const [gname, list] of groups) {
      const items = list.map((p) => ({
        p, idx: state.lines.map((l, i) => (lineKey(l) === p.id || (!l.pid && l.label === p.label) ? i : -1)).filter((i) => i >= 0),
      })).filter(({ p, idx }) => (!f || p.label.toLowerCase().includes(f)) && (!only || idx.length));
      if (!items.length) continue;
      const gsum = items.reduce((s, { idx }) => s + idx.reduce((a, i) => a + lineDur(state.lines[i]), 0), 0);
      const closed = collapsed.has(gname) && !f;
      html += `<tr class="pz-group${closed ? ' pz-closed' : ''}" data-group="${esc(gname)}"><td colspan="6"><span class="pz-caret">▾</span> ${esc(gname || 'Ohne Elternprojekt')} <span style="font-weight:400;color:#8a8a94">(${items.length})</span><span class="pz-gsum" data-gsum="${esc(gname)}">${gsum ? fmtDur(gsum) : ''}</span></td></tr>`;
      if (closed) continue;
      for (const { p, idx } of items) {
        // ausgefüllte Zeilen + immer eine leere Zeile am Ende
        idx.forEach((i, n) => { html += lineRowHtml(p, i, state.lines[i], n === 0); });
        html += lineRowHtml(p, null, null, idx.length === 0);
      }
    }
    panel.querySelector('#pz-scroll tbody').innerHTML = html;
    updateDurations();
  }

  function updateDurations() {
    let sum = 0;
    const gsums = new Map();
    state.lines.forEach((l, i) => {
      const d = lineDur(l); sum += d;
      const cell = panel.querySelector(`[data-dur="${i}"]`);
      if (cell) cell.textContent = d ? fmtDur(d) : '';
      const p = projectById(l.pid) || projectByLabel(l.label);
      const g = p ? p.parentName : 'Sonstige';
      gsums.set(g, (gsums.get(g) || 0) + d);
    });
    panel.querySelectorAll('[data-gsum]').forEach((el) => {
      const v = gsums.get(el.dataset.gsum) || 0; el.textContent = v ? fmtDur(v) : '';
    });
    panel.querySelector('#pz-sum').textContent = sum ? `Summe: ${fmtDur(sum)}` : '';
  }

  // Regeln: Beginn, Ende und Kommentar alle gefüllt -> übernehmen; alle leer -> ignorieren;
  // nur teilweise gefüllt -> Fehler. 00:00–00:00 zählt als "keine Zeit".
  function validate() {
    const lines = [];
    for (const l of state.lines) {
      const noTime = l.start === '00:00' && l.end === '00:00';
      const has = { Beginn: !noTime && !!l.start, Ende: !noTime && !!l.end, Kommentar: !!(l.comment || '').trim() };
      const missing = Object.keys(has).filter((k) => !has[k]);
      if (missing.length === 3) continue;
      const p = projectById(l.pid) || projectByLabel(l.label);
      const name = p?.label || l.label || 'unbekanntes Projekt';
      if (missing.length) throw new Error(`Bei „${name}“ fehlt: ${missing.join(', ')}.`);
      if (!p) throw new Error(`Kein gültiges Projekt für den Eintrag ${l.start}–${l.end} („${l.comment}“).`);
      const a = toMin(l.start), b = toMin(l.end);
      if (b <= a) throw new Error(`Ende liegt vor Beginn bei „${name}“ (${l.start}–${l.end}).`);
      lines.push(l);
    }
    if (!lines.length) throw new Error('Keine vollständigen Einträge (Beginn, Ende und Kommentar).');
    const sorted = [...lines].sort((x, y) => toMin(x.start) - toMin(y.start));
    for (let k = 1; k < sorted.length; k++) {
      if (toMin(sorted[k].start) < toMin(sorted[k - 1].end)) {
        throw new Error(`Überschneidung: ${sorted[k - 1].start}–${sorted[k - 1].end} und ${sorted[k].start}–${sorted[k].end}.`);
      }
    }
    return sorted;
  }

  async function apply() {
    const entries = validate();
    const card = cardFor(state.date);
    if (!card) throw new Error(`Der Tag ${state.date} ist in der Liste nicht sichtbar (anderer Monat?).`);
    const R = await ensureDayOpen(card);
    if (!confirm(`${entries.length} Zeiträume für ${state.date} übertragen${settings().autoSave ? ' und speichern' : ''}?\nVorhandene Arbeitszeiten dieses Tages werden ersetzt (Pausen bleiben).`)) return;
    await writeFormEntries(R, entries);
    await sleep(200);
    const diffs = diffForm(R, entries);
    if (diffs.length) {
      console.warn('[Projektzeiten] Formular weicht von der Tabelle ab:', diffs);
      throw new Error(`Nicht gespeichert – das Formular weicht von der Tabelle ab: ${diffs.join('; ')}. Bitte nochmal übertragen oder im Formular korrigieren.`);
    }
    if (settings().autoSave) {
      setStatus('Speichere …');
      $(tid('timecard-save-button'), R)?.click();
      const done = () => !formIn(regionOf(cardFor(state.date)));
      await waitFor(done, 6000);
      setStatus(done() ? `Gespeichert (${entries.length} Zeiträume).` : 'Bitte Formular prüfen – Personio hat nicht gespeichert (Fehlermeldung beachten).', !done());
    } else {
      setStatus('Übertragen – bitte prüfen und speichern.');
    }
  }

  let busy = false;
  async function guarded(fn) {
    if (busy) return; busy = true;
    panel.querySelectorAll('button').forEach((b) => (b.disabled = true));
    try { await fn(); } catch (e) { console.error('[Projektzeiten]', e); setStatus(e.message || String(e), true); }
    finally { busy = false; panel.querySelectorAll('button').forEach((b) => (b.disabled = false)); }
  }



  // ---------- Einstellungen & Verbindungsdaten ----------
  function settingsInfo() {
    const g = gqlConfig();
    return [
      ['Personio-Adresse', location.host],
      ['Person-ID', personIdFromUrl() || ls.get(LS_GQL, {}).personId || '– (nicht gefunden)'],
      ['Zeitzone (Browser)', Intl.DateTimeFormat().resolvedOptions().timeZone || '–'],
      ['Projekte im Speicher', String(getProjects().length)],
      ['GraphQL-Operation', g.op],
      ['GraphQL-Hash', g.hash],
      ['Quelle', g.source],
      ['Zeiten-Schnittstelle', '/svc/attendance-bff/v1/timesheet/<Person-ID>'],
      ['Skript-Version', (typeof GM_info !== 'undefined' && GM_info?.script?.version) || '–'],
    ];
  }
  function renderSettings() {
    const q = (id) => panel.querySelector(id);
    const st = settings();
    q('#pz-s-autoopen').checked = st.autoOpen;
    q('#pz-s-autosave').checked = st.autoSave;
    q('#pz-s-info').innerHTML = settingsInfo().map(([k, v]) => `<tr><td>${esc(k)}</td><td><code>${esc(v)}</code></td></tr>`).join('');
    const m = ls.get(LS_GQL_MANUAL, null);
    q('#pz-s-op').value = m?.op || '';
    q('#pz-s-hash').value = m?.hash || '';
    q('#pz-apply').textContent = st.autoSave ? 'Übertragen & speichern' : 'Ins Formular übertragen';
  }
  function settingsResult(msg, ok) {
    const r = panel.querySelector('#pz-s-result');
    r.textContent = msg; r.className = ok ? 'ok' : 'err';
  }
  function initSettings() {
    const q = (id) => panel.querySelector(id);
    q('#pz-gear').addEventListener('click', () => {
      const box = q('#pz-settings'); box.hidden = !box.hidden;
      q('#pz-gear').classList.toggle('on', !box.hidden);
      if (!box.hidden) renderSettings();
    });
    q('#pz-s-autoopen').addEventListener('change', (e) => setSetting('autoOpen', e.target.checked));
    q('#pz-s-autosave').addEventListener('change', (e) => { setSetting('autoSave', e.target.checked); renderSettings(); });
    q('#pz-s-save').addEventListener('click', () => {
      const op = q('#pz-s-op').value.trim(), hash = q('#pz-s-hash').value.trim();
      if (!op || !hash) return settingsResult('Bitte Operation und Hash eintragen.', false);
      ls.set(LS_GQL_MANUAL, { op, hash }); renderSettings(); settingsResult('Gespeichert – jetzt „Verbindung testen“.', true);
    });
    q('#pz-s-reset').addEventListener('click', () => {
      try { localStorage.removeItem(LS_GQL_MANUAL); } catch { /* egal */ }
      renderSettings(); settingsResult('Zurückgesetzt – es gelten wieder die automatischen Werte.', true);
    });
    q('#pz-s-test').addEventListener('click', async () => {
      settingsResult('Teste …', true);
      const out = [];
      let ok = true;
      try { const p = await fetchProjects(); ls.set(LS_PROJECTS, p); out.push(`Projekte: ${p.length} ✓`); render(); }
      catch (e) { ok = false; out.push(`Projekte: ${e.message}`); }
      try {
        const pid = requirePersonId();
        const mon = mondayOf(new Date());
        const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Berlin';
        const res = await fetch(`/svc/attendance-bff/v1/timesheet/${pid}?start_date=${ymd(mon)}&end_date=${ymd(addDays(mon, 6))}&timezone=${encodeURIComponent(tz)}`, { credentials: 'include', headers: { accept: 'application/json' } });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const j = await res.json();
        out.push(`Zeiten: ${j.timecards?.length ?? 0} Tage ✓`);
      } catch (e) { ok = false; out.push(`Zeiten: ${e.message}`); }
      renderSettings();
      settingsResult(out.join(' · '), ok);
    });
    q('#pz-s-copy').addEventListener('click', async () => {
      const txt = settingsInfo().map(([k, v]) => `${k}: ${v}`).join('\n');
      try { await navigator.clipboard.writeText(txt); settingsResult('In die Zwischenablage kopiert.', true); }
      catch { settingsResult('Kopieren nicht möglich – bitte Werte markieren und kopieren.', false); }
    });
  }

  // ---------- Wochenübersicht ----------
  const pad2 = (n) => String(n).padStart(2, '0');
  const ymd = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  const parseYmd = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const mondayOf = (d) => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };
  function isoWeek(d) {
    const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
    t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7));
    return Math.ceil(((t - Date.UTC(t.getUTCFullYear(), 0, 1)) / 864e5 + 1) / 7);
  }
  const fmtDay = (s) => parseYmd(s).toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' });
  const STATUS = { confirmed: 'Freigegeben', pending: 'Ausstehend', rejected: 'Abgelehnt', empty: '' };

  let weekStart = mondayOf(new Date()); // wird beim Öffnen auf die Woche des bearbeiteten Tages gesetzt
  let weekData = null;

  let curTab = 'edit';
  function remember() {
    if (state.date) ls.set(LS_LAST, { tab: curTab, date: state.date, week: ymd(weekStart), ts: Date.now() });
  }

  function showTab(tab, syncWeek = true) {
    curTab = tab;
    panel.querySelectorAll('.pz-tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
    panel.querySelector('#pz-edit').hidden = tab !== 'edit';
    panel.querySelector('#pz-edit-tools').style.display = tab === 'edit' ? '' : 'none';
    panel.querySelector('#pz-daynav').style.display = tab === 'edit' ? '' : 'none';
    panel.querySelector('#pz-week').hidden = tab !== 'week';
    remember();
    if (tab !== 'week') return;
    // Wochenübersicht zeigt die Woche des Tages, der gerade im Erfassen-Reiter bearbeitet wird
    const ws = state.date && syncWeek ? mondayOf(parseYmd(state.date)) : weekStart;
    if (!weekData || ws.getTime() !== weekStart.getTime()) { weekStart = ws; loadWeek(); }
  }

  function initWeek() {
    const q = (id) => panel.querySelector(id);
    q('#pz-wprev').addEventListener('click', () => { weekStart = addDays(weekStart, -7); loadWeek(); });
    q('#pz-wnext').addEventListener('click', () => { weekStart = addDays(weekStart, 7); loadWeek(); });
    q('#pz-wlast').addEventListener('click', () => { weekStart = addDays(mondayOf(new Date()), -7); loadWeek(); });
    q('#pz-wthis').addEventListener('click', () => { weekStart = mondayOf(new Date()); loadWeek(); });
    q('#pz-wreload').addEventListener('click', () => loadWeek());
    q('#pz-wbreaks').addEventListener('change', renderWeek);
    q('#pz-wbody').addEventListener('click', (ev) => {
      const b = ev.target.closest('button[data-goto]');
      if (!b || busy) return;
      // Stift: zusätzlich den passenden Eintrag suchen und in dessen Kommentar springen
      const focus = b.dataset.start !== undefined ? { pid: b.dataset.pid, start: b.dataset.start, end: b.dataset.end } : null;
      gotoDay(b.dataset.goto, true, focus).catch((e) => alert(e.message || String(e)));
    });
  }

  async function loadWeek() {
    remember();
    const end = addDays(weekStart, 6);
    panel.querySelector('#pz-wlabel').textContent = `KW ${isoWeek(weekStart)} · ${weekStart.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' })}–${end.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' })}`;
    const body = panel.querySelector('#pz-wbody');
    body.innerHTML = '<tr><td colspan="7" class="pz-muted">Lade …</td></tr>';
    panel.querySelector('#pz-wsum').textContent = '';
    try {
      const pid = requirePersonId();
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Berlin';
      const url = `/svc/attendance-bff/v1/timesheet/${pid}?start_date=${ymd(weekStart)}&end_date=${ymd(end)}&timezone=${encodeURIComponent(tz)}`;
      const res = await fetch(url, { credentials: 'include', headers: { accept: 'application/json' } });
      if (!res.ok) throw new Error(`Personio antwortet mit ${res.status}`);
      weekData = await res.json();
      // unbekannte Projekt-IDs? -> Projektliste einmal neu holen
      const ids = weekData.timecards.flatMap((t) => t.periods).map((p) => p.project_id).filter(Boolean);
      if (ids.some((id) => !projectById(String(id)))) { try { await loadProjectList(); } catch { /* egal */ } }
      renderWeek();
    } catch (e) {
      body.innerHTML = `<tr><td colspan="7" class="pz-bad">Fehler beim Laden: ${esc(e.message)}</td></tr>`;
    }
  }

  function renderWeek() {
    if (!weekData) return;
    const showBreaks = panel.querySelector('#pz-wbreaks').checked;
    let html = '', total = 0, target = 0, noProj = 0, noComment = 0, emptyDays = 0, pending = 0;
    for (const t of weekData.timecards) {
      const periods = [...t.periods].sort((a, b) => a.start.localeCompare(b.start));
      const work = periods.filter((p) => p.type === 'work');
      const mins = work.reduce((s, p) => s + (p.duration_in_minutes || 0), 0);
      const tgt = t.target_hours?.effective_work_duration_minutes || 0;
      total += mins; target += tgt;
      const status = STATUS[t.approval?.status] ?? t.approval?.status ?? '';
      if (t.approval?.status === 'pending') pending++;
      const isEmptyWorkday = !work.length && tgt > 0 && !t.is_off_day && !t.time_off;
      if (!periods.length && !isEmptyWorkday && !t.time_off) continue; // freie Tage ohne Einträge weglassen
      if (isEmptyWorkday) emptyDays++;
      const statusTxt = [
        status,
        t.time_off ? 'Abwesenheit' : '',
        isEmptyWorkday ? '<span class="pz-orange">keine Einträge</span>' : '',
      ].filter(Boolean).join(' · ');
      const hours = `${fmtDur(mins)}${tgt ? ' / ' + fmtDur(tgt) : ''}`;
      html += `<tr class="pz-day"><td colspan="7"><div><span>${esc(fmtDay(t.date))}</span><span class="pz-dstatus">${statusTxt}</span><span class="pz-dinfo">${hours}</span><button data-goto="${t.date}" title="Diesen Tag in der Projektzeiten-Tabelle öffnen">Zum Tag ›</button></div></td></tr>`;
      for (const p of periods) {
        const time = (x) => (x || '').slice(11, 16);
        const dur = p.duration_in_minutes ?? Math.max(0, (toMin(time(p.end)) ?? 0) - (toMin(time(p.start)) ?? 0));
        if (p.type !== 'work') {
          if (showBreaks) html += `<tr class="pz-break"><td colspan="3">Pause</td><td class="pz-num">${time(p.start)}</td><td class="pz-num">${time(p.end)}</td><td class="pz-num">${fmtDur(dur)}</td><td></td></tr>`;
          continue;
        }
        const proj = p.project_id ? projectById(String(p.project_id)) : null;
        const comment = (p.comment || '').trim();
        const badges = [];
        if (!p.project_id) { badges.push('kein Projekt'); noProj++; }
        if (!comment) { badges.push('kein Kommentar'); noComment++; }
        html += `<tr class="${badges.length ? 'pz-warn' : ''}">
          <td>${proj ? esc(proj.parentName) : (p.project_id ? `Projekt #${esc(p.project_id)}` : '<span class="pz-badge">kein Projekt</span>')}</td>
          <td>${proj ? esc(proj.name) : ''}</td>
          <td class="pz-wc">${comment ? esc(comment) : '<span class="pz-badge">kein Kommentar</span>'}</td>
          <td class="pz-num">${time(p.start)}</td><td class="pz-num">${time(p.end)}</td><td class="pz-num">${fmtDur(dur)}</td>
          <td><button class="pz-pen" data-goto="${t.date}" data-pid="${esc(p.project_id ? String(p.project_id) : '')}" data-start="${time(p.start)}" data-end="${time(p.end)}" title="Kommentar in der Projektzeiten-Tabelle bearbeiten">✎</button></td></tr>`;
      }
      if (work.length) html += `<tr class="pz-dsum"><td colspan="5" style="text-align:right">Summe ${esc(parseYmd(t.date).toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' }))}</td><td class="pz-num">${fmtDur(mins)}</td><td></td></tr>`;
    }
    if (html) html += `<tr class="pz-total"><td colspan="5" style="text-align:right">Gesamt</td><td class="pz-num">${fmtDur(total)}</td><td></td></tr>`;
    panel.querySelector('#pz-wbody').innerHTML = html || '<tr><td colspan="7" class="pz-muted">Keine Einträge in dieser Woche.</td></tr>';
    const bad = (n, txt) => `<span class="${n ? 'pz-bad' : ''}">${n} ${txt}</span>`;
    panel.querySelector('#pz-wsum').innerHTML = [
      `<span><b>${fmtDur(total)}</b>${target ? ' / ' + fmtDur(target) + ' Soll' : ''}</span>`,
      bad(noProj, 'ohne Projekt'),
      bad(noComment, 'ohne Kommentar'),
      `<span class="${emptyDays ? 'pz-orange' : ''}">${emptyDays} Arbeitstag(e) ohne Einträge</span>`,
      pending ? `<span>${pending} Tag(e) ausstehend</span>` : '',
    ].filter(Boolean).join('');
  }

  // Tag in der Personio-Liste anzeigen (ggf. Monat wechseln), aufklappen und im Erfassen-Reiter öffnen
  // Scroll-Position aller scrollbaren Vorfahren des Panels merken, um sie wiederherzustellen,
  // wenn Personio beim Aufklappen eines Tages zum Formular springt.
  function keepScroll(ms = 1500) {
    let active = true;
    const els = [];
    // alle Vorfahren merken – beim Seitenladen ist der Scroll-Container evtl. noch nicht scrollbar
    for (let e = panel?.parentElement; e; e = e.parentElement) els.push([e, e.scrollTop]);
    const winY = window.scrollY;
    // Personio fokussiert beim Aufklappen das erste Zeitfeld des Tages -> Fokus zurückholen, ohne zu scrollen
    const keepFocus = panel.contains(document.activeElement) ? document.activeElement : null;
    const onFocus = (ev) => {
      if (!active || panel.contains(ev.target)) return;
      ev.target.blur?.();
      if (keepFocus?.isConnected) keepFocus.focus({ preventScroll: true });
      restore();
    };
    document.addEventListener('focusin', onFocus, true);
    const restore = () => { els.forEach(([e, top]) => { if (e.scrollTop !== top) e.scrollTop = top; }); if (window.scrollY !== winY) window.scrollTo(0, winY); };
    const t0 = Date.now();
    const stop = () => { active = false; document.removeEventListener('focusin', onFocus, true); ['wheel', 'touchstart', 'keydown', 'mousedown'].forEach((ev) => window.removeEventListener(ev, stop, true)); };
    ['wheel', 'touchstart', 'keydown', 'mousedown'].forEach((ev) => window.addEventListener(ev, stop, true)); // Nutzer scrollt selbst -> sofort aufhören
    const loop = () => { if (!active) return; restore(); if (Date.now() - t0 < ms) requestAnimationFrame(loop); else stop(); };
    requestAnimationFrame(loop);
    return stop;
  }

  // scroll = true: zur eigenen Tabelle scrollen (nicht zu Personios Formular).
  // focus = { pid, start, end }: danach in den Kommentar dieses Eintrags springen.
  async function gotoDay(date, scroll = true, focus = null) {
    // erst sofort zur eigenen Tabelle, dann die Position festhalten, weil Personio beim
    // Aufklappen des Tages zu seinem Formular springt
    if (scroll) scrollToPanel();
    const stopKeep = keepScroll(5000);
    const navBtn = (re) => $$('button', $(tid('timesheet-navigation-actions')) || document).find((b) => re.test(b.getAttribute('aria-label') || ''));
    for (let k = 0; k < 24 && !cardFor(date); k++) {
      const dates = cards().map(cardDate).filter(Boolean).sort();
      if (!dates.length) break;
      const btn = date < dates[0] ? navBtn(/vorherig/i) : navBtn(/nächst/i);
      if (!btn) break;
      const before = dates.join();
      btn.click();
      await waitFor(() => cards().map(cardDate).filter(Boolean).sort().join() !== before, 4000);
    }
    const card = cardFor(date);
    if (!card) throw new Error(`Tag ${date} nicht gefunden.`);
    if (card.getAttribute('aria-expanded') !== 'true') card.click();
    showTab('edit');
    const loaded = loadDay(date);
    if (!focus) { setTimeout(stopKeep, 700); return; } // Personio springt teils verzögert
    await Promise.all([loaded, sleep(700)]);
    stopKeep();
    if (state.date === date) focusLine(focus);
  }

  // Panel oben anzeigen – unterhalb von Personios fixierter Kopfzeile, die den oberen Rand verdeckt
  function scrollToPanel() {
    panel.scrollIntoView({ block: 'start' });
    const r = panel.getBoundingClientRect();
    const x = r.left + r.width / 2;
    let y = Math.max(0, r.top);
    while (y < r.top + 300 && !panel.contains(document.elementFromPoint(x, y))) y += 4;
    if (y <= r.top) return;
    let sc = panel.parentElement;
    while (sc && !(sc.scrollHeight > sc.clientHeight && /auto|scroll/.test(getComputedStyle(sc).overflowY))) sc = sc.parentElement;
    (sc || window).scrollBy(0, -(y - r.top + 8));
  }

  // Eintrag in der Tabelle suchen, sichtbar machen und den Kommentar fokussieren
  function focusLine({ pid, start, end }) {
    const same = (l) => l.start === start && l.end === end;
    let i = state.lines.findIndex((l) => same(l) && (!pid || l.pid === pid));
    if (i < 0) i = state.lines.findIndex(same); // z. B. Entwurf mit anderem Projekt
    if (i < 0) { setStatus(`Eintrag ${start}–${end} nicht in der Tabelle gefunden (abweichender Entwurf?).`, true); return; }
    const l = state.lines[i];
    const p = projectById(l.pid) || projectByLabel(l.label);
    const collapsed = ls.get(LS_COLLAPSED, []);
    const group = p ? p.parentName : 'Sonstige';
    if (collapsed.includes(group)) ls.set(LS_COLLAPSED, collapsed.filter((g) => g !== group));
    const sel = `input[data-i="${i}"][data-f="comment"]`;
    render();
    if (!panel.querySelector(sel)) { panel.querySelector('#pz-filter').value = ''; render(); }
    const inp = panel.querySelector(sel);
    if (!inp) return;
    const tr = inp.closest('tr');
    tr.classList.add('pz-hl');
    setTimeout(() => tr.classList.remove('pz-hl'), 2000);
    inp.scrollIntoView({ behavior: 'smooth', block: 'center' });
    inp.focus({ preventScroll: true });
    inp.setSelectionRange(inp.value.length, inp.value.length);
  }

  // ---------- Einhängen & Beobachten ----------
  let autoOpenedFor = '';
  function tick() {
    const grid = $(tid('timesheet-header'))?.closest('[role="treegrid"]');
    if (!grid) return;

    if (!panel) buildPanel();
    if (!panel.isConnected) grid.parentElement.insertBefore(panel, grid);

    const today = todayCard();
    if (settings().autoOpen && today && autoOpenedFor !== location.pathname && !busy) {
      autoOpenedFor = location.pathname;
      // beim automatischen Aufklappen nicht zum Formular springen (Personio fokussiert/scrollt dorthin)
      if (!openCard()) { keepScroll(4000); today.click(); }
    }

    // Die Tabelle startet mit heute. Danach wechselt der Tag NUR über die eigenen Buttons
    // (‹ › Heute) bzw. „Zum Tag“ – Klicks in Personios Liste werden bewusst ignoriert.
    if (!state.date && !busy) {
      // innerhalb einer Stunde dorthin zurück, wo zuletzt gearbeitet wurde, sonst heute
      const last = ls.get(LS_LAST, null);
      const recent = last?.date && Date.now() - (last.ts || 0) < LAST_TTL;
      if (recent && last.week) weekStart = parseYmd(last.week);
      loadDay(recent ? last.date : cardDate(today) || ymd(new Date()));
      if (recent && last.tab === 'week') showTab('week', false);
      if (!getProjects().length) panel.querySelector('#pz-reload').click();
    }
  }

  // Tag in die Tabelle laden: Entwurf, sonst die gespeicherten Einträge aus Personio
  function loadDay(d) {
    state.date = d;
    remember();
    state.lines = ls.get(LS_DRAFT + d, null) ?? [];
    render();
    if (state.lines.length) return Promise.resolve();
    return fetchDayEntries(d).then((lines) => {
      if (state.date === d && !state.lines.length) { state.lines = lines; render(); }
    }).catch((e) => setStatus(`Einträge konnten nicht geladen werden: ${e.message}`, true));
  }

  // gespeicherte Arbeitszeiten eines Tages über Personios Zeiten-Schnittstelle holen
  async function fetchDayEntries(d) {
    const pid = requirePersonId();
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Berlin';
    const res = await fetch(`/svc/attendance-bff/v1/timesheet/${pid}?start_date=${d}&end_date=${d}&timezone=${encodeURIComponent(tz)}`, { credentials: 'include', headers: { accept: 'application/json' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const j = await res.json();
    const tc = (j.timecards || []).find((t) => t.date === d);
    return (tc?.periods || [])
      .filter((p) => p.type === 'work')
      .sort((a, b) => a.start.localeCompare(b.start))
      .map((p) => {
        const proj = p.project_id ? projectById(String(p.project_id)) : null;
        return { pid: proj?.id || (p.project_id ? String(p.project_id) : ''), label: proj?.label || '', start: (p.start || '').slice(11, 16), end: (p.end || '').slice(11, 16), comment: p.comment || '' };
      });
  }

  function start() {
    W.addEventListener('pz-projects', () => render());
    new MutationObserver(() => { clearTimeout(tick._t); tick._t = setTimeout(tick, 150); })
      .observe(document.body, { childList: true, subtree: true });
    tick();
  }
  if (document.body) start();
  else document.addEventListener('DOMContentLoaded', start, { once: true });
})();
