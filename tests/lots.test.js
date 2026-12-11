/* Tests du module Lots et affouage : node tests/lots.test.js */
const assert = require('assert');
const LOT = require('../lots.js');
const INV = require('../inventaire.js');
const JSZip = require('../lib/jszip.js');
const proche = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, a + ' ≠ ' + b);
const copie = o => JSON.parse(JSON.stringify(o));

// 1) Lambert 93 : origine de la projection, aller-retour, distances
const o = LOT.versL93(46.5, 3); proche(o[0], 700000, 0.01); proche(o[1], 6600000, 0.01);
const q = LOT.versL93(48.8566, 2.3522); const r = LOT.depuisL93(q[0], q[1]); proche(r[0], 48.8566, 1e-9); proche(r[1], 2.3522, 1e-9);
proche(q[0], 652470, 300); proche(q[1], 6862035, 300); // Paris, à quelques centaines de mètres près
const a1 = LOT.versL93(47, 5), a2 = LOT.versL93(47.001, 5); proche(Math.hypot(a2[0] - a1[0], a2[1] - a1[1]), 111.2, 0.5);

// 2) Géométrie : aires, trous, point dans le contour
const carre = (x, y, c) => [[x, y], [x + c, y], [x + c, y + c], [x, y + c]];
proche(LOT.aire(carre(0, 0, 100)), 10000);
const troue = [carre(0, 0, 100), carre(40, 40, 20)];
proche(LOT.aireContour(troue), 9600);
assert.ok(LOT.dansContour(10, 10, troue)); assert.ok(!LOT.dansContour(50, 50, troue)); assert.ok(!LOT.dansContour(150, 50, troue));
proche(LOT.distContour(110, 50, troue), 10);
const g = LOT.grille(troue); proche(g.aire, 9600); assert.ok(g.n > 30000); assert.strictEqual(LOT.grille(troue), g); // en cache
// bande d'un contour en L (concave) : surface juste
const L = [[[0, 0], [200, 0], [200, 50], [50, 50], [50, 200], [0, 200]]];
const ax = { o: [0, 0], u: [0, 1], n: [1, 0] }; // limites verticales, progression vers l'est
const b1 = LOT.anneauxBande(L, ax, null, 100); proche(LOT.aireContour(b1), 50 * 200 + 50 * 50);
const b2 = LOT.anneauxBande(L, ax, 100, null); proche(LOT.aireContour(b2), 100 * 50);
const env = LOT.enveloppe([[0, 0], [10, 0], [5, 5], [10, 10], [0, 10]]); assert.strictEqual(env.length, 4);
const sim = LOT.simplifier(Array.from({ length: 100 }, (_, i) => { const t = i / 100 * 2 * Math.PI; return [Math.cos(t) * 50, Math.sin(t) * 50]; }), 1);
assert.ok(sim.length < 40 && sim.length > 8, 'simplification : ' + sim.length);

// 3) Inventaire de test : parcelle 200 m × 100 m, tiges à couper deux fois plus denses à l'est
const [x0, y0] = LOT.versL93(47, 5);
const parcelle = [[[x0, y0], [x0 + 200, y0], [x0 + 200, y0 + 100], [x0, y0 + 100]]];
const inv = INV.nouvelInventaire(); inv.calcul = { mode: 'fh', fh: 10, tarif: 'SchL', num: 10, parEss: {} };
const latlon = (x, y) => LOT.depuisL93(x, y);
for (let x = 5; x < 200; x += 10) for (let y = 5; y < 100; y += 10) {
  const n = x > 100 ? 2 : 1;
  for (let k = 0; k < n; k++) { const [la, lo] = latlon(x0 + x - 4.5 + ((y * 7 + k * 31 + x * 3) % 90) / 10, y0 + y); /* pas en colonnes alignées */ inv.tiges.push(INV.nouvelleTige({ e: 'HET', d: 40, s: 'C', g: [la, lo, 4] })); }
}
inv.tiges.push(INV.nouvelleTige({ e: 'HET', d: 40, s: 'C' })); // sans GPS
inv.tiges.push(INV.nouvelleTige({ e: 'HET', d: 40 })); // sur pied : pas comptée (filtre « à couper »)
const vT = INV.surfTerriere(40) * 10;

