/* Tests des données venues d'ailleurs (fichier reçu, sauvegarde, synchro) : node tests/securite.test.js */
const assert = require('assert');
const CP = require('../core.js');
const INV = require('../inventaire.js');
const copie = o => JSON.parse(JSON.stringify(o));

// 1) Une donnée correcte ressort identique
const f = CP.nouvelleFiche(); f.foret = 'FC-Test'; f.parcelle = '12b'; f.surface = 3.25;
f.placettes[0].g.CHE = [1, 2.5, null]; f.placettes[0].taillis = 4; f.placettes[0].auteur = 'Loïk R.';
f.placettes.push(CP.placetteVide(2, 'Paul D.')); f.placettesSupprimees = ['pl123']; f.prelev.HET = [0.5, null, 1]; f.prelevTaillis = 2; f.commentaires = 'Texte\navec <balises> & "guillemets"';
assert.deepStrictEqual(CP.assainirFiche(copie(f)), copie(f));

const inv = INV.nouvelInventaire(f); inv.surfaceParcourue = 2; inv.essPerso = [{ c: 'COR', nom: 'Cormier', grp: 'AF' }]; inv.calcul.parEss = { HET: { fh: 14 }, CHS: { tarif: 'SchR', num: 9 } };
inv.tiges.push(INV.nouvelleTige({ e: 'HET', d: 45, n: 3, s: 'C', q: 'B', et: 'Sain', p: 'Grume', u: '12b', g: [45.1, 5.2, 4], no: 'note', a: 'Loïk R.' }));
inv.tiges.push(INV.nouvelleTige({ e: 'COR', d: 20 })); inv.tigesSupprimees = ['t1'];
assert.deepStrictEqual(INV.assainirInventaire(copie(inv)), copie(inv));

const cl = { id: 'c1', nom: 'Releve', foret: '', parcelle: '12', prj: '', parallele: false, numeros: true, brut: true, T: { ox: 1, oy: 2, s: 0.5, rot: 0.1, tx: 3, ty: 4 }, cree: 1, modifie: 2,
  plan: { fichierId: 'p1', type: 'pdf', nomFichier: 'plan 1:5000.pdf', page: 2, nbPages: 3, den: 5000, verrou: false },
  lignes: [{ id: 0, numero: '1', obs: '', pts: [[900000, 6500000], [900010, 6500100]], mode: 'droit', ext: [2.5, -1] },
    { id: 1, numero: '1b', obs: '', pts: [[900000, 6500000], [900010, 6500100]], mode: 'manuel', manuel: [[1, 2], [3, 4], [5, 6]], rendu: 'courbe', ext: null }] };
assert.deepStrictEqual(CP.assainirCloiso(copie(cl)), copie(cl));

// 2) Une donnée piégée est neutralisée
const piege = '"><img src=x onerror=alert(1)>';
const fp = CP.assainirFiche({ id: 'f1', foret: { toString: 1 }, surface: piege, date: piege, placettes: [{ g: { CHE: [piege, '2', {}] }, taillis: piege }, 'x'], prelev: { CHE: piege }, prelevTaillis: [] });
assert.strictEqual(fp.surface, null); assert.strictEqual(fp.date, ''); assert.strictEqual(fp.foret, '');
assert.deepStrictEqual(fp.placettes[0].g.CHE, [null, 2, null]); assert.strictEqual(fp.placettes.length, 1); assert.deepStrictEqual(fp.prelev.CHE, [null, null, null]);
assert.strictEqual(CP.assainirFiche({ foret: 'sans id' }), null);
assert.strictEqual(CP.assainirFiche('texte'), null);

const ip = INV.assainirInventaire({ id: 'i1', dMin: 5, dMax: 1e9, statutDefaut: 'constructor', calcul: { mode: piege, fh: piege, tarif: 'toString', parEss: { HET: { fh: piege }, X: 3 } },
  tiges: [{ id: 't1', e: 'HET', d: piege }, { id: 't2', e: 'HET', d: 40, n: piege, s: piege, q: 'Z', g: [piege, 1], no: 12 }], essences: ['HET', { a: 1 }], essPerso: [{ c: 'X', nom: piege, grp: piege }] });
assert.strictEqual(ip.dMax, 2000); assert.strictEqual(ip.statutDefaut, ''); assert.strictEqual(ip.calcul.mode, 'fh'); assert.strictEqual(ip.calcul.fh, 11); assert.strictEqual(ip.calcul.tarif, 'SchL');
assert.deepStrictEqual(ip.calcul.parEss, {}); assert.strictEqual(ip.tiges.length, 1);
assert.deepStrictEqual(ip.tiges[0], { id: 't2', e: 'HET', d: 40, no: '12' }); assert.deepStrictEqual(ip.essences, ['HET']); assert.strictEqual(ip.essPerso[0].grp, 'AF');

const cp = CP.assainirCloiso({ id: 'c2', lignes: [{ id: piege, numero: 7, pts: [[1, 2], ['a', 3], [3, 4]], mode: piege }, { id: 3, pts: [[1, 2]] }], plan: { den: piege, page: -1 }, T: { ox: 'a' } });
assert.strictEqual(cp.lignes.length, 1); assert.strictEqual(typeof cp.lignes[0].id, 'number'); assert.strictEqual(cp.lignes[0].numero, '7'); assert.strictEqual(cp.lignes[0].mode, 'droit');
assert.deepStrictEqual(cp.lignes[0].pts, [[1, 2], [3, 4]]); assert.strictEqual(cp.plan.den, null); assert.strictEqual(cp.plan.page, 1); assert.strictEqual(cp.T, null);

// Pierres tombales gardées
assert.deepStrictEqual(CP.assainirFiche({ id: 'f9', supprime: true, modifie: 5, x: 1 }), { id: 'f9', supprime: true, modifie: 5 });

// 3) CSV : pas de formule dans un texte saisi
const csv = INV.csv([['=HYPERLINK("http://x")', '+1', 'normal', -2.5]]);
assert.ok(csv.includes('"\'=HYPERLINK(""http://x"")"') && csv.includes("'+1") && csv.includes('-2,5'), csv);

// 4) Shapefile tronqué ou piégé : erreur ou résultat vide, jamais de boucle sans fin
const shp = new ArrayBuffer(120); const dv = new DataView(shp); dv.setInt32(24, 60, false); dv.setInt32(32, 3, true); dv.setInt32(104, -10, false);
assert.throws(() => CP.lireSHP(shp));
const dbf = new ArrayBuffer(40); const dv2 = new DataView(dbf); dv2.setUint32(4, 4e9, true); dv2.setUint16(8, 33, true); dv2.setUint16(10, 5, true); new Uint8Array(dbf)[32] = 0x0d;
assert.ok(CP.lireDBF(dbf).length <= 2);

console.log('Sécurité : tous les tests passent');
