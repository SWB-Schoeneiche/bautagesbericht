/* Bautagesbericht SWB: Bedienung der Seite.
   Adresse:  …/#<code>                      Übersicht der Baustelle
             …/#<code>/JJJJ-MM-TT           Tagesseite (abgegebener Bericht zum Nachlesen)
             …/#<code>/JJJJ-MM-TT/ausfuellen/<n>   Frage n des Berichts
   Was aus den Antworten wird (Feldwerte, PDF), steht in bericht.js. */
(function () {
  "use strict";

  const E = window.BTB_EINSTELLUNGEN || {};
  const B = window.BTB_BERICHT;
  const PROBE = !E.annahme;
  const $ = id => document.getElementById(id);
  const inhalt = $("inhalt");

  // ---------- kleine Helfer ----------
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const iso = d => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  const heute = () => iso(new Date());
  const tagLang = d => B.wtag(d) + ", " + B.dmy(d);
  const uhrzeit = t => new Date(t).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
  const zahlOk = s => /^-?\d{1,3}([.,]\d{1,2})?$/.test(String(s).trim());
  // Mengen dürfen groß sein: 1250, 1.250 oder 1.250,5 (m², kg, Stück)
  const mengeOk = s => /^(\d{1,7}|\d{1,3}(\.\d{3})+)(,\d{1,2})?$|^\d{1,7}\.\d{1,2}$/.test(String(s).trim());
  const stdZahl = s => parseFloat(String(s).trim().replace(",", "."));
  // Stunden von Hand: leer oder 0 ist falsch (null heißt „wie die Arbeitszeit“)
  const stdFalsch = roh => roh != null && (!zahlOk(roh) || !(stdZahl(roh) > 0));
  const DIKTAT = '<p class="diktat">Tipp: Auf der Tastatur das Mikrofon antippen und einfach sprechen.</p>';

  // ---------- Speicher auf dem Handy ----------
  const LS = {
    lies(k, ersatz) { try { const v = localStorage.getItem(k); return v == null ? ersatz : JSON.parse(v); } catch (e) { return ersatz; } },
    schreib(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; /* voll oder gesperrt */ } },
    weg(k) { try { localStorage.removeItem(k); } catch (e) { /* egal */ } }
  };
  // Abgegebene Berichte liegen in IndexedDB (die PDF ist für localStorage zu groß).
  const DB = (() => {
    let offen = null;
    const ersatz = new Map();
    const api = { fluechtig: false };
    function auf() {
      if (!offen) {
        offen = new Promise((ok, nein) => {
          try {
            const r = indexedDB.open("btb", 1);
            r.onupgradeneeded = () => r.result.createObjectStore("berichte", { keyPath: "key" });
            r.onsuccess = () => ok(r.result);
            r.onerror = () => nein(r.error);
          } catch (e) { nein(e); }
        }).catch(() => { api.fluechtig = true; return null; });
      }
      return offen;
    }
    const frage = (db, modus, fn) => new Promise((ok, nein) => {
      const t = db.transaction("berichte", modus);
      const r = fn(t.objectStore("berichte"));
      t.oncomplete = () => ok(r.result);
      t.onerror = t.onabort = () => nein(t.error);
    });
    api.holen = async key => { const db = await auf(); return db ? (await frage(db, "readonly", s => s.get(key))) || null : ersatz.get(key) || null; };
    api.legen = async rec => { const db = await auf(); if (db) await frage(db, "readwrite", s => s.put(rec)); else ersatz.set(rec.key, rec); };
    api.weg = async key => { const db = await auf(); if (db) await frage(db, "readwrite", s => s.delete(key)); else ersatz.delete(key); };
    api.alle = async () => { const db = await auf(); return db ? (await frage(db, "readonly", s => s.getAll())) || [] : [...ersatz.values()]; };
    return api;
  })();

  // ---------- Annahme (Büro-Seite der Abgabe) ----------
  function base64(puffer) {
    const b = new Uint8Array(puffer);
    let s = "";
    for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
    return btoa(s);
  }
  const ANNAHME = PROBE ? {
    // Probe: Baustellen aus einstellungen.js, gesendet wird nichts.
    async stammdaten(code) { const b = (E.probeBaustellen || {})[code]; return b ? { ok: true, baustelle: b } : { ok: false, grund: "unbekannt" }; },
    async abgabe() { return { ok: true, eingang: new Date().toISOString(), nummer: "", gleich: true }; },
    async pdf() { return { ok: true }; },
    async bericht() { return null; }
  } : {
    // Betrieb: Die Annahme (annahme\kern.js) bekommt erst die Antworten und vergibt die Berichtsnummer,
    // danach die PDF mit dieser Nummer. Der Code steht im Inhalt der Anfrage, nie in der Adresse.
    async ruf(daten) {
      // Zeitgrenze: Eine hängende Anfrage soll das Senden nicht für immer aufhalten.
      const stopp = new AbortController();
      const uhr = setTimeout(() => stopp.abort(), 60000);
      try {
        const r = await fetch(E.annahme, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(daten), signal: stopp.signal });
        if (!r.ok) throw new Error("Annahme " + r.status);
        return await r.json();
      } finally { clearTimeout(uhr); }
    },
    stammdaten(code) { return this.ruf({ was: "baustelle", code }); },
    // Schritt 1 nimmt die PDF ohne Nummer gleich mit: Fällt das Handy danach aus, hat das Büro trotzdem den Bericht.
    // „geheim“ kennt nur dieses Handy; nur damit lässt sich in Schritt 2 die PDF mit Nummer nachreichen.
    abgabe(rec) { return this.ruf({ was: "abgabe", code: rec.code, datum: rec.datum, abgabe: rec.abgabe, geheim: rec.geheim, felder: rec.felder, sig: rec.sig, agSig: rec.agSig, pdf: base64(rec.pdf) }); },
    pdf(rec) { return this.ruf({ was: "pdf", code: rec.code, datum: rec.datum, geheim: rec.geheim, pdf: base64(rec.pdf) }); },
    async bericht(code, datum) {
      const a = await this.ruf({ was: "bericht", code, datum, mitPdf: true });
      if (!a || !a.ok) return null;
      const b = a.bericht;
      if (b.pdf) { const roh = atob(b.pdf), bytes = new Uint8Array(roh.length); for (let i = 0; i < roh.length; i++) bytes[i] = roh.charCodeAt(i); b.pdf = bytes.buffer; }
      b.fern = true;   // von einem anderen Gerät abgegeben, hier nur zum Nachlesen
      return b;
    }
  };

  let stamm = null, stammCode = "";
  // Tage, für die bei der Annahme schon ein Bericht liegt (auch von einem anderen Gerät)
  const fernTage = () => LS.lies("btb:" + stammCode + ":tage", {});
  // Fragt die Annahme nach Stammdaten und Tagen der Baustelle und merkt sich beides.
  // Rückgabe: { stamm, neu } oder { fehler: "unbekannt" } oder null (kein Netz, Annahme gestört).
  async function holeStamm(code) {
    const k = "btb:" + code + ":stamm", kt = "btb:" + code + ":tage";
    try {
      const a = await ANNAHME.stammdaten(code);
      if (a && a.ok) {
        const neu = JSON.stringify([LS.lies(k, null), LS.lies(kt, {})]) !== JSON.stringify([a.baustelle, a.tage || {}]);
        LS.schreib(k, a.baustelle); LS.schreib(kt, a.tage || {});
        const geaendert = PROBE ? false : await verworfeneAblegen(code, a.tage || {});
        return { stamm: a.baustelle, neu: neu || geaendert };
      }
      if (a && a.grund === "unbekannt") { LS.weg(k); return { fehler: "unbekannt" }; }
    } catch (e) { /* kein Netz */ }
    return null;
  }
  // Beim Öffnen: Kennt das Handy die Baustelle schon, steht die Seite sofort da und fragt die Annahme im Hintergrund.
  // So wartet bei schlechtem Empfang niemand auf die Startseite. Nur beim allerersten Öffnen braucht es Netz.
  async function ladeStamm(code) {
    const gemerkt = LS.lies("btb:" + code + ":stamm", null);
    if (gemerkt && !PROBE) { frische(code); return { stamm: gemerkt }; }
    return (await holeStamm(code)) || { fehler: "netz" };
  }
  function setzeStamm(daten) {
    stamm = Object.assign({ geraete: E.geraete || [] }, daten);
    if (!stamm.geraete || !stamm.geraete.length) stamm.geraete = E.geraete || [];
  }
  // Auskunft der Annahme nachholen (nach dem Öffnen, beim Zurückkehren zur Seite, wenn wieder Netz da ist).
  let frischt = false;
  async function frische(code) {
    if (frischt || PROBE || !code) return;
    frischt = true;
    try {
      const a = await holeStamm(code);
      if (!a || code !== (stammCode || code)) return;
      // Der Link gilt nicht mehr: beim nächsten Seitenwechsel zeigen, nicht mitten im Ausfüllen (die Antworten bleiben gemerkt).
      if (a.fehler) { if (ansicht !== "formular") { stamm = null; stammCode = ""; zeige(); } return; }
      if (stammCode === code) setzeStamm(a.stamm);
      // Neu zeichnen nur, wenn sich etwas geändert hat. Mitten im Ausfüllen nur, wenn für genau diesen Tag
      // inzwischen ein Bericht bei der Annahme liegt (dann gibt es nur noch die Tagesseite).
      if (a.neu && stammCode === code && (ansicht !== "formular" || fernTage()[ort.datum])) zeige();
      sendeAlle();
    } finally { frischt = false; }
  }
  // Legt einen Bericht auf diesem Handy beiseite (nicht gelöscht), damit der Tag hier neu ausgefüllt werden kann.
  async function beiseite(rec) {
    const alt = rec.key;
    rec.key = alt + "|verworfen|" + rec.abgabe;
    rec.verworfen = true;
    await DB.legen(rec);
    await DB.weg(alt);
  }
  // Hat das Büro einen Bericht verworfen (falscher Tag, Testbericht), kennt die Annahme den Tag nicht mehr.
  // Geprüft wird nur mit frischer Auskunft der Annahme. Rückgabe: ob sich auf diesem Handy etwas geändert hat.
  async function verworfeneAblegen(code, tage) {
    let geaendert = false;
    for (const rec of await DB.alle()) {
      if (rec.code !== code || rec.verworfen || tage[rec.datum]) continue;
      if (rec.abgelehnt) {
        // Dieser Bericht war nicht übernommen worden, weil schon der eines anderen Geräts vorlag. Den hat das Büro
        // verworfen, der Tag ist frei: Jetzt wird dieser hier gesendet („Ruf im Büro an, wenn deiner gelten soll“).
        rec.abgelehnt = false; rec.gesendet = false; rec.eingang = null;
        await DB.legen(rec); geaendert = true;
        continue;
      }
      // Nur Berichte, die die Annahme schon einmal angenommen hat (Nummer vergeben): Die sind verworfen.
      if (rec.nummer == null || rec.nummer === "") continue;
      await beiseite(rec); geaendert = true;
    }
    return geaendert;
  }

  // ---------- Senden ----------
  let sendet = false, ansicht = "";
  async function sendeAlle() {
    if (sendet) return;
    sendet = true;
    let neu = false, versucht = false;
    try {
      for (const rec of await DB.alle()) {
        if (rec.gesendet || rec.verworfen) continue;
        versucht = true;
        try {
          // Schritt 1: Antworten senden, die Annahme vergibt die Berichtsnummer (bei Wiederholung dieselbe).
          if (rec.nummer == null) {
            const a = await ANNAHME.abgabe(rec);
            // „fehler“ ist eine vorübergehende Störung der Annahme: wie kein Netz, beim nächsten Mal wieder.
            if (a && a.grund === "fehler") continue;
            // Das Büro hat genau diesen Bericht verworfen, das Handy hatte die erste Antwort nur nie bekommen.
            if (a && a.grund === "verworfen") { await beiseite(rec); neu = true; continue; }
            if (!a || !a.ok) { if (a && a.grund !== rec.sendefehler) { rec.sendefehler = a.grund || "fehler"; await DB.legen(rec); neu = true; } continue; }
            rec.eingang = a.eingang || new Date().toISOString();
            rec.sendefehler = "";
            if (a.gleich === false) {   // für diesen Tag lag schon der Bericht eines anderen Geräts vor: der bleibt
              rec.gesendet = true; rec.abgelehnt = true; await DB.legen(rec); neu = true; continue;
            }
            rec.nummer = a.nummer;
            if (rec.nummer !== "") {   // Nummer in die PDF auf dem Handy eintragen
              await ladeSkript("pdf-lib.min.js");
              const bytes = await B.nummerEintragen(window.PDFLib, rec.pdf, rec.nummer);
              rec.pdf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
              rec.felder.text.bericht_nr = String(rec.nummer);
            }
            await DB.legen(rec);
          }
          // Schritt 2: die PDF mit Nummer senden
          const p = await ANNAHME.pdf(rec);
          if (p && p.ok) { rec.gesendet = true; rec.sendefehler = ""; await DB.legen(rec); neu = true; }
          else if (p && p.grund !== "fehler" && p.grund !== rec.sendefehler) { rec.sendefehler = p.grund || "fehler"; await DB.legen(rec); neu = true; }
        } catch (e) { /* kein Netz: beim nächsten Öffnen wieder */ }
      }
    } finally { sendet = false; }
    if ((neu && ansicht !== "formular") || (versucht && ansicht === "tag")) zeige();
  }

  // ---------- Antworten (Entwurf) ----------
  let z = null, zSchluessel = "";
  const leer = () => ({
    von: "07:00", bis: "16:00", pause: 60, wetter: {}, t7: "", t12: "",
    pers: { vorarbeiter: 1, facharbeiter: 0, helfer: 0 }, std: {},
    nu: "", nuText: "", geraete: {}, geraeteKeine: false, geraetFrei: "", lief: "", liefText: "",
    leistungen: [{ was: "", wo: "", menge: "", einheit: "" }], lstGefragt: false,
    beh: "", behText: "", behVon: "", behBis: "", behAng: "", ano: "", anoText: "", vork: "", vorkText: "",
    fotos: 0, fotosGefragt: false, name: LS.lies("btb:name", ""), sig: null, agJa: null, agName: "", agSig: null,
    vomVortag: false, stdGefragt: false, gstdGefragt: false, tGefragt: false, behGefragt: false, nr: 0
  });
  function ladeEntwurf(code, datum) {
    const k = "btb:" + code + ":e:" + datum;
    if (z && zSchluessel === k) return;
    zSchluessel = k;
    const gemerkt = LS.lies(k, null);
    if (gemerkt) { z = Object.assign(leer(), gemerkt); return; }
    z = leer();
    const v = LS.lies("btb:" + code + ":vortag", null);   // Arbeitszeit, Personal und Geräte vom letzten Bericht
    if (v) {
      Object.assign(z, { von: v.von, bis: v.bis, pause: v.pause, pers: v.pers, geraeteKeine: !!v.geraeteKeine, vomVortag: true });
      // nur Geräte, die es in der Liste noch gibt: sonst stünde eines im Bericht, das niemand sieht und abwählen kann
      // mit den Stunden von dort; fehlen sie (älterer Stand), bleibt das Feld leer und die Seite fragt danach
      (v.geraete || []).filter(g => stamm.geraete.indexOf(g) >= 0).forEach(g => { z.geraete[g] = (v.geraeteStd && v.geraeteStd[g]) || ""; });
    }
  }
  let speicherGewarnt = false;
  const merke = () => {
    if (LS.schreib(zSchluessel, z) || speicherGewarnt) return;
    speicherGewarnt = true;
    fehler("Dieses Handy speichert die Antworten gerade nicht zwischen. Lass die Seite offen, bis der Bericht abgegeben ist.");
  };
  const brutto = () => B.stdJePerson(z) + Number(z.pause || 0) / 60;   // Stunden von Beginn bis Ende

  // ---------- Fragen ----------
  // Jede Frage: titel, hilfe, html(), an() nach dem Einsetzen, pruef() = Fehlertext oder "",
  // frage() = einmalige Nachfrage, die sich mit einem zweiten Tipp auf „Weiter“ übergehen lässt.
  const S = [];
  const PAUSEN = [0, 15, 30, 45, 60, 90];
  const druck = (el, an) => el.setAttribute("aria-pressed", an ? "true" : "false");
  function bind(id, schluessel, danach) {
    const f = $(id);
    f.oninput = f.onchange = () => { z[schluessel] = f.value; merke(); if (danach) danach(); };
  }
  function jaNein(k, keineText, jaText, feldname, beispiel) {
    return `<div class="reihe"><button type="button" class="wahl" id="k_keine" aria-pressed="${z[k] === "keine"}">${keineText}</button>
      <button type="button" class="wahl" id="k_ja" aria-pressed="${z[k] === "ja"}">${jaText}</button></div>
      <div id="k_mehr" ${z[k] === "ja" ? "" : "hidden"}>
      <label class="feld"><span>${feldname}</span><textarea id="k_text" rows="4" placeholder="${esc(beispiel)}">${esc(z[k + "Text"])}</textarea></label>${DIKTAT}</div>`;
  }
  function jaNeinAn(k, danach) {
    $("k_keine").onclick = () => { z[k] = "keine"; merke(); weiter(); };
    $("k_ja").onclick = () => { z[k] = "ja"; merke(); druck($("k_ja"), true); druck($("k_keine"), false); $("k_mehr").hidden = false; $("k_text").focus(); if (danach) danach(); };
    bind("k_text", k + "Text");
  }
  const jaNeinPruef = (k, was) => !z[k] ? "Bitte eine der beiden Antworten antippen." : (z[k] === "ja" && !z[k + "Text"].trim() ? (was || "Bitte eintragen, was es war.") : "");
  let fokusNach = "";   // Feld, zu dem die Seite nach einer Fehlermeldung springt
  const gesehen = n => !!(z.gesehen && z.gesehen[n]);   // Schritt wurde in diesem Bericht schon mit „Weiter“ bestätigt
  let zurUebersicht = false;   // aus „Alles richtig?“ zu einem Schritt gesprungen: danach wieder dorthin

  S.push({
    titel: "Arbeitszeit", kurz: "Arbeitszeit",
    hilfe: () => z.vomVortag && !gesehen(0) ? "Übernommen vom letzten Bericht. Nur ändern, wenn es an diesem Tag anders war." : "Beginn, Ende und alle Pausen zusammen.",
    html: () => `<div class="reihe"><label class="feld"><span>Beginn</span><input type="time" id="f_von" value="${esc(z.von)}"></label>
      <label class="feld"><span>Ende</span><input type="time" id="f_bis" value="${esc(z.bis)}"></label></div>
      <p class="feldname" id="l_pause">Pausen zusammen</p>
      <div class="chips" role="group" aria-labelledby="l_pause">${PAUSEN.map(p =>
        `<button type="button" class="wahl" data-p="${p}" aria-pressed="${Number(z.pause) === p}">${p ? p + " Min." : "Keine"}</button>`).join("")}</div>
      <label class="feld"><span>Andere Pausendauer (Minuten)</span><input type="text" inputmode="numeric" id="f_pfrei" autocomplete="off"
        value="${PAUSEN.indexOf(Number(z.pause)) >= 0 ? "" : esc(z.pause)}"></label>
      <p class="ergebnis" id="f_info" aria-live="polite"></p>`,
    an() {
      const info = () => { $("f_info").textContent = B.komma(B.stdJePerson(z)) + " Std. je Person"; };
      const chips = () => inhalt.querySelectorAll("[data-p]").forEach(x => druck(x, Number(x.dataset.p) === Number(z.pause)));
      bind("f_von", "von", info); bind("f_bis", "bis", info);
      inhalt.querySelectorAll("[data-p]").forEach(k => { k.onclick = () => { z.pause = Number(k.dataset.p); $("f_pfrei").value = ""; merke(); chips(); info(); }; });
      $("f_pfrei").oninput = () => { const v = $("f_pfrei").value.trim(); if (/^\d{1,3}$/.test(v)) { z.pause = Number(v); merke(); chips(); info(); } };
      info();
    },
    pruef() {
      const frei = $("f_pfrei");
      if (frei && frei.value.trim() && !/^\d{1,3}$/.test(frei.value.trim())) return "Bitte die Pause in Minuten als Zahl eintragen, zum Beispiel 20.";
      if (!z.von || !z.bis) return "Bitte Beginn und Ende eintragen.";
      if (z.bis <= z.von) return "Das Ende muss nach dem Beginn liegen.";
      return B.stdJePerson(z) <= 0 ? "Die Pause ist so lang wie die Arbeitszeit oder länger. Bitte Pause oder Zeiten ändern." : "";
    }
  });

  S.push({
    titel: "Wie war das Wetter?", kurz: "Wetter",
    hilfe: () => "Alles antippen, was gepasst hat. Dazu die Temperatur um 7 und um 12 Uhr, ein Schätzwert reicht.",
    html: () => `<div class="kacheln">${B.WETTER.map(w => `<button type="button" class="wahl" data-w="${w[0]}" aria-pressed="${!!z.wetter[w[0]]}">${w[1]}</button>`).join("")}</div>
      <div class="reihe">${[["t7", "7 Uhr"], ["t12", "12 Uhr"]].map(t => `<div><label class="feld" for="f_${t[0]}"><span>${t[1]} (°C)</span></label>
        <div class="temp"><input type="text" inputmode="decimal" id="f_${t[0]}" value="${esc(z[t[0]])}" autocomplete="off">
        <button type="button" class="rund" data-vz="${t[0]}" aria-label="Vorzeichen ${t[1]} wechseln, für Frost">±</button></div></div>`).join("")}</div>`,
    an() {
      inhalt.querySelectorAll("[data-w]").forEach(k => { k.onclick = () => { z.wetter[k.dataset.w] = !z.wetter[k.dataset.w]; druck(k, z.wetter[k.dataset.w]); merke(); }; });
      bind("f_t7", "t7"); bind("f_t12", "t12");
      inhalt.querySelectorAll("[data-vz]").forEach(k => { k.onclick = () => { const s = k.dataset.vz, f = $("f_" + s); f.value = f.value.trim().startsWith("-") ? f.value.trim().slice(1) : "-" + f.value.trim(); z[s] = f.value; merke(); f.focus(); }; });
    },
    pruef: () => !B.WETTER.some(w => z.wetter[w[0]]) ? "Bitte mindestens ein Wetter antippen."
      : (!zahlOk(z.t7) || !zahlOk(z.t12) ? "Bitte beide Temperaturen als Zahl eintragen, zum Beispiel 4 oder -2." : ""),
    frage() {
      const schief = [["t7", "7 Uhr"], ["t12", "12 Uhr"]].filter(x => stdZahl(z[x[0]]) > 45 || stdZahl(z[x[0]]) < -30);
      if (z.tGefragt || !schief.length) return "";
      z.tGefragt = true; merke();
      fokusNach = "f_" + schief[0][0];
      return "Die Temperatur um " + schief.map(x => x[1]).join(" und ") + " sieht nach einem Tippfehler aus. Wenn sie stimmt, nochmal auf „Weiter“ tippen.";
    }
  });

  S.push({
    titel: "Wer war von der SWB da?", kurz: "Personal",
    hilfe: () => "Nur die Anzahl, keine Namen. Die Stunden kommen aus der Arbeitszeit; ändern, wenn jemand kürzer da war.",
    html: () => B.ROLLEN.map(r => `<div class="karte zaehler"><div id="n_${r[0]}">${r[1]}</div><div class="steuer">
      <button type="button" class="rund" data-m="${r[0]}" aria-label="${r[1]}: einer weniger">−</button>
      <span class="zahl" id="z_${r[0]}" aria-live="polite">${z.pers[r[0]]}</span>
      <button type="button" class="rund" data-p="${r[0]}" aria-label="${r[1]}: einer mehr">+</button></div>
      <label class="std" id="sl_${r[0]}" ${z.pers[r[0]] ? "" : "hidden"}>Std. je Person
      <input type="text" inputmode="decimal" id="s_${r[0]}" value="${esc(B.personStd(z, r[0]))}" autocomplete="off"></label></div>`).join(""),
    an() {
      B.ROLLEN.forEach(r => {
        const k = r[0];
        const neu = d => { z.pers[k] = Math.max(0, Math.min(30, z.pers[k] + d)); $("z_" + k).textContent = z.pers[k]; $("sl_" + k).hidden = !z.pers[k]; merke(); };
        inhalt.querySelector(`[data-m="${k}"]`).onclick = () => neu(-1);
        inhalt.querySelector(`[data-p="${k}"]`).onclick = () => neu(1);
        const f = $("s_" + k);
        f.oninput = () => { z.std[k] = f.value.trim() === B.komma(B.stdJePerson(z)) ? null : f.value; merke(); };
      });
    },
    pruef: () => !B.ROLLEN.some(r => z.pers[r[0]] > 0) ? "Mindestens eine Person muss da gewesen sein."
      : (() => {
        const r = B.ROLLEN.find(x => z.pers[x[0]] > 0 && stdFalsch(z.std[x[0]]));
        if (!r) return "";
        fokusNach = "s_" + r[0];
        return "Bei „" + r[1] + "“ die Stunden bitte als Zahl größer 0 eintragen, zum Beispiel 8 oder 7,5.";
      })(),
    frage() {
      if (z.stdGefragt || !B.ROLLEN.some(r => z.pers[r[0]] > 0 && stdZahl(B.personStd(z, r[0])) > brutto())) return "";
      z.stdGefragt = true; merke();
      return "Da stehen mehr Stunden, als die Arbeitszeit lang ist. Wenn es stimmt, nochmal auf „Weiter“ tippen.";
    }
  });

  S.push({
    titel: "Nachunternehmer vor Ort?", kurz: "Nachunternehmer",
    hilfe: () => "Fremde Firmen, die für die SWB gearbeitet haben.",
    html: () => jaNein("nu", "Keine", "Ja", "Firma, Anzahl Personen, Stunden", "z. B. Firma Meier, 2 Personen, je 8 Std."),
    an() { jaNeinAn("nu"); }, pruef: () => jaNeinPruef("nu", "Bitte Firma, Anzahl Personen und Stunden eintragen.")
  });

  S.push({
    titel: "Welche Geräte liefen?", kurz: "Geräte",
    hilfe: () => !z.vomVortag || gesehen(4) || !Object.keys(z.geraete).length ? "Gerät antippen und seine Stunden eintragen."
      : Object.keys(z.geraete).some(g => z.geraete[g] === "") ? "Die Geräte sind vom letzten Bericht übernommen. Bitte ihre Stunden eintragen und antippen, was dazukam oder wegfiel."
      : "Übernommen vom letzten Bericht, mit den Stunden von dort. Antippen, was dazukam oder wegfiel, und die Stunden prüfen.",
    html: () => `${stamm.geraete.map((g, i) => `<div class="geraet"><button type="button" class="wahl" data-g="${i}" aria-pressed="${g in z.geraete}">${esc(g)}</button>
        <input type="text" inputmode="decimal" id="g_${i}" aria-label="Stunden ${esc(g)}" value="${g in z.geraete && z.geraete[g] !== "" ? esc(B.geraetStd(z, g)) : ""}" placeholder="Std." ${g in z.geraete ? "" : "hidden"} autocomplete="off"></div>`).join("")}
      <label class="feld"><span>Anderes Gerät (Art und Stunden)</span><input type="text" id="f_gf" value="${esc(z.geraetFrei)}" placeholder="z. B. Mobilbagger 4 Std."></label>
      <button type="button" class="wahl" id="g_keine" aria-pressed="${z.geraeteKeine}">Keine Geräte</button>`,
    an() {
      stamm.geraete.forEach((g, i) => {
        const k = inhalt.querySelector(`[data-g="${i}"]`), f = $("g_" + i);
        k.onclick = () => {
          if (g in z.geraete) { delete z.geraete[g]; f.hidden = true; }
          else { z.geraete[g] = ""; f.value = ""; f.hidden = false; z.geraeteKeine = false; druck($("g_keine"), false); }
          druck(k, g in z.geraete); merke();
          if (g in z.geraete) f.focus();   // ein neues Gerät hat noch keine Stunden: gleich danach fragen
        };
        f.oninput = () => { z.geraete[g] = f.value.trim(); merke(); };
      });
      bind("f_gf", "geraetFrei", () => { if (z.geraetFrei.trim()) { z.geraeteKeine = false; druck($("g_keine"), false); } });
      $("g_keine").onclick = () => { z.geraeteKeine = true; z.geraete = {}; z.geraetFrei = ""; merke(); weiter(); };
    },
    pruef: () => !z.geraeteKeine && !Object.keys(z.geraete).length && !z.geraetFrei.trim() ? "Bitte Geräte antippen oder „Keine Geräte“."
      : (() => {
        const g = Object.keys(z.geraete).find(x => stdFalsch(z.geraete[x]));
        if (g == null) return "";
        fokusNach = "g_" + stamm.geraete.indexOf(g);
        return "Bei „" + g + "“ fehlen die Stunden. Bitte als Zahl größer 0 eintragen, zum Beispiel 8 oder 3,5.";
      })(),
    frage() {
      if (z.gstdGefragt || !Object.keys(z.geraete).some(g => stdZahl(B.geraetStd(z, g)) > brutto())) return "";
      z.gstdGefragt = true; merke();
      return "Bei einem Gerät stehen mehr Stunden, als die Arbeitszeit lang ist. Wenn es stimmt, nochmal auf „Weiter“ tippen.";
    }
  });

  S.push({
    titel: "Lieferungen und Material?", kurz: "Lieferungen",
    hilfe: () => "Was kam an oder wurde abgeholt, was wurde abgefahren?",
    html: () => jaNein("lief", "Keine", "Ja", "Lieferant, Material, Menge, Lieferschein-Nr.", "z. B. GRAF: 12 t RC 0/32, Lieferschein 48812"),
    an() { jaNeinAn("lief"); }, pruef: () => jaNeinPruef("lief", "Bitte eintragen, was geliefert, abgeholt oder abgefahren wurde.")
  });

  S.push({
    titel: "Was habt ihr geschafft?", kurz: "Leistungen",
    hilfe: () => "Je Leistung: was, wo und wie viel. Damit ist die Arbeit gegenüber dem Auftraggeber belegt.",
    html: () => z.leistungen.map((l, i) => `<fieldset class="karte"><legend>Leistung ${i + 1}</legend>
        <label class="feld"><span>Was wurde gemacht?</span><textarea id="l_was_${i}" rows="2" placeholder="z. B. Pflaster verlegt">${esc(l.was)}</textarea></label>
        <label class="feld"><span>Wo? (Abschnitt, Haus, Achse)</span><input type="text" id="l_wo_${i}" value="${esc(l.wo)}" placeholder="z. B. Zufahrt, vorderer Teil"></label>
        <label class="feld"><span>Wie viel?</span><input type="text" inputmode="decimal" id="l_m_${i}" value="${esc(l.menge)}" placeholder="z. B. 35" autocomplete="off"></label>
        <div class="chips" role="group" aria-label="Einheit zu Leistung ${i + 1}">${B.EINHEITEN.map(e =>
          `<button type="button" class="wahl" data-e="${esc(e)}" data-i="${i}" aria-pressed="${l.einheit === e}">${esc(e)}</button>`).join("")}</div>
        ${z.leistungen.length > 1 ? `<button type="button" class="klein" data-weg="${i}">Leistung ${i + 1} entfernen</button>` : ""}</fieldset>`).join("")
      + `${DIKTAT}<button type="button" class="knopf neben" id="l_neu">+ Weitere Leistung</button>`,
    an() {
      z.leistungen.forEach((l, i) => {
        [["was", "l_was_"], ["wo", "l_wo_"], ["menge", "l_m_"]].forEach(p => { const f = $(p[1] + i); f.oninput = () => { l[p[0]] = f.value; merke(); }; });
      });
      inhalt.querySelectorAll("[data-e]").forEach(k => { k.onclick = () => {
        const l = z.leistungen[Number(k.dataset.i)];
        l.einheit = l.einheit === k.dataset.e ? "" : k.dataset.e; merke();
        inhalt.querySelectorAll(`[data-e][data-i="${k.dataset.i}"]`).forEach(x => druck(x, x.dataset.e === l.einheit));
      }; });
      inhalt.querySelectorAll("[data-weg]").forEach(k => { k.onclick = () => { z.leistungen.splice(Number(k.dataset.weg), 1); merke(); formular(); }; });
      $("l_neu").onclick = () => { z.leistungen.push({ was: "", wo: "", menge: "", einheit: "" }); merke(); formular(); $("l_was_" + (z.leistungen.length - 1)).focus(); };
    },
    pruef() {
      const voll = z.leistungen.filter(l => l.was.trim());
      if (!voll.length) return "Bitte mindestens eine Leistung eintragen.";
      for (let i = 0; i < z.leistungen.length; i++) {
        const l = z.leistungen[i];
        if (!l.was.trim() && (l.wo.trim() || l.menge.trim())) return `Bei Leistung ${i + 1} fehlt, was gemacht wurde.`;
        if (l.menge.trim() && !mengeOk(l.menge)) return `Bei Leistung ${i + 1} die Menge bitte als Zahl eintragen, zum Beispiel 35 oder 1250.`;
        if (l.menge.trim() && !l.einheit) return `Bei Leistung ${i + 1} bitte die Einheit antippen.`;
      }
      return "";
    },
    frage() {
      if (z.lstGefragt) return "";
      const n = z.leistungen.findIndex(l => l.was.trim() && (!l.wo.trim() || !l.menge.trim()));
      if (n < 0) return "";
      z.lstGefragt = true; merke();
      return `Bei Leistung ${n + 1} fehlt Ort oder Menge. Danach fragt der Auftraggeber. Wenn es so stimmt, nochmal auf „Weiter“ tippen.`;
    }
  });

  S.push({
    titel: "Gab es Behinderungen?", kurz: "Behinderungen",
    hilfe: () => "Alles, was die Arbeit aufgehalten hat: Vorleistung fehlt, Plan fehlt, Zufahrt gesperrt, Wetter.",
    html: () => jaNein("beh", "Keine", "Ja", "Ursache und Auswirkung", "z. B. Zufahrt durch Fremdfirma versperrt, kein Material an die Einbaustelle")
      + `<div id="b_mehr" ${z.beh === "ja" ? "" : "hidden"}>
        <div class="reihe"><label class="feld"><span>von (Uhrzeit)</span><input type="time" id="f_bv" value="${esc(z.behVon)}"></label>
        <label class="feld"><span>bis (Uhrzeit)</span><input type="time" id="f_bb" value="${esc(z.behBis)}"></label></div>
        <p class="leise">Dauert sie noch an, trag das Arbeitsende ein.</p>
        <p class="feldname" id="l_ang">Weiß der Auftraggeber schon schriftlich Bescheid?</p>
        <div class="reihe" role="group" aria-labelledby="l_ang"><button type="button" class="wahl" data-a="ja" aria-pressed="${z.behAng === "ja"}">Ja</button>
        <button type="button" class="wahl" data-a="nein" aria-pressed="${z.behAng === "nein"}">Nein</button></div>
        <div class="hinweis" id="h_beh" ${z.behAng === "nein" ? "" : "hidden"}><strong>Wichtig:</strong> Der Bericht ersetzt nicht die schriftliche Behinderungsanzeige an den Auftraggeber. Ruf heute noch im Büro an.</div></div>`,
    an() {
      jaNeinAn("beh", () => { $("b_mehr").hidden = false; });
      bind("f_bv", "behVon"); bind("f_bb", "behBis");
      inhalt.querySelectorAll("[data-a]").forEach(k => { k.onclick = () => { z.behAng = k.dataset.a; merke(); inhalt.querySelectorAll("[data-a]").forEach(x => druck(x, x === k)); $("h_beh").hidden = z.behAng !== "nein"; }; });
    },
    pruef: () => jaNeinPruef("beh") || (z.beh !== "ja" ? "" : (!z.behVon || !z.behBis ? "Bitte eintragen, von wann bis wann." : z.behBis <= z.behVon ? "Das Ende der Behinderung muss nach ihrem Beginn liegen." : (!z.behAng ? "Bitte antippen, ob der Auftraggeber schriftlich Bescheid weiß." : ""))),
    frage() {
      if (z.beh !== "ja" || z.behGefragt || (z.behVon >= z.von && z.behBis <= z.bis)) return "";
      z.behGefragt = true; merke();
      return "Die Behinderung liegt außerhalb der Arbeitszeit (" + z.von + " bis " + z.bis + " Uhr). Wenn es stimmt, nochmal auf „Weiter“ tippen.";
    }
  });

  S.push({
    titel: "Anordnungen des Auftraggebers?", kurz: "Anordnungen",
    hilfe: () => "Hat jemand vom Auftraggeber etwas angeordnet, geändert oder besichtigt?",
    html: () => jaNein("ano", "Keine", "Ja", "Wer hat was angeordnet?", "z. B. Herr X: Bordstein 10 cm tiefer setzen"),
    an() { jaNeinAn("ano"); }, pruef: () => jaNeinPruef("ano")
  });

  S.push({
    titel: "Bedenken, Mängel, Vorkommnisse?", kurz: "Vorkommnisse",
    hilfe: () => "Schäden, Unfälle, Prüfungen, Arbeit eingestellt. Bei Unfällen keine Namen und keine Verletzungen, das gehört ins Verbandbuch.",
    html: () => jaNein("vork", "Keine", "Ja", "Was ist passiert?", "z. B. Leitung angefahren, Versorger informiert"),
    an() { jaNeinAn("vork"); }, pruef: () => jaNeinPruef("vork")
  });

  S.push({
    titel: "Wie viele Fotos gibt es von diesem Tag?", kurz: "Fotos",
    hilfe: () => "Nur die Anzahl. Die Fotos selbst lädst du wie gewohnt mit Synology Drive in den Ordner „" + B.FOTO_ORDNER + "“.",
    html: () => `<div class="karte zaehler"><div id="n_fotos">Fotos</div><div class="steuer">
      <button type="button" class="rund" id="fo_m" aria-label="ein Foto weniger">−</button>
      <span class="zahl" id="fo_z" aria-live="polite">${Number(z.fotos || 0)}</span>
      <button type="button" class="rund" id="fo_p" aria-label="ein Foto mehr">+</button></div></div>
      <button type="button" class="knopf neben" id="fo_5">+ 5 Fotos</button>`,
    an() {
      const neu = d => { z.fotos = Math.max(0, Math.min(999, Number(z.fotos || 0) + d)); $("fo_z").textContent = z.fotos; merke(); };
      $("fo_m").onclick = () => neu(-1); $("fo_p").onclick = () => neu(1); $("fo_5").onclick = () => neu(5);
    },
    pruef: () => "",
    frage() {
      if (Number(z.fotos || 0) > 0 || z.fotosGefragt) return "";
      z.fotosGefragt = true; merke();
      return "Wirklich keine Fotos? Fotos sind der beste Beleg. Wenn es stimmt, nochmal auf „Weiter“ tippen.";
    }
  });

  S.push({
    titel: "Deine Unterschrift", kurz: "Unterschrift",
    hilfe: () => "Dein Name wird auf diesem Handy gemerkt. Unterschreibe mit dem Finger im hellen Feld.",
    html: () => `<label class="feld"><span>Name Vorarbeiter / Bauleiter SWB</span><input type="text" id="f_n" value="${esc(z.name)}" autocomplete="name"></label>
      <p class="feldname" id="l_sig">Unterschrift</p>
      <canvas class="sig" id="sig1" role="img" aria-labelledby="l_sig"></canvas>
      <button type="button" class="klein" id="sig1x">Unterschrift löschen</button>`,
    an() { bind("f_n", "name", () => LS.schreib("btb:name", z.name)); unterschrift("sig1", "sig"); },
    pruef: () => !z.name.trim() ? "Bitte deinen Namen eintragen." : (!z.sig ? "Bitte im hellen Feld unterschreiben." : "")
  });

  S.push({
    titel: "Unterschreibt der Auftraggeber?", kurz: "Auftraggeber",
    hilfe: () => "Freiwillig: „zur Kenntnis genommen“, keine Anerkennung des Inhalts. Reich ihm dafür das Handy.",
    html: () => `<div class="reihe"><button type="button" class="wahl" id="ag_nein" aria-pressed="${z.agJa === false}">Nein</button>
      <button type="button" class="wahl" id="ag_ja" aria-pressed="${z.agJa === true}">Ja</button></div>
      <div id="ag_mehr" ${z.agJa ? "" : "hidden"}>
      <label class="feld"><span>Name Auftraggeber / Bauleitung</span><input type="text" id="f_agn" value="${esc(z.agName)}" autocomplete="off"></label>
      <p class="feldname" id="l_sig2">Unterschrift Auftraggeber</p>
      <canvas class="sig" id="sig2" role="img" aria-labelledby="l_sig2"></canvas>
      <button type="button" class="klein" id="sig2x">Unterschrift löschen</button></div>`,
    an() {
      $("ag_nein").onclick = () => { z.agJa = false; merke(); weiter(); };
      $("ag_ja").onclick = () => { z.agJa = true; merke(); druck($("ag_ja"), true); druck($("ag_nein"), false); $("ag_mehr").hidden = false; unterschrift("sig2", "agSig"); $("f_agn").focus(); };
      bind("f_agn", "agName");
      if (z.agJa) unterschrift("sig2", "agSig");
    },
    pruef: () => z.agJa === null ? "Bitte „Nein“ oder „Ja“ antippen." : (!z.agJa ? "" : (!z.agName.trim() ? "Bitte den Namen des Auftraggebers eintragen." : (!z.agSig ? "Bitte unterschreiben lassen oder „Nein“ antippen." : "")))
  });

  const LETZTE = S.length;   // danach kommt die Zusammenfassung

  // ---------- Unterschrift mit dem Finger ----------
  function unterschrift(id, schluessel) {
    const c = $(id);
    if (!c || c.dataset.an) return;
    c.dataset.an = "1";
    const r = c.getBoundingClientRect(), dpr = Math.min(window.devicePixelRatio || 1, 2);
    c.width = Math.round(r.width * dpr); c.height = Math.round(r.height * dpr);
    const g = c.getContext("2d");
    g.scale(dpr, dpr); g.lineWidth = 2.8; g.lineCap = g.lineJoin = "round"; g.strokeStyle = "#0B2A6B";
    let malt = false;
    if (z[schluessel]) {   // gemerkte Unterschrift wieder zeigen
      const bild = new Image();
      bild.onload = () => { const s = Math.min((r.width - 20) / bild.width, (r.height - 20) / bild.height, 1); g.drawImage(bild, 10, 10, bild.width * s, bild.height * s); };
      bild.src = z[schluessel];
    }
    const ort = e => { const b = c.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
    c.onpointerdown = e => { malt = true; try { c.setPointerCapture(e.pointerId); } catch (x) { /* egal */ } const p = ort(e); g.beginPath(); g.moveTo(p[0], p[1]); e.preventDefault(); };
    c.onpointermove = e => { if (!malt) return; const p = ort(e); g.lineTo(p[0], p[1]); g.stroke(); };
    c.onpointerup = c.onpointercancel = c.onpointerleave = () => { if (!malt) return; malt = false; z[schluessel] = zuschnitt(c); merke(); };
    $(id + "x").onclick = () => { g.clearRect(0, 0, r.width, r.height); z[schluessel] = null; merke(); };
  }
  // Schneidet die Unterschrift auf die Striche zu, damit sie in der PDF das Feld füllt. Zu klein gilt als nicht unterschrieben.
  function zuschnitt(c) {
    const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
    let x0 = c.width, y0 = c.height, x1 = -1, y1 = -1;
    for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
      if (d[(y * c.width + x) * 4 + 3] > 20) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
    if (x1 - x0 < c.width * 0.12) return null;
    const rand = 6;
    x0 = Math.max(0, x0 - rand); y0 = Math.max(0, y0 - rand); x1 = Math.min(c.width - 1, x1 + rand); y1 = Math.min(c.height - 1, y1 + rand);
    const k = document.createElement("canvas");
    k.width = x1 - x0 + 1; k.height = y1 - y0 + 1;
    k.getContext("2d").drawImage(c, x0, y0, k.width, k.height, 0, 0, k.width, k.height);
    return k.toDataURL("image/png");
  }

  // ---------- Ansichten ----------
  let ort = { code: "", datum: "", nr: 0 };
  const adresse = (datum, nr) => "#" + ort.code + (datum ? "/" + datum + (nr == null ? "" : "/ausfuellen/" + nr) : "");
  function rahmen(art, titelText) {
    if (ansicht) window.scrollTo(0, 0);   // nicht beim ersten Aufbau: das kostet dort nur Zeit
    ansicht = art;
    $("fuss").hidden = art !== "formular";
    $("fortschritt").hidden = art !== "formular";
    $("heim").setAttribute("href", ort.code ? "#" + ort.code : "#");
    document.title = (titelText ? titelText + " · " : "") + "Bautagesbericht SWB";
  }
  function meldung(titel, text, extra) {
    rahmen("meldung", titel);
    inhalt.innerHTML = `<h1 tabindex="-1">${esc(titel)}</h1><p>${esc(text)}</p>${extra || ""}`;
  }

  async function startseite() {
    const alle = (await DB.alle()).filter(r => r.code === ort.code && !r.verworfen);
    const nach = {};
    alle.forEach(r => { nach[r.datum] = r; });
    const h = heute(), rec = nach[h], entwurf = LS.lies("btb:" + ort.code + ":e:" + h, null);
    const offen = alle.filter(r => !r.gesendet).length;
    const fern = fernTage();
    rahmen("start", stamm.name);
    let tage = "";
    for (let i = 1; i <= 7; i++) {
      const d = new Date(); d.setDate(d.getDate() - i);
      const t = iso(d), r = nach[t];
      tage += `<li><a href="${adresse(t)}"><span>${esc(tagLang(t))}</span>${(r || fern[t]) ? '<span class="gut">abgegeben</span>'
        : LS.lies("btb:" + ort.code + ":e:" + t, null) ? '<span class="offen">angefangen, nicht abgegeben</span>' : '<span class="leise">kein Bericht</span>'}</a></li>`;
    }
    inhalt.innerHTML = `<h1 tabindex="-1">${esc(stamm.name)}</h1><p class="leise">${esc(stamm.bezeichnung)}</p>
      ${DB.fluechtig ? '<div class="hinweis">Dieses Handy kann Berichte nicht dauerhaft speichern (privates Fenster?). Bitte die Seite im normalen Browser öffnen.</div>' : ""}
      <section class="karte" aria-labelledby="h_heute"><p class="tag" id="h_heute">Heute · ${esc(tagLang(h))}</p>
      ${(rec || fern[h]) ? `<p class="status gut">✓ Bericht abgegeben um ${uhrzeit((rec || fern[h]).abgabe)} Uhr</p><a class="knopf neben" href="${adresse(h)}">Bericht ansehen</a>`
        : `<p class="status offen">Noch kein Bericht</p><a class="knopf haupt" href="${adresse(h, entwurf ? entwurf.nr || 0 : 0)}">${entwurf ? "Bericht weiter ausfüllen" : "Bericht ausfüllen"}</a>`}
      </section>
      ${offen ? `<div class="hinweis"><strong>${offen === 1 ? "Ein Bericht ist" : offen + " Berichte sind"} noch nicht im Büro.</strong> Die Seite sendet von selbst, sobald sie mit Netz geöffnet ist.
        <button type="button" class="knopf neben" id="jetzt">Jetzt senden</button></div>` : ""}
      <h2>Letzte Tage</h2><ul class="tage">${tage}</ul>
      ${PROBE ? '<p class="leise">Probe: Es wird nichts ans Büro gesendet.</p><button type="button" class="klein" id="leeren">Probe-Berichte auf diesem Gerät löschen</button>' : ""}`;
    if ($("jetzt")) $("jetzt").onclick = sendeAlle;
    if ($("leeren")) $("leeren").onclick = async () => {
      if (!window.confirm("Alle Probe-Berichte und Entwürfe dieser Baustelle auf diesem Gerät löschen?")) return;
      for (const r of alle) await DB.weg(r.key);
      try { Object.keys(localStorage).filter(k => k.startsWith("btb:" + ort.code + ":e:") || k === "btb:" + ort.code + ":vortag").forEach(k => localStorage.removeItem(k)); } catch (e) { /* egal */ }
      z = null; zeige();
    };
  }

  let pdfAdresse = "";
  const ZEILEN = [
    ["Arbeitszeit", f => f.text.arbeitszeit_von + " bis " + f.text.arbeitszeit_bis],
    ["Wetter", f => B.WETTER.filter(w => f.kreuz["wetter_" + w[0]]).map(w => w[1]).join(", ") + " · 7 Uhr " + f.text.temperatur_morgens + ", 12 Uhr " + f.text.temperatur_mittags],
    ["Personal SWB", f => B.ROLLEN.filter(r => f.text["anzahl_" + r[0]]).map(r => f.text["anzahl_" + r[0]] + " × " + r[1].split(" /")[0] + ", je " + f.text["stunden_" + r[0]] + " Std.").join("\n")],
    ["Nachunternehmer", f => f.text.nachunternehmer],
    ["Geräte", f => f.text.geraete],
    ["Lieferungen", f => f.text.lieferungen],
    ["Leistungen", f => f.text.leistungen],
    ["Behinderungen", f => f.kreuz.behinderung_keine ? "keine" : !f.text.behinderung ? "" : f.text.behinderung + "\nvon " + f.text.behinderung_von + " bis " + f.text.behinderung_bis + " Uhr\nAuftraggeber schriftlich informiert: " + (f.kreuz.behinderung_angezeigt_ja ? "ja" : "nein")],
    ["Anordnungen", f => f.kreuz.anordnung_keine ? "keine" : f.text.anordnungen],
    ["Vorkommnisse", f => f.kreuz.vorkommnis_keine ? "keine" : f.text.vorkommnisse],
    ["Fotos", f => f.text.fotos_anzahl + " in „" + f.text.fotos_ablage + "“"]
  ];
  const SCHRITT_ZU = { Arbeitszeit: 0, Wetter: 1, "Personal SWB": 2, Nachunternehmer: 3, "Geräte": 4, Lieferungen: 5, Leistungen: 6, Behinderungen: 7, Anordnungen: 8, Vorkommnisse: 9, Fotos: 10 };
  function berichtHtml(f, sig, agSig, aendern) {
    const knopf = n => aendern ? `<br><button type="button" class="klein" data-s="${n}">ändern</button>` : "";
    // Eine Unterschrift kann von einem anderen Gerät über die Annahme kommen: nur als echtes PNG-Bild einsetzen.
    const png = s => typeof s === "string" && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(s) ? s : "";
    sig = png(sig); agSig = png(agSig);
    return `<dl class="bericht">${ZEILEN.map(zl => `<div><dt>${zl[0]}</dt><dd>${esc(zl[1](f))}${knopf(SCHRITT_ZU[zl[0]])}</dd></div>`).join("")}
      <div><dt>Unterschrift</dt><dd>${esc(f.text.name_vorarbeiter)}, ${esc(f.text.datum_unterschrift)}${sig ? `<img src="${sig}" alt="Unterschrift ${esc(f.text.name_vorarbeiter)}">` : ""}${knopf(11)}</dd></div>
      <div><dt>Auftraggeber zur Kenntnis</dt><dd>${f.text.name_ag ? esc(f.text.name_ag) + ", " + esc(f.text.datum_ag) + (agSig ? `<img src="${agSig}" alt="Unterschrift ${esc(f.text.name_ag)}">` : "") : "nicht unterschrieben"}${knopf(12)}</dd></div></dl>`;
  }

  async function tagesseite(rec) {
    const d = ort.datum;
    const fern = PROBE ? null : fernTage()[d];
    if (!rec && fern) { try { rec = await ANNAHME.bericht(ort.code, d); } catch (e) { rec = null; } }
    rahmen("tag", B.dmy(d));
    if (pdfAdresse) { URL.revokeObjectURL(pdfAdresse); pdfAdresse = ""; }
    if (!rec && fern) {   // im Büro liegt ein Bericht eines anderen Geräts, er lässt sich nur gerade nicht holen
      inhalt.innerHTML = `<p class="tag">${esc(stamm.name)}</p><h1 tabindex="-1">${esc(tagLang(d))}</h1>
        <p class="status gut">✓ Bericht abgegeben${fern.nummer ? ", Nr. " + esc(fern.nummer) : ""}</p>
        <p class="leise">Er kam von einem anderen Gerät und lässt sich gerade nicht laden. Bitte mit Netz nochmal öffnen.</p>
        <a class="knopf neben" href="${adresse()}">Zur Übersicht</a>`;
      return;
    }
    if (!rec) {
      const angefangen = LS.lies("btb:" + ort.code + ":e:" + d, null);
      inhalt.innerHTML = `<p class="tag">${esc(stamm.name)}</p><h1 tabindex="-1">${esc(tagLang(d))}</h1>
        <p class="status offen">${angefangen ? "Der Bericht für diesen Tag ist angefangen, aber noch nicht abgegeben." : "Für diesen Tag gibt es keinen Bericht."}</p>
        ${(await DB.alle()).some(r => r.verworfen && r.code === ort.code && r.datum === d) ? '<div class="hinweis">Das Büro hat den früheren Bericht für diesen Tag verworfen. Du kannst ihn neu ausfüllen.</div>' : ""}
        <a class="knopf haupt" href="${adresse(d, angefangen ? angefangen.nr || 0 : 0)}">${angefangen ? "Bericht weiter ausfüllen" : d === heute() ? "Bericht ausfüllen" : "Bericht nachtragen"}</a>
        <a class="knopf neben" href="${adresse()}">Zur Übersicht</a>`;
      return;
    }
    if (rec.pdf) pdfAdresse = URL.createObjectURL(new Blob([rec.pdf], { type: "application/pdf" }));
    const nachtrag = rec.abgabe && iso(new Date(rec.abgabe)) !== d;
    const stoert = !rec.fern && (!rec.gesendet || rec.abgelehnt);   // der Vorarbeiter muss etwas wissen oder tun
    const stand = rec.fern ? "Von einem anderen Gerät abgegeben, im Büro angekommen um " + uhrzeit(rec.eingang) + " Uhr."
      : rec.abgelehnt ? "Für diesen Tag lag im Büro schon ein Bericht von einem anderen Gerät vor. Dieser hier wurde nicht übernommen. Ruf im Büro an, wenn deiner gelten soll."
      : rec.gesendet ? (PROBE ? "Probe: Der Bericht wurde nicht ans Büro gesendet." : "Im Büro angekommen um " + uhrzeit(rec.eingang) + " Uhr.")
      : rec.sendefehler ? "Das Büro hat den Bericht nicht angenommen (Grund: " + rec.sendefehler + "). Bitte im Büro anrufen. Der Bericht bleibt auf diesem Handy."
      : sendet ? "Wird gerade ans Büro gesendet …"
      : "Noch nicht im Büro. Die Seite sendet von selbst, sobald sie mit Netz geöffnet ist.";
    inhalt.innerHTML = `<p class="tag">${esc(stamm.name)}${rec.nummer ? " · Bericht Nr. " + esc(rec.nummer) : ""}</p><h1 tabindex="-1">Bericht ${esc(tagLang(d))}</h1>
      <div class="karte"><p class="status gut">✓ Abgegeben am ${esc(B.dmy(iso(new Date(rec.abgabe))))} um ${uhrzeit(rec.abgabe)} Uhr${nachtrag ? " (nachgetragen)" : ""}</p>
      <p class="${stoert ? "offen" : "leise"}">${esc(stand)}</p>
      ${!rec.fern && !rec.gesendet && !sendet ? '<button type="button" class="knopf neben" id="jetzt">Jetzt senden</button>' : ""}
      <p class="leise">Der Bericht ist gesperrt. Stimmt etwas nicht, ruf im Büro an.</p></div>
      ${pdfAdresse ? `<a class="knopf haupt" href="${pdfAdresse}" download="${esc(rec.datei || B.dateiname(stamm, d))}">PDF herunterladen</a>` : ""}
      ${berichtHtml(rec.felder, rec.sig, rec.agSig, false)}
      <a class="knopf neben" href="${adresse()}">Zur Übersicht</a>`;
    if ($("jetzt")) $("jetzt").onclick = sendeAlle;
  }

  // Doppeltes Antippen (Handschuhe): Nach jedem Schrittwechsel zählt kurz kein Tipp. Sonst beantwortet der
  // zweite Tipp auf „Keine“ gleich die nächste Frage mit, weil der Knopf dort an derselben Stelle liegt.
  let sperreBis = 0, letzterSchritt = "";
  const gesperrt = () => Date.now() < sperreBis;
  function formular() {
    const nr = ort.nr;
    if (letzterSchritt !== ort.datum + "/" + nr) { letzterSchritt = ort.datum + "/" + nr; sperreBis = Date.now() + 400; }
    rahmen("formular", B.dmy(ort.datum));
    if (z && z.nr !== nr) { z.nr = nr; LS.schreib(zSchluessel, z); }   // beim Wiederkommen dort weitermachen
    $("balken").style.width = Math.round((nr + 1) / (LETZTE + 1) * 100) + "%";
    $("schritt").textContent = (ort.datum === heute() ? "Bericht für heute, " : "Nachtrag für ") + tagLang(ort.datum) + " · Schritt " + (nr + 1) + " von " + (LETZTE + 1);
    const w = $("weiter");
    w.disabled = false;
    if (nr >= LETZTE) { zusammenfassung(); return; }
    const s = S[nr];
    w.textContent = "Weiter";
    inhalt.innerHTML = `<h1 tabindex="-1">${esc(s.titel)}</h1><p class="leise">${esc(s.hilfe())}</p>${s.html()}<p class="fehler" id="fehler" role="alert"></p>`;
    s.an();
  }
  function fehler(text) {
    const f = $("fehler");
    if (!f) return;
    f.textContent = text;
    if (text) f.scrollIntoView({ block: "center" });
  }
  function weiter() {
    if (ort.nr >= LETZTE) { abgeben(); return; }
    const s = S[ort.nr];
    fokusNach = "";
    const f = s.pruef() || (s.frage ? s.frage() : "");
    if (f) {
      fehler(f);
      const feld = fokusNach && $(fokusNach);   // zur Zeile, um die es geht, statt nur zur Meldung
      if (feld) { feld.scrollIntoView({ block: "center" }); feld.focus({ preventScroll: true }); }
      return;
    }
    if (!gesehen(ort.nr)) { (z.gesehen = z.gesehen || {})[ort.nr] = true; merke(); }
    const ziel = zurUebersicht ? LETZTE : ort.nr + 1;
    zurUebersicht = false;
    location.hash = adresse(ort.datum, ziel);
  }
  function zurueck() {
    zurUebersicht = false;
    location.hash = ort.nr > 0 ? adresse(ort.datum, ort.nr - 1) : adresse();
  }

  function zusammenfassung() {
    const fehlt = S.map((s, i) => s.pruef() ? i : -1).filter(i => i >= 0);
    const f = B.felder(stamm, ort.datum, z, heute());
    const w = $("weiter");
    w.textContent = "Bericht abgeben";
    w.disabled = fehlt.length > 0;
    inhalt.innerHTML = `<h1 tabindex="-1">Alles richtig?</h1>
      ${fehlt.length ? `<div class="hinweis"><strong>Es fehlt noch etwas:</strong>${fehlt.map(i => `<button type="button" class="knopf neben" data-s="${i}">${esc(S[i].kurz)} ergänzen</button>`).join("")}</div>`
        : '<p class="leise">Lies kurz drüber. Nach dem Abgeben ist der Bericht gesperrt.</p>'}
      ${berichtHtml(f, z.sig, z.agJa ? z.agSig : null, true)}<p class="fehler" id="fehler" role="alert"></p>`;
    inhalt.querySelectorAll("[data-s]").forEach(k => { k.onclick = () => { zurUebersicht = true; location.hash = adresse(ort.datum, Number(k.dataset.s)); }; });
  }

  // ---------- Abgeben ----------
  function ladeSkript(src) {
    return new Promise((ok, nein) => {
      if (window.PDFLib) { ok(); return; }
      const s = document.createElement("script");
      s.src = src; s.onload = () => ok(); s.onerror = () => nein(new Error("PDF-Baustein nicht geladen"));
      document.head.appendChild(s);
    });
  }
  const FELD_ZU = { nachunternehmer: 3, geraete: 4, lieferungen: 5, leistungen: 6, behinderung: 7, anordnungen: 8, vorkommnisse: 9, name_vorarbeiter: 11, name_ag: 12 };
  let gibtAb = false;
  async function abgeben() {
    if (gibtAb) return;
    gibtAb = true;
    const w = $("weiter");
    w.disabled = true; w.textContent = "Wird erstellt …";
    try {
      const schluessel = ort.code + "|" + ort.datum;
      if (await DB.holen(schluessel)) { location.replace(adresse(ort.datum)); return; }
      if (DB.fluechtig) {   // ohne dauerhaften Speicher wäre der Bericht beim Schließen der Seite weg
        fehler("Dieses Handy kann den Bericht nicht speichern (privates Fenster?). Öffne den Link im normalen Browser. Deine Antworten bleiben hier stehen, solange die Seite offen ist.");
        w.disabled = false; w.textContent = "Bericht abgeben";
        return;
      }
      await ladeSkript("pdf-lib.min.js");
      const antwort = await fetch("vorlage.pdf");
      if (!antwort.ok) throw new Error("Vorlage nicht geladen");
      const f = B.felder(stamm, ort.datum, z, heute());
      const sig = z.sig, agSig = z.agJa ? z.agSig : null;
      const erg = await B.pdf(window.PDFLib, await antwort.arrayBuffer(), f, { sig, agSig }, "Bautagesbericht " + stamm.bezeichnung + " " + B.dmy(ort.datum));
      if (erg.zuLang.length) {
        const n = erg.zuLang[0], nr = FELD_ZU[n];
        fehler("Der Text bei „" + (nr == null ? n : S[nr].kurz) + "“ passt nicht ins Formular: zu lang, oder ein Wort ohne Leerzeichen ist zu breit. Bitte kürzen oder Leerzeichen setzen.");
        w.disabled = false; w.textContent = "Bericht abgeben";
        return;
      }
      // Ein zweites Fenster könnte inzwischen abgegeben haben: Der erste Bericht bleibt.
      if (await DB.holen(schluessel)) { location.replace(adresse(ort.datum)); return; }
      const zufall = new Uint8Array(24);
      crypto.getRandomValues(zufall);
      await DB.legen({ key: schluessel, code: ort.code, datum: ort.datum, abgabe: new Date().toISOString(), datei: B.dateiname(stamm, ort.datum),
        geheim: btoa(String.fromCharCode.apply(null, zufall)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, ""),
        felder: f, sig, agSig, pdf: erg.bytes.buffer.slice(erg.bytes.byteOffset, erg.bytes.byteOffset + erg.bytes.byteLength), gesendet: false, eingang: null });
      if (ort.datum === heute() || !LS.lies("btb:" + ort.code + ":vortag", null)) {
        LS.schreib("btb:" + ort.code + ":vortag", { von: z.von, bis: z.bis, pause: z.pause, pers: z.pers, geraete: Object.keys(z.geraete), geraeteKeine: z.geraeteKeine,
          geraeteStd: Object.keys(z.geraete).reduce((m, g) => { m[g] = B.geraetStd(z, g); return m; }, {}) });
      }
      LS.weg(zSchluessel);
      z = null; zSchluessel = "";
      location.replace(adresse(ort.datum));
      sendeAlle();
    } catch (e) {
      fehler("Der Bericht konnte nicht erstellt werden (" + (e && e.message ? e.message : "Fehler") + "). Deine Antworten sind gespeichert, bitte nochmal versuchen.");
      w.disabled = false; w.textContent = "Bericht abgeben";
    } finally { gibtAb = false; }
  }

  // ---------- Wegweiser ----------
  let lauf = 0;
  async function zeige() {
    const mein = ++lauf;
    let teile;
    try { teile = decodeURIComponent(location.hash.replace(/^#\/?/, "")).split("/"); } catch (e) { teile = [""]; }
    const code = teile[0];
    $("probe").hidden = !PROBE;
    if (!/^[A-Za-z0-9_-]{4,80}$/.test(code)) {
      ort = { code: "", datum: "", nr: 0 };
      const probe = PROBE ? Object.keys(E.probeBaustellen || {}).map(c => `<a class="knopf neben" href="#${esc(c)}">Probe öffnen: ${esc(E.probeBaustellen[c].name)}</a>`).join("") : "";
      meldung("Der Link ist unvollständig", "Öffne bitte den Link, den du vom Büro für deine Baustelle bekommen hast.", probe);
      return;
    }
    if (stammCode !== code) {
      const a = await ladeStamm(code);
      if (mein !== lauf) return;
      if (a.fehler) {
        ort = { code: "", datum: "", nr: 0 }; stamm = null; stammCode = "";
        if (a.fehler === "unbekannt") meldung("Diese Baustelle gibt es nicht", "Der Link ist nicht mehr gültig. Frag im Büro nach dem aktuellen Link.");
        else meldung("Keine Verbindung", "Beim ersten Öffnen braucht die Seite einmal Netz. Bitte später nochmal versuchen.");
        return;
      }
      setzeStamm(a.stamm);
      stammCode = code;
    }
    // nur echte Tage: der 31.02. würde sonst als 3. März gerechnet und mit falschem Wochentag gedruckt
    const datum = /^\d{4}-\d\d-\d\d$/.test(teile[1] || "") && iso(new Date(teile[1] + "T12:00:00")) === teile[1] ? teile[1] : "";
    ort = { code, datum, nr: Math.max(0, Math.min(LETZTE, Number(teile[3]) || 0)) };
    if (!datum) { await startseite(); if (mein === lauf) kopf(); return; }
    if (datum > heute()) { meldung("Diesen Tag gibt es noch nicht", "Einen Bericht gibt es erst am Tag selbst.", `<a class="knopf neben" href="${adresse()}">Zur Übersicht</a>`); return; }
    const rec = await DB.holen(code + "|" + datum);
    if (mein !== lauf) return;
    // Liegt für den Tag schon ein Bericht vor (hier oder von einem anderen Gerät), gibt es nur die Tagesseite.
    if (teile[2] === "ausfuellen" && !rec && !fernTage()[datum]) { ladeEntwurf(code, datum); formular(); }
    else await tagesseite(rec);
    if (mein === lauf) kopf();
  }
  function kopf() {
    const h = inhalt.querySelector("h1");
    if (h && document.activeElement && document.activeElement !== document.body) h.focus({ preventScroll: true });
  }

  $("weiter").onclick = () => { if (!gesperrt()) weiter(); };
  $("zurueck").onclick = () => { if (!gesperrt()) zurueck(); };
  // Vor der Reaktion des Knopfs: Tipps in der Sperrzeit verwerfen; sonst verschwindet eine Fehlermeldung,
  // sobald wieder etwas angetippt oder eingetragen wird.
  inhalt.addEventListener("click", e => {
    if (ansicht === "formular" && gesperrt()) { e.stopPropagation(); e.preventDefault(); return; }
    const f = $("fehler"); if (f) f.textContent = "";
  }, true);
  inhalt.addEventListener("input", () => { const f = $("fehler"); if (f) f.textContent = ""; }, true);
  window.addEventListener("hashchange", zeige);
  // Wieder Netz oder zurück auf der Seite: senden und die Auskunft der Annahme nachholen
  // (verworfene Tage, Berichte anderer Geräte), auch wenn die Seite lange offen im Hintergrund lag.
  window.addEventListener("online", () => { sendeAlle(); frische(stammCode); });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) { sendeAlle(); frische(stammCode); } });
  zeige().then(sendeAlle);
  window.addEventListener("load", () => {
    // Den Browser bitten, die Daten dieser Seite nicht von selbst wegzuräumen (nicht gesendete Berichte).
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => { /* nur eine Bitte */ }); } catch (e) { /* egal */ }
    if (!("serviceWorker" in navigator)) return;
    // Kommt eine neue Fassung der Seite, einmal neu laden, damit alle Teile zusammenpassen. Nicht mitten im Ausfüllen.
    const hatte = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener("controllerchange", () => { if (hatte && ansicht !== "formular") location.reload(); });
    navigator.serviceWorker.register("sw.js").catch(() => { /* ohne Offline-Teil geht es auch */ });
  });
})();