const p = LOT.nouveauProjet({ invId: inv.id }); p.contour = parcelle; p.contourSrc = 'shp';
assert.strictEqual(p.vol.mode, 'inv'); assert.strictEqual(p.vol.filtre, 'C'); assert.strictEqual(p.dec.mode, 'volume');
let ctx = LOT.preparer(p, inv);
assert.strictEqual(ctx.tiges.length, 300); assert.strictEqual(ctx.sans.n, 1); proche(ctx.sans.v, vT);
assert.ok(ctx.tiges.every(t => t.pos === 'in'));
LOT.couper(p, ctx);
proche(p.dec.angle, 90, 1e-9); // limites perpendiculaires au grand axe (est-ouest) : bandes nord-sud
assert.strictEqual(p.dec.coupes.length, 4); assert.strictEqual(p.lots.length, 5);
let res = LOT.repartir(p, ctx);
assert.strictEqual(res.lots.length, 5); proche(res.surf, 20000, 1);
proche(res.vol, 301 * vT, 1e-6); // tout le volume est réparti (dont la tige sans GPS au prorata)
res.lots.forEach(l => proche(l.vol, res.vol / 5, vT * 1.01)); // volumes égaux à une tige près
const surfOuest = res.lots[0].surf, surfEst = res.lots[4].surf; assert.ok(surfOuest > 1.5 * surfEst, 'les lots de l\'est (plus denses) sont plus petits');
// surface égale
p.dec.mode = 'surface'; LOT.couper(p, ctx); res = LOT.repartir(p, ctx);
res.lots.forEach(l => proche(l.surf, 4000, 20));
// largeur fixe : 200 m / 30 m = 7 bandes
p.dec.mode = 'largeur'; p.dec.larg = 30; LOT.couper(p, ctx); res = LOT.repartir(p, ctx);
assert.strictEqual(p.dec.n, 7); assert.strictEqual(res.lots.length, 7); proche(res.lots[0].surf, 3000, 20); proche(res.lots[6].surf, 2000, 20);
// numérotation inversée
p.dec.inverse = true; res = LOT.repartir(p, ctx); proche(res.lots[0].surf, 2000, 20); p.dec.inverse = false;
// zone exclue et lot dessiné
p.dec.mode = 'surface'; p.dec.n = 4;
p.zones.push({ id: 'z1', type: 'exclu', nom: 'Mare', pers: '', col: '#888888', note: '', poly: carre(x0, y0, 50), src: 'monde', m: 1 });
p.zones.push({ id: 'z2', type: 'lot', nom: 'Lot du garde', pers: 'Paul', col: '#123456', note: '', poly: carre(x0 + 150, y0 + 50, 50), src: 'monde', m: 1 });
ctx = LOT.preparer(p, inv); LOT.couper(p, ctx); res = LOT.repartir(p, ctx);
assert.strictEqual(res.lots.length, 5); assert.strictEqual(res.lots[4].type, 'zone'); assert.strictEqual(res.lots[4].num, 5);
proche(res.exclu.surf, 2500, 40); proche(res.lots[4].surf, 2500, 40); proche(res.surf, 17500, 40); // zones : surface par échantillons (~1 %)
assert.strictEqual(res.exclu.n, 25); assert.strictEqual(res.lots[4].n, 50);
res.lots.slice(0, 4).forEach(l => proche(l.surf, 15000 / 4, 30));
// mesure instantanée d'une forme
const m = LOT.mesurer(p, ctx, carre(x0 + 100, y0, 100)); proche(m.surf, 10000, 40); proche(LOT.mesurer(p, ctx, carre(x0 + 10, y0 + 60, 30)).surf, 900, 1e-6); assert.strictEqual(m.n, 200);
proche(m.vol, 200 * vT + vT * m.surf / 20000, 1e-6);
// densité : l'est est plus dense que l'ouest, parcelle hétérogène ou assez hétérogène
const d = LOT.densite(p, ctx); assert.ok(d && d.moy > 0);
const iO = Math.floor(d.ny / 2) * d.nx + Math.floor(d.nx / 5), iE = Math.floor(d.ny / 2) * d.nx + Math.floor(4 * d.nx / 5);
assert.ok(d.val[iE] > 1.6 * d.val[iO], 'densité est > ouest'); assert.notStrictEqual(d.avis, 'homogène');
// sans inventaire : volume total ou /ha au prorata de la surface
const p2 = LOT.nouveauProjet(); p2.contour = parcelle; p2.vol.total = 100; assert.strictEqual(p2.vol.mode, 'total');
let c2 = LOT.preparer(p2, null); LOT.couper(p2, c2); let r2 = LOT.repartir(p2, c2);
r2.lots.forEach(l => proche(l.vol, 20, 0.2)); proche(r2.vol, 100, 1e-9);
p2.vol.mode = 'ha'; p2.vol.ha = 50; r2 = LOT.repartir(p2, c2); proche(r2.vol, 100, 0.1);
assert.strictEqual(LOT.densite(p2, c2), null);
// contour autour des tiges
const ca = LOT.contourAutour([[0, 0], [100, 0], [100, 100], [0, 100]], 10); assert.ok(LOT.aireContour(ca) > 10000 + 4 * 100 * 9);

