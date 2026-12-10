/* Données saisies avec d'anciennes versions (1.1.0, 1.4.0, 1.6.1, dans tests/donnees/) : node tests/donnees.test.js
   Garantit qu'une mise à jour ne perd ni ne modifie rien : le contrôle des données reçues les laisse identiques,
   la migration ne fait qu'ajouter des champs, la fusion d'une fiche avec elle-même ne change rien. */
const assert = require('assert'); const fs = require('fs'); const path = require('path');
const CP = require('../core.js'); const INV = require('../inventaire.js');
const copie = o => JSON.parse(JSON.stringify(o));
const contient = (a, b, ch = '') => { // tout ce qui est dans a se retrouve à l'identique dans b
  if (a === null || typeof a !== 'object') return assert.strictEqual(b, a, 'valeur changée ' + ch);
  if (Array.isArray(a)) { assert.ok(Array.isArray(b) && b.length === a.length, 'tableau changé ' + ch); return a.forEach((x, i) => contient(x, b[i], ch + '[' + i + ']')); }
  for (const k of Object.keys(a)) contient(a[k], b[k], ch + '.' + k);
};
const dir = path.join(__dirname, 'donnees');
for (const nom of fs.readdirSync(dir).filter(n => n.endsWith('.json'))) {
  const d = JSON.parse(fs.readFileSync(path.join(dir, nom), 'utf8'));
  assert.ok(d.fiches.length && d.cloisos.length, nom + ' : jeu de données vide');
  for (const f of d.fiches) {
    assert.deepStrictEqual(CP.assainirFiche(copie(f)), f, nom + ' : fiche modifiée par le contrôle');
    const m = copie(f); CP.migrerFiche(m, 'X'); contient(f, m, nom + ' fiche migrée');
    const r = CP.fusionnerFiches(m, m).fiche; contient(m.placettes, r.placettes, nom + ' fusion'); // l'appli migre toujours une fiche (au chargement) avant de la fusionner
  }
  for (const c of d.cloisos) assert.deepStrictEqual(CP.assainirCloiso(copie(c)), c, nom + ' : cloisos modifiés par le contrôle');
  for (const i of d.inventaires) {
    assert.deepStrictEqual(INV.assainirInventaire(copie(i)), i, nom + ' : inventaire modifié par le contrôle');
    const m = copie(i); INV.migrerInventaire(m); contient(i, m, nom + ' inventaire migré');
  }
}
console.log('Données des anciennes versions : rien de perdu ni de modifié');
