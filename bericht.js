/* Bautagesbericht SWB: aus den Antworten wird der Bericht (Feldwerte, Texte, PDF).
   Läuft im Browser und im Prüfskript mit node, damit beide dasselbe rechnen.
   Greift weder auf die Seite noch auf einen Speicher zu. */
(function (wurzel) {
  "use strict";

  var WTAGE = ["Sonntag", "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag"];
  var ROLLEN = [
    ["vorarbeiter", "Vorarbeiter / Bauleiter"],
    ["facharbeiter", "Facharbeiter"],
    ["helfer", "Helfer / Hilfskräfte"]
  ];
  var WETTER = [
    ["trocken", "Trocken"], ["regen", "Regen"], ["schnee", "Schnee"],
    ["frost", "Frost"], ["wind", "Wind / Sturm"], ["nebel", "Nebel"]
  ];
  var EINHEITEN = ["m", "m²", "m³", "St", "t", "Std.", "psch"];
  var FOTO_ORDNER = "03 Baudokumentation";
  var GROESSEN = [9, 8.5, 8, 7.5, 7, 6.5, 6];

  // ---------- kleine Helfer ----------
  function dmy(iso) {
    if (!iso) return "";
    var t = iso.split("-");
    return t[2] + "." + t[1] + "." + t[0];
  }
  function wtag(iso) {
    return iso ? WTAGE[new Date(iso + "T12:00:00").getDay()] : "";
  }
  function minuten(t) {
    var p = String(t || "0:0").split(":");
    return Number(p[0]) * 60 + Number(p[1] || 0);
  }
  function komma(n) {
    return String(Math.round(n * 100) / 100).replace(".", ",");
  }
  function uhr(t) {
    if (!t) return "";
    var p = String(t).split(":");
    return Number(p[0]) + ":" + p[1];
  }
  function zahlText(s) {
    return String(s == null ? "" : s).trim().replace(".", ",");
  }
  function mengeText(s) {
    var t = String(s == null ? "" : s).trim();
    if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(t)) return t;   // 1.250 oder 1.250,5: der Tausenderpunkt bleibt
    return t.replace(".", ",");
  }
  function stdJePerson(z) {
    return Math.max(0, (minuten(z.bis) - minuten(z.von) - Number(z.pause || 0)) / 60);
  }
  function pauseText(min) {
    min = Number(min || 0);
    return min > 0 ? "Pause " + komma(min / 60) + " h" : "ohne Pause";
  }
  function tempText(s) {
    var t = zahlText(s).replace(/\s*°\s*C$/i, "").replace(/^\+/, "");
    return t === "" ? "" : t + " °C";
  }
  function satz(s) {
    var t = String(s || "").trim().replace(/\s+/g, " ");
    if (!t) return "";
    return /[.!?]$/.test(t) ? t : t + ".";
  }

  // ---------- Texte ----------
  function leistungText(l) {
    var was = String(l.was || "").trim().replace(/\s+/g, " ");
    if (!was) return "";
    var wo = String(l.wo || "").trim();
    var menge = mengeText(l.menge);
    if (!wo && !menge) return satz(was);
    var t = was.replace(/[.!?]+$/, "");
    if (wo) t += ", " + wo.replace(/[.!?]+$/, "");
    if (menge) t += ", " + menge + (l.einheit ? " " + l.einheit : "");
    return t + ".";
  }
  function leistungenText(z) {
    return (z.leistungen || []).map(leistungText).filter(Boolean).join(" ");
  }
  function geraetStd(z, name) {
    var s = z.geraete[name];
    return s == null || s === "" ? komma(stdJePerson(z)) : zahlText(s);
  }
  function geraeteText(z, liste) {
    if (z.geraeteKeine) return "keine";
    var teile = [];
    var gewaehlt = z.geraete || {};
    (liste || []).concat(Object.keys(gewaehlt).filter(function (g) { return (liste || []).indexOf(g) < 0; }))
      .forEach(function (g) {
        if (Object.prototype.hasOwnProperty.call(gewaehlt, g)) teile.push(g + " " + geraetStd(z, g) + " Std.");
      });
    var frei = String(z.geraetFrei || "").trim();
    if (frei) teile.push(frei);
    return teile.join(", ");
  }
  function personStd(z, rolle) {
    var s = z.std && z.std[rolle];
    return s == null || s === "" ? komma(stdJePerson(z)) : zahlText(s);
  }
  function keineOderText(wahl, text) {
    return wahl === "keine" ? "keine" : String(text || "").trim();
  }

  // ---------- Feldwerte für die 43 Felder der Vorlage ----------
  function felder(stamm, datum, z, heute) {
    var text = {
      bericht_nr: "",
      baustelle: stamm.bezeichnung || "",
      auftraggeber: stamm.ag || "",
      datum: dmy(datum),
      wochentag: wtag(datum),
      bauleitung_ag: stamm.bl || "",
      auftrag_vom: stamm.auftrag || "",
      arbeitszeit_von: uhr(z.von),
      arbeitszeit_bis: uhr(z.bis) + ", " + pauseText(z.pause),
      temperatur_morgens: tempText(z.t7),
      temperatur_mittags: tempText(z.t12),
      nachunternehmer: keineOderText(z.nu, z.nuText),
      geraete: geraeteText(z, stamm.geraete),
      lieferungen: keineOderText(z.lief, z.liefText),
      leistungen: leistungenText(z),
      behinderung: z.beh === "ja" ? String(z.behText || "").trim() : "",
      behinderung_von: z.beh === "ja" ? uhr(z.behVon) : "",
      behinderung_bis: z.beh === "ja" ? uhr(z.behBis) : "",
      anordnungen: z.ano === "ja" ? String(z.anoText || "").trim() : "",
      vorkommnisse: z.vork === "ja" ? String(z.vorkText || "").trim() : "",
      fotos_anzahl: String(Number(z.fotos || 0)),
      fotos_ablage: FOTO_ORDNER,
      name_vorarbeiter: String(z.name || "").trim(),
      datum_unterschrift: dmy(heute),
      name_ag: z.agJa ? String(z.agName || "").trim() : "",
      datum_ag: z.agJa ? dmy(heute) : ""
    };
    ROLLEN.forEach(function (r) {
      var n = Number((z.pers || {})[r[0]] || 0);
      text["anzahl_" + r[0]] = n ? String(n) : "";
      text["stunden_" + r[0]] = n ? personStd(z, r[0]) : "";
    });
    var kreuz = {
      behinderung_keine: z.beh === "keine",
      behinderung_angezeigt_ja: z.beh === "ja" && z.behAng === "ja",
      behinderung_angezeigt_nein: z.beh === "ja" && z.behAng === "nein",
      anordnung_keine: z.ano === "keine",
      vorkommnis_keine: z.vork === "keine"
    };
    WETTER.forEach(function (w) { kreuz["wetter_" + w[0]] = !!(z.wetter || {})[w[0]]; });
    // Schon hier auf die Zeichen der PDF-Schrift bringen: Tagesseite, Annahme und PDF zeigen dann dasselbe.
    Object.keys(text).forEach(function (name) { text[name] = pdfTauglich(text[name]); });
    return { text: text, kreuz: kreuz };
  }

  function dateiname(stamm, datum) {
    return datum + "_Bautagesbericht_" + (stamm.kurz || "Baustelle") + ".pdf";
  }

  // ---------- Zeichen, die die Schrift der PDF kennt ----------
  var CP1252_EXTRA = [0x20AC, 0x201A, 0x0192, 0x201E, 0x2026, 0x2020, 0x2021, 0x02C6, 0x2030, 0x0160,
    0x2039, 0x0152, 0x017D, 0x2018, 0x2019, 0x201C, 0x201D, 0x2022, 0x2013, 0x2014, 0x02DC, 0x2122,
    0x0161, 0x203A, 0x0153, 0x017E, 0x0178];
  var ERSATZ = {};
  ERSATZ[0x2248] = "ca. ";   // ungefähr
  ERSATZ[0x2264] = "<=";
  ERSATZ[0x2265] = ">=";
  ERSATZ[0x2192] = "->";
  ERSATZ[0x2212] = "-";      // Minuszeichen
  ERSATZ[0x2010] = "-";
  ERSATZ[0x2011] = "-";
  ERSATZ[0x2032] = "'";
  ERSATZ[0x00A0] = " ";
  ERSATZ[0x202F] = " ";
  ERSATZ[0x2009] = " ";
  ERSATZ[0x0009] = " ";
  function kennt(c) {
    return (c >= 0x20 && c <= 0x7E) || (c >= 0xA1 && c <= 0xFF) || CP1252_EXTRA.indexOf(c) >= 0;
  }
  // Buchstaben, die die Schrift nicht kennt (polnisch, tschechisch, türkisch …), ohne ihr Zeichen
  // schreiben statt sie zu streichen: aus „Paweł“ wird „Pawel“, nicht „Pawe“.
  var GRUNDBUCHSTABE = {};
  GRUNDBUCHSTABE[0x0141] = "L"; GRUNDBUCHSTABE[0x0142] = "l";
  GRUNDBUCHSTABE[0x0131] = "i";
  GRUNDBUCHSTABE[0x0110] = "D"; GRUNDBUCHSTABE[0x0111] = "d";
  GRUNDBUCHSTABE[0x0126] = "H"; GRUNDBUCHSTABE[0x0127] = "h";
  function umschrift(zeichen) {
    var c = zeichen.charCodeAt(0);
    if (GRUNDBUCHSTABE[c] !== undefined) return GRUNDBUCHSTABE[c];
    if ((c >= 0xD800 && c <= 0xDFFF) || !zeichen.normalize) return "";   // Emojis fallen weg
    var zerlegt = zeichen.normalize("NFD"), aus = "";
    for (var i = 0; i < zerlegt.length; i++) {
      var k = zerlegt.charCodeAt(i);
      if (k >= 0x0300 && k <= 0x036F) continue;   // das abgetrennte Zeichen über oder unter dem Buchstaben
      if (kennt(k)) aus += zerlegt.charAt(i);
    }
    return aus;
  }
  function pdfTauglich(s) {
    var aus = "";
    var t = String(s == null ? "" : s).replace(/\r\n?/g, "\n");
    for (var i = 0; i < t.length; i++) {
      var c = t.charCodeAt(i);
      if (c === 10) aus += "\n";
      else if (ERSATZ[c] !== undefined) aus += ERSATZ[c];
      else if (kennt(c)) aus += t.charAt(i);
      else aus += umschrift(t.charAt(i));
    }
    // Lücken schließen, die dabei entstehen
    return aus.replace(/ {2,}/g, " ").replace(/ +([.,;!?])/g, "$1").replace(/ +\n/g, "\n").trim();
  }

  // ---------- Schriftgröße, bei der der Text ins Feld passt ----------
  function zeilenzahl(font, text, groesse, breite) {
    var n = 0;
    text.split("\n").forEach(function (absatz) {
      var zeile = "";
      n++;
      absatz.split(" ").forEach(function (wort) {
        // Ein Wort ohne Leerzeichen, das breiter ist als das Feld (lange Nummernfolge, Link), würde über
        // den Rand hinaus gezeichnet und abgeschnitten: Das zählt als „passt in dieser Größe nicht“.
        if (font.widthOfTextAtSize(wort, groesse) > breite) n += 1000;
        var versuch = zeile ? zeile + " " + wort : wort;
        if (!zeile || font.widthOfTextAtSize(versuch, groesse) <= breite) zeile = versuch;
        else { n++; zeile = wort; }
      });
    });
    return n;
  }
  function passend(font, text, breite, hoehe, mehrzeilig) {
    for (var i = 0; i < GROESSEN.length; i++) {
      var g = GROESSEN[i];
      if (mehrzeilig) {
        if (zeilenzahl(font, text, g, breite - 6) * g * 1.2 <= hoehe - 4) return g;
      } else if (font.widthOfTextAtSize(text, g) <= breite - 6) return g;
    }
    return 0;
  }

  // ---------- PDF füllen ----------
  // bilder: { sig: PNG als data-URL oder Bytes, agSig: ebenso oder leer }
  // Rückgabe: { bytes, zuLang: [Feldnamen, deren Text auch in kleinster Schrift nicht passt] }
  function pdf(PDFLib, vorlage, f, bilder, titel) {
    var doc, form, font, zuLang = [];
    return PDFLib.PDFDocument.load(vorlage).then(function (d) {
      doc = d;
      form = doc.getForm();
      return doc.embedFont(PDFLib.StandardFonts.Helvetica);
    }).then(function (fo) {
      font = fo;
      Object.keys(f.text).forEach(function (name) {
        var feld = form.getTextField(name);
        var wert = pdfTauglich(f.text[name]);
        var mehrzeilig = feld.isMultiline();
        if (!mehrzeilig) wert = wert.replace(/\n/g, " ");
        var r = feld.acroField.getWidgets()[0].getRectangle();
        var g = wert ? passend(font, wert, r.width, r.height, mehrzeilig) : GROESSEN[0];
        if (!g) { zuLang.push(name); g = GROESSEN[GROESSEN.length - 1]; }
        feld.setFontSize(g);
        feld.setText(wert);
      });
      Object.keys(f.kreuz).forEach(function (name) {
        var k = form.getCheckBox(name);
        if (f.kreuz[name]) k.check(); else k.uncheck();
      });
      form.updateFieldAppearances(font);
      var jobs = [];
      var seite = doc.getPages()[0];
      function setze(png, x, y, b, h) {
        return doc.embedPng(png).then(function (bild) {
          var s = Math.min(b / bild.width, h / bild.height);
          seite.drawImage(bild, { x: x, y: y, width: bild.width * s, height: bild.height * s });
        });
      }
      // Platz zwischen Beschriftung und Unterschriftslinie rechts neben dem Datum
      if (bilder && bilder.sig) jobs.push(setze(bilder.sig, 458, 95, 98, 24));
      if (bilder && bilder.agSig) jobs.push(setze(bilder.agSig, 458, 59, 98, 22));
      return Promise.all(jobs);
    }).then(function () {
      doc.setTitle(titel || "Bautagesbericht");
      doc.setAuthor("SWB Schöneicher Wegebau GmbH");
      return doc.save();
    }).then(function (bytes) {
      return { bytes: bytes, zuLang: zuLang };
    });
  }

  // Trägt die Berichtsnummer, die die Annahme vergeben hat, in eine schon gefüllte PDF ein. Alles andere bleibt.
  function nummerEintragen(PDFLib, bytes, nummer) {
    var doc;
    return PDFLib.PDFDocument.load(bytes).then(function (d) {
      doc = d;
      return doc.embedFont(PDFLib.StandardFonts.Helvetica);
    }).then(function (font) {
      var feld = doc.getForm().getTextField("bericht_nr");
      feld.setFontSize(GROESSEN[0]);
      feld.setText(String(nummer));
      feld.updateAppearances(font);
      return doc.save({ updateFieldAppearances: false });
    });
  }

  var api = {
    WTAGE: WTAGE, ROLLEN: ROLLEN, WETTER: WETTER, EINHEITEN: EINHEITEN, FOTO_ORDNER: FOTO_ORDNER,
    dmy: dmy, wtag: wtag, komma: komma, uhr: uhr, zahlText: zahlText, mengeText: mengeText, stdJePerson: stdJePerson,
    pauseText: pauseText, tempText: tempText, leistungText: leistungText, leistungenText: leistungenText,
    geraeteText: geraeteText, geraetStd: geraetStd, personStd: personStd,
    felder: felder, dateiname: dateiname, pdfTauglich: pdfTauglich, pdf: pdf, nummerEintragen: nummerEintragen
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else wurzel.BTB_BERICHT = api;
})(typeof self !== "undefined" ? self : this);
