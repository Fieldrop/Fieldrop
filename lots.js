/* Fieldrop — module Lots et affouage : logique métier (sans interface). Navigateur (self.LOT) et Node (tests).
   Tout est calculé en Lambert 93 (mètres, y vers le nord). Les tiges GPS d'un inventaire (WGS84) sont projetées en Lambert 93.
   Projet de lots :
   { id, foret, parcelle, date, notes,
     vol: { mode: 'inv' | 'total' | 'ha', invId, filtre, total, ha, sansGps: 'prorata' | 'ignorer' },
     contour: [anneau…] (règle pair-impair : trous et parcelles en plusieurs morceaux), contourSrc: '' | 'shp' | 'plan' | 'tiges',
     prj, plan: { fichierId, type, nomFichier, page, nbPages, den, verrou }, T (calage monde → plan, comme les cloisos),
     dec: { mode: 'volume' | 'surface' | 'largeur', n, larg, angle (degrés, direction des limites), o: [x, y], coupes: [t…], inverse },
     lots: [{ id, pers, col, note, m }] (lot n° k+1 des bandes),
     zones: [{ id, type: 'lot' | 'exclu', nom, pers, col, note, poly, src: 'plan' | 'monde', m }], zonesSupprimees: [id…],
     cree, modifie } */