// 4) Données venues d'ailleurs : une donnée correcte ressort identique, une donnée piégée est neutralisée
p.plan = { fichierId: 'p1', type: 'pdf', nomFichier: 'plan.pdf', page: 1, nbPages: 2, den: 5000, verrou: false }; p.T = { ox: 1, oy: 2, s: 0.5, rot: 0.1, tx: 3, ty: 4 };
p.lots[0].pers = 'Jean <b>D.</b>'; p.zonesSupprimees = ['z0'];
assert.deepStrictEqual(LOT.assainirProjet(copie(p)), copie(p));
const piege = '"><img src=x onerror=alert(1)>';
const pp = LOT.assainirProjet({ id: 'l1', foret: { a: 1 }, vol: { mode: piege, filtre: 'constructor', total: piege }, contour: [[[0, 0], ['a', 1], [1, 1]], [[0, 0], [1, 0], [1, 1], [0, 1]]],
  dec: { mode: piege, n: 1e9, larg: -2, coupes: [3, 'x', 1], o: [piege, 1] }, lots: [{ col: piege, pers: 12 }, 'x'], zones: [{ type: piege, poly: [[0, 0], [1, 0]] }, { poly: carre(0, 0, 1), col: 'red' }], T: { ox: 1, oy: 1, s: 0, rot: 0, tx: 0, ty: 0 } });
assert.strictEqual(pp.foret, ''); assert.strictEqual(pp.vol.mode, 'total'); assert.strictEqual(pp.vol.filtre, 'tous'); assert.strictEqual(pp.vol.total, null);
assert.strictEqual(pp.contour.length, 1); assert.strictEqual(pp.dec.mode, 'surface'); assert.strictEqual(pp.dec.n, 5); assert.strictEqual(pp.dec.larg, 20); assert.deepStrictEqual(pp.dec.coupes, [1, 3]); assert.strictEqual(pp.dec.o, null);
assert.strictEqual(pp.lots.length, 1); assert.strictEqual(pp.lots[0].col, '#888888'); assert.strictEqual(pp.lots[0].pers, '12');
assert.strictEqual(pp.zones.length, 1); assert.strictEqual(pp.zones[0].type, 'lot'); assert.strictEqual(pp.zones[0].col, '#888888'); assert.strictEqual(pp.T, null);
assert.strictEqual(LOT.assainirProjet({ foret: 'sans id' }), null);
// migration : ne fait qu'ajouter
const ancien = { id: 'l2', foret: 'F', vol: { mode: 'total', total: 3 }, dec: { n: 3 }, modifie: 5 };
const mig = copie(ancien); assert.ok(LOT.migrerProjet(mig)); assert.strictEqual(mig.foret, 'F'); assert.strictEqual(mig.vol.total, 3); assert.strictEqual(mig.dec.n, 3); assert.strictEqual(mig.modifie, 5);

