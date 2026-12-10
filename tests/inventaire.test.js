/* Tests du module Inventaire : node tests/inventaire.test.js */
const assert = require('assert');
const INV = require('../inventaire.js');
const JSZip = require('../lib/jszip.js');
const proche = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, a + ' ≠ ' + b);

// Surface terrière et volume
proche(INV.surfTerriere(40), Math.PI * 0.16 / 4);
const inv = INV.nouvelInventaire({ id: 'f1', foret: 'FC-Test', parcelle: '12', surface: 2 });
assert.strictEqual(inv.ficheId, 'f1'); assert.strictEqual(inv.surface, 2);
proche(INV.volumeUnitaire(inv.calcul, 'HET', 40), INV.surfTerriere(40) * 11);
inv.calcul.parEss.HET = { fh: 14 };
proche(INV.volumeUnitaire(inv.calcul, 'HET', 40), INV.surfTerriere(40) * 14);
proche(INV.volTarif('SchL', 10, 50), 5 / 90000 * 18 * 45 * 50);
assert.strictEqual(INV.volTarif('SchR', 10, 10), 0);

// Catégories et classes de fiche
assert.deepStrictEqual([10, 20, 30, 45, 50, 65, 70].map(INV.categorie), ['PER', 'PB', 'BM', 'BM', 'GB', 'GB', 'TGB']);
assert.deepStrictEqual([15, 25, 30, 50, 90].map(INV.classeFiche), [null, 0, 1, 2, 2]);

// Tiges, tableaux, filtres
const T = o => inv.tiges.push(INV.nouvelleTige(o));
T({ e: 'CHS', d: 40 }); T({ e: 'CHS', d: 40, n: 2 }); T({ e: 'HET', d: 25, s: 'C' }); T({ e: 'EPC', d: 15 }); T({ e: 'HET', d: 60, s: 'BM' });
assert.strictEqual(inv.tiges[0].n, undefined); // n = 1 non stocké
const t = INV.tableau(inv, 'ess');
assert.strictEqual(t.total.n, 6);
assert.deepStrictEqual(t.lignes.map(l => l.cle), ['CHS', 'HET', 'EPC']); // ordre de la grille
assert.strictEqual(INV.tableau(inv, 'ess', { filtre: 'C' }).total.n, 1);
assert.strictEqual(INV.tableau(inv, 'ess', { filtre: 'vivantes' }).total.n, 5);
const m = INV.matrice(inv, 'cat');
assert.deepStrictEqual(m.cols, ['PER', 'PB', 'BM', 'GB']);
assert.strictEqual(m.lignes.find(l => l.cle === 'CHS').cells.BM.n, 3);

// G/ha pour la fiche relascopique
const g = INV.gParHaFiche(inv, 'vivantes');
proche(g.g.CHE[1], 3 * INV.surfTerriere(40) / 2);
proche(g.g.HET[0], INV.surfTerriere(25) / 2);
proche(g.perches, INV.surfTerriere(15) / 2);
assert.strictEqual(g.g.HET[2], 0); // bio mort exclu

// Fusion
const A = JSON.parse(JSON.stringify(inv)), B = JSON.parse(JSON.stringify(inv));
B.tiges.push(INV.nouvelleTige({ e: 'MER', d: 35 }));
B.tiges[0].d = 45; B.tiges[0].m = Date.now() + 1000;
A.tigesSupprimees.push(A.tiges[1].id); A.tiges.splice(1, 1);
const r = INV.fusionnerInventaires(A, B);
assert.strictEqual(r.ajoutees, 1); assert.strictEqual(r.majs, 1);
assert.strictEqual(r.inv.tiges.length, 5);
assert.ok(!r.inv.tiges.some(x => x.id === inv.tiges[1].id));
assert.strictEqual(r.inv.tiges.find(x => x.id === inv.tiges[0].id).d, 45);

// Exports
const c = INV.csv([INV.enTetesTiges, ...INV.lignesTiges(inv)]);
assert.ok(c.startsWith('﻿N°;Essence')); assert.strictEqual(c.split('\r\n').length, 6);
(async () => {
  const bytes = await INV.ecrireXlsx(JSZip, INV.feuillesExcel(inv));
  const z = await JSZip.loadAsync(bytes);
  assert.ok(z.file('xl/worksheets/sheet9.xml'));
  const s2 = await z.file('xl/worksheets/sheet2.xml').async('string');
  assert.ok(s2.includes('CHS') && s2.includes('Chêne sessile'));
  console.log('Inventaire : tous les tests passent');
})().catch(e => { console.error(e); process.exit(1); });