(function (root) {
  'use strict';
  const CP = root.CP || (typeof require !== 'undefined' ? require('./core.js') : null);
  const INV = root.INV || (typeof require !== 'undefined' ? require('./inventaire.js') : null);
  const nid = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const TOLERANCE = 15; // m : une tige GPS juste hors du contour (imprécision) reste dans la bande voisine
  const PALETTE = ['#e6194b', '#3cb44b', '#4363d8', '#f58231', '#911eb4', '#2bb5d8', '#f032e6', '#9bbf1e', '#008080', '#9a6324', '#e8b500', '#800000', '#6b7cff', '#808000', '#d47ab0', '#000075'];
  const FILTRES = ['tous', 'vivantes', '', 'C', 'R', 'bio'];

  /* ---------- WGS84 (GPS) → Lambert 93 (IGN, RGF93 ≈ WGS84 à quelques cm) ---------- */
  const L93 = { n: 0.7256077650, C: 11754255.426, Xs: 700000, Ys: 12655612.050, e: 0.0818191910428158, l0: 3 * Math.PI / 180 };
  function versL93(lat, lon) {
    const f = lat * Math.PI / 180, l = lon * Math.PI / 180, es = L93.e * Math.sin(f);
    const L = Math.log(Math.tan(Math.PI / 4 + f / 2) * Math.pow((1 - es) / (1 + es), L93.e / 2));
    const R = L93.C * Math.exp(-L93.n * L), g = L93.n * (l - L93.l0);
    return [L93.Xs + R * Math.sin(g), L93.Ys - R * Math.cos(g)];
  }
  function depuisL93(x, y) {
    const dx = x - L93.Xs, dy = y - L93.Ys, R = Math.hypot(dx, dy), g = Math.atan2(dx, -dy);
    const L = -Math.log(R / L93.C) / L93.n; let f = 2 * Math.atan(Math.exp(L)) - Math.PI / 2;
    for (let i = 0; i < 10; i++) { const es = L93.e * Math.sin(f); f = 2 * Math.atan(Math.pow((1 + es) / (1 - es), L93.e / 2) * Math.exp(L)) - Math.PI / 2; }
    return [f * 180 / Math.PI, (g / L93.n + L93.l0) * 180 / Math.PI];
  }

  /* ---------- Géométrie ---------- */
  function aireSignee(r) { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] + r[i][0]) * (r[j][1] - r[i][1]); return -a / 2; } // > 0 : sens trigonométrique
  function dansAnneau(x, y, r) {
    let d = false;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const xi = r[i][0], yi = r[i][1], xj = r[j][0], yj = r[j][1];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) d = !d;
    }
    return d;
  }
  const dansContour = (x, y, rings) => { let d = false; for (const r of rings) if (dansAnneau(x, y, r)) d = !d; return d; };
  /* Profondeur de chaque anneau (0 = extérieur, 1 = trou, 2 = îlot dans un trou…) */
  const profondeurs = rings => rings.map((r, i) => rings.reduce((n, s, j) => n + (j !== i && dansAnneau(r[0][0], r[0][1], s) ? 1 : 0), 0));
  function aireContour(rings) { const p = profondeurs(rings); return rings.reduce((a, r, i) => a + (p[i] % 2 ? -1 : 1) * Math.abs(aireSignee(r)), 0); }
  const aire = poly => Math.abs(aireSignee(poly));
  function boite(pts) { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const q of pts) { if (q[0] < x0) x0 = q[0]; if (q[0] > x1) x1 = q[0]; if (q[1] < y0) y0 = q[1]; if (q[1] > y1) y1 = q[1]; } return { x0, y0, x1, y1 }; }
  function distSeg(x, y, a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy; let t = L ? ((x - a[0]) * dx + (y - a[1]) * dy) / L : 0; t = Math.max(0, Math.min(1, t));
    return Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy);
  }
  function distContour(x, y, rings) { let d = Infinity; for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) d = Math.min(d, distSeg(x, y, r[j], r[i])); return d; }
  /* Garde la partie d'un anneau où n·p ≤ c (Sutherland-Hodgman, demi-plan) */
  function couperDemiPlan(r, nx, ny, c) {
    const out = []; const f = q => nx * q[0] + ny * q[1] - c;
    for (let i = 0; i < r.length; i++) {
      const a = r[i], b = r[(i + 1) % r.length], fa = f(a), fb = f(b);
      if (fa <= 0) out.push(a);
      if ((fa <= 0) !== (fb <= 0)) { const t = fa / (fa - fb); out.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]); }
    }
    return out;
  }
  /* Anneaux du contour compris entre t0 et t1 le long de l'axe (null = sans limite) */
  function anneauxBande(rings, ax, t0, t1) {
    const c0 = ax.n[0] * ax.o[0] + ax.n[1] * ax.o[1];
    return rings.map(r => {
      let q = r;
      if (t1 !== null && t1 !== undefined) q = couperDemiPlan(q, ax.n[0], ax.n[1], c0 + t1);
      if (q.length && t0 !== null && t0 !== undefined) q = couperDemiPlan(q, -ax.n[0], -ax.n[1], -(c0 + t0));
      return q;
    }).filter(q => q.length >= 3 && Math.abs(aireSignee(q)) > 1e-6);
  }
  function enveloppe(pts) { // enveloppe convexe (chaîne monotone)
    const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]); if (p.length < 3) return p;
    const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lo = [], hi = [];
    for (const q of p) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
    for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (hi.length >= 2 && cr(hi[hi.length - 2], hi[hi.length - 1], q) <= 0) hi.pop(); hi.push(q); }
    return lo.slice(0, -1).concat(hi.slice(0, -1));
  }
  /* Contour approché autour des tiges : enveloppe convexe élargie de « marge » mètres */
  function contourAutour(pts, marge = 10) {
    if (!pts.length) return null;
    const oct = []; pts.forEach(q => { for (let k = 0; k < 12; k++) { const a = k * Math.PI / 6; oct.push([q[0] + marge * Math.cos(a), q[1] + marge * Math.sin(a)]); } });
    return [enveloppe(oct).map(q => [Math.round(q[0] * 100) / 100, Math.round(q[1] * 100) / 100])];
  }
  /* Simplification d'un tracé à main levée (Douglas-Peucker, anneau fermé) */
  function simplifier(pts, tol) {
    if (pts.length < 4) return pts.slice();
    const dp = (a, i0, i1, out) => {
      let imax = -1, dmax = tol;
      for (let i = i0 + 1; i < i1; i++) { const d = distSeg(a[i][0], a[i][1], a[i0], a[i1]); if (d > dmax) { dmax = d; imax = i; } }
      if (imax < 0) return; dp(a, i0, imax, out); out.push(a[imax]); dp(a, imax, i1, out);
    };
    // on coupe l'anneau au point le plus loin du premier
    let k = 0, dk = 0; pts.forEach((q, i) => { const d = Math.hypot(q[0] - pts[0][0], q[1] - pts[0][1]); if (d > dk) { dk = d; k = i; } });
    const a = pts.slice(0, k + 1), b = pts.slice(k).concat([pts[0]]);
    const out = [a[0]]; dp(a, 0, a.length - 1, out); out.push(a[a.length - 1]);
    const out2 = []; dp(b, 0, b.length - 1, out2);
    return out.concat(out2);
  }
  /* Grand axe d'un nuage de points (degrés) */
  function grandAxe(pts) {
    let cx = 0, cy = 0; pts.forEach(q => { cx += q[0]; cy += q[1]; }); cx /= pts.length || 1; cy /= pts.length || 1;
    let sxx = 0, syy = 0, sxy = 0; pts.forEach(q => { const dx = q[0] - cx, dy = q[1] - cy; sxx += dx * dx; syy += dy * dy; sxy += dx * dy; });
    return 0.5 * Math.atan2(2 * sxy, sxx - syy) * 180 / Math.PI;
  }

  /* ---------- Modèle ---------- */
  function nouveauProjet(o = {}) {
    return { id: nid('l'), foret: o.foret || '', parcelle: o.parcelle || '', date: new Date().toISOString().slice(0, 10), notes: '',
      vol: { mode: o.invId ? 'inv' : 'total', invId: o.invId || '', filtre: o.filtre ?? 'C', total: null, ha: null, sansGps: 'prorata' },
      contour: null, contourSrc: '', prj: '', plan: null, T: null,
      dec: { mode: o.invId ? 'volume' : 'surface', n: 5, larg: 20, angle: null, o: null, coupes: [], inverse: false },
      lots: [], zones: [], zonesSupprimees: [], cree: Date.now(), modifie: Date.now() };
  }
  /* Anciennes données / données reçues : champs manquants complétés (jamais de suppression). Renvoie true si modifié. */
  function migrerProjet(p) {
    const d = nouveauProjet(); let ch = false;
    for (const k of Object.keys(d)) if (p[k] === undefined && k !== 'id') { p[k] = d[k]; ch = true; }
    for (const k of Object.keys(d.vol)) if (p.vol[k] === undefined) { p.vol[k] = d.vol[k]; ch = true; }
    for (const k of Object.keys(d.dec)) if (p.dec[k] === undefined) { p.dec[k] = d.dec[k]; ch = true; }
    return ch;
  }
  function assurerLots(p, n) { let ch = false; while (p.lots.length < n) { p.lots.push({ id: nid('lo'), pers: '', col: PALETTE[p.lots.length % PALETTE.length], note: '', m: Date.now() }); ch = true; } return ch; }

  /* Données venues d'ailleurs (fichier, sauvegarde, synchro) : champs connus remis au bon type. Une donnée correcte ressort identique. */
  const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const txt = v => typeof v === 'string' ? v : (typeof v === 'number' && isFinite(v)) || typeof v === 'boolean' ? String(v) : '';
  const nb = v => { if (typeof v === 'number') return isFinite(v) ? v : null; if (typeof v !== 'string' || !v.trim()) return null; const n = Number(v.trim().replace(',', '.')); return isFinite(n) ? n : null; };
  const ident = v => typeof v === 'string' && v && v.length <= 200 ? v : typeof v === 'number' && isFinite(v) ? String(v) : null;
  const tps = v => nb(v) ?? 0;
  const objet = v => !!v && typeof v === 'object' && !Array.isArray(v);
  const liste = v => Array.isArray(v) ? v : [];
  const point = q => Array.isArray(q) && q.length >= 2 && typeof q[0] === 'number' && typeof q[1] === 'number' && isFinite(q[0]) && isFinite(q[1]);
  const points = (a, max = 20000) => liste(a).filter(point).slice(0, max).map(q => [q[0], q[1]]);
  const couleur = v => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : '#888888';
  function assainirProjet(p) {
    if (!objet(p)) return null;
    const id = ident(p.id); if (!id) return null;
    if (p.supprime) return { id, supprime: true, modifie: tps(p.modifie) };
    p.id = id;
    ['foret', 'parcelle', 'notes', 'prj'].forEach(k => { if (p[k] !== undefined) p[k] = txt(p[k]); });
    if (p.date !== undefined) p.date = typeof p.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(p.date) ? p.date : '';
    if (p.vol !== undefined) {
      const v = objet(p.vol) ? p.vol : {};
      v.mode = ['inv', 'total', 'ha'].includes(v.mode) ? v.mode : 'total'; v.invId = ident(v.invId) || '';
      v.filtre = FILTRES.includes(v.filtre) ? v.filtre : 'tous'; v.total = nb(v.total); v.ha = nb(v.ha); v.sansGps = v.sansGps === 'ignorer' ? 'ignorer' : 'prorata';
      p.vol = v;
    }
    if (p.contour !== undefined && p.contour !== null) { const c = liste(p.contour).slice(0, 200).map(r => points(r)).filter(r => r.length >= 3); p.contour = c.length ? c : null; }
    if (p.contourSrc !== undefined) p.contourSrc = ['shp', 'plan', 'tiges'].includes(p.contourSrc) ? p.contourSrc : '';
    if (p.plan !== undefined && p.plan !== null) {
      if (!objet(p.plan)) p.plan = null;
      else { const q = p.plan; q.fichierId = ident(q.fichierId) || ''; q.type = q.type === 'pdf' ? 'pdf' : 'image'; q.nomFichier = txt(q.nomFichier);
        q.page = Number.isInteger(q.page) && q.page > 0 ? q.page : 1; q.nbPages = Number.isInteger(q.nbPages) && q.nbPages > 0 ? q.nbPages : 1;
        q.den = nb(q.den); q.verrou = !!q.verrou; }
    }
    if (p.T !== undefined && p.T !== null && !(objet(p.T) && ['ox', 'oy', 's', 'rot', 'tx', 'ty'].every(k => typeof p.T[k] === 'number' && isFinite(p.T[k])) && p.T.s > 0)) p.T = null;
    if (p.dec !== undefined) {
      const d = objet(p.dec) ? p.dec : {};
      d.mode = ['volume', 'surface', 'largeur'].includes(d.mode) ? d.mode : 'surface';
      d.n = Number.isInteger(d.n) && d.n >= 1 && d.n <= 200 ? d.n : 5; const l = nb(d.larg); d.larg = l > 0 ? l : 20;
      d.angle = nb(d.angle); d.o = point(d.o) ? [d.o[0], d.o[1]] : null;
      d.coupes = liste(d.coupes).filter(t => typeof t === 'number' && isFinite(t)).slice(0, 199).sort((a, b) => a - b); d.inverse = !!d.inverse;
      p.dec = d;
    }
    if (p.lots !== undefined) p.lots = liste(p.lots).filter(objet).slice(0, 250).map(l => { l.id = ident(l.id) || nid('lo'); l.pers = txt(l.pers); l.col = couleur(l.col); l.note = txt(l.note); if (l.m !== undefined) l.m = tps(l.m); return l; });
    if (p.zones !== undefined) p.zones = liste(p.zones).filter(objet).slice(0, 500).map(z => {
      z.id = ident(z.id) || nid('z'); z.type = z.type === 'exclu' ? 'exclu' : 'lot'; ['nom', 'pers', 'note'].forEach(k => (z[k] = txt(z[k]))); z.col = couleur(z.col);
      z.poly = points(z.poly, 5000); z.src = z.src === 'plan' ? 'plan' : 'monde'; if (z.m !== undefined) z.m = tps(z.m); return z;
    }).filter(z => z.poly.length >= 3);
    if (p.zonesSupprimees !== undefined) p.zonesSupprimees = liste(p.zonesSupprimees).map(ident).filter(Boolean);
    if (p.cree !== undefined) p.cree = tps(p.cree);
    p.modifie = tps(p.modifie);
    return p;
  }
  /* Fusion de deux copies d'un même projet (deux appareils) : la plus récente donne plan, contour et découpage ;
     attributaires et zones sont fusionnés élément par élément (le plus récent gagne), rien n'est perdu. */
  function fusionnerProjets(A, B) {
    const [r, b] = (A.modifie || 0) >= (B.modifie || 0) ? [A, B] : [B, A];
    const R = JSON.parse(JSON.stringify(r)), o = JSON.parse(JSON.stringify(b)); migrerProjet(R); migrerProjet(o);
    let n = 0;
    o.lots.forEach((l, i) => { const q = R.lots[i]; if (!q) { R.lots[i] = l; n++; } else if (q.id === l.id && (l.m || 0) > (q.m || 0)) { R.lots[i] = l; n++; } else if (q.id !== l.id && !q.pers && l.pers) { R.lots[i] = { ...q, pers: l.pers, m: l.m }; n++; } });
    const tomb = new Set([...R.zonesSupprimees, ...o.zonesSupprimees]);
    const parId = new Map(R.zones.map(z => [z.id, z]));
    o.zones.forEach(z => { if (tomb.has(z.id)) return; const q = parId.get(z.id); if (!q) { R.zones.push(z); n++; } else if ((z.m || 0) > (q.m || 0)) { Object.assign(q, z); n++; } });
    R.zones = R.zones.filter(z => !tomb.has(z.id)); R.zonesSupprimees = [...tomb];
    ['foret', 'parcelle', 'date'].forEach(k => { if (!R[k] && o[k]) R[k] = o[k]; });
    const x = (o.notes || '').trim(), y = (R.notes || '').trim(); if (x && !y.includes(x)) R.notes = y ? y + '\n' + x : x;
    if (!R.contour && o.contour) { R.contour = o.contour; R.contourSrc = o.contourSrc; n++; }
    if (!R.plan && o.plan) { R.plan = o.plan; R.T = o.T; n++; }
    R.modifie = Math.max(A.modifie || 0, B.modifie || 0);
    return { projet: R, changements: n };
  }

  /* ---------- Préparation du calcul ---------- */
  /* Grille d'échantillons dans le contour (~40 000 points) : surfaces de toute forme, trous compris */
  const cacheGrille = new WeakMap();
  function grille(rings) {
    if (cacheGrille.has(rings)) return cacheGrille.get(rings);
    const b = boite(rings.flat()), A = aireContour(rings);
    const h = Math.max(0.5, Math.sqrt(Math.max(1, (b.x1 - b.x0) * (b.y1 - b.y0)) / 40000));
    const xs = []; for (let y = b.y0 + h / 2; y < b.y1; y += h) for (let x = b.x0 + h / 2; x < b.x1; x += h) if (dansContour(x, y, rings)) xs.push(x, y);
    const n = xs.length / 2;
    const g = { h, n, xy: Float64Array.from(xs), aire: A, k: n ? A / n : 0, boite: b };
    cacheGrille.set(rings, g); return g;
  }
  /* Tiges de l'inventaire retenues (filtre), avec position Lambert 93 si GPS */
  function tigesInventaire(inv, filtre) {
    const loc = [], sans = { n: 0, v: 0 };
    if (!inv) return { loc, sans };
    for (const t of inv.tiges || []) {
      if (!INV.passeFiltre(t, filtre)) continue;
      const n = INV.nbTiges(t), v = n * INV.volumeUnitaire(inv.calcul, t.e, t.d);
      if (t.g && typeof t.g[0] === 'number') { const xy = versL93(t.g[0], t.g[1]); loc.push({ id: t.id, x: xy[0], y: xy[1], v, n, e: t.e, d: t.d }); }
      else { sans.n += n; sans.v += v; }
    }
    return { loc, sans };
  }
  const zoneDe = (zs, x, y) => { // exclusions d'abord, puis lots dessinés dans l'ordre
    for (let k = 0; k < zs.length; k++) { const z = zs[k]; if (z.type === 'exclu' && x >= z.b.x0 && x <= z.b.x1 && y >= z.b.y0 && y <= z.b.y1 && dansAnneau(x, y, z.poly)) return k; }
    for (let k = 0; k < zs.length; k++) { const z = zs[k]; if (z.type === 'lot' && x >= z.b.x0 && x <= z.b.x1 && y >= z.b.y0 && y <= z.b.y1 && dansAnneau(x, y, z.poly)) return k; }
    return -1;
  };
  function preparer(p, inv) {
    const g = p.contour && p.contour.length ? grille(p.contour) : null;
    const zs = (p.zones || []).map(z => ({ ...z, b: boite(z.poly) }));
    const ti = p.vol.mode === 'inv' ? tigesInventaire(inv, p.vol.filtre) : { loc: [], sans: { n: 0, v: 0 } };
    const sz = g ? new Int16Array(g.n) : null; if (g) for (let i = 0; i < g.n; i++) sz[i] = zoneDe(zs, g.xy[2 * i], g.xy[2 * i + 1]);
    ti.loc.forEach(t => { t.z = zoneDe(zs, t.x, t.y); t.pos = !g ? 'hors' : dansContour(t.x, t.y, p.contour) ? 'in' : distContour(t.x, t.y, p.contour) <= TOLERANCE ? 'bord' : 'hors'; });
    return { g, zs, tiges: ti.loc, sans: ti.sans, sz, inv };
  }
  function axe(p) {
    const a = (p.dec.angle ?? 0) * Math.PI / 180;
    return { o: p.dec.o || [0, 0], u: [Math.cos(a), Math.sin(a)], n: [Math.sin(a), -Math.cos(a)] }; // lot 1 à l'ouest (ou au nord)
  }
  /* Direction et origine par défaut : limites perpendiculaires au grand axe de la parcelle (bandes en travers) */
  function initDecoupe(p, ctx) {
    if (!ctx.g) return false;
    const b = ctx.g.boite; p.dec.o = [Math.round((b.x0 + b.x1) / 2), Math.round((b.y0 + b.y1) / 2)];
    if (p.dec.angle === null || p.dec.angle === undefined) { const pts = []; for (let i = 0; i < ctx.g.n; i += 7) pts.push([ctx.g.xy[2 * i], ctx.g.xy[2 * i + 1]]); p.dec.angle = Math.round(((grandAxe(pts) + 90) % 180 + 180) % 180); }
    return true;
  }
  const tDe = (ax, x, y) => ax.n[0] * (x - ax.o[0]) + ax.n[1] * (y - ax.o[1]);
  const bandeDe = (c, t) => { let lo = 0, hi = c.length; while (lo < hi) { const m = (lo + hi) >> 1; if (t >= c[m]) lo = m + 1; else hi = m; } return lo; };
  /* Poids à répartir le long de l'axe : volume des tiges localisées + volume réparti à la surface */
  function poids(p, ctx, ax, mode) {
    const it = [], g = ctx.g; if (!g) return it;
    let nS = 0; for (let i = 0; i < g.n; i++) if (ctx.sz[i] < 0) nS++;
    const parSurf = mode === 'surface' || p.vol.mode !== 'inv' ? 1 : (p.vol.sansGps === 'prorata' && nS ? ctx.sans.v / nS : 0);
    if (parSurf > 0) for (let i = 0; i < g.n; i++) if (ctx.sz[i] < 0) it.push([tDe(ax, g.xy[2 * i], g.xy[2 * i + 1]), parSurf]);
    if (mode === 'volume' && p.vol.mode === 'inv') ctx.tiges.forEach(t => { if (t.z < 0 && t.pos !== 'hors' && t.v > 0) it.push([tDe(ax, t.x, t.y), t.v]); });
    return it.sort((a, b) => a[0] - b[0]);
  }
  /* Découpage : positions des limites entre bandes selon le mode (volume égal, surface égale, largeur fixe) */
  function couper(p, ctx) {
    if (!ctx.g) return false;
    if (!p.dec.o || p.dec.angle === null) initDecoupe(p, ctx);
    const ax = axe(p), d = p.dec, g = ctx.g;
    let tmin = Infinity, tmax = -Infinity; p.contour.forEach(r => r.forEach(q => { const t = tDe(ax, q[0], q[1]); if (t < tmin) tmin = t; if (t > tmax) tmax = t; }));
    if (!isFinite(tmin)) return false;
    if (d.mode === 'largeur') {
      const n = Math.min(200, Math.max(1, Math.ceil((tmax - tmin) / d.larg - 1e-6))); d.n = n;
      d.coupes = Array.from({ length: n - 1 }, (_, k) => +(tmin + (k + 1) * d.larg).toFixed(2));
    } else {
      let it = poids(p, ctx, ax, d.mode === 'volume' && p.vol.mode === 'inv' ? 'volume' : 'surface');
      if (!it.some(x => x[1] > 0)) it = poids(p, ctx, ax, 'surface'); // aucun volume : surface égale
      // éléments à la même position regroupés ; la limite est interpolée dans l'élément où tombe la part visée
      const G = []; it.forEach(([t, w]) => { if (G.length && Math.abs(G[G.length - 1][0] - t) < 1e-6) G[G.length - 1][1] += w; else G.push([t, w]); });
      const W = G.reduce((a, x) => a + x[1], 0), c = [];
      let cum = 0, k = 1;
      for (let i = 0; i < G.length && k < d.n; i++) {
        const avant = cum; cum += G[i][1];
        while (k < d.n && cum >= W * k / d.n - 1e-9) {
          const lo = i > 0 ? (G[i - 1][0] + G[i][0]) / 2 : G[i][0], hi = i + 1 < G.length ? (G[i][0] + G[i + 1][0]) / 2 : G[i][0];
          const f = G[i][1] ? Math.min(1, Math.max(0, (W * k / d.n - avant) / G[i][1])) : 1;
          c.push(+(lo + (hi - lo) * f).toFixed(2)); k++;
        }
      }
      while (c.length < d.n - 1) c.push(+(tmax).toFixed(2));
      d.coupes = c;
    }
    assurerLots(p, d.n);
    return true;
  }
  const numeroBande = (p, b) => p.dec.inverse ? p.dec.coupes.length - b : b; // 0 = lot n° 1

  /* ---------- Répartition : surface, volume et tiges de chaque lot ---------- */
  function repartir(p, ctx) {
    const g = ctx.g, ax = axe(p), c = p.dec.coupes || [], nB = g && p.dec.o ? c.length + 1 : 0;
    const zl = ctx.zs.map((z, k) => z.type === 'lot' ? k : -1).filter(k => k >= 0);
    const lots = [];
    for (let k = 0; k < nB; k++) { const meta = p.lots[k] || {}; lots.push({ type: 'bande', num: k + 1, ref: meta, pers: meta.pers || '', col: meta.col || PALETTE[k % PALETTE.length], surf: 0, vol: 0, volGps: 0, n: 0, sx: 0, sy: 0, ns: 0, cx: null, cy: null, best: Infinity }); }
    const parZone = {}; zl.forEach((k, j) => { const z = ctx.zs[k]; parZone[k] = lots.length; lots.push({ type: 'zone', num: nB + j + 1, ref: p.zones[k], pers: z.pers || '', col: z.col, surf: g ? 0 : aire(z.poly), vol: 0, volGps: 0, n: 0, sx: 0, sy: 0, ns: 0, cx: null, cy: null, best: Infinity }); });
    const exclu = { surf: 0, vol: 0, n: 0 }, hors = { n: 0, v: 0 };
    const idxBande = (x, y) => nB ? numeroBande(p, bandeDe(c, tDe(ax, x, y))) : -1;
    const sIdx = g ? new Int32Array(g.n) : null, horsBande = new Float64Array(nB);
    if (g) for (let i = 0; i < g.n; i++) {
      const x = g.xy[2 * i], y = g.xy[2 * i + 1], z = ctx.sz[i];
      if (z >= 0 && nB) horsBande[idxBande(x, y)] += g.k;
      if (z >= 0 && ctx.zs[z].type === 'exclu') { exclu.surf += g.k; sIdx[i] = -1; continue; }
      const L = z >= 0 ? parZone[z] : idxBande(x, y); sIdx[i] = L; if (L < 0) continue;
      const o = lots[L]; o.surf += g.k; o.sx += x; o.sy += y; o.ns++;
    }
    // surface des bandes : calcul exact (découpe du contour), moins la part des zones dessinées
    for (let b = 0; b < nB; b++) { const k = numeroBande(p, b); lots[k].surf = Math.max(0, aireContour(anneauxBande(p.contour, ax, b ? c[b - 1] : null, b < c.length ? c[b] : null)) - horsBande[k]); }
    if (!g) zl.forEach(k => { const o = lots[parZone[k]], b = ctx.zs[k].b; o.cx = (b.x0 + b.x1) / 2; o.cy = (b.y0 + b.y1) / 2; });
    // position de l'étiquette : l'échantillon le plus proche du centre de gravité (toujours dans le lot)
    lots.forEach(o => { if (o.ns) { o.sx /= o.ns; o.sy /= o.ns; } });
    if (g) for (let i = 0; i < g.n; i++) { const L = sIdx[i]; if (L < 0) continue; const o = lots[L], x = g.xy[2 * i], y = g.xy[2 * i + 1], d = (x - o.sx) ** 2 + (y - o.sy) ** 2; if (d < o.best) { o.best = d; o.cx = x; o.cy = y; } }
    const surfLots = lots.reduce((a, o) => a + o.surf, 0);
    if (p.vol.mode === 'inv') {
      ctx.tiges.forEach(t => {
        if (t.z >= 0 && ctx.zs[t.z].type === 'exclu') { exclu.vol += t.v; exclu.n += t.n; return; }
        const L = t.z >= 0 ? parZone[t.z] : (t.pos === 'hors' ? -1 : idxBande(t.x, t.y));
        if (L < 0 || L === undefined) { hors.n += t.n; hors.v += t.v; return; }
        lots[L].volGps += t.v; lots[L].n += t.n;
      });
      const pr = p.vol.sansGps === 'prorata' && surfLots ? ctx.sans.v / surfLots : 0;
      lots.forEach(o => (o.vol = o.volGps + pr * o.surf));
    } else if (p.vol.mode === 'total') { const v = Number(p.vol.total) || 0; lots.forEach(o => (o.vol = surfLots ? v * o.surf / surfLots : 0)); }
    else { const v = Number(p.vol.ha) || 0; lots.forEach(o => (o.vol = v * o.surf / 10000)); }
    const volLots = lots.reduce((a, o) => a + o.vol, 0);
    lots.forEach(o => { delete o.sx; delete o.sy; delete o.best; o.part = volLots ? o.vol / volLots : 0; o.volHa = o.surf ? o.vol / o.surf * 10000 : 0; });
    const vs = lots.filter(o => o.type === 'bande').map(o => o.vol), moy = vs.length ? vs.reduce((a, v) => a + v, 0) / vs.length : 0;
    const ecart = vs.length && moy ? Math.max(...vs.map(v => Math.abs(v - moy))) / moy : 0;
    return { lots, nbBandes: nB, exclu, hors, sans: ctx.sans, surf: surfLots, vol: volLots, aireContour: g ? g.aire : 0, moyBande: moy, ecartMax: ecart };
  }
  /* Volume et surface contenus dans une forme dessinée (instantané) */
  function mesurer(p, ctx, poly) {
    if (!poly || poly.length < 3) return null;
    const b = boite(poly), g = ctx.g; let surf, n = 0, vGps = 0;
    const dedans = g && poly.every(q => dansContour(q[0], q[1], p.contour)) && !p.contour.some(r => r.some(q => dansAnneau(q[0], q[1], poly)));
    if (dedans || !g) surf = aire(poly); // forme entièrement dans la parcelle : surface exacte
    else { let k = 0; for (let i = 0; i < g.n; i++) { const x = g.xy[2 * i], y = g.xy[2 * i + 1]; if (x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1 && dansAnneau(x, y, poly)) k++; } surf = k * g.k; }
    ctx.tiges.forEach(t => { if (t.x >= b.x0 && t.x <= b.x1 && t.y >= b.y0 && t.y <= b.y1 && dansAnneau(t.x, t.y, poly)) { n += t.n; vGps += t.v; } });
    let vol = null;
    if (p.vol.mode === 'inv') vol = vGps + (p.vol.sansGps === 'prorata' && g && g.aire ? ctx.sans.v * surf / g.aire : 0);
    else if (p.vol.mode === 'total') vol = g && g.aire ? (Number(p.vol.total) || 0) * surf / g.aire : null;
    else vol = (Number(p.vol.ha) || 0) * surf / 10000;
    return { surf, vol, n, vGps, volHa: surf && vol !== null ? vol / surf * 10000 : null };
  }

  /* ---------- Densité de volume (m³/ha) : noyau lissé, corrigé au bord du contour ---------- */
  function densite(p, ctx) {
    const g = ctx.g; if (!g || p.vol.mode !== 'inv') return null;
    // rayon de lissage adapté au nombre de tiges : ~25 tiges « effectives » sous le noyau (sinon on ne voit que le hasard)
    const A = g.aire, b = g.boite, ti = ctx.tiges.filter(t => t.pos !== 'hors' && t.v > 0), nT = ti.reduce((a, t) => a + t.n, 0);
    const rho = A ? nT / A : 0, R = Math.max(20, Math.min(Math.max(20, Math.sqrt(A) / 2.5), rho ? Math.sqrt(45 / (Math.PI * rho)) : 50));
    const pas = Math.max(3, Math.min(R / 3, Math.sqrt(A) / 45));
    const nx = Math.max(1, Math.ceil((b.x1 - b.x0) / pas)), ny = Math.max(1, Math.ceil((b.y1 - b.y0) / pas));
    const dedans = new Uint8Array(nx * ny), val = new Float32Array(nx * ny);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) if (dansContour(b.x0 + (i + 0.5) * pas, b.y0 + (j + 0.5) * pas, p.contour)) dedans[j * nx + i] = 1;
    const K = d2 => { const q = 1 - d2 / (R * R); return q > 0 ? q * q : 0; }; // noyau quartique (non normé : normé par la masse dans le contour)
    const rc = Math.ceil(R / pas), masse = new Float32Array(nx * ny);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      if (!dedans[j * nx + i]) continue; let m = 0;
      for (let jj = Math.max(0, j - rc); jj <= Math.min(ny - 1, j + rc); jj++) for (let ii = Math.max(0, i - rc); ii <= Math.min(nx - 1, i + rc); ii++) if (dedans[jj * nx + ii]) m += K(((ii - i) * pas) ** 2 + ((jj - j) * pas) ** 2);
      masse[j * nx + i] = m * pas * pas;
    }
    ctx.tiges.forEach(t => {
      if (t.pos === 'hors' || !(t.v > 0)) return;
      const ci = Math.floor((t.x - b.x0) / pas), cj = Math.floor((t.y - b.y0) / pas);
      for (let jj = Math.max(0, cj - rc); jj <= Math.min(ny - 1, cj + rc); jj++) for (let ii = Math.max(0, ci - rc); ii <= Math.min(nx - 1, ci + rc); ii++) {
        const k = jj * nx + ii; if (!dedans[k]) continue;
        const w = K((b.x0 + (ii + 0.5) * pas - t.x) ** 2 + (b.y0 + (jj + 0.5) * pas - t.y) ** 2); if (w) val[k] += t.v * w;
      }
    });
    const fond = p.vol.sansGps === 'prorata' && A ? ctx.sans.v / A * 10000 : 0;
    let s = 0, s2 = 0, n = 0, max = 0, min = Infinity;
    for (let k = 0; k < nx * ny; k++) { if (!dedans[k]) continue; const v = (masse[k] ? val[k] / masse[k] : 0) * 10000 + fond; val[k] = v; s += v; s2 += v * v; n++; if (v > max) max = v; if (v < min) min = v; }
    const moy = n ? s / n : 0, cvBrut = moy ? Math.sqrt(Math.max(0, s2 / n - moy * moy)) / moy : 0;
    // part du hasard (tiges dispersées au hasard, volumes inégaux) retirée : seule la variation « réelle » compte pour l'avis
    let sv = 0, sv2 = 0, sn = 0; ti.forEach(t => { const u = t.v / t.n; sv += t.n * u; sv2 += t.n * u * u; sn += t.n; });
    const nEff = rho * Math.PI * R * R * 5 / 9, bruit2 = sn && sv ? (sv2 / sn) / ((sv / sn) ** 2) / Math.max(1, nEff) : 0;
    const fondPart = moy ? Math.min(1, fond / moy) : 0, cv = Math.sqrt(Math.max(0, cvBrut * cvBrut - bruit2 * (1 - fondPart) ** 2));
    return { x0: b.x0, y0: b.y0, pas, nx, ny, dedans, val, moy, cv, cvBrut, max, min: isFinite(min) ? min : 0, rayon: R, avis: avisHomogeneite(cv) };
  }
  const avisHomogeneite = cv => cv < 0.15 ? 'homogène' : cv < 0.3 ? 'assez hétérogène' : 'hétérogène';

  /* ---------- Shapefile de contour (polygones ou lignes fermées) ---------- */
  function lireSHPPolygones(buf) {
    const dv = new DataView(buf), type = dv.getInt32(32, true);
    if (![5, 15, 25, 3, 13, 23].includes(type)) throw new Error('la couche n\'est ni une couche de polygones ni de lignes (type ' + type + ')');
    const len = Math.min(dv.getInt32(24, false) * 2, buf.byteLength); let off = 100; const out = [];
    while (off + 12 <= len) {
      const clen = dv.getInt32(off + 4, false) * 2, o = off + 8;
      if (clen < 0 || o + clen > buf.byteLength) break;
      const st = dv.getInt32(o, true); const rings = [];
      if (st !== 0 && clen >= 44) {
        const np = Math.min(dv.getInt32(o + 36, true), 10000), npt = Math.min(dv.getInt32(o + 40, true), Math.floor((clen - 44 - 4 * np) / 16));
        const parts = []; for (let i = 0; i < np; i++) parts.push(dv.getInt32(o + 44 + 4 * i, true));
        const po = o + 44 + 4 * np;
        for (let i = 0; i < np; i++) {
          const a = parts[i], z = i + 1 < np ? parts[i + 1] : npt, r = [];
          for (let k = a; k < z && k < npt; k++) r.push([dv.getFloat64(po + 16 * k, true), dv.getFloat64(po + 16 * k + 8, true)]);
          if (r.length > 1 && r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1]) r.pop();
          if (r.length >= 3) rings.push(r);
        }
      }
      out.push(rings); off += 8 + clen;
    }
    return { type, geoms: out };
  }
  const estGeographique = prj => /^\s*GEOGCS/i.test(prj || '');
  const estL93 = prj => !prj || /Lambert_93|Lambert 93|RGF93_Lambert|RGF_1993_Lambert/i.test(prj);
  async function lireZipContour(JSZip, bytes) {
    const zip = await JSZip.loadAsync(bytes);
    const fichiers = Object.keys(zip.files).filter(n => !zip.files[n].dir);
    const shpNom = fichiers.find(n => /\.shp$/i.test(n)); if (!shpNom) throw new Error('aucun fichier .shp dans le zip');
    const base = shpNom.replace(/\.shp$/i, ''), trouve = ext => fichiers.find(n => n.toLowerCase() === (base + ext).toLowerCase());
    const dbfN = trouve('.dbf'), prjN = trouve('.prj');
    const recs = dbfN ? CP.lireDBF(await zip.file(dbfN).async('arraybuffer')) : [];
    const prj = prjN ? await zip.file(prjN).async('string') : '';
    const { geoms } = lireSHPPolygones(await zip.file(shpNom).async('arraybuffer'));
    let conv = null;
    const tous = geoms.flat(2);
    if (estGeographique(prj) || (tous.length && tous.every(q => Math.abs(q[0]) <= 180 && Math.abs(q[1]) <= 90))) conv = q => versL93(q[1], q[0]);
    else if (prj && !estL93(prj)) throw new Error('la couche n\'est pas en Lambert 93 (ni en GPS) : réexporte-la en Lambert 93 (EPSG:2154)');
    const entites = geoms.map((rings, i) => {
      const rs = conv ? rings.map(r => r.map(conv)) : rings;
      const at = {}; const r = recs[i] || {}; for (const [k, v] of Object.entries(r)) if (k !== '__proto__' && v !== null && v !== '') at[k] = String(v).slice(0, 80);
      return { rings: rs, attrs: at, aire: rs.length ? aireContour(rs) : 0 };
    }).filter(e => e.rings.length);
    if (!entites.length) throw new Error('aucun polygone lisible dans la couche');
    return { nom: base.split('/').pop(), prj: conv ? '' : prj, entites };
  }
  /* Écriture : polygones Lambert 93 (anneaux extérieurs dans le sens horaire, trous dans l'autre sens, comme le veut le format) */
  function ecrireSHPPolygones(ents, prj) {
    const recs = ents.map(e => {
      const prof = profondeurs(e.rings);
      const rings = e.rings.map((r, i) => { const horaire = aireSignee(r) < 0, veut = prof[i] % 2 === 0; const q = horaire === veut ? r.slice() : r.slice().reverse(); q.push(q[0]); return q; });
      const npt = rings.reduce((a, r) => a + r.length, 0);
      return { e, rings, npt, clen: 44 + 4 * rings.length + 16 * npt };
    });
    const all = ents.flatMap(e => e.rings.flat()), bb = boite(all), bbv = [bb.x0, bb.y0, bb.x1, bb.y1];
    const shpLen = 100 + recs.reduce((a, r) => a + 8 + r.clen, 0), shxLen = 100 + 8 * recs.length;
    const shp = new DataView(new ArrayBuffer(shpLen)), shx = new DataView(new ArrayBuffer(shxLen));
    [[shp, shpLen], [shx, shxLen]].forEach(([dv, len]) => { dv.setInt32(0, 9994, false); dv.setInt32(24, len / 2, false); dv.setInt32(28, 1000, true); dv.setInt32(32, 5, true); bbv.forEach((v, i) => dv.setFloat64(36 + 8 * i, v, true)); });
    let off = 100;
    recs.forEach((r, i) => {
      shx.setInt32(100 + 8 * i, off / 2, false); shx.setInt32(104 + 8 * i, r.clen / 2, false);
      shp.setInt32(off, i + 1, false); shp.setInt32(off + 4, r.clen / 2, false);
      const o = off + 8, b = boite(r.rings.flat()); shp.setInt32(o, 5, true);
      [b.x0, b.y0, b.x1, b.y1].forEach((v, k) => shp.setFloat64(o + 4 + 8 * k, v, true));
      shp.setInt32(o + 36, r.rings.length, true); shp.setInt32(o + 40, r.npt, true);
      let k = 0; r.rings.forEach((g, j) => { shp.setInt32(o + 44 + 4 * j, k, true); k += g.length; });
      const po = o + 44 + 4 * r.rings.length; let q = 0;
      r.rings.forEach(g => g.forEach(pt => { shp.setFloat64(po + 16 * q, pt[0], true); shp.setFloat64(po + 16 * q + 8, pt[1], true); q++; }));
      off += 8 + r.clen;
    });
    const fields = [['LOT', 'C', 10, 0], ['TYPE', 'C', 10, 0], ['ATTRIB', 'C', 80, 0], ['SURF_HA', 'N', 12, 4], ['VOL_M3', 'N', 12, 2], ['NOTE', 'C', 120, 0]];
    const enc = new TextEncoder();
    const rlen = 1 + fields.reduce((a, f) => a + f[2], 0), hlen = 32 + 32 * fields.length + 1;
    const dbf = new Uint8Array(hlen + rlen * ents.length + 1), dv = new DataView(dbf.buffer), now = new Date();
    dbf[0] = 3; dbf[1] = now.getFullYear() - 1900; dbf[2] = now.getMonth() + 1; dbf[3] = now.getDate();
    dv.setUint32(4, ents.length, true); dv.setUint16(8, hlen, true); dv.setUint16(10, rlen, true);
    fields.forEach((f, i) => { const o = 32 + 32 * i; for (let k = 0; k < f[0].length; k++) dbf[o + k] = f[0].charCodeAt(k); dbf[o + 11] = f[1].charCodeAt(0); dbf[o + 16] = f[2]; dbf[o + 17] = f[3]; });
    dbf[hlen - 1] = 0x0d;
    ents.forEach((e, r) => {
      let o = hlen + r * rlen; dbf.fill(0x20, o, o + rlen); o++;
      const vals = [String(e.lot), e.type, e.attrib || '', (e.surf / 10000).toFixed(4), (e.vol ?? 0).toFixed(2), e.note || ''];
      fields.forEach((f, i) => {
        if (f[1] === 'N') { const s = vals[i].slice(0, f[2]).padStart(f[2]); for (let k = 0; k < f[2]; k++) dbf[o + k] = s.charCodeAt(k); }
        else { let by = enc.encode(String(vals[i]).replace(/[\u0000-\u001F]/g, ' ')); if (by.length > f[2]) { let n = f[2]; while (n > 0 && (by[n] & 0xc0) === 0x80) n--; by = by.subarray(0, n); } dbf.set(by, o); }
        o += f[2];
      });
    });
    dbf[dbf.length - 1] = 0x1a;
    const PRJ93 = 'PROJCS["RGF_1993_Lambert_93",GEOGCS["GCS_RGF_1993",DATUM["D_RGF_1993",SPHEROID["GRS_1980",6378137.0,298.257222101]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]],PROJECTION["Lambert_Conformal_Conic"],PARAMETER["False_Easting",700000.0],PARAMETER["False_Northing",6600000.0],PARAMETER["Central_Meridian",3.0],PARAMETER["Standard_Parallel_1",49.0],PARAMETER["Standard_Parallel_2",44.0],PARAMETER["Latitude_Of_Origin",46.5],UNIT["Meter",1.0]]';
    return { shp: new Uint8Array(shp.buffer), shx: new Uint8Array(shx.buffer), dbf, prj: prj || PRJ93, cpg: 'UTF-8' };
  }

  /* ---------- Exports ---------- */
  const r2 = (v, d) => +Number(v || 0).toFixed(d);
  const nomLot = (o, p) => o.type === 'zone' && o.ref?.nom ? o.ref.nom : 'Lot ' + o.num;
  function libelleSource(p, inv) {
    if (p.vol.mode === 'inv') return 'Inventaire ' + (inv ? (inv.foret ? inv.foret + ' ' : '') + 'parcelle ' + (inv.parcelle || '?') : '(introuvable)') + ' · tiges : ' + ({ tous: 'toutes', vivantes: 'vivantes', '': 'sur pied', C: 'à couper', R: 'réservées', bio: 'bio' }[p.vol.filtre] ?? p.vol.filtre);
    if (p.vol.mode === 'total') return 'Volume total saisi : ' + String(p.vol.total ?? '?').replace('.', ',') + ' m³, réparti au prorata de la surface';
    return 'Volume à l\'hectare saisi : ' + String(p.vol.ha ?? '?').replace('.', ',') + ' m³/ha';
  }
  function feuilles(p, res, inv) {
    const info = [['Forêt', p.foret], ['Parcelle', p.parcelle], ['Date', p.date ? p.date.split('-').reverse().join('/') : ''], ['Volume', libelleSource(p, inv)],
      ['Découpage', res.nbBandes ? res.nbBandes + ' bandes ' + ({ volume: 'à volume égal', surface: 'à surface égale', largeur: 'de ' + String(p.dec.larg).replace('.', ',') + ' m' }[p.dec.mode]) : 'aucun'],
      ['Surface des lots (ha)', r2(res.surf / 10000, 4)], ['Volume des lots (m³)', r2(res.vol, 2)]];
    if (res.exclu.surf || res.exclu.vol) info.push(['Zones exclues', r2(res.exclu.surf / 10000, 4) + ' ha, ' + r2(res.exclu.vol, 2) + ' m³']);
    if (res.hors.n) info.push(['Tiges hors parcelle (non comptées)', res.hors.n + ' tiges, ' + r2(res.hors.v, 2) + ' m³']);
    if (res.sans.n) info.push(['Tiges sans GPS', res.sans.n + ' tiges, ' + r2(res.sans.v, 2) + ' m³, ' + (p.vol.sansGps === 'prorata' ? 'réparties au prorata de la surface' : 'non réparties')]);
    if (p.notes) info.push(['Notes', p.notes]);
    const lots = [['Lot', 'Attributaire', 'Surface (ha)', 'Volume (m³)', 'Volume/ha (m³)', 'Part (%)', 'Tiges localisées', 'Note'],
      ...res.lots.map(o => [nomLot(o, p), o.pers, r2(o.surf / 10000, 4), r2(o.vol, 2), r2(o.volHa, 1), r2(o.part * 100, 1), o.n, o.ref?.note || '']),
      ['Total', '', r2(res.surf / 10000, 4), r2(res.vol, 2), res.surf ? r2(res.vol / res.surf * 10000, 1) : '', 100, res.lots.reduce((a, o) => a + o.n, 0), '']];
    return [{ nom: 'Lots', lignes: lots }, { nom: 'Infos', lignes: info }];
  }
  function nomFichier(p, ext) { const s = x => String(x || '').replace(/[\\/:*?"<>|\u0000-\u001F]+/g, '-').trim(); return ['Lots', s(p.foret), s(p.parcelle)].filter(Boolean).join('_') + '.' + ext; }

  const API = { PALETTE, TOLERANCE, versL93, depuisL93, aireSignee, aire, aireContour, dansAnneau, dansContour, distContour, boite, couperDemiPlan, anneauxBande, enveloppe, contourAutour, simplifier, grandAxe,
    nouveauProjet, migrerProjet, assurerLots, assainirProjet, fusionnerProjets, grille, tigesInventaire, preparer, axe, initDecoupe, couper, numeroBande, bandeDe, tDe, repartir, mesurer, densite, avisHomogeneite,
    lireSHPPolygones, lireZipContour, ecrireSHPPolygones, libelleSource, feuilles, nomLot, nomFichier };
  if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.LOT = API;
})(typeof self !== 'undefined' ? self : this);
