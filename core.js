/* Fieldrop (ex-Centre Pro) — logique métier (sans interface). Utilisable dans le navigateur et dans Node pour les tests. */
(function (root) {
  'use strict';
  const ESS = ['CHE', 'HET', 'AF', 'AR'];
  const ESS_NOM = { CHE: 'Chêne', HET: 'Hêtre', AF: 'Autres feuillus', AR: 'Résineux' };
  const CL = ['PB', 'BM', 'GB'];
  const MAX_PLACETTES = 20;

  /* ---------- Fiches relascopiques ---------- */
  const zero3 = () => [0, 0, 0];
  const nid = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  function placetteVide(n, auteur) {
    const g = {}; ESS.forEach(e => (g[e] = [null, null, null]));
    return { id: nid('pl'), n, g, taillis: null, auteur: auteur || '', modifie: Date.now() };
  }
  /* Anciennes fiches : chaque placette reçoit un identifiant et un auteur (une seule fois). Renvoie true si modifié. */
  function migrerFiche(f, auteurParDefaut) {
    let ch = false;
    (f.placettes || []).forEach(p => {
      if (!p.id) { p.id = nid('pl'); ch = true; }
      if (p.auteur === undefined) { p.auteur = auteurParDefaut || ''; ch = true; }
      if (!p.modifie) { p.modifie = f.modifie || Date.now(); ch = true; }
    });
    if (!f.placettesSupprimees) { f.placettesSupprimees = []; ch = true; }
    return ch;
  }
  /* ---------- Données venues d'ailleurs (fichier reçu, sauvegarde, synchro) ----------
     Les champs connus sont remis au bon type (texte, nombre, date) avant tout affichage : une fiche piégée
     ne peut ni casser l'appli ni injecter du HTML. Une donnée déjà correcte ressort identique ; les champs inconnus sont gardés. */
  const txt = v => typeof v === 'string' ? v : (typeof v === 'number' && isFinite(v)) || typeof v === 'boolean' ? String(v) : '';
  const nb = v => { if (typeof v === 'number') return isFinite(v) ? v : null; if (typeof v !== 'string' || !v.trim()) return null; const n = Number(v.trim().replace(',', '.')); return isFinite(n) ? n : null; };
  const ident = v => typeof v === 'string' && v && v.length <= 200 ? v : typeof v === 'number' && isFinite(v) ? String(v) : null;
  const dateISO = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : '';
  const tps = v => nb(v) ?? 0;
  const objet = v => !!v && typeof v === 'object' && !Array.isArray(v);
  const tableau = v => Array.isArray(v) ? v : [];
  function assainirFiche(f) {
    if (!objet(f)) return null;
    const id = ident(f.id); if (!id) return null;
    if (f.supprime) return { id, supprime: true, modifie: tps(f.modifie) };
    f.id = id;
    ['foret', 'parcelle', 'commentaires', 'regeneration', 'travaux'].forEach(k => (f[k] = txt(f[k])));
    f.date = dateISO(f.date); f.surface = nb(f.surface);
    f.placettes = tableau(f.placettes).filter(objet).map((p, i) => {
      const g = {}; ESS.forEach(e => { const a = tableau(p.g && p.g[e]); g[e] = [0, 1, 2].map(k => nb(a[k])); });
      p.g = g; p.taillis = nb(p.taillis); if (p.id !== undefined) p.id = ident(p.id) || nid('pl'); p.n = Number.isInteger(p.n) ? p.n : i + 1;
      if (p.auteur !== undefined) p.auteur = txt(p.auteur);
      if (p.modifie !== undefined) p.modifie = tps(p.modifie);
      return p;
    });
    if (!f.placettes.length) f.placettes = [placetteVide(1)];
    if (f.placettesSupprimees !== undefined) f.placettesSupprimees = tableau(f.placettesSupprimees).map(ident).filter(Boolean);
    const pr = {}; ESS.forEach(e => { const a = tableau(f.prelev && f.prelev[e]); pr[e] = [0, 1, 2].map(k => nb(a[k])); });
    f.prelev = pr; f.prelevTaillis = nb(f.prelevTaillis);
    if (f.cree !== undefined) f.cree = tps(f.cree);
    f.modifie = tps(f.modifie);
    return f;
  }
  const point = q => Array.isArray(q) && q.length >= 2 && typeof q[0] === 'number' && typeof q[1] === 'number' && isFinite(q[0]) && isFinite(q[1]);
  const points = a => tableau(a).filter(point).map(q => [q[0], q[1]]);
  function assainirCloiso(p) {
    if (!objet(p)) return null;
    const id = ident(p.id); if (!id) return null;
    if (p.supprime) return { id, supprime: true, modifie: tps(p.modifie) };
    p.id = id;
    ['nom', 'foret', 'parcelle', 'prj'].forEach(k => (p[k] = txt(p[k])));
    p.lignes = tableau(p.lignes).filter(objet).map((l, i) => {
      const n = nb(l.id); l.id = n === null ? 100000 + i : n;
      l.numero = txt(l.numero); l.obs = txt(l.obs); l.pts = points(l.pts);
      if (l.manuel !== undefined) { if (Array.isArray(l.manuel)) l.manuel = points(l.manuel); else delete l.manuel; }
      if (!['droit', 'lisse', 'brut', 'masque', 'manuel'].includes(l.mode)) l.mode = 'droit';
      if (l.mode === 'manuel' && !(l.manuel && l.manuel.length >= 2)) l.mode = 'droit';
      if (l.rendu !== undefined && !['droite', 'courbe', 'lisse'].includes(l.rendu)) l.rendu = 'droite';
      if (l.ext !== undefined && l.ext !== null) l.ext = Array.isArray(l.ext) ? [nb(l.ext[0]) || 0, nb(l.ext[1]) || 0] : null;
      return l;
    }).filter(l => l.pts.length >= 2 || (l.manuel && l.manuel.length >= 2));
    ['parallele', 'numeros', 'brut'].forEach(k => { if (p[k] !== undefined) p[k] = !!p[k]; });
    if (p.plan !== undefined && p.plan !== null) {
      if (!objet(p.plan)) p.plan = null;
      else { const q = p.plan; q.fichierId = ident(q.fichierId) || ''; q.type = q.type === 'pdf' ? 'pdf' : 'image'; q.nomFichier = txt(q.nomFichier);
        q.page = Number.isInteger(q.page) && q.page > 0 ? q.page : 1; q.nbPages = Number.isInteger(q.nbPages) && q.nbPages > 0 ? q.nbPages : 1;
        q.den = nb(q.den); q.verrou = !!q.verrou; }
    }
    if (p.T !== undefined && p.T !== null && !(objet(p.T) && ['ox', 'oy', 's', 'rot', 'tx', 'ty'].every(k => typeof p.T[k] === 'number' && isFinite(p.T[k])))) p.T = null;
    if (p.cree !== undefined) p.cree = tps(p.cree);
    p.modifie = tps(p.modifie);
    return p;
  }
  const normTxt = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
  /* Même parcelle = même forêt, même parcelle, même année de diagnostic */
  function cleFiche(f) { return normTxt(f.foret).replace(/^f[cdr](?=[a-z])/, '') + '|' + normTxt(f.parcelle) + '|' + String(f.date || '').slice(0, 4); }
  function memeParcelleAnnee(a, b) { return normTxt(a.parcelle) === normTxt(b.parcelle) && String(a.date || '').slice(0, 4) === String(b.date || '').slice(0, 4); }
  /* Fusion sans perte : les placettes s'ajoutent, une placette présente des deux côtés garde sa version la plus récente,
     les placettes supprimées restent supprimées. Renvoie { fiche, ajoutees, majs, conflits }. */
  function fusionnerFiches(A, B) {
    const R = JSON.parse(JSON.stringify(A)), b = JSON.parse(JSON.stringify(B));
    migrerFiche(R); migrerFiche(b);
    const tomb = new Set([...(R.placettesSupprimees || []), ...(b.placettesSupprimees || [])]);
    const parId = new Map(R.placettes.map(p => [p.id, p]));
    let ajoutees = 0, majs = 0, conflits = [];
    b.placettes.forEach(p => {
      if (tomb.has(p.id)) return;
      const q = parId.get(p.id);
      if (!q) { R.placettes.push(p); parId.set(p.id, p); ajoutees++; }
      else if ((p.modifie || 0) > (q.modifie || 0)) { Object.assign(q, p); majs++; }
    });
    R.placettes = R.placettes.filter(p => !tomb.has(p.id));
    R.placettes.forEach((p, i) => (p.n = i + 1));
    if (!R.placettes.length) R.placettes = [placetteVide(1)];
    R.placettesSupprimees = [...tomb];
    if ((R.surface === null || R.surface === '' || R.surface === undefined) && b.surface !== null && b.surface !== undefined) R.surface = b.surface;
    if (!R.date && b.date) R.date = b.date;
    ['commentaires', 'regeneration', 'travaux'].forEach(k => {
      const x = (b[k] || '').trim(); if (!x) return;
      const y = (R[k] || '').trim(); if (y.includes(x)) return;
      R[k] = y ? y + '\n' + x : x;
    });
    const vide = v => v === null || v === undefined || v === '';
    ESS.forEach(e => (b.prelev?.[e] || []).forEach((v, i) => {
      if (vide(v)) return; const cur = R.prelev[e][i];
      if (vide(cur)) R.prelev[e][i] = v; else if (Number(cur) !== Number(v)) conflits.push(e + ' ' + CL[i]);
    }));
    if (!vide(b.prelevTaillis)) { if (vide(R.prelevTaillis)) R.prelevTaillis = b.prelevTaillis; else if (Number(R.prelevTaillis) !== Number(b.prelevTaillis)) conflits.push('taillis'); }
    R.modifie = Date.now();
    return { fiche: R, ajoutees, majs, conflits };
  }
  /* « 1-3 Loïk R. ; 4-6 Paul D. » */
  function resumeAuteurs(f) {
    const pl = f.placettes.filter(placetteUtilisee); const groupes = [];
    pl.forEach((p, i) => { const a = p.auteur || '?'; const g = groupes[groupes.length - 1];
      if (g && g.a === a && g.fin === i) g.fin = i + 1; else groupes.push({ a, deb: i + 1, fin: i + 1 }); });
    const auteurs = new Set(pl.map(p => p.auteur || '?'));
    return auteurs.size > 1 ? groupes.map(g => (g.deb === g.fin ? g.deb : g.deb + '-' + g.fin) + ' ' + g.a).join(' ; ') : '';
  }
  function nouvelleFiche() {
    const prelev = {}; ESS.forEach(e => (prelev[e] = [null, null, null]));
    return {
      id: 'f' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      foret: 'FC-', parcelle: '', surface: null, date: new Date().toISOString().slice(0, 10),
      placettes: [placetteVide(1)], placettesSupprimees: [], prelev, prelevTaillis: null,
      commentaires: '', regeneration: '', travaux: '',
      cree: Date.now(), modifie: Date.now()
    };
  }
  const num = v => (v === null || v === undefined || v === '' || isNaN(v) ? 0 : Number(v));
  function placetteUtilisee(p) {
    if (p.taillis !== null && p.taillis !== '' && p.taillis !== undefined) return true;
    return ESS.some(e => p.g[e].some(v => v !== null && v !== '' && v !== undefined));
  }
  function statsPlacette(p) {
    const parEss = {}; let gf = 0; const parCl = zero3();
    ESS.forEach(e => {
      const t = p.g[e].reduce((a, v) => a + num(v), 0); parEss[e] = t; gf += t;
      p.g[e].forEach((v, i) => (parCl[i] += num(v)));
    });
    return { parEss, parCl, gf, taillis: num(p.taillis), gt: gf + num(p.taillis) };
  }
  /* Moyennes : une placette visitée compte pour 0 là où rien n'est noté
     (dans le modèle Excel, une case vide était ignorée par MOYENNE et gonflait la moyenne). */
  function statsFiche(f) {
    const pl = f.placettes.filter(placetteUtilisee);
    const n = pl.length;
    const moy = {}; ESS.forEach(e => (moy[e] = zero3()));
    let taillis = 0;
    const gfs = [], tls = [];
    pl.forEach(p => {
      ESS.forEach(e => p.g[e].forEach((v, i) => (moy[e][i] += num(v))));
      taillis += num(p.taillis);
      const s = statsPlacette(p); gfs.push(s.gf); tls.push(s.taillis);
    });
    if (n) { ESS.forEach(e => (moy[e] = moy[e].map(v => v / n))); taillis /= n; }
    const totEss = {}; ESS.forEach(e => (totEss[e] = moy[e].reduce((a, b) => a + b, 0)));
    const totCl = CL.map((_, i) => ESS.reduce((a, e) => a + moy[e][i], 0));
    const gf = totCl.reduce((a, b) => a + b, 0);
    const pct = totCl.map(v => (gf ? v / gf : 0));
    const nz = a => a.filter(v => v !== 0);
    const minmax = a => (nz(a).length ? [Math.min(...nz(a)), Math.max(...nz(a))] : [0, 0]);
    // Prélèvement martelage
    const prel = {}; ESS.forEach(e => (prel[e] = f.prelev[e].map(num)));
    const prelCl = CL.map((_, i) => ESS.reduce((a, e) => a + prel[e][i], 0));
    const prelGf = prelCl.reduce((a, b) => a + b, 0);
    const prelT = num(f.prelevTaillis);
    const apres = {}; ESS.forEach(e => (apres[e] = moy[e].map((v, i) => v - prel[e][i])));
    const apresCl = totCl.map((v, i) => v - prelCl[i]);
    const apresGf = gf - prelGf;
    const tri = cl => { const t = cl.reduce((a, b) => a + b, 0); if (!t) return null;
      const pb = cl[0] * 100 / t, bm = cl[1] * 100 / t, gb = cl[2] * 100 / t;
      return { pb, bm, gb, x: pb + gb / 2, y: gb * Math.sqrt(3) / 2 }; };
    return {
      n, moy, totEss, totCl, gf, taillis, gt: gf + taillis, pct,
      gfMinMax: minmax(gfs), tlMinMax: minmax(tls),
      prel, prelCl, prelGf, prelT, prelPctCapital: gf ? prelGf / gf * 100 : 0,
      apres, apresCl, apresGf, apresT: taillis - prelT,
      triAvant: tri(totCl), triApres: prelGf ? tri(apresCl) : null
    };
  }
  function cleTri(f) { // forêt puis numéro de parcelle dans l'ordre naturel (2 avant 10)
    return [(f.foret || '').toLowerCase(), (f.parcelle || '').toString()];
  }
  function comparerFiches(a, b) {
    const [fa, pa] = cleTri(a), [fb, pb] = cleTri(b);
    const c = fa.localeCompare(fb, 'fr'); if (c) return c;
    return pa.localeCompare(pb, 'fr', { numeric: true }) || (b.modifie - a.modifie);
  }

  /* ---------- Export Excel dans le modèle d'origine ---------- */
  const colL = i => String.fromCharCode(65 + i);
  function xmlEsc(s) { return String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function setCell(xml, ref, val) {
    if (val === null || val === undefined || val === '') return xml;
    const re = new RegExp('<c r="' + ref + '"([^>]*?)(?:/>|>([\\s\\S]*?)</c>)');
    const m = xml.match(re);
    let attrs = m ? m[1].replace(/\s*t="[^"]*"/, '') : '';
    let cell;
    if (typeof val === 'number') cell = '<c r="' + ref + '"' + attrs + '><v>' + val + '</v></c>';
    else cell = '<c r="' + ref + '"' + attrs + ' t="inlineStr"><is><t xml:space="preserve">' + xmlEsc(val) + '</t></is></c>';
    if (m) return xml.replace(re, cell);
    throw new Error('Cellule absente du modèle : ' + ref);
  }
  /* Renvoie la liste des écritures {feuille, ref, val} pour une fiche. */
  function ecrituresExcel(f) {
    const w = [];
    const S1 = 'xl/worksheets/sheet1.xml', S2 = 'xl/worksheets/sheet2.xml';
    w.push([S1, 'A2', f.foret || ''], [S1, 'B2', f.parcelle || '']);
    if (f.surface !== null && f.surface !== '' && !isNaN(f.surface)) w.push([S1, 'C2', Number(f.surface)]);
    if (f.date) { const [y, m, d] = f.date.split('-'); w.push([S1, 'D2', d + '/' + m + '/' + y]); }
    f.placettes.slice(0, MAX_PLACETTES).forEach((p, k) => {
      const base = 4 + 6 * k; // ligne CHE de la placette
      const used = placetteUtilisee(p);
      ESS.forEach((e, j) => p.g[e].forEach((v, i) => {
        const val = (v === null || v === '' || v === undefined) ? (used ? 0 : null) : Number(v);
        if (val !== null) w.push([S1, colL(2 + i) + (base + j), val]);
      }));
      const t = (p.taillis === null || p.taillis === '' || p.taillis === undefined) ? (used ? 0 : null) : Number(p.taillis);
      if (t !== null) w.push([S1, 'H' + base, t]);
    });
    const aut = resumeAuteurs(f);
    const com = [f.commentaires || '', aut ? 'Placettes : ' + aut : ''].filter(Boolean).join('\n');
    if (com) w.push([S1, 'K16', com]);
    if (f.regeneration) w.push([S1, 'K19', f.regeneration]);
    if (f.travaux) w.push([S1, 'K22', f.travaux]);
    const anyPrel = ESS.some(e => f.prelev[e].some(v => v !== null && v !== '')) || (f.prelevTaillis !== null && f.prelevTaillis !== '');
    if (anyPrel) {
      ESS.forEach((e, j) => f.prelev[e].forEach((v, i) => w.push([S2, colL(1 + i) + (14 + j), num(v)])));
      w.push([S2, 'G14', num(f.prelevTaillis)]);
    }
    return w;
  }
  async function exporterExcel(JSZip, modeleBytes, f) {
    const zip = await JSZip.loadAsync(modeleBytes);
    const cache = {};
    for (const [sh, ref, val] of ecrituresExcel(f)) {
      if (!(sh in cache)) cache[sh] = await zip.file(sh).async('string');
      cache[sh] = setCell(cache[sh], ref, val);
    }
    // Retirer les résultats en cache des formules : chaque tableur est obligé de tout recalculer
    for (const sh of Object.keys(zip.files).filter(n => /^xl\/worksheets\/sheet\d+\.xml$/.test(n))) {
      if (!(sh in cache)) cache[sh] = await zip.file(sh).async('string');
      cache[sh] = cache[sh].replace(/<c ([^>]*?)>(<f[^>]*?(?:\/>|>[\s\S]*?<\/f>))<v>[\s\S]*?<\/v><\/c>/g,
        (m, a, f) => '<c ' + a.replace(/\s*t="(?:e|str|n|b)"/, '') + '>' + f + '</c>');
    }
    for (const sh in cache) zip.file(sh, cache[sh]);
    if (zip.file('xl/calcChain.xml')) { // inutile après nettoyage, Excel le reconstruit
      zip.remove('xl/calcChain.xml');
      let ct = await zip.file('[Content_Types].xml').async('string');
      ct = ct.replace(/<Override[^>]*calcChain[^>]*\/>/, ''); zip.file('[Content_Types].xml', ct);
      let rel = await zip.file('xl/_rels/workbook.xml.rels').async('string');
      rel = rel.replace(/<Relationship[^>]*calcChain[^>]*\/>/, ''); zip.file('xl/_rels/workbook.xml.rels', rel);
    }
    // Recalcul complet à l'ouverture (Excel, LibreOffice, Excel mobile)
    let wb = await zip.file('xl/workbook.xml').async('string');
    wb = wb.replace(/<calcPr([^>]*?)\s*\/>/, (m, a) => '<calcPr' + a.replace(/\s*fullCalcOnLoad="[^"]*"/, '') + ' fullCalcOnLoad="1"/>');
    zip.file('xl/workbook.xml', wb);
    return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  }
  function nomFichierFiche(f) {
    const s = x => String(x || '').replace(/[\\/:*?"<>|]+/g, '-').trim();
    return ['Diag_G', s(f.foret), s(f.parcelle), f.date || ''].filter(Boolean).join('_') + '.xlsx';
  }

  /* ---------- Shapefile : lecture ---------- */
  function lireDBF(buf) {
    const dv = new DataView(buf);
    const hlen = dv.getUint16(8, true), rlen = dv.getUint16(10, true);
    const nrec = rlen ? Math.min(dv.getUint32(4, true), Math.floor(Math.max(0, buf.byteLength - hlen) / rlen)) : 0; // fichier tronqué ou piégé : pas de boucle sans fin
    const fields = []; let off = 32;
    const u8 = new Uint8Array(buf);
    while (u8[off] !== 0x0d && off < hlen - 1) {
      let name = ''; for (let i = 0; i < 11 && u8[off + i]; i++) name += String.fromCharCode(u8[off + i]);
      fields.push({ name, type: String.fromCharCode(u8[off + 11]), len: u8[off + 16] });
      off += 32;
    }
    const dec = new TextDecoder('utf-8');
    const recs = [];
    for (let r = 0; r < nrec; r++) {
      let p = hlen + r * rlen + 1; const rec = {};
      for (const fd of fields) {
        const raw = dec.decode(u8.subarray(p, p + fd.len)).trim(); p += fd.len;
        rec[fd.name] = (fd.type === 'N' || fd.type === 'F') ? (raw === '' ? null : Number(raw)) : raw;
      }
      recs.push(rec);
    }
    return recs;
  }
  function lireSHP(buf) {
    const dv = new DataView(buf);
    const type = dv.getInt32(32, true);
    if (![3, 13, 23].includes(type)) throw new Error('La couche n\'est pas une couche de lignes (type ' + type + ').');
    const len = Math.min(dv.getInt32(24, false) * 2, buf.byteLength); let off = 100; const out = [];
    while (off + 12 <= len) {
      const clen = dv.getInt32(off + 4, false) * 2; const o = off + 8;
      if (clen < 0) throw new Error('Fichier .shp abîmé.');
      const st = dv.getInt32(o, true);
      if (st !== 0) {
        const np = dv.getInt32(o + 36, true), npt = dv.getInt32(o + 40, true);
        const parts = []; for (let i = 0; i < np; i++) parts.push(dv.getInt32(o + 44 + 4 * i, true));
        const ptOff = o + 44 + 4 * np; const pts = [];
        for (let i = 0; i < npt; i++) pts.push([dv.getFloat64(ptOff + 16 * i, true), dv.getFloat64(ptOff + 16 * i + 8, true)]);
        // on fusionne les parties d'une même entité (cas rare dans Relevé)
        out.push(pts);
      } else out.push([]);
      off += 8 + clen;
    }
    return out;
  }
  async function lireZipSHP(JSZip, bytes) {
    const zip = await JSZip.loadAsync(bytes);
    const fichiers = Object.keys(zip.files).filter(n => !zip.files[n].dir);
    const shpNom = fichiers.find(n => /\.shp$/i.test(n));
    if (!shpNom) throw new Error('Aucun fichier .shp dans le zip.');
    const base = shpNom.replace(/\.shp$/i, '');
    const trouve = ext => fichiers.find(n => n.toLowerCase() === (base + ext).toLowerCase());
    const shp = await zip.file(shpNom).async('arraybuffer');
    const dbfN = trouve('.dbf'), prjN = trouve('.prj');
    const recs = dbfN ? lireDBF(await zip.file(dbfN).async('arraybuffer')) : [];
    const prj = prjN ? await zip.file(prjN).async('string') : '';
    const geoms = lireSHP(shp);
    const lignes = geoms.map((pts, i) => {
      const r = recs[i] || {};
      const numero = r.NUMERO ?? r.numero ?? r.NUM ?? (i + 1);
      return { id: i, numero: String(numero), obs: r.OBSERVAT || r.Descriptif || '', pts };
    }).filter(l => l.pts.length >= 2);
    return { nom: base.split('/').pop(), prj, lignes };
  }
  function prjEstMetrique(prj) { return !prj || /UNIT\["Met/i.test(prj) || /Lambert_93|RGF_1993/i.test(prj); }

  /* ---------- Géométrie des cloisos ---------- */
  function ajusterDroite(pts, poids) {
    let sw = 0, cx = 0, cy = 0;
    pts.forEach((p, i) => { const w = poids ? poids[i] : 1; sw += w; cx += w * p[0]; cy += w * p[1]; });
    cx /= sw; cy /= sw;
    let sxx = 0, syy = 0, sxy = 0;
    pts.forEach((p, i) => { const w = poids ? poids[i] : 1; const dx = p[0] - cx, dy = p[1] - cy; sxx += w * dx * dx; syy += w * dy * dy; sxy += w * dx * dy; });
    const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy);
    return { c: [cx, cy], d: [Math.cos(ang), Math.sin(ang)] };
  }
  const longueur = pts => pts.slice(1).reduce((a, p, i) => a + Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]), 0);
  /* Ajustement robuste : les crochets (retour vers le chemin, détour) sont écartés. */
  function analyserLigne(pts) {
    let L = ajusterDroite(pts), poids = null, ecarts;
    for (let it = 0; it < 6; it++) {
      const n = [-L.d[1], L.d[0]];
      ecarts = pts.map(p => Math.abs((p[0] - L.c[0]) * n[0] + (p[1] - L.c[1]) * n[1]));
      poids = ecarts.map(e => (e < 8 ? 1 : 0));
      if (poids.reduce((a, b) => a + b, 0) < 2) break;
      L = ajusterDroite(pts, poids);
    }
    const n = [-L.d[1], L.d[0]];
    ecarts = pts.map(p => Math.abs((p[0] - L.c[0]) * n[0] + (p[1] - L.c[1]) * n[1]));
    const inl = pts.filter((_, i) => ecarts[i] < 8);
    const frac = inl.length / pts.length;
    const rms = Math.sqrt(inl.reduce((a, p) => { const e = (p[0] - L.c[0]) * n[0] + (p[1] - L.c[1]) * n[1]; return a + e * e; }, 0) / Math.max(1, inl.length));
    const proj = inl.map(p => (p[0] - L.c[0]) * L.d[0] + (p[1] - L.c[1]) * L.d[1]);
    const t0 = Math.min(...proj), t1 = Math.max(...proj);
    // garder le sens de marche d'origine
    const p0 = pts[0], sens = ((p0[0] - L.c[0]) * L.d[0] + (p0[1] - L.c[1]) * L.d[1]) <= (t0 + t1) / 2 ? 1 : -1;
    const A = [L.c[0] + L.d[0] * t0, L.c[1] + L.d[1] * t0], B = [L.c[0] + L.d[0] * t1, L.c[1] + L.d[1] * t1];
    const droite = sens === 1 ? [A, B] : [B, A];
    const lg = longueur(pts);
    const modeConseille = (frac >= 0.7 && rms <= 4.5 && (t1 - t0) >= 15) ? 'droit' : 'lisse';
    return { droite, c: L.c, d: L.d, frac, rms, longueurBrute: lg, longueurDroite: t1 - t0, modeConseille };
  }
  function douglasPeucker(pts, tol) {
    if (pts.length < 3) return pts.slice();
    const [a, b] = [pts[0], pts[pts.length - 1]];
    const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1e-9;
    let imax = 0, dmax = 0;
    for (let i = 1; i < pts.length - 1; i++) {
      const d = Math.abs((pts[i][0] - a[0]) * dy - (pts[i][1] - a[1]) * dx) / L;
      if (d > dmax) { dmax = d; imax = i; }
    }
    if (dmax <= tol) return [a, b];
    return douglasPeucker(pts.slice(0, imax + 1), tol).slice(0, -1).concat(douglasPeucker(pts.slice(imax), tol));
  }
  function chaikin(pts, it) {
    let p = pts;
    for (let k = 0; k < it; k++) {
      const q = [p[0]];
      for (let i = 0; i < p.length - 1; i++) {
        const [a, b] = [p[i], p[i + 1]];
        q.push([0.75 * a[0] + 0.25 * b[0], 0.75 * a[1] + 0.25 * b[1]], [0.25 * a[0] + 0.75 * b[0], 0.25 * a[1] + 0.75 * b[1]]);
      }
      q.push(p[p.length - 1]); p = q;
    }
    return p;
  }
  function lisser(pts) { return chaikin(douglasPeucker(pts, 5), 1); }

  /* ---------- Édition manuelle ---------- */
  /* Courbe qui passe par tous les points (Catmull-Rom centripète) */
  function catmullRom(pts, n) {
    if (pts.length < 3) return pts.slice();
    n = n || 10; const out = [pts[0]];
    const P = [pts[0], ...pts, pts[pts.length - 1]];
    for (let i = 1; i < P.length - 2; i++) {
      const [p0, p1, p2, p3] = [P[i - 1], P[i], P[i + 1], P[i + 2]];
      const d = (a, b) => Math.pow(Math.hypot(b[0] - a[0], b[1] - a[1]), 0.5) || 1e-6;
      const t0 = 0, t1 = t0 + d(p0, p1), t2 = t1 + d(p1, p2), t3 = t2 + d(p2, p3);
      for (let k = 1; k <= n; k++) {
        const t = t1 + (t2 - t1) * k / n;
        const L = (a, b, ta, tb) => [((tb - t) * a[0] + (t - ta) * b[0]) / (tb - ta), ((tb - t) * a[1] + (t - ta) * b[1]) / (tb - ta)];
        const A1 = L(p0, p1, t0, t1), A2 = L(p1, p2, t1, t2), A3 = L(p2, p3, t2, t3);
        const B1 = L(A1, A2, t0, t2), B2 = L(A2, A3, t1, t3);
        out.push(L(B1, B2, t1, t2));
      }
    }
    return out;
  }
  /* rendu d'une ligne éditée : droite = segments droits entre les points, courbe = passe par les points, lisse = coins arrondis */
  function rendre(pts, rendu) {
    if (!pts || pts.length < 2) return pts || [];
    if (rendu === 'courbe') return catmullRom(pts, 10);
    if (rendu === 'lisse') return chaikin(pts, 3);
    return pts;
  }
  /* Points modifiables d'une ligne non encore éditée, qui reproduisent son tracé actuel */
  function pointsModifiables(ligne, angleParallele) {
    if (ligne.mode === 'manuel') return ligne.manuel.map(p => p.slice());
    let base;
    if (ligne.mode === 'lisse') base = douglasPeucker(ligne.pts, 5);
    else if (ligne.mode === 'droit') base = geometrieBase(ligne, angleParallele);
    else base = douglasPeucker(ligne.pts, 1);
    const g = ligne.ext ? prolonger(base, ligne.ext) : base;
    return douglasPeucker(g, 0.3).map(p => p.slice());
  }
  function renduDepuisMode(mode) { return mode === 'lisse' ? 'lisse' : 'droite'; }

  /* ---------- Raccord aux limites et aux autres cloisos ---------- */
  function dirExtremite(g, debut) { // direction sortante, mesurée sur ~12 m pour ignorer le bruit
    const pts = debut ? g : g.slice().reverse();
    const E = pts[0]; let k = 1, acc = 0;
    while (k < pts.length - 1 && acc + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]) < 12) { acc += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]); k++; }
    const Q = pts[Math.min(k, pts.length - 1)]; const L = Math.hypot(E[0] - Q[0], E[1] - Q[1]) || 1;
    return [(E[0] - Q[0]) / L, (E[1] - Q[1]) / L];
  }
  function prolonger(g, ext) {
    if (!ext || (!ext[0] && !ext[1]) || g.length < 2) return g;
    const out = g.map(p => p.slice());
    [[true, ext[0]], [false, ext[1]]].forEach(([debut, d]) => {
      if (!d) return;
      const v = dirExtremite(g, debut), i = debut ? 0 : out.length - 1;
      if (d > 0) { const P = [out[i][0] + v[0] * d, out[i][1] + v[1] * d]; debut ? out.unshift(P) : out.push(P); }
      else { // raccourcir : on avance vers l'intérieur le long de la ligne
        let reste = -d; const seq = debut ? out : out.reverse();
        while (seq.length > 2 && reste > 0) { const s = Math.hypot(seq[1][0] - seq[0][0], seq[1][1] - seq[0][1]); if (s > reste) break; reste -= s; seq.shift(); }
        const s = Math.hypot(seq[1][0] - seq[0][0], seq[1][1] - seq[0][1]) || 1; const f = Math.min(reste / s, 0.9);
        seq[0] = [seq[0][0] + (seq[1][0] - seq[0][0]) * f, seq[0][1] + (seq[1][1] - seq[0][1]) * f];
        if (!debut) seq.reverse();
      }
    });
    return out;
  }
  function interRayon(P, v, A, B) { // distance le long du rayon P+t·v jusqu'au segment AB, ou null
    const ex = B[0] - A[0], ey = B[1] - A[1], den = v[0] * ey - v[1] * ex;
    if (Math.abs(den) < 1e-9) return null;
    const wx = A[0] - P[0], wy = A[1] - P[1];
    const t = (wx * ey - wy * ex) / den, u = (wx * v[1] - wy * v[0]) / den;
    return (u >= 0 && u <= 1) ? t : null;
  }
  /* Pour chaque extrémité : jusqu'où prolonger (m, >0) ou raccourcir (<0) pour toucher
     la limite dessinée sur le plan (estSombre) ou un autre cloiso, au plus près. */
  function raccorder(items, estSombre, o) {
    o = Object.assign({ maxM: 40, backM: 8, pas: 0.4, marge: 1.5 }, o || {});
    const res = {};
    items.forEach(({ id, g }) => {
      if (o.cibles && !o.cibles.includes(id)) return;
      res[id] = [0, 0];
      [true, false].forEach((debut, k) => {
        const E = debut ? g[0] : g[g.length - 1], v = dirExtremite(g, debut);
        // autre cloiso devant
        let tC = null;
        items.forEach(o2 => { if (o2.id === id) return; for (let i = 0; i < o2.g.length - 1; i++) { const t = interRayon(E, v, o2.g[i], o2.g[i + 1]); if (t !== null && t > -o.backM && t < o.maxM && (tC === null || Math.abs(t) < Math.abs(tC))) tC = t; } });
        // limite du plan devant (on démarre un peu en arrière pour ne pas rater une limite juste sous l'extrémité)
        let tL = null;
        if (estSombre) {
          for (let t = 0; t <= o.maxM; t += o.pas) if (estSombre([E[0] + v[0] * t, E[1] + v[1] * t])) { tL = t; break; }
          if (tL === null) for (let t = -o.pas; t >= -o.backM; t -= o.pas) if (estSombre([E[0] + v[0] * t, E[1] + v[1] * t])) { tL = t; break; }
        }
        let best = null;
        if (tC !== null) best = tC;
        if (tL !== null && (best === null || Math.abs(tL) < Math.abs(best))) best = tL;
        if (best !== null && Math.abs(best) > 0.3) res[id][k] = best;
      });
    });
    return res;
  }
  /* Géométrie finale d'une ligne selon son mode. */
  function geometrie(ligne, angleParallele) {
    const g = geometrieBase(ligne, angleParallele);
    return g && ligne.ext ? prolonger(g, ligne.ext) : g;
  }
  function geometrieBase(ligne, angleParallele) {
    if (ligne.mode === 'masque') return null;
    if (ligne.mode === 'manuel') return rendre(ligne.manuel, ligne.rendu);
    if (ligne.mode === 'brut') return ligne.pts;
    if (ligne.mode === 'lisse') return lisser(ligne.pts);
    const a = ligne.analyse;
    if (angleParallele !== null && angleParallele !== undefined) {
      const mid = [(a.droite[0][0] + a.droite[1][0]) / 2, (a.droite[0][1] + a.droite[1][1]) / 2];
      const half = a.longueurDroite / 2;
      let d = [Math.cos(angleParallele), Math.sin(angleParallele)];
      const v = [a.droite[1][0] - a.droite[0][0], a.droite[1][1] - a.droite[0][1]];
      if (v[0] * d[0] + v[1] * d[1] < 0) d = [-d[0], -d[1]];
      return [[mid[0] - d[0] * half, mid[1] - d[1] * half], [mid[0] + d[0] * half, mid[1] + d[1] * half]];
    }
    return a.droite;
  }
  const angleAxe = d => { let a = Math.atan2(d[1], d[0]); if (a < 0) a += Math.PI; if (a >= Math.PI) a -= Math.PI; return a; };
  const diffAxe = (a, b) => { let d = Math.abs(a - b) % Math.PI; return Math.min(d, Math.PI - d); };
  /* Angle dominant des cloisos droits (moyenne des axes, pondérée par la longueur). */
  function angleDominant(lignes) {
    const dr = lignes.filter(l => l.mode === 'droit');
    if (!dr.length) return null;
    // médiane grossière puis moyenne des proches
    const angs = dr.map(l => ({ a: angleAxe(l.analyse.d), w: l.analyse.longueurDroite }));
    let best = null, bestW = -1;
    angs.forEach(c => { const w = angs.filter(o => diffAxe(o.a, c.a) < 0.21).reduce((s, o) => s + o.w, 0); if (w > bestW) { bestW = w; best = c.a; } });
    let sx = 0, sy = 0;
    angs.filter(o => diffAxe(o.a, best) < 0.21).forEach(o => { sx += o.w * Math.cos(2 * o.a); sy += o.w * Math.sin(2 * o.a); });
    return { angle: Math.atan2(sy, sx) / 2, tolerance: 0.21 };
  }
  /* Angle de parallélisation pour une ligne : seulement si elle est déjà proche de l'axe dominant (±12°). */
  function angleParallelePour(ligne, dom) {
    if (!dom || ligne.mode !== 'droit') return null;
    return diffAxe(angleAxe(ligne.analyse.d), dom.angle) < dom.tolerance ? dom.angle : null;
  }
  /* Entraxe : distance perpendiculaire entre cloisos droits voisins et à peu près parallèles. */
  function entraxes(lignes, dom) {
    if (!dom) return [];
    const d = [Math.cos(dom.angle), Math.sin(dom.angle)], n = [-d[1], d[0]];
    const dr = lignes.filter(l => l.mode === 'droit' && diffAxe(angleAxe(l.analyse.d), dom.angle) < dom.tolerance && l.analyse.longueurDroite >= 40)
      .map(l => { const [A, B] = l.analyse.droite; const ta = A[0] * d[0] + A[1] * d[1], tb = B[0] * d[0] + B[1] * d[1];
        return { off: ((A[0] + B[0]) / 2) * n[0] + ((A[1] + B[1]) / 2) * n[1], t0: Math.min(ta, tb), t1: Math.max(ta, tb) }; })
      .sort((a, b) => a.off - b.off);
    const res = [];
    for (let i = 0; i < dr.length; i++) {
      for (let j = i + 1; j < dr.length; j++) {
        const rec = Math.min(dr[i].t1, dr[j].t1) - Math.max(dr[i].t0, dr[j].t0);
        if (rec > 30) { res.push(dr[j].off - dr[i].off); break; }
      }
    }
    return res.filter(v => v > 4 && v < 80);
  }
  const mediane = a => { if (!a.length) return null; const s = a.slice().sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

  /* ---------- Calage plan : similitude à partir de 2 couples de points ---------- */
  /* Monde (m, y vers le haut) -> plan (px, y vers le bas) : P = s·R(θ)·(x, −y) + t */
  function appliquer(T, w) {
    const x = w[0] - T.ox, y = -(w[1] - T.oy);
    const c = Math.cos(T.rot), s = Math.sin(T.rot);
    return [T.s * (c * x - s * y) + T.tx, T.s * (s * x + c * y) + T.ty];
  }
  function inverser(T, p) {
    const c = Math.cos(T.rot), s = Math.sin(T.rot);
    const x = (p[0] - T.tx) / T.s, y = (p[1] - T.ty) / T.s;
    const wx = c * x + s * y, wy = -s * x + c * y;
    return [wx + T.ox, -wy + T.oy];
  }
  function calage2Points(T, w1, w2, p1, p2) {
    const a1 = [w1[0] - T.ox, -(w1[1] - T.oy)], a2 = [w2[0] - T.ox, -(w2[1] - T.oy)];
    const vw = [a2[0] - a1[0], a2[1] - a1[1]], vp = [p2[0] - p1[0], p2[1] - p1[1]];
    const s = Math.hypot(vp[0], vp[1]) / Math.hypot(vw[0], vw[1]);
    const rot = Math.atan2(vp[1], vp[0]) - Math.atan2(vw[1], vw[0]);
    const c = Math.cos(rot), sn = Math.sin(rot);
    const tx = p1[0] - s * (c * a1[0] - sn * a1[1]), ty = p1[1] - s * (sn * a1[0] + c * a1[1]);
    return { ...T, s, rot, tx, ty };
  }
  /* px de plan par mètre pour une échelle 1/den, si le plan est rendu à k px par point PDF */
  function pxParMetre(den, kPxParPt) { return (1000 / den) / (25.4 / 72) * kPxParPt; }

  /* ---------- Shapefile : écriture (cloisos redressés, Lambert 93) ---------- */
  function ecrireSHP(lignes, prj) {
    const recs = lignes.map(l => {
      const n = l.pts.length, clen = 44 + 4 + 16 * n; // octets du contenu
      return { l, n, clen };
    });
    const all = lignes.flatMap(l => l.pts);
    const bb = [Math.min(...all.map(p => p[0])), Math.min(...all.map(p => p[1])), Math.max(...all.map(p => p[0])), Math.max(...all.map(p => p[1]))];
    const shpLen = 100 + recs.reduce((a, r) => a + 8 + r.clen, 0), shxLen = 100 + 8 * recs.length;
    const shp = new DataView(new ArrayBuffer(shpLen)), shx = new DataView(new ArrayBuffer(shxLen));
    const header = (dv, len) => {
      dv.setInt32(0, 9994, false); dv.setInt32(24, len / 2, false); dv.setInt32(28, 1000, true); dv.setInt32(32, 3, true);
      bb.forEach((v, i) => dv.setFloat64(36 + 8 * i, v, true));
    };
    header(shp, shpLen); header(shx, shxLen);
    let off = 100;
    recs.forEach((r, i) => {
      shx.setInt32(100 + 8 * i, off / 2, false); shx.setInt32(104 + 8 * i, r.clen / 2, false);
      shp.setInt32(off, i + 1, false); shp.setInt32(off + 4, r.clen / 2, false);
      const o = off + 8; const p = r.l.pts;
      shp.setInt32(o, 3, true);
      const b = [Math.min(...p.map(q => q[0])), Math.min(...p.map(q => q[1])), Math.max(...p.map(q => q[0])), Math.max(...p.map(q => q[1]))];
      b.forEach((v, k) => shp.setFloat64(o + 4 + 8 * k, v, true));
      shp.setInt32(o + 36, 1, true); shp.setInt32(o + 40, r.n, true); shp.setInt32(o + 44, 0, true);
      p.forEach((q, k) => { shp.setFloat64(o + 48 + 16 * k, q[0], true); shp.setFloat64(o + 56 + 16 * k, q[1], true); });
      off += 8 + r.clen;
    });
    // DBF : NUMERO (N 10), MODE (C 10), LONG_M (N 10.1)
    const fields = [['NUMERO', 'C', 20, 0], ['MODE', 'C', 10, 0], ['LONG_M', 'N', 10, 1]];
    const rlen = 1 + fields.reduce((a, f) => a + f[2], 0), hlen = 32 + 32 * fields.length + 1;
    const dbf = new Uint8Array(hlen + rlen * lignes.length + 1); const dv = new DataView(dbf.buffer);
    const now = new Date(); dbf[0] = 3; dbf[1] = now.getFullYear() - 1900; dbf[2] = now.getMonth() + 1; dbf[3] = now.getDate();
    dv.setUint32(4, lignes.length, true); dv.setUint16(8, hlen, true); dv.setUint16(10, rlen, true);
    fields.forEach((f, i) => { const o = 32 + 32 * i; for (let k = 0; k < f[0].length; k++) dbf[o + k] = f[0].charCodeAt(k); dbf[o + 11] = f[1].charCodeAt(0); dbf[o + 16] = f[2]; dbf[o + 17] = f[3]; });
    dbf[hlen - 1] = 0x0d;
    lignes.forEach((l, r) => {
      let o = hlen + r * rlen; dbf[o++] = 0x20;
      const vals = [String(l.numero).slice(0, 20), l.mode, longueur(l.pts).toFixed(1)];
      fields.forEach((f, i) => { let s = vals[i]; s = f[1] === 'N' ? s.padStart(f[2]) : s.padEnd(f[2]); for (let k = 0; k < f[2]; k++) dbf[o + k] = s.charCodeAt(k) & 0x7f; o += f[2]; });
    });
    dbf[dbf.length - 1] = 0x1a;
    const PRJ93 = 'PROJCS["RGF_1993_Lambert_93",GEOGCS["GCS_RGF_1993",DATUM["D_RGF_1993",SPHEROID["GRS_1980",6378137.0,298.257222101]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]],PROJECTION["Lambert_Conformal_Conic"],PARAMETER["False_Easting",700000.0],PARAMETER["False_Northing",6600000.0],PARAMETER["Central_Meridian",3.0],PARAMETER["Standard_Parallel_1",49.0],PARAMETER["Standard_Parallel_2",44.0],PARAMETER["Latitude_Of_Origin",46.5],UNIT["Meter",1.0]]';
    return { shp: new Uint8Array(shp.buffer), shx: new Uint8Array(shx.buffer), dbf, prj: prj || PRJ93, cpg: 'UTF-8' };
  }

  const API = { ESS, ESS_NOM, CL, MAX_PLACETTES, placetteVide, migrerFiche, assainirFiche, assainirCloiso, cleFiche, memeParcelleAnnee, fusionnerFiches, resumeAuteurs, normTxt, nouvelleFiche, placetteUtilisee, statsPlacette, statsFiche, comparerFiches,
    ecrituresExcel, exporterExcel, nomFichierFiche, lireZipSHP, lireSHP, lireDBF, prjEstMetrique, analyserLigne, geometrie, geometrieBase, prolonger, raccorder, rendre, catmullRom, pointsModifiables, renduDepuisMode, douglasPeucker, angleDominant,
    angleParallelePour, entraxes, mediane, longueur, lisser, appliquer, inverser, calage2Points, pxParMetre, ecrireSHP, setCell };
  if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.CP = API;
})(typeof self !== 'undefined' ? self : this);
