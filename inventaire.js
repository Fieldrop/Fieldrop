/* Fieldrop — module Inventaire en plein : logique métier (sans interface). Utilisable dans le navigateur (self.INV) et dans Node pour les tests.
   Tige stockée en clés courtes pour tenir dans un document Firestore (1 Mio) même avec plusieurs milliers de tiges :
   { id, e: essence, d: classe de diamètre (cm), n: nombre (absent = 1), s: statut ('' absent = sur pied), q: qualité A-D, et: état, p: destination,
     u: parcelle/UG, g: [lat, lon, précision m], no: note, a: auteur, m: modifié (ms) } */
(function (root) {
  'use strict';

  /* ---------- Référentiels ---------- */
  // grp : groupe d'essences des fiches relascopiques (CHE, HET, AF, AR)
  const ESSENCES = [
    ['CHS', 'Chêne sessile', 'CHE'], ['CHP', 'Chêne pédonculé', 'CHE'], ['CHX', 'Chêne indigène', 'CHE'], ['HET', 'Hêtre', 'HET'],
    ['CHA', 'Charme', 'AF'], ['FRC', 'Frêne', 'AF'], ['ERS', 'Érable sycomore', 'AF'], ['ERP', 'Érable plane', 'AF'], ['ERC', 'Érable champêtre', 'AF'],
    ['MER', 'Merisier', 'AF'], ['TIL', 'Tilleul', 'AF'], ['ALT', 'Alisier torminal', 'AF'], ['ALB', 'Alisier blanc', 'AF'], ['CHT', 'Châtaignier', 'AF'],
    ['CHR', 'Chêne rouge', 'AF'], ['BOU', 'Bouleau', 'AF'], ['TRE', 'Tremble', 'AF'], ['AUL', 'Aulne', 'AF'], ['PEU', 'Peuplier', 'AF'],
    ['ROB', 'Robinier', 'AF'], ['ORM', 'Orme', 'AF'], ['NOY', 'Noyer', 'AF'], ['SAU', 'Saule', 'AF'], ['F.D', 'Autres feuillus durs', 'AF'], ['F.T', 'Autres feuillus tendres', 'AF'],
    ['S.P', 'Sapin pectiné', 'AR'], ['S.N', 'Sapin de Nordmann', 'AR'], ['EPC', 'Épicéa commun', 'AR'], ['DOU', 'Douglas', 'AR'], ['P.S', 'Pin sylvestre', 'AR'],
    ['P.L', 'Pin laricio', 'AR'], ['P.N', 'Pin noir', 'AR'], ['P.M', 'Pin maritime', 'AR'], ['MEL', 'Mélèze', 'AR'], ['CED', 'Cèdre', 'AR'], ['R.D', 'Autres résineux', 'AR']
  ].map(([c, nom, grp]) => ({ c, nom, grp }));
  const ESS_PAR_CODE = Object.fromEntries(ESSENCES.map(e => [e.c, e]));
  const ESS_DEFAUT = ['CHX', 'CHS', 'CHP', 'HET', 'CHA', 'FRC', 'ERS', 'ERP', 'MER', 'TIL', 'ALT', 'BOU', 'TRE', 'CHT', 'F.D', 'F.T', 'S.P', 'EPC', 'DOU', 'P.S', 'MEL'];
  const STATUTS = [['', 'Sur pied'], ['C', 'À couper'], ['R', 'Réservée'], ['BV', 'Bio vivant'], ['BM', 'Bio mort']];
  const STATUT_NOM = Object.fromEntries(STATUTS);
  const QUALITES = ['A', 'B', 'C', 'D'];
  const ETATS = ['Sain', 'Dépérissant', 'Mort', 'Chablis'];
  const DESTINATIONS = ['Grume', 'Billon', 'Bois de chauffage', 'Bois d\'industrie', 'Piquet', 'Bois énergie'];
  const CATEGORIES = [['PER', 'Perches', 10, 15], ['PB', 'PB', 20, 25], ['BM', 'BM', 30, 45], ['GB', 'GB', 50, 65], ['TGB', 'TGB', 70, 999]];
  const TARIFS = { SchR: 'Schaeffer rapide', SchI: 'Schaeffer intermédiaire', SchL: 'Schaeffer lent', SchTL: 'Schaeffer très lent' };
  const FILTRES = [['tous', 'Toutes'], ['vivantes', 'Vivantes (sans bio mort)'], ['', 'Sur pied'], ['C', 'À couper'], ['R', 'Réservées'], ['bio', 'Bio (vivant + mort)']];

  const nid = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  const num = v => (v === null || v === undefined || v === '' || isNaN(v) ? 0 : Number(v));
  const vide = v => v === null || v === undefined || v === '';
  const nomEss = (c, perso) => ESS_PAR_CODE[c]?.nom || (perso || []).find(x => x.c === c)?.nom || c;
  const grpEss = (c, perso) => ESS_PAR_CODE[c]?.grp || (perso || []).find(x => x.c === c)?.grp || 'AF';
  function categorie(d) { const c = CATEGORIES.find(([, , a, b]) => d >= a && d <= b); return c ? c[0] : (d < 10 ? 'PER' : 'TGB'); }
  /* Classe PB/BM/GB des fiches relascopiques (0, 1, 2) ; perches : null */
  function classeFiche(d) { return d < 20 ? null : d < 30 ? 0 : d < 50 ? 1 : 2; }
  function classes(dMin, dMax) { const r = []; for (let d = dMin; d <= dMax; d += 5) r.push(d); return r; }
  const arrondiClasse = d => Math.max(5, Math.round(Number(d) / 5) * 5);

  /* ---------- Création ---------- */
  function nouvelInventaire(fiche) {
    return {
      id: nid('i'), foret: fiche?.foret || '', parcelle: fiche?.parcelle || '', date: new Date().toISOString().slice(0, 10),
      surface: fiche?.surface ?? null, surfaceParcourue: null, peuplement: '', notes: '', ficheId: fiche?.id || null,
      essences: ESS_DEFAUT.slice(), essPerso: [], dMin: 10, dMax: 100, statutDefaut: '', gps: true,
      calcul: { mode: 'fh', fh: 11, tarif: 'SchL', num: 10, parEss: {} },
      tiges: [], tigesSupprimees: [], cree: Date.now(), modifie: Date.now()
    };
  }
  function nouvelleTige(o) {
    const t = { id: nid('t'), e: o.e, d: Number(o.d), m: Date.now() };
    ['n', 's', 'q', 'et', 'p', 'u', 'g', 'no', 'a'].forEach(k => { if (!vide(o[k]) && !(k === 'n' && Number(o[k]) === 1)) t[k] = o[k]; });
    return t;
  }
  const nbTiges = t => (t.n === undefined ? 1 : num(t.n));
  /* Anciennes données / données reçues : champs manquants complétés. Renvoie true si modifié. */
  function migrerInventaire(inv) {
    const d = nouvelInventaire(); let ch = false;
    for (const k of Object.keys(d)) if (inv[k] === undefined && k !== 'id') { inv[k] = d[k]; ch = true; }
    if (!inv.calcul.parEss) { inv.calcul.parEss = {}; ch = true; }
    return ch;
  }

  /* Données venues d'ailleurs (fichier reçu, sauvegarde, synchro) : champs connus remis au bon type avant affichage.
     Une donnée déjà correcte ressort identique ; les champs inconnus sont gardés. Renvoie null si inutilisable. */
  const own = (o, k) => typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k);
  const txt = v => typeof v === 'string' ? v : (typeof v === 'number' && isFinite(v)) || typeof v === 'boolean' ? String(v) : '';
  const nb = v => { if (typeof v === 'number') return isFinite(v) ? v : null; if (typeof v !== 'string' || !v.trim()) return null; const n = Number(v.trim().replace(',', '.')); return isFinite(n) ? n : null; };
  const ident = v => typeof v === 'string' && v && v.length <= 200 ? v : typeof v === 'number' && isFinite(v) ? String(v) : null;
  const tps = v => nb(v) ?? 0;
  const objet = v => !!v && typeof v === 'object' && !Array.isArray(v);
  const liste = v => Array.isArray(v) ? v : [];
  function assainirTige(t) {
    if (!objet(t)) return null;
    const id = ident(t.id), d = nb(t.d); if (!id || !(d > 0 && d < 10000)) return null;
    t.id = id; t.d = d; t.e = txt(t.e).slice(0, 12) || '?';
    if (t.n !== undefined) { const n = nb(t.n); if (n === null || n < 1) delete t.n; else t.n = Math.min(Math.round(n), 100000); }
    if (t.s !== undefined && !own(STATUT_NOM, t.s)) delete t.s;
    if (t.q !== undefined && !QUALITES.includes(t.q)) delete t.q;
    ['et', 'p', 'u', 'no', 'a'].forEach(k => { if (t[k] !== undefined) t[k] = txt(t[k]); });
    if (t.g !== undefined) {
      const g = t.g, ok = Array.isArray(g) && typeof g[0] === 'number' && typeof g[1] === 'number' && Math.abs(g[0]) <= 90 && Math.abs(g[1]) <= 180;
      if (ok) t.g = typeof g[2] === 'number' && isFinite(g[2]) ? [g[0], g[1], g[2]] : [g[0], g[1]]; else delete t.g;
    }
    if (t.m !== undefined) t.m = tps(t.m);
    return t;
  }
  function assainirInventaire(inv) {
    if (!objet(inv)) return null;
    const id = ident(inv.id); if (!id) return null;
    if (inv.supprime) return { id, supprime: true, modifie: tps(inv.modifie) };
    inv.id = id;
    ['foret', 'parcelle', 'peuplement', 'notes'].forEach(k => { if (inv[k] !== undefined) inv[k] = txt(inv[k]); });
    if (inv.date !== undefined) inv.date = typeof inv.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(inv.date) ? inv.date : '';
    ['surface', 'surfaceParcourue'].forEach(k => { if (inv[k] !== undefined) inv[k] = nb(inv[k]); });
    if (inv.ficheId !== undefined) inv.ficheId = ident(inv.ficheId);
    if (inv.essences !== undefined) inv.essences = liste(inv.essences).filter(c => typeof c === 'string' && c && c.length <= 12);
    if (inv.essPerso !== undefined) inv.essPerso = liste(inv.essPerso).filter(e => objet(e) && typeof e.c === 'string' && e.c && e.c.length <= 12)
      .map(e => ({ ...e, nom: txt(e.nom) || e.c, grp: ['CHE', 'HET', 'AF', 'AR'].includes(e.grp) ? e.grp : 'AF' }));
    // diamètres bornés de 5 à 2000 cm (une valeur énorme bloquerait l'écran de saisie) ; une valeur normale n'est jamais changée
    ['dMin', 'dMax'].forEach(k => { if (inv[k] !== undefined) { const v = nb(inv[k]); inv[k] = v === null ? (k === 'dMin' ? 10 : 100) : arrondiClasse(Math.min(2000, Math.max(5, v))); } });
    if (typeof inv.dMin === 'number' && typeof inv.dMax === 'number' && inv.dMax < inv.dMin) inv.dMax = inv.dMin;
    if (inv.statutDefaut !== undefined && !own(STATUT_NOM, inv.statutDefaut)) inv.statutDefaut = '';
    if (inv.gps !== undefined) inv.gps = !!inv.gps;
    if (inv.calcul !== undefined) {
      const c = objet(inv.calcul) ? inv.calcul : {};
      c.mode = c.mode === 'tarif' ? 'tarif' : 'fh'; c.fh = nb(c.fh) ?? 11; c.tarif = own(TARIFS, c.tarif) ? c.tarif : 'SchL'; c.num = nb(c.num) ?? 10;
      const pe = {};
      if (objet(c.parEss)) for (const [e, r] of Object.entries(c.parEss)) {
        if (!objet(r) || e === '__proto__') continue; const o = {};
        if (nb(r.fh) !== null) o.fh = nb(r.fh); if (own(TARIFS, r.tarif)) o.tarif = r.tarif; if (nb(r.num) !== null) o.num = nb(r.num);
        if (Object.keys(o).length) pe[e] = o;
      }
      c.parEss = pe; inv.calcul = c;
    }
    if (inv.tiges !== undefined) inv.tiges = liste(inv.tiges).map(assainirTige).filter(Boolean);
    if (inv.tigesSupprimees !== undefined) inv.tigesSupprimees = liste(inv.tigesSupprimees).map(ident).filter(Boolean);
    if (inv.cree !== undefined) inv.cree = tps(inv.cree);
    inv.modifie = tps(inv.modifie);
    return inv;
  }

  /* ---------- Volume ---------- */
  const surfTerriere = d => Math.PI * (d / 100) ** 2 / 4; // m²
  /* Tarifs Schaeffer à une entrée (D en cm, V bois fort tige en m³) */
  function volTarif(type, n, D) {
    const k = 8 + num(n);
    const v = { SchR: 5 / 70000 * k * (D - 5) * (D - 10), SchI: 5 / 80000 * k * (D - 2.5) * (D - 7.5), SchL: 5 / 90000 * k * (D - 5) * D, SchTL: 5 / 101250 * k * D * D }[type];
    return Math.max(0, v || 0);
  }
  /* Réglage effectif pour une essence : celui de l'essence s'il existe, sinon le réglage général */
  function reglage(calc, e) {
    const pe = calc.parEss?.[e] || {};
    return { mode: calc.mode, fh: vide(pe.fh) ? num(calc.fh) : num(pe.fh), tarif: pe.tarif || calc.tarif, num: vide(pe.num) ? num(calc.num) : num(pe.num) };
  }
  function volumeUnitaire(calc, e, d) {
    const r = reglage(calc, e);
    return r.mode === 'tarif' ? volTarif(r.tarif, r.num, d) : surfTerriere(d) * r.fh;
  }

  /* ---------- Filtres et synthèses ---------- */
  function passeFiltre(t, filtre, ug) {
    if (ug && (t.u || '') !== ug) return false;
    const s = t.s || '';
    if (!filtre || filtre === 'tous') return true;
    if (filtre === 'vivantes') return s !== 'BM' && t.et !== 'Mort';
    if (filtre === 'bio') return s === 'BV' || s === 'BM';
    return s === filtre;
  }
  const libelles = {
    ess: (t, inv) => t.e, cat: t => categorie(t.d), classe: t => String(t.d), dest: t => t.p || '(sans)', qual: t => t.q || '(sans)',
    etat: t => t.et || '(sans)', statut: t => STATUT_NOM[t.s || ''] || t.s, ug: (t, inv) => t.u || inv.parcelle || '(sans)',
    essDest: t => t.e + ' · ' + (t.p || '(sans)')
  };
  const AXES = [['ess', 'Essence'], ['essClasse', 'Essence × diamètre'], ['essCat', 'Catégorie de grosseur'], ['essDest', 'Essence et destination'], ['dest', 'Destination'], ['qual', 'Qualité'], ['etat', 'État'], ['statut', 'Statut'], ['classe', 'Classe de diamètre']];
  const agg = () => ({ n: 0, sd: 0, g: 0, v: 0 });
  function ajouter(a, t, inv) { const n = nbTiges(t); a.n += n; a.sd += n * t.d; a.g += n * surfTerriere(t.d); a.v += n * volumeUnitaire(inv.calcul, t.e, t.d); }
  function finir(a) { return { n: a.n, dMoy: a.n ? a.sd / a.n : 0, dg: a.n ? Math.sqrt(a.g * 4 / Math.PI / a.n) * 100 : 0, g: a.g, v: a.v }; }
  function ordreCle(axe, inv) {
    if (axe === 'cat') return k => CATEGORIES.findIndex(c => c[0] === k);
    if (axe === 'classe') return k => Number(k);
    if (axe === 'statut') return k => STATUTS.findIndex(s => s[1] === k);
    if (axe === 'ess') { const ord = [...inv.essences, ...ESSENCES.map(e => e.c)]; return k => { const i = ord.indexOf(k); return i < 0 ? 999 : i; }; }
    return null;
  }
  /* Tableau à une entrée : lignes { cle, n, dMoy, dg, g, v } triées dans l'ordre naturel de l'axe, et total */
  function tableau(inv, axe, o = {}) {
    const ts = inv.tiges.filter(t => passeFiltre(t, o.filtre, o.ug));
    const m = new Map(), tot = agg();
    ts.forEach(t => { const k = libelles[axe](t, inv); if (!m.has(k)) m.set(k, agg()); ajouter(m.get(k), t, inv); ajouter(tot, t, inv); });
    const ord = ordreCle(axe, inv);
    const lignes = [...m.entries()].map(([cle, a]) => ({ cle, ...finir(a) }))
      .sort(ord ? (a, b) => ord(a.cle) - ord(b.cle) || String(a.cle).localeCompare(String(b.cle), 'fr') : (a, b) => String(a.cle).localeCompare(String(b.cle), 'fr', { numeric: true }));
    return { lignes, total: finir(tot), nbTiges: tot.n };
  }
  /* Tableau croisé essence × (classe | catégorie) pour une mesure (n, g, v) */
  function matrice(inv, col, o = {}) {
    const ts = inv.tiges.filter(t => passeFiltre(t, o.filtre, o.ug));
    const cols = col === 'cat' ? CATEGORIES.map(c => c[0]).filter(c => ts.some(t => categorie(t.d) === c))
      : [...new Set(ts.map(t => t.d))].sort((a, b) => a - b).map(String);
    const lignesMap = new Map(), totCol = Object.fromEntries(cols.map(c => [c, agg()])), tot = agg();
    ts.forEach(t => {
      const c = col === 'cat' ? categorie(t.d) : String(t.d);
      if (!lignesMap.has(t.e)) lignesMap.set(t.e, { cle: t.e, cells: Object.fromEntries(cols.map(k => [k, agg()])), tot: agg() });
      const L = lignesMap.get(t.e); ajouter(L.cells[c], t, inv); ajouter(L.tot, t, inv); ajouter(totCol[c], t, inv); ajouter(tot, t, inv);
    });
    const ord = ordreCle('ess', inv);
    const lignes = [...lignesMap.values()].sort((a, b) => ord(a.cle) - ord(b.cle)).map(L => ({ cle: L.cle, cells: Object.fromEntries(cols.map(k => [k, finir(L.cells[k])])), tot: finir(L.tot) }));
    return { cols, lignes, totCol: Object.fromEntries(cols.map(k => [k, finir(totCol[k])])), total: finir(tot) };
  }
  const surfaceCalcul = inv => num(inv.surfaceParcourue) || num(inv.surface) || 0;
  function ugs(inv) { return [...new Set(inv.tiges.map(t => t.u || '').filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr', { numeric: true })); }

  /* ---------- Lien avec les fiches relascopiques ---------- */
  /* G/ha par groupe (CHE, HET, AF, AR) × [PB, BM, GB], perches à part. null si surface inconnue. */
  function gParHaFiche(inv, filtre) {
    const s = surfaceCalcul(inv); if (!s) return null;
    const r = { CHE: [0, 0, 0], HET: [0, 0, 0], AF: [0, 0, 0], AR: [0, 0, 0] }; let perches = 0;
    inv.tiges.filter(t => passeFiltre(t, filtre)).forEach(t => {
      const g = nbTiges(t) * surfTerriere(t.d) / s, i = classeFiche(t.d);
      if (i === null) perches += g; else r[grpEss(t.e, inv.essPerso)][i] += g;
    });
    return { g: r, perches };
  }

  /* ---------- Fusion (deux appareils, ou envoi entre collègues) ---------- */
  function fusionnerInventaires(A, B) {
    const R = JSON.parse(JSON.stringify(A)), b = JSON.parse(JSON.stringify(B));
    migrerInventaire(R); migrerInventaire(b);
    const tomb = new Set([...R.tigesSupprimees, ...b.tigesSupprimees]);
    const parId = new Map(R.tiges.map(t => [t.id, t]));
    let ajoutees = 0, majs = 0;
    b.tiges.forEach(t => {
      if (tomb.has(t.id)) return;
      const q = parId.get(t.id);
      if (!q) { R.tiges.push(t); parId.set(t.id, t); ajoutees++; }
      else if ((t.m || 0) > (q.m || 0)) { Object.keys(q).forEach(k => delete q[k]); Object.assign(q, t); majs++; }
    });
    R.tiges = R.tiges.filter(t => !tomb.has(t.id));
    R.tiges.sort((x, y) => (x.m || 0) - (y.m || 0));
    R.tigesSupprimees = [...tomb];
    ['foret', 'parcelle', 'date', 'peuplement', 'ficheId'].forEach(k => { if (vide(R[k]) && !vide(b[k])) R[k] = b[k]; });
    ['surface', 'surfaceParcourue'].forEach(k => { if (vide(R[k]) && !vide(b[k])) R[k] = b[k]; });
    const x = (b.notes || '').trim(), y = (R.notes || '').trim(); if (x && !y.includes(x)) R.notes = y ? y + '\n' + x : x;
    b.essences.forEach(c => { if (!R.essences.includes(c)) R.essences.push(c); });
    b.essPerso.forEach(e => { if (!R.essPerso.some(z => z.c === e.c)) R.essPerso.push(e); });
    R.modifie = Date.now();
    return { inv: R, ajoutees, majs };
  }
  /* Même parcelle = même forêt, même parcelle, même année */
  const normTxt = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
  function cleInventaire(i) { return normTxt(i.foret) + '|' + normTxt(i.parcelle) + '|' + String(i.date || '').slice(0, 4); }

  /* ---------- Exports ---------- */
  const enTetesTiges = ['N°', 'Essence', 'Nom', 'Diamètre (cm)', 'Catégorie', 'Nombre', 'Statut', 'Qualité', 'État', 'Destination', 'Parcelle/UG', 'G (m²)', 'V (m³)', 'Latitude', 'Longitude', 'Précision GPS (m)', 'Note', 'Auteur', 'Saisie le'];
  function lignesTiges(inv) {
    return inv.tiges.map((t, i) => {
      const n = nbTiges(t);
      return [i + 1, t.e, nomEss(t.e, inv.essPerso), t.d, categorie(t.d), n, STATUT_NOM[t.s || ''] || t.s, t.q || '', t.et || '', t.p || '', t.u || inv.parcelle || '',
        +(n * surfTerriere(t.d)).toFixed(4), +(n * volumeUnitaire(inv.calcul, t.e, t.d)).toFixed(3),
        t.g ? t.g[0] : '', t.g ? t.g[1] : '', t.g ? t.g[2] : '', t.no || '', t.a || '', t.m ? new Date(t.m).toLocaleString('fr-FR') : ''];
    });
  }
  function csv(lignes) {
    const c = v => { if (typeof v === 'number') return String(v).replace('.', ',');
      let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // pas de formule cachée dans un texte saisi
      return /[;"\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    return '﻿' + lignes.map(l => l.map(c).join(';')).join('\r\n');
  }
  function libelleReglage(calc) {
    return calc.mode === 'tarif' ? (TARIFS[calc.tarif] || calc.tarif) + ' n° ' + calc.num : 'Coefficient FH ' + String(calc.fh).replace('.', ',') + ' (V = G × FH)';
  }
  /* Classeur complet : infos, tiges, synthèses */
  function feuillesExcel(inv, filtre) {
    const s = surfaceCalcul(inv);
    const r2 = (v, d) => +Number(v).toFixed(d);
    const info = [['Forêt', inv.foret], ['Parcelle', inv.parcelle], ['Date', inv.date ? inv.date.split('-').reverse().join('/') : ''], ['Surface (ha)', vide(inv.surface) ? '' : num(inv.surface)],
      ['Surface parcourue (ha)', vide(inv.surfaceParcourue) ? '' : num(inv.surfaceParcourue)], ['Peuplement', inv.peuplement], ['Calcul du volume', libelleReglage(inv.calcul)],
      ['Tiges prises en compte dans les synthèses', (FILTRES.find(f => f[0] === (filtre || 'tous')) || FILTRES[0])[1]], ['Notes', inv.notes]];
    Object.entries(inv.calcul.parEss || {}).forEach(([e, pe]) => { if (!vide(pe.fh) || pe.tarif || !vide(pe.num)) info.push(['Réglage ' + e, libelleReglage({ ...reglage(inv.calcul, e), mode: inv.calcul.mode })]); });
    const parHa = v => (s ? r2(v / s, 3) : '');
    const t1 = tableau(inv, 'ess', { filtre });
    const synth = [['Essence', 'Nom', 'Nombre', 'Ø moyen (cm)', 'Dg (cm)', 'G (m²)', 'V (m³)', 'N/ha', 'G/ha (m²)', 'V/ha (m³)'],
      ...t1.lignes.map(l => [l.cle, nomEss(l.cle, inv.essPerso), l.n, r2(l.dMoy, 1), r2(l.dg, 1), r2(l.g, 3), r2(l.v, 2), parHa(l.n), parHa(l.g), parHa(l.v)]),
      ['Total', '', t1.total.n, r2(t1.total.dMoy, 1), r2(t1.total.dg, 1), r2(t1.total.g, 3), r2(t1.total.v, 2), parHa(t1.total.n), parHa(t1.total.g), parHa(t1.total.v)]];
    const mat = (col, mes, d) => { const m = matrice(inv, col, { filtre }); return [['Essence', ...m.cols.map(c => col === 'cat' ? CATEGORIES.find(k => k[0] === c)[1] : Number(c)), 'Total'], ...m.lignes.map(l => [l.cle, ...m.cols.map(c => r2(l.cells[c][mes], d)), r2(l.tot[mes], d)]), ['Total', ...m.cols.map(c => r2(m.totCol[c][mes], d)), r2(m.total[mes], d)]]; };
    const simple = (axe, titre) => { const t = tableau(inv, axe, { filtre }); return [[titre, 'Nombre', 'G (m²)', 'V (m³)'], ...t.lignes.map(l => [l.cle, l.n, r2(l.g, 3), r2(l.v, 2)]), ['Total', t.total.n, r2(t.total.g, 3), r2(t.total.v, 2)]]; };
    return [
      { nom: 'Infos', lignes: info },
      { nom: 'Tiges', lignes: [enTetesTiges, ...lignesTiges(inv)] },
      { nom: 'Par essence', lignes: synth },
      { nom: 'Nombre ess x diam', lignes: mat('classe', 'n', 0) },
      { nom: 'Volume ess x diam', lignes: mat('classe', 'v', 2) },
      { nom: 'Catégories (nombre)', lignes: mat('cat', 'n', 0) },
      { nom: 'Catégories (volume)', lignes: mat('cat', 'v', 2) },
      { nom: 'Destination', lignes: simple('essDest', 'Essence · destination') },
      { nom: 'Qualité', lignes: simple('qual', 'Qualité') }
    ];
  }
  const xmlEsc = s => String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const colRef = i => { let s = ''; i++; while (i) { const r = (i - 1) % 26; s = String.fromCharCode(65 + r) + s; i = Math.floor((i - 1) / 26); } return s; };
  /* Classeur .xlsx minimal (texte et nombres, 1re ligne en gras) */
  async function ecrireXlsx(JSZip, feuilles) {
    const zip = new JSZip();
    const n = feuilles.length;
    zip.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
      + feuilles.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('') + '</Types>');
    zip.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>');
    zip.file('xl/workbook.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>'
      + feuilles.map((f, i) => `<sheet name="${xmlEsc(f.nom.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') + '</sheets></workbook>');
    zip.file('xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
      + feuilles.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')
      + `<Relationship Id="rId${n + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`);
    zip.file('xl/styles.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>');
    feuilles.forEach((f, i) => {
      const larg = [];
      f.lignes.forEach(l => l.forEach((v, j) => (larg[j] = Math.max(larg[j] || 8, Math.min(50, String(v ?? '').length + 2)))));
      const rows = f.lignes.map((l, r) => `<row r="${r + 1}">` + l.map((v, j) => {
        const ref = colRef(j) + (r + 1), st = r === 0 || (f.nom === 'Infos' && j === 0) ? ' s="1"' : '';
        if (v === null || v === undefined || v === '') return '';
        if (typeof v === 'number' && isFinite(v)) return `<c r="${ref}"${st}><v>${v}</v></c>`;
        return `<c r="${ref}"${st} t="inlineStr"><is><t xml:space="preserve">${xmlEsc(v)}</t></is></c>`;
      }).join('') + '</row>').join('');
      zip.file(`xl/worksheets/sheet${i + 1}.xml`, '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>'
        + `<cols>${larg.map((w, j) => `<col min="${j + 1}" max="${j + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${rows}</sheetData></worksheet>`);
    });
    return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  }
  function nomFichierInventaire(inv, ext) {
    const s = x => String(x || '').replace(/[\\/:*?"<>|]+/g, '-').trim();
    return ['Inventaire', s(inv.foret), s(inv.parcelle), inv.date || ''].filter(Boolean).join('_') + '.' + ext;
  }

  const API = { ESSENCES, ESS_PAR_CODE, ESS_DEFAUT, STATUTS, STATUT_NOM, QUALITES, ETATS, DESTINATIONS, CATEGORIES, TARIFS, FILTRES, AXES,
    nomEss, grpEss, categorie, classeFiche, classes, arrondiClasse, nouvelInventaire, nouvelleTige, nbTiges, migrerInventaire, assainirInventaire, assainirTige,
    surfTerriere, volTarif, reglage, volumeUnitaire, passeFiltre, tableau, matrice, surfaceCalcul, ugs, gParHaFiche,
    fusionnerInventaires, cleInventaire, lignesTiges, enTetesTiges, csv, libelleReglage, feuillesExcel, ecrireXlsx, nomFichierInventaire };
  if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.INV = API;
})(typeof self !== 'undefined' ? self : this);