// 5) Fusion de deux appareils : attributaires et zones fusionnés, rien de perdu
const A = copie(p), B = copie(p);
const t0 = Date.now() + 1000; A.lots[1].pers = 'Marie'; A.lots[1].m = t0 + 10; A.modifie = 100;
B.lots[2].pers = 'Luc'; B.lots[2].m = t0 + 20; B.zones.push({ id: 'z3', type: 'lot', nom: '', pers: '', col: '#00ff00', note: '', poly: carre(0, 0, 5), src: 'monde', m: 30 }); B.modifie = 50;
const F = LOT.fusionnerProjets(A, B).projet;
assert.strictEqual(F.lots[1].pers, 'Marie'); assert.strictEqual(F.lots[2].pers, 'Luc'); assert.ok(F.zones.some(z => z.id === 'z3')); assert.strictEqual(F.modifie, 100);
const C = copie(F); C.zones = C.zones.filter(z => z.id !== 'z3'); C.zonesSupprimees.push('z3'); C.modifie = 200;
assert.ok(!LOT.fusionnerProjets(F, C).projet.zones.some(z => z.id === 'z3'));

// 6) Shapefile : écriture puis relecture d'un polygone troué
(async () => {
  const ents = [{ lot: 1, type: 'bande', attrib: 'Jérôme Dupré', surf: 9600, vol: 12.5, note: 'é'.repeat(70), rings: troue.map(r => r.map(q => [q[0] + x0, q[1] + y0])) }];
  const f = LOT.ecrireSHPPolygones(ents, '');
  const z = new JSZip(); ['shp', 'shx', 'dbf', 'prj', 'cpg'].forEach(k => z.file('lots.' + k, f[k]));
  const lu = await LOT.lireZipContour(JSZip, await z.generateAsync({ type: 'uint8array' }));
  assert.strictEqual(lu.entites.length, 1); proche(lu.entites[0].aire, 9600, 1e-6); assert.strictEqual(lu.entites[0].attrs.ATTRIB, 'Jérôme Dupré');
  assert.strictEqual(lu.entites[0].rings.length, 2);
  // couche en coordonnées GPS : convertie en Lambert 93
  const geo = LOT.ecrireSHPPolygones([{ lot: 1, type: 'x', surf: 0, vol: 0, rings: [[[5, 47], [5.001, 47], [5.001, 47.001], [5, 47.001]]] }], 'GEOGCS["GCS_WGS_1984"]');
  const z2 = new JSZip(); ['shp', 'shx', 'dbf', 'prj'].forEach(k => z2.file('g.' + k, geo[k]));
  const lu2 = await LOT.lireZipContour(JSZip, await z2.generateAsync({ type: 'uint8array' }));
  assert.ok(lu2.entites[0].rings[0].some(q => Math.hypot(q[0] - x0, q[1] - y0) < 0.01)); proche(lu2.entites[0].aire, 111.2 * 76, 300);
  // Lambert II : refusé avec un message clair
  const z3 = new JSZip(); ['shp', 'shx', 'dbf'].forEach(k => z3.file('n.' + k, f[k])); z3.file('n.prj', 'PROJCS["NTF_Paris_Lambert_II_etendu"]');
  await assert.rejects(LOT.lireZipContour(JSZip, await z3.generateAsync({ type: 'uint8array' })), /Lambert 93/);
  // exports tableau
  const fe = LOT.feuilles(p, res, inv); assert.strictEqual(fe[0].lignes.length, res.lots.length + 2);
  console.log('Module Lots : tous les tests passent');
})().catch(e => { console.error(e); process.exit(1); });
