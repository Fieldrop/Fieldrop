/* Fieldrop (ex-Centre Pro) — interface, stockage local, synchro, partage.
   Sorti de index.html en 1.6.2 : la politique de sécurité (CSP) interdit le JavaScript écrit dans la page. */
{
const VERSION = '1.7.0';
// Ancienne adresse (avant le passage à Fieldrop) : on invite à synchroniser puis à ouvrir la nouvelle
const ANCIENNE_ADRESSE = location.hostname === 'lekiwish1.github.io';
const NOUVELLE_ADRESSE = 'https://fieldrop.github.io/Fieldrop/';
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (v, d = 1) => (v === null || v === undefined || isNaN(v)) ? '–' : Number(v).toLocaleString('fr-FR', { minimumFractionDigits: 0, maximumFractionDigits: d });
const fmtF = (v, d = 1) => (v === null || isNaN(v)) ? '–' : Number(v).toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d });
const initiales = n => String(n || '?').split(/[\s.]+/).filter(Boolean).map(x => x[0].toUpperCase()).join('').slice(0, 3);
// JSON venu d'un fichier ou du serveur : la clé « __proto__ » est ignorée (elle pourrait modifier le comportement des objets)
const lireJSON = t => JSON.parse(t, (k, v) => (k === '__proto__' ? undefined : v));
const nomFichierSur = x => String(x || '').replace(/[\\/:*?"<>|\u0000-\u001F]+/g, '-').trim();
const uid = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const { ESS, ESS_NOM, CL } = CP;

/* ---------- Stockage local (IndexedDB, repli en mémoire) ---------- */
const DB = (() => {
  let db = null; const mem = { fiches: new Map(), cloisos: new Map(), inventaires: new Map(), lots: new Map(), fichiers: new Map(), meta: new Map() };
  const open = () => new Promise(res => {
    try {
      // nom technique gardé (ancien nom de l'appli) : ne pas changer, sinon les données locales sont perdues.
      // Version 4 (1.7.0) : ajout de la table « lots » ; une mise à jour ne fait qu'ajouter des tables, jamais en supprimer
      const r = indexedDB.open('centre-pro', 4);
      r.onupgradeneeded = () => { const d = r.result; ['fiches', 'cloisos', 'inventaires', 'lots', 'fichiers', 'meta'].forEach(n => d.objectStoreNames.contains(n) || d.createObjectStore(n, { keyPath: 'id' })); };
      r.onsuccess = () => { db = r.result; db.onversionchange = async () => { try { await viderSauvegardes(); } catch (e) {} db.close(); location.reload(); }; res(true); }; // une version plus récente ouverte ailleurs : on lui laisse la place
      // un autre onglet encore sur l'ancienne version bloque l'ajout de la table : on le dit (rien n'est perdu, l'ouverture reprend dès qu'il est fermé)
      r.onblocked = () => { const a = document.getElementById('app'); if (a) a.innerHTML = '<div class="card"><b>Mise à jour en attente</b><p class="small muted">Fieldrop est encore ouvert dans un autre onglet ou une autre fenêtre avec l\'ancienne version. Ferme-le : cette page continuera toute seule. Aucune donnée n\'est perdue.</p></div>'; };
      r.onerror = () => res(false);
    } catch (e) { res(false); }
  });
  const tx = (store, mode, fn) => new Promise((res, rej) => {
    if (!db) return res(fn(null));
    try { const t = db.transaction(store, mode); const s = t.objectStore(store); const r = fn(s); t.oncomplete = () => res(r && r.result !== undefined ? r.result : undefined); t.onerror = () => rej(t.error); }
    catch (e) { rej(e); }
  });
  return {
    open, get persistant() { return !!db; },
    all: async store => db ? tx(store, 'readonly', s => s.getAll()) : [...mem[store].values()],
    get: async (store, id) => db ? tx(store, 'readonly', s => s.get(id)) : mem[store].get(id),
    put: async (store, obj) => db ? tx(store, 'readwrite', s => s.put(obj)) : mem[store].set(obj.id, obj),
    del: async (store, id) => db ? tx(store, 'readwrite', s => s.delete(id)) : mem[store].delete(id)
  };
})();

/* ---------- État ---------- */
const S = { profil: '', vue: 'accueil', fiches: [], cloisos: [], fiche: null, onglet: 'placettes', pIdx: 0, mode: '+1', projet: null, recherche: '',
  inventaires: [], inv: null, invOnglet: 'saisie', invSaisie: { etape: 'ess', b: null, editId: null, depuis: 'saisie', retourRecap: false }, invDest: '', invUG: '', invDerniere: null, invTout: false,
  invSynth: { vue: null, filtre: 'tous', ug: '', unite: 'n', parHa: false, tri: null },
  lots: [], lot: null, lotEcran: 'menu', lotParamDepuis: 'menu' };
const saveTimers = {}, enAttente = {};
function sauver(store, obj) {
  obj.modifie = Date.now();
  clearTimeout(saveTimers[obj.id]); enAttente[obj.id] = [store, obj];
  saveTimers[obj.id] = setTimeout(() => { delete enAttente[obj.id]; DB.put(store, nettoyer(obj)).then(() => Sync.plusTard()).catch(e => toast('Erreur d\'enregistrement : ' + e.message)); }, 300);
}
/* Écrit tout de suite les enregistrements en attente (avant un rechargement) */
async function viderSauvegardes() {
  for (const [id, [store, obj]] of Object.entries(enAttente)) { clearTimeout(saveTimers[id]); delete enAttente[id]; await DB.put(store, nettoyer(obj)).catch(() => {}); }
}
const nettoyer = obj => JSON.parse(JSON.stringify(obj, (k, v) => k === 'analyse' ? undefined : v));
const memeContenu = (a, b) => JSON.stringify({ ...nettoyer(a), modifie: 0 }) === JSON.stringify({ ...nettoyer(b), modifie: 0 });
async function supprimer(store, id) { // pierre tombale : la suppression part aussi sur les autres appareils
  await DB.put(store, { id, supprime: true, modifie: Date.now() }); Sync.plusTard();
}

/* ---------- Petits utilitaires d'interface ---------- */
let toastT;
function toast(msg) { const l = $('#layer'); l.querySelector('.toast')?.remove(); const d = document.createElement('div'); d.className = 'toast'; d.setAttribute('role', 'status'); d.textContent = msg; l.appendChild(d); clearTimeout(toastT); toastT = setTimeout(() => d.remove(), 3200); }
function confirmer(titre, texte, ok = 'Confirmer', danger = true) {
  return new Promise(res => {
    const m = document.createElement('div'); m.className = 'modal';
    m.innerHTML = `<div class="card" role="dialog" aria-modal="true"><h3 style="margin-top:0">${esc(titre)}</h3><p class="muted">${esc(texte)}</p><div class="row" style="justify-content:flex-end"><button class="btn" data-r="0">Annuler</button><button class="btn ${danger ? 'danger' : 'pri'}" data-r="1">${esc(ok)}</button></div></div>`;
    m.addEventListener('click', e => { const b = e.target.closest('[data-r]'); if (b || e.target === m) { m.remove(); res(b?.dataset.r === '1'); } });
    $('#layer').appendChild(m); m.querySelector('[data-r="1"]').focus();
  });
}
const loaded = {};
function chargerScript(src) { return loaded[src] ||= new Promise((res, rej) => { const s = document.createElement('script'); s.src = src + '?v=' + VERSION; s.onload = res; s.onerror = () => rej(new Error('Impossible de charger ' + src)); document.head.appendChild(s); }); }
let pdfjs = null;
async function chargerPdfjs() {
  if (pdfjs) return pdfjs;
  pdfjs = await import('./lib/pdf.js?v=' + VERSION);
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('lib/pdf.worker.js?v=' + VERSION, location.href).href;
  return pdfjs;
}
let downloadsCap = null;
function capTelechargement() {
  if (!downloadsCap) { try { downloadsCap = window.claude?.use ? window.claude.use('downloads').catch(() => null) : Promise.resolve(null); } catch (e) { downloadsCap = Promise.resolve(null); } }
  return downloadsCap;
}
async function telecharger(nom, data, mime) {
  const cap = await capTelechargement();
  if (cap) {
    try { await cap.save({ filename: nom, data: data instanceof Blob ? data : new Blob([data], { type: mime }) }); toast('Fichier prêt : ' + nom); return; }
    catch (e) { if (e && e.code === 'declined') return; if (e && e.code && e.code !== 'unavailable') { toast('Téléchargement impossible ici (' + e.code + ')'); return; } }
  }
  const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type: mime }));
  const a = document.createElement('a'); a.href = url; a.download = nom; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000); toast('Fichier enregistré : ' + nom);
}
function choisirFichier(accept) {
  return new Promise(res => { const i = document.createElement('input'); i.type = 'file'; i.accept = accept; i.onchange = () => res(i.files[0] || null); i.click(); });
}
const b64ToBytes = b => Uint8Array.from(atob(b), c => c.charCodeAt(0));
const blobToB64 = blob => new Promise(r => { const fr = new FileReader(); fr.onload = () => r(String(fr.result).split(',')[1]); fr.readAsDataURL(blob); });

/* Nouvelle version installée : on recharge tout seul si rien n'est en cours de saisie, sinon bandeau « Recharger » */
const plusRecente = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
async function nouvelleVersion(v) {
  const occupe = document.querySelector('.modal') || ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName);
  // une seule tentative automatique par version (hors ligne, la page en cache peut rester l'ancienne : pas de boucle)
  let deja = false; try { deja = sessionStorage.getItem('fieldrop-maj') === v; sessionStorage.setItem('fieldrop-maj', v); } catch (e) {}
  if (occupe || deja) return bandeauMaj();
  await viderSauvegardes(); location.reload();
}
function bandeauMaj() {
  if ($('#maj')) return;
  const d = document.createElement('div'); d.id = 'maj'; d.className = 'toast'; d.style.bottom = 'calc(160px + env(safe-area-inset-bottom))';
  d.innerHTML = 'Nouvelle version prête. <button class="btn paint" style="margin-left:8px;min-height:36px">Recharger</button>';
  d.querySelector('button').onclick = async () => { await viderSauvegardes(); location.reload(); };
  $('#layer').appendChild(d);
}
/* ---------- Barre du haut ---------- */
function barre(titre, sous, retour, extra = '') {
  $('#top').innerHTML = `${retour ? `<button data-act="retour" aria-label="Retour">&#8592;</button>` : ''}<h1>${esc(titre)}${sous ? `<span class="sub">${esc(sous)}</span>` : ''}</h1>${extra}`;
}

/* ================= ACCUEIL ================= */
const icoFiche = `<svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="78" cy="78" r="44" fill="none" stroke="var(--soft)" stroke-width="10"/><path d="M78 78 L78 34" stroke="var(--paint)" stroke-width="6" stroke-linecap="round"/><path d="M78 78 L112 60" stroke="var(--forest)" stroke-width="6" stroke-linecap="round" opacity=".5"/><circle cx="78" cy="78" r="6" fill="var(--forest)"/></svg>`;
const icoCloiso = `<svg viewBox="0 0 120 120" aria-hidden="true"><path d="M30 120 L70 10 L120 30 L120 120Z" fill="var(--soft)"/><g stroke="var(--paint)" stroke-width="5" stroke-linecap="round"><path d="M52 112 L118 82"/><path d="M60 88 L118 62"/><path d="M68 64 L118 42"/></g></svg>`;
function vueAccueil() {
  barre('Fieldrop', 'Outils terrain', false, `<span class="ver">v${VERSION}</span>`);
  $('#app').innerHTML = `${ANCIENNE_ADRESSE ? `
  <div class="card" style="border:2px solid var(--paint);margin-bottom:14px"><b>Centre Pro devient Fieldrop et change d'adresse</b>
  <p class="small" style="margin:6px 0 10px">Cette adresse va bientôt cesser de fonctionner. Les données de cet appareil ne suivent pas toutes seules : <b>synchronise d'abord</b> (ou exporte une sauvegarde ci-dessous), puis ouvre la nouvelle adresse, connecte-toi et réinstalle l'appli.</p>
  <div class="row"><button class="btn pri" data-act="cSync">Synchroniser maintenant</button><a class="btn paint" style="text-decoration:none" href="${NOUVELLE_ADRESSE}" target="_blank" rel="noopener">Ouvrir Fieldrop</a></div></div>` : ''}
  <div class="tiles">
    <button class="tile" data-act="go" data-v="fiches"><b>Fiches relascopiques</b><span class="muted small">Tour relascopique, moyennes, martelage, export Excel</span><div class="n">${S.fiches.length}</div>${icoFiche}</button>
    <button class="tile" data-act="go" data-v="cloisos"><b>Cloisos</b><span class="muted small">Couche Relevé → cloisos redressés sur le plan</span><div class="n">${S.cloisos.length}</div>${icoCloiso}</button>
    <button class="tile" data-act="go" data-v="inventaires"><b>Inventaire en plein</b><span class="muted small">Tige par tige : essence, diamètre, volume, synthèses, export Excel</span><div class="n">${S.inventaires.length}</div>${icoInv}</button>
    <button class="tile" data-act="go" data-v="lotsListe"><b>Lots et affouage</b><span class="muted small">Découper une parcelle en lots de même volume, attribuer, exporter le plan</span><div class="n">${S.lots.length}</div>${icoLots}</button>
  </div>
  <h3>Ton nom</h3>
  <div class="card"><p class="small muted" style="margin-top:0">Affiché sur les placettes que tu fais, pour savoir qui a fait quoi quand vous fusionnez vos fiches.</p>
  <div class="row" style="flex-wrap:nowrap"><input type="text" id="profilNom" value="${esc(S.profil)}" placeholder="ex. Loïk R." autocomplete="name" style="flex:1"><button class="btn pri" data-act="profil" style="flex:none">Enregistrer</button></div></div>
  <h3>Compte et synchro</h3>
  <div class="card" id="compte">${Sync.carteHTML()}</div>
  <h3>Sauvegarde fichier</h3>
  <div class="card">
    <p class="small muted" style="margin-top:0">${DB.persistant ? 'Tout est enregistré sur cet appareil et marche sans réseau.' : 'Stockage local indisponible dans cette vue : les données seront perdues à la fermeture. Exportez une sauvegarde.'}
    Une sauvegarde fichier sert de copie de secours, ou à transférer sans compte.</p>
    <div class="row"><button class="btn" data-act="exportTout">Exporter une sauvegarde</button><button class="btn" data-act="importTout">Importer une sauvegarde</button></div>
    ${S.secours ? `<p class="small muted" style="margin:10px 0 6px">Copie de secours faite automatiquement sur cet appareil le ${esc(new Date(S.secours.date).toLocaleDateString('fr-FR'))}, avant le passage à la version ${esc(S.secours.vers)}. Elle ne sert qu'en cas de problème.</p><button class="btn" data-act="exportSecours">Exporter la copie de secours</button>` : ''}
  </div>
  `;
}

/* ================= FICHES : LISTE ================= */
function vueFiches() {
  barre('Fiches relascopiques', S.fiches.length + ' fiche' + (S.fiches.length > 1 ? 's' : ''), true);
  const q = S.recherche.trim().toLowerCase();
  const fs = S.fiches.filter(f => !q || (f.foret + ' ' + f.parcelle).toLowerCase().includes(q)).sort(CP.comparerFiches);
  let html = `<div class="row" style="flex-wrap:nowrap"><input type="text" id="rech" placeholder="Chercher une forêt ou une parcelle" value="${esc(S.recherche)}" aria-label="Chercher" style="flex:1"><button class="btn" data-act="recevoir" style="flex:none">Recevoir</button></div>`;
  if (!S.fiches.length) html += `<div class="empty"><svg viewBox="0 0 120 80"><g stroke="var(--line)" stroke-width="6" stroke-linecap="round"><path d="M10 60 L110 30"/><path d="M10 40 L80 19"/></g><circle cx="60" cy="45" r="8" fill="var(--paint)"/></svg>Aucune fiche pour l'instant.<br>Touchez <b>+</b> pour créer une fiche à partir du modèle Diag_G.</div>`;
  let grp = null; html += '<div class="list">';
  fs.forEach(f => {
    const g = (f.foret || 'Sans forêt').trim();
    if (g !== grp) { grp = g; html += `<div class="grp">${esc(g)}</div>`; }
    const st = CP.statsFiche(f);
    html += `<button class="item" data-act="ouvrirFiche" data-id="${esc(f.id)}"><span class="t"><b>Parcelle ${esc(f.parcelle || '?')}</b><span class="pill">${esc(f.date ? f.date.split('-').reverse().join('/') : 'sans date')}</span><span class="pill">${st.n} placette${st.n > 1 ? 's' : ''}</span></span><span class="k">${fmt(st.gt)} <small class="muted">m²/ha</small></span></button>`;
  });
  html += '</div><button class="fab" data-act="nouvelleFiche" aria-label="Nouvelle fiche">+</button>';
  $('#app').innerHTML = html;
  const r = $('#rech'); r.addEventListener('input', () => { S.recherche = r.value; const pos = r.selectionStart; vueFiches(); const n = $('#rech'); n.focus(); n.setSelectionRange(pos, pos); });
}

/* ================= FICHE : ÉDITION ================= */
function vueFiche() {
  const f = S.fiche;
  barre('Parcelle ' + (f.parcelle || '?'), f.foret, true, `<button data-act="menuFiche" aria-label="Actions">&#8942;</button>`);
  const onglets = [['placettes', 'Placettes'], ['synthese', 'Synthèse'], ['martelage', 'Martelage'], ['notes', 'Notes']];
  $('#app').innerHTML = `
  <div class="fields">
    <label class="f">Forêt<input type="text" data-champ="foret" value="${esc(f.foret)}" autocomplete="off"></label>
    <label class="f">Parcelle<input type="text" data-champ="parcelle" value="${esc(f.parcelle)}" inputmode="text" autocomplete="off"></label>
    <label class="f">Surface (ha)<input type="number" step="0.01" inputmode="decimal" data-champ="surface" value="${esc(f.surface ?? '')}"></label>
    <label class="f">Date<input type="date" data-champ="date" value="${esc(f.date || '')}"></label>
  </div>
  <div class="tabs" role="tablist">${onglets.map(([k, t]) => `<button role="tab" aria-selected="${S.onglet === k}" data-act="onglet" data-v="${k}">${t}</button>`).join('')}</div>
  <div id="panel"></div>
  <div class="row" style="margin-top:18px"><button class="btn paint" data-act="exportExcel">Exporter en Excel</button></div>`;
  panel();
}
function panel() {
  const p = $('#panel'); if (!p) return;
  ({ placettes: panelPlacettes, synthese: panelSynthese, martelage: panelMartelage, notes: panelNotes })[S.onglet](p);
}
function panelPlacettes(el) {
  const f = S.fiche; if (S.pIdx >= f.placettes.length) S.pIdx = f.placettes.length - 1;
  const p = f.placettes[S.pIdx]; const st = CP.statsPlacette(p);
  const saisie = S.mode === 'clavier';
  const plusieurs = new Set(f.placettes.map(q => q.auteur || '')).size > 1;
  const cell = (v, data) => saisie
    ? `<input class="cell" type="number" inputmode="decimal" step="0.5" min="0" ${data} value="${esc(v ?? '')}" aria-label="valeur">`
    : `<button class="cell ${v ? '' : 'z'}" ${data}>${v === null || v === undefined ? '·' : fmt(v)}</button>`;
  el.innerHTML = `
  <div class="chips">${f.placettes.map((q, i) => `<button class="${i === S.pIdx ? 'on' : ''} ${CP.placetteUtilisee(q) ? '' : 'vide'}" data-act="placette" data-i="${i}" aria-label="Placette ${i + 1}${q.auteur ? ', ' + esc(q.auteur) : ''}">${i + 1}${plusieurs ? `<small class="ini">${esc(initiales(q.auteur))}</small>` : ''}</button>`).join('')}
  ${f.placettes.length < CP.MAX_PLACETTES ? `<button data-act="ajoutPlacette" aria-label="Ajouter une placette">+</button>` : ''}</div>
  ${p.auteur ? `<p class="small muted" style="margin:0 0 8px">Placette ${S.pIdx + 1} · faite par <b>${esc(p.auteur)}</b></p>` : ''}
  ${f.placettes.length > CP.MAX_PLACETTES ? `<p class="small" style="color:var(--danger);margin:0 0 8px">${f.placettes.length} placettes : le modèle Excel n'en contient que ${CP.MAX_PLACETTES}, l'export ne prendra que les ${CP.MAX_PLACETTES} premières. Les moyennes de l'appli, elles, comptent tout.</p>` : ''}
  <div class="mode" role="group" aria-label="Mode de saisie">
    ${[['+1', '+1'], ['+0.5', '+½'], ['-1', '−1'], ['clavier', 'Clavier']].map(([k, t]) => `<button class="${S.mode === k ? 'on' : ''} ${k === '-1' ? 'moins' : ''}" data-act="mode" data-v="${k}">${t}</button>`).join('')}
  </div>
  <div class="grid">
    <span></span>${CL.map(c => `<span class="h">${c}</span>`).join('')}
    ${ESS.map(e => `<span class="e"><span>${e}<small>${ESS_NOM[e]}</small></span></span>${p.g[e].map((v, i) => cell(v, `data-act="cell" data-e="${e}" data-i="${i}"`)).join('')}`).join('')}
    <span class="e"><span>Taillis<small>G taillis</small></span></span>${cell(p.taillis, 'data-act="cell" data-e="taillis" data-i="0"')}<span></span><span></span>
  </div>
  <div class="tot">
    <div class="stat"><span>G futaie</span><b>${fmt(st.gf)}</b></div>
    <div class="stat"><span>G taillis</span><b>${fmt(st.taillis)}</b></div>
    <div class="stat"><span>G total</span><b>${fmt(st.gt)} <small>m²/ha</small></b></div>
  </div>
  <div class="row" style="margin-top:10px"><button class="btn danger" data-act="supprPlacette" ${f.placettes.length < 2 ? 'disabled' : ''}>Supprimer la placette ${S.pIdx + 1}</button></div>
  <p class="small muted">Les cases vides d'une placette visitée comptent pour 0 dans les moyennes (le modèle Excel d'origine les ignorait, ce qui gonflait la moyenne). Maximum ${CP.MAX_PLACETTES} placettes, comme dans le modèle.</p>`;
  if (saisie) el.querySelectorAll('input.cell').forEach(i => i.addEventListener('input', () => {
    const v = i.value === '' ? null : Math.max(0, Number(i.value));
    if (i.dataset.e === 'taillis') p.taillis = v; else p.g[i.dataset.e][+i.dataset.i] = v;
    p.modifie = Date.now(); if (!p.auteur) p.auteur = S.profil;
    sauver('fiches', f); majTotauxPlacette();
  }));
}
function majTotauxPlacette() {
  const st = CP.statsPlacette(S.fiche.placettes[S.pIdx]);
  const b = document.querySelectorAll('.tot .stat b');
  if (b.length === 3) { b[0].textContent = fmt(st.gf); b[1].textContent = fmt(st.taillis); b[2].innerHTML = fmt(st.gt) + ' <small>m²/ha</small>'; }
}
function tapCell(btn) {
  const f = S.fiche, p = f.placettes[S.pIdx], e = btn.dataset.e, i = +btn.dataset.i;
  const cur = e === 'taillis' ? p.taillis : p.g[e][i];
  const d = { '+1': 1, '+0.5': 0.5, '-1': -1 }[S.mode];
  let v = Math.max(0, (cur || 0) + d);
  if (d < 0 && !cur) v = null;
  if (e === 'taillis') p.taillis = v; else p.g[e][i] = v;
  p.modifie = Date.now(); if (!p.auteur) p.auteur = S.profil;
  btn.textContent = v === null ? '·' : fmt(v); btn.classList.toggle('z', !v);
  btn.classList.remove('flash'); void btn.offsetWidth; btn.classList.add('flash');
  try { navigator.vibrate && navigator.vibrate(12); } catch (x) {}
  document.querySelectorAll('.chips button[data-i]')[S.pIdx]?.classList.toggle('vide', !CP.placetteUtilisee(p));
  sauver('fiches', f); majTotauxPlacette();
}
function triangleSVG(st) {
  const W = 400, H = 356, m = 28, side = W - 2 * m, h = side * Math.sqrt(3) / 2;
  const P = (x, y) => [m + x / 100 * side, H - m - y / 100 * side]; // repère du modèle : BM=(0,0), PB=(100,0), GB=(50,86.6)
  const [a, b, c] = [P(0, 0), P(100, 0), P(50, 86.6)];
  let g = '';
  for (let k = 10; k < 100; k += 10) {
    const t = k / 100; const L = (u, v) => [u[0] + (v[0] - u[0]) * t, u[1] + (v[1] - u[1]) * t];
    [[L(a, b), L(c, b)], [L(a, c), L(b, c)], [L(b, a), L(c, a)]].forEach(([u, v]) => g += `<line x1="${u[0]}" y1="${u[1]}" x2="${v[0]}" y2="${v[1]}" stroke="var(--line)" stroke-width="1"/>`);
  }
  const pt = (t, col, lab, gauche) => { if (!t) return ''; const [x, y] = P(t.x, t.y); return `<circle cx="${x}" cy="${y}" r="8" fill="${col}" stroke="var(--card)" stroke-width="2"/><text x="${gauche ? x - 12 : x + 12}" y="${y + 5}" font-size="14" font-weight="700" fill="var(--ink)" text-anchor="${gauche ? 'end' : 'start'}">${lab}</text>`; };
  return `<svg class="tri" viewBox="0 0 ${W} ${H}" role="img" aria-label="Triangle de structure PB BM GB">
    <polygon points="${[a, b, c].map(p => p.join(',')).join(' ')}" fill="var(--soft)" stroke="var(--mute)" stroke-width="1.5"/>${g}
    <text x="${a[0]}" y="${a[1] + 20}" font-size="13" fill="var(--mute)" text-anchor="start">BM 100 %</text>
    <text x="${b[0]}" y="${b[1] + 20}" font-size="13" fill="var(--mute)" text-anchor="end">PB 100 %</text>
    <text x="${c[0]}" y="${c[1] - 8}" font-size="13" fill="var(--mute)" text-anchor="middle">GB 100 %</text>
    ${pt(st.triAvant, 'var(--forest)', 'Avant', true)}${pt(st.triApres, 'var(--paint)', 'Après')}</svg>`;
}
function panelSynthese(el) {
  const st = CP.statsFiche(S.fiche);
  if (!st.n) { el.innerHTML = `<div class="empty">Remplissez au moins une placette pour voir la synthèse.</div>`; return; }
  el.innerHTML = `
  <div class="tot" style="margin-top:0">
    <div class="stat"><span>G futaie moyenne</span><b>${fmtF(st.gf)}</b></div>
    <div class="stat"><span>G taillis moyenne</span><b>${fmtF(st.taillis)}</b></div>
    <div class="stat"><span>G totale</span><b>${fmtF(st.gt)} <small>m²/ha</small></b></div>
  </div>
  ${CP.resumeAuteurs(S.fiche) ? `<p class="small" style="margin:0 0 4px">Placettes : ${esc(CP.resumeAuteurs(S.fiche))}</p>` : ''}
  <p class="small muted">${st.n} placette${st.n > 1 ? 's' : ''} · G futaie min ${fmt(st.gfMinMax[0])} / max ${fmt(st.gfMinMax[1])} · taillis min ${fmt(st.tlMinMax[0])} / max ${fmt(st.tlMinMax[1])}</p>
  <div class="card scroll"><table><thead><tr><th>Moyennes m²/ha</th>${CL.map(c => `<th>${c}</th>`).join('')}<th>Total</th></tr></thead>
  <tbody>${ESS.map(e => `<tr><td>${e} <span class="muted small nom">${ESS_NOM[e]}</span></td>${st.moy[e].map(v => `<td>${fmtF(v)}</td>`).join('')}<td><b>${fmtF(st.totEss[e])}</b></td></tr>`).join('')}</tbody>
  <tfoot><tr><td>Total</td>${st.totCl.map(v => `<td>${fmtF(v)}</td>`).join('')}<td>${fmtF(st.gf)}</td></tr><tr><td>%</td>${st.pct.map(v => `<td>${fmt(v * 100, 0)} %</td>`).join('')}<td></td></tr></tfoot></table></div>
  <div class="two" style="margin-top:12px">
    <div class="card"><h3 style="margin-top:0">Répartition PB / BM / GB</h3><div class="bars">${CL.map((c, i) => `<div class="bar"><span>${c}</span><i class="b${i + 1}" style="width:${Math.max(1, st.pct[i] * 100)}%"></i><span>${fmt(st.pct[i] * 100, 0)} %</span></div>`).join('')}</div></div>
    <div class="card"><h3 style="margin-top:0">Structure</h3>${triangleSVG(st)}<p class="small muted" style="margin-bottom:0">Point « Après » affiché dès qu'un prélèvement est saisi dans Martelage.</p></div>
  </div>`;
}
function panelMartelage(el) {
  const f = S.fiche, st = CP.statsFiche(f);
  el.innerHTML = `
  <p class="small muted" style="margin-top:0">Prélèvements en m²/ha, à remplir avec ta synthèse de martelage, ou à reporter depuis un inventaire en plein lié à cette fiche.</p>
  <div class="mart"><span></span>${CL.map(c => `<span class="h" style="text-align:center;font-size:13px;font-weight:700;color:var(--mute)">${c}</span>`).join('')}
  ${ESS.map(e => `<span class="e" style="font-weight:800">${e}</span>${f.prelev[e].map((v, i) => `<input type="number" inputmode="decimal" step="0.1" min="0" data-pe="${e}" data-pi="${i}" value="${esc(v ?? '')}" aria-label="Prélèvement ${e} ${CL[i]}">`).join('')}`).join('')}
  <span class="e" style="font-weight:800">Taillis</span><input type="number" inputmode="decimal" step="0.1" min="0" data-pe="taillis" value="${esc(f.prelevTaillis ?? '')}" aria-label="Prélèvement taillis"><span></span><span></span></div>
  <div id="martRes"></div>`;
  const res = () => {
    const s = CP.statsFiche(f);
    $('#martRes').innerHTML = `
    <div class="tot"><div class="stat"><span>Prélèvement G futaie</span><b>${fmtF(s.prelGf)}</b></div><div class="stat"><span>% du capital</span><b>${fmt(s.prelPctCapital, 1)} %</b></div><div class="stat"><span>G futaie après</span><b>${fmtF(s.apresGf)}</b></div></div>
    <div class="card scroll" style="margin-top:12px"><table><thead><tr><th>Après coupe</th>${CL.map(c => `<th>${c}</th>`).join('')}<th>Total</th></tr></thead>
    <tbody>${ESS.map(e => `<tr><td>${e}</td>${s.apres[e].map(v => `<td>${fmtF(v)}</td>`).join('')}<td><b>${fmtF(s.apres[e].reduce((a, b) => a + b, 0))}</b></td></tr>`).join('')}</tbody>
    <tfoot><tr><td>Total</td>${s.apresCl.map(v => `<td>${fmtF(v)}</td>`).join('')}<td>${fmtF(s.apresGf)}</td></tr><tr><td>Taillis</td><td colspan="4">${fmtF(s.apresT)}</td></tr></tfoot></table></div>
    ${s.apresCl.some(v => v < -1e-9) ? '<p class="small" style="color:var(--danger)">Attention : un prélèvement dépasse le capital mesuré.</p>' : ''}`;
  };
  res();
  el.querySelectorAll('input[data-pe]').forEach(i => i.addEventListener('input', () => {
    const v = i.value === '' ? null : Math.max(0, Number(i.value));
    if (i.dataset.pe === 'taillis') f.prelevTaillis = v; else f.prelev[i.dataset.pe][+i.dataset.pi] = v;
    sauver('fiches', f); res();
  }));
}
function panelNotes(el) {
  const f = S.fiche;
  el.innerHTML = [['commentaires', 'Commentaires'], ['regeneration', 'Régénération'], ['travaux', 'Travaux']].map(([k, t]) => `<label class="f" style="margin-bottom:10px">${t}<textarea data-champ="${k}">${esc(f[k])}</textarea></label>`).join('');
}
async function exportExcel() {
  try {
    const bytes = await CP.exporterExcel(JSZip, b64ToBytes(self.MODELE_DIAG_G), S.fiche);
    await telecharger(CP.nomFichierFiche(S.fiche), new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  } catch (e) { toast('Export impossible : ' + e.message); }
}
function menuFiche() {
  const m = document.createElement('div'); m.className = 'modal';
  m.innerHTML = `<div class="card" role="dialog" aria-modal="true"><h3 style="margin-top:0">Fiche parcelle ${esc(S.fiche.parcelle || '?')}</h3><div class="list">
  <button class="btn" data-m="exportExcel">Exporter en Excel</button><button class="btn pri" data-m="envoyer">Envoyer à un collègue</button><button class="btn" data-m="inventaire">Inventaire en plein de cette parcelle</button><button class="btn" data-m="dupliquer">Dupliquer (nouvelle parcelle, même forêt)</button><button class="btn danger" data-m="supprimer">Supprimer la fiche</button><button class="btn" data-m="">Fermer</button></div></div>`;
  m.addEventListener('click', async e => {
    const b = e.target.closest('[data-m]'); if (!b && e.target !== m) return; m.remove(); const a = b?.dataset.m;
    if (a === 'exportExcel') exportExcel();
    if (a === 'envoyer') envoyerFiche(S.fiche);
    if (a === 'inventaire') { const inv = S.inventaires.find(i => i.ficheId === S.fiche.id); if (inv) ouvrirInventaire(inv.id); else creerInventaire(S.fiche); }
    if (a === 'dupliquer') { const n = CP.nouvelleFiche(); n.placettes[0].auteur = S.profil; n.foret = S.fiche.foret; S.fiches.push(n); await DB.put('fiches', n); S.fiche = n; S.onglet = 'placettes'; S.pIdx = 0; vueFiche(); toast('Nouvelle fiche créée dans ' + n.foret); }
    if (a === 'supprimer' && await confirmer('Supprimer cette fiche ?', 'La fiche de la parcelle ' + (S.fiche.parcelle || '?') + ' sera effacée de cet appareil.', 'Supprimer')) {
      await supprimer('fiches', S.fiche.id); S.fiches = S.fiches.filter(x => x.id !== S.fiche.id); S.fiche = null; go('fiches');
    }
  });
  $('#layer').appendChild(m);
}

/* ================= PARTAGE ENTRE COLLÈGUES ================= */
async function envoyerFiche(f) {
  if (!S.profil) { toast('Indique d\'abord ton nom sur l\'accueil (il s\'affichera sur tes placettes).'); return; }
  const s = x => String(x || '').replace(/[\\/:*?"<>|\s]+/g, '-');
  const nom = `Fiche_${s(f.foret)}_${s(f.parcelle)}_${s(S.profil)}`.replace(/-+/g, '-').replace(/[-.]+$/, '') + '.json';
  const data = JSON.stringify({ app: 'centre-pro', type: 'fiches', version: VERSION, de: S.profil, date: new Date().toISOString(), fiches: [nettoyer(f)] });
  try {
    const file = new File([data], nom, { type: 'application/json' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: 'Fiche parcelle ' + (f.parcelle || '') }); return; }
  } catch (e) { if (e && e.name === 'AbortError') return; }
  await telecharger(nom, data, 'application/json');
  toast('Fichier enregistré : envoie-le à ton collègue (mail, Teams, WhatsApp…).');
}
async function recevoirFiches() {
  const file = await choisirFichier('.json,application/json'); if (!file) return;
  let d; try { d = lireJSON(await file.text()); } catch (e) { return toast('Fichier illisible.'); }
  if (!d || typeof d !== 'object') return toast('Fichier illisible.');
  d.de = typeof d.de === 'string' ? d.de.slice(0, 80) : '';
  if (d.app === 'centre-pro' && Array.isArray(d.inventaires) && !Array.isArray(d.fiches)) return recevoirInventaires(d);
  if (d.app !== 'centre-pro' || !Array.isArray(d.fiches)) return toast(d.app === 'centre-pro' ? 'C\'est une sauvegarde complète : importe-la depuis l\'accueil.' : 'Ce fichier ne vient pas de Fieldrop (ni de Centre Pro).');
  d.fiches = d.fiches.map(f => CP.assainirFiche(f)).filter(f => f && !f.supprime);
  if (!d.fiches.length) return toast('Aucune fiche lisible dans ce fichier.');
  let bilan = [];
  for (const recu of d.fiches) {
    CP.migrerFiche(recu, d.de || '');
    let cible = S.fiches.find(x => x.id === recu.id) || S.fiches.find(x => CP.cleFiche(x) === CP.cleFiche(recu));
    if (!cible) {
      const proche = S.fiches.find(x => CP.memeParcelleAnnee(x, recu));
      if (proche && await confirmer('Même parcelle ?', `${d.de || 'Ton collègue'} a noté la forêt « ${recu.foret} », tu as « ${proche.foret} ». C'est la même parcelle ${recu.parcelle} ? Si oui, les deux fiches seront fusionnées.`, 'Fusionner', false)) cible = proche;
    }
    if (cible) {
      const r = CP.fusionnerFiches(cible, recu);
      Object.assign(cible, r.fiche); sauver('fiches', cible);
      bilan.push(`Parcelle ${cible.parcelle} : ${r.ajoutees} placette(s) ajoutée(s)${r.majs ? ', ' + r.majs + ' mise(s) à jour' : ''}${r.conflits.length ? ' · martelage différent (' + r.conflits.join(', ') + ') : tes valeurs sont gardées' : ''}`);
    } else {
      recu.modifie = Date.now(); S.fiches.push(recu); await DB.put('fiches', nettoyer(recu)); Sync.plusTard();
      bilan.push(`Parcelle ${recu.parcelle} : nouvelle fiche ajoutée`);
    }
  }
  if (S.vue === 'fiches') vueFiches();
  const m = document.createElement('div'); m.className = 'modal';
  m.innerHTML = `<div class="card" role="dialog" aria-modal="true"><h3 style="margin-top:0">Fiche${d.fiches.length > 1 ? 's' : ''} de ${esc(d.de || 'ton collègue')} reçue${d.fiches.length > 1 ? 's' : ''}</h3>${bilan.map(b => `<p class="small">${esc(b)}</p>`).join('')}<div class="row" style="justify-content:flex-end"><button class="btn pri" data-r="1">OK</button></div></div>`;
  m.addEventListener('click', e => { if (e.target.closest('[data-r]') || e.target === m) m.remove(); });
  $('#layer').appendChild(m);
}

/* ================= CLOISOS : LISTE ================= */
function vueCloisos() {
  barre('Cloisos', S.cloisos.length + ' projet' + (S.cloisos.length > 1 ? 's' : ''), true);
  const ps = S.cloisos.slice().sort((a, b) => (a.foret || '').localeCompare(b.foret || '', 'fr') || String(a.parcelle).localeCompare(String(b.parcelle), 'fr', { numeric: true }));
  let html = '';
  if (!ps.length) html += `<div class="empty"><svg viewBox="0 0 120 80"><g stroke="var(--paint)" stroke-width="5" stroke-linecap="round"><path d="M10 66 L110 36"/><path d="M10 46 L110 16"/></g></svg>Aucun projet.<br>Touchez <b>+</b> et choisissez le zip de la couche exportée de Relevé (.shp, .shx, .dbf, .prj).</div>`;
  html += '<div class="list">' + ps.map(p => `<button class="item" data-act="ouvrirProjet" data-id="${esc(p.id)}"><span class="t"><b>${esc(p.foret ? p.foret + ' · ' : '')}Parcelle ${esc(p.parcelle || '?')}</b><span class="pill">${Number(p.lignes.length)} cloisos</span><span class="pill">${p.plan ? 'plan ✓' : 'sans plan'}</span></span><span class="muted small">${esc(new Date(p.modifie).toLocaleDateString('fr-FR'))}</span></button>`).join('') + '</div>';
  html += '<button class="fab" data-act="nouveauProjet" aria-label="Importer une couche Relevé">+</button>';
  $('#app').innerHTML = html;
}
async function nouveauProjet() {
  const file = await choisirFichier('.zip,application/zip');
  if (!file) return;
  try {
    const r = await CP.lireZipSHP(JSZip, await file.arrayBuffer());
    if (!CP.prjEstMetrique(r.prj)) toast('Attention : la couche n\'est pas en Lambert 93, les distances peuvent être fausses.');
    const m = r.nom.match(/(\d{3,5})(?!.*\d)/);
    const p = { id: uid('c'), nom: r.nom, foret: '', parcelle: m ? m[1] : '', prj: r.prj, lignes: r.lignes.map(l => ({ ...l, mode: CP.analyserLigne(l.pts).modeConseille })), parallele: false, plan: null, T: null, numeros: true, brut: true, cree: Date.now(), modifie: Date.now() };
    S.cloisos.push(p); await DB.put('cloisos', p); ouvrirProjet(p.id);
    toast(r.lignes.length + ' cloisos importés');
  } catch (e) { toast('Import impossible : ' + e.message); }
}

/* ================= CLOISOS : PROJET ================= */
const V = { z: 1, x: 0, y: 0 }; // vue écran
let planImg = null, planDims = null, planK = 1, outil = 'vue', pts2 = [], cv = null, roStage = null;
function analyserProjet(p) { p.lignes.forEach(l => (l.analyse = CP.analyserLigne(l.pts))); }
function domProjet(p) { return CP.angleDominant(p.lignes); }
function geomsProjet(p) {
  const dom = domProjet(p);
  return p.lignes.map(l => ({ l, g: CP.geometrie(l, p.parallele ? CP.angleParallelePour(l, dom) : null) })).filter(x => x.g);
}
async function ouvrirProjet(id) {
  const p = S.cloisos.find(x => x.id === id); if (!p) return;
  S.projet = p; analyserProjet(p); planImg = null; planDims = null; outil = 'vue'; pts2 = [];
  S.vue = 'projet'; vueProjet();
  if (p.plan) await chargerPlan(p);
  initT(p); ajusterVue(); dessiner();
}
function statsProjet(p) {
  const dom = domProjet(p); const g = geomsProjet(p);
  const tot = g.reduce((a, x) => a + CP.longueur(x.g), 0);
  const ent = CP.entraxes(p.lignes, dom);
  return { n: g.length, tot, entraxe: CP.mediane(ent), nEnt: ent.length, dom };
}
function vueProjet() {
  const p = S.projet;
  barre((p.foret ? p.foret + ' · ' : '') + 'Parcelle ' + (p.parcelle || '?'), p.nom, true, `<button data-act="menuProjet" aria-label="Actions">&#8942;</button>`);
  const st = statsProjet(p);
  $('#app').innerHTML = `
  <div class="side">
   <div class="colL">
    <div class="fields" style="grid-template-columns:repeat(2,minmax(0,1fr))">
      <label class="f">Forêt<input type="text" data-pchamp="foret" value="${esc(p.foret)}"></label>
      <label class="f">Parcelle<input type="text" data-pchamp="parcelle" value="${esc(p.parcelle)}"></label>
    </div>
    <div class="tot" id="pstats">${statsHTML(st)}</div>
    <label class="check"><input type="checkbox" data-act="parallele" ${p.parallele ? 'checked' : ''}> Rendre parallèles les cloisos droits proches de l'axe dominant</label>
    <h3>Cloisos <span class="muted small">(mode conseillé déjà choisi)</span></h3>
    <div id="lignes">${p.lignes.map(lgnHTML).join('')}</div>
   </div>
   <div>
    <div class="row" style="margin-bottom:8px">
      <button class="btn" data-act="choisirPlan">${p.plan ? 'Changer de plan' : 'Ajouter le plan vierge (PDF ou scan)'}</button>
      ${p.plan && p.plan.type === 'pdf' && p.plan.nbPages > 1 ? `<label class="f" style="flex-direction:row;align-items:center;gap:6px">Page <select data-act="page" style="width:auto">${Array.from({ length: p.plan.nbPages }, (_, i) => `<option value="${i + 1}" ${p.plan.page === i + 1 ? 'selected' : ''}>${i + 1}</option>`).join('')}</select></label>` : ''}
    </div>
    <div class="stage" id="stage"><canvas id="cv"></canvas><div class="hint hide" id="hint"></div></div>
    <div class="tools" role="group" aria-label="Outil">
      <button data-act="outil" data-v="vue" class="${outil === 'vue' ? 'on' : ''}">Vue</button>
      <button data-act="outil" data-v="caler" class="${outil === 'caler' ? 'on' : ''}">Caler</button>
      <button data-act="outil" data-v="2pts" class="${outil === '2pts' ? 'on' : ''}">Calage 2 pts</button>
      <button data-act="outil" data-v="couper" class="${outil === 'couper' ? 'on' : ''}">Couper</button>
      <button data-act="outil" data-v="edit" class="${outil === 'edit' ? 'on' : ''}" style="grid-column:1/-1">✎ Modifier les cloisos</button>
    </div>
    <div id="edPanel" class="${outil === 'edit' ? '' : 'hide'}">${outil === 'edit' ? edPanelHTML() : ''}</div>
    <div class="nudge ${outil === 'edit' ? 'hide' : ''}" aria-label="Réglage fin des cloisos">
      <button data-act="nudge" data-v="g" aria-label="Gauche">&#8592;</button><button data-act="nudge" data-v="h" aria-label="Haut">&#8593;</button><button data-act="nudge" data-v="b" aria-label="Bas">&#8595;</button><button data-act="nudge" data-v="d" aria-label="Droite">&#8594;</button>
      <button data-act="nudge" data-v="rg" aria-label="Tourner à gauche">&#8634;</button><button data-act="nudge" data-v="rd" aria-label="Tourner à droite">&#8635;</button>
      <button data-act="nudge" data-v="s-" aria-label="Rétrécir">−</button><button data-act="nudge" data-v="s+" aria-label="Agrandir">+</button>
      <button data-act="ajusterVue" style="grid-column:span 4;font-size:15px">Recentrer la vue</button>
    </div>
    <div class="fields" style="margin-top:10px;grid-template-columns:repeat(2,minmax(0,1fr))">
      ${p.plan && p.plan.type === 'pdf' ? `<label class="f">Échelle du plan 1/…<input type="number" inputmode="numeric" data-act="echelle" placeholder="ex. 3000" value="${esc(p.plan.den ?? '')}"></label>` : ''}
      <div class="small muted" id="echAct" style="align-self:end;padding-bottom:10px"></div>
    </div>
    <label class="check"><input type="checkbox" data-act="verrou" ${p.plan?.verrou ? 'checked' : ''} ${p.plan && p.plan.type === 'pdf' && p.plan.den ? '' : 'disabled'}> Verrouiller la taille (échelle sûre)</label>
    <div class="row"><label class="check"><input type="checkbox" data-act="numeros" ${p.numeros ? 'checked' : ''}> Numéros</label><label class="check"><input type="checkbox" data-act="brut" ${p.brut ? 'checked' : ''}> Trace GPS d'origine</label></div>
    <div class="row" style="margin-top:8px"><button class="btn pri" data-act="raccorder" ${p.plan ? '' : 'disabled'}>Raccorder aux limites</button>${p.lignes.some(l => l.ext && (l.ext[0] || l.ext[1])) ? '<button class="btn" data-act="annulerRaccord">Annuler le raccord</button>' : ''}</div>
    <p class="small muted" style="margin:6px 0 0">Après le calage : prolonge ou raccourcit chaque bout de cloiso jusqu'à la limite dessinée sur le plan ou jusqu'au cloiso voisin (40 m au plus).</p>
    <div class="row" style="margin-top:8px"><button class="btn paint" data-act="exportPDF" ${p.plan ? '' : 'disabled'}>Exporter le plan tamponné (PDF)</button><button class="btn" data-act="exportSHP">Exporter les cloisos (SHP)</button></div>
   </div>
  </div>`;
  initCanvas();
}
function statsHTML(st) {
  return `<div class="stat"><span>Cloisos</span><b>${st.n}</b></div><div class="stat"><span>Longueur totale</span><b>${fmt(st.tot, 0)} <small>m</small></b></div><div class="stat"><span>Entraxe médian</span><b>${st.entraxe ? fmt(st.entraxe, 0) + ' <small>m</small>' : '–'}</b></div>`;
}
function lgnHTML(l) {
  const a = l.analyse, g = l.mode === 'masque' ? null : CP.geometrie(l, null);
  const lg = g ? CP.longueur(g) : (l.mode === 'droit' ? a.longueurDroite : a.longueurBrute);
  const modes = [['droit', 'Droit'], ['lisse', 'Lissé'], ['brut', 'Brut'], ['masque', 'Masqué']]; if (l.manuel) modes.splice(3, 0, ['manuel', 'Modifié']);
  const info = l.mode === 'manuel' ? `modifié à la main · ${l.manuel.length} points · tracé ${({ droite: 'en segments droits', courbe: 'en courbe', lisse: 'lisse' })[l.rendu] || ''}` : `écart GPS ${fmt(a.rms, 1)} m · ${Math.round(a.frac * 100)} % des points sur la droite`;
  return `<div class="lgn" data-lid="${esc(l.id)}"><span class="no ${l.mode === 'droit' || l.mode === 'manuel' ? 'dr' : ''}">${esc(l.numero)}</span><span class="small"><b>${fmt(lg, 0)} m</b> <span class="muted">· ${info}</span></span>
  <div class="seg" style="grid-template-columns:repeat(${modes.length},minmax(0,1fr))">${modes.map(([k, t]) => `<button class="${l.mode === k ? 'on' : ''}" data-act="lmode" data-lid="${esc(l.id)}" data-v="${k}">${t}</button>`).join('')}</div></div>`;
}
function majStatsProjet() { const el = $('#pstats'); if (el) el.innerHTML = statsHTML(statsProjet(S.projet)); }

async function chargerPlan(p) {
  try { const r = await rendrePlan(p.plan); planImg = r.img; planDims = r.dims; planK = r.k; }
  catch (e) { toast('Lecture du plan impossible : ' + e.message); planImg = null; planDims = null; }
}
function boiteMonde(p) {
  const all = p.lignes.flatMap(l => l.pts);
  const xs = all.map(q => q[0]), ys = all.map(q => q[1]);
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
}
function initT(p) {
  if (p.T) return;
  const b = boiteMonde(p); const ox = (b.x0 + b.x1) / 2, oy = (b.y0 + b.y1) / 2;
  const W = planDims ? planDims.w : 600, H = planDims ? planDims.h : 800;
  let s = 0.6 * Math.min(W / Math.max(1, b.x1 - b.x0), H / Math.max(1, b.y1 - b.y0));
  if (planDims && p.plan?.type === 'pdf' && p.plan.den) s = CP.pxParMetre(p.plan.den, 1);
  p.T = { ox, oy, s, rot: 0, tx: W / 2, ty: H / 2 };
}
function boiteU() { // ce qui doit tenir à l'écran, en unités plan
  const p = S.projet;
  if (planDims) return { x0: 0, y0: 0, x1: planDims.w, y1: planDims.h };
  const us = geomsProjet(p).flatMap(x => x.g.map(w => CP.appliquer(p.T, w)));
  if (!us.length) return { x0: 0, y0: 0, x1: 100, y1: 100 };
  return { x0: Math.min(...us.map(u => u[0])), y0: Math.min(...us.map(u => u[1])), x1: Math.max(...us.map(u => u[0])), y1: Math.max(...us.map(u => u[1])) };
}
function ajusterVue() {
  if (!cv) return; const r = cv.getBoundingClientRect(); const b = boiteU();
  const m = 16; V.z = Math.min((r.width - 2 * m) / Math.max(1, b.x1 - b.x0), (r.height - 2 * m) / Math.max(1, b.y1 - b.y0));
  V.x = (r.width - (b.x1 - b.x0) * V.z) / 2 - b.x0 * V.z; V.y = (r.height - (b.y1 - b.y0) * V.z) / 2 - b.y0 * V.z;
  dessiner();
}
function initCanvas() {
  cv = $('#cv'); const stage = $('#stage');
  roStage?.disconnect(); roStage = new ResizeObserver(() => dessiner()); roStage.observe(stage);
  const ptrs = new Map(); let prev = null, down = null;
  const pos = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const geste = () => { const a = [...ptrs.values()]; if (a.length === 1) return { c: a[0], d: 0, ang: 0, n: 1 }; const [p, q] = a; return { c: [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], d: Math.hypot(q[0] - p[0], q[1] - p[1]), ang: Math.atan2(q[1] - p[1], q[0] - p[0]), n: 2 }; };
  cv.onpointerdown = e => { cv.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, pos(e)); prev = geste(); down = { p: pos(e), t: Date.now(), moved: false };
    if (outil === 'edit' && ptrs.size === 1) edDown(e, pos(e)); else if (ED.drag) ED.drag = null; };
  cv.onpointermove = e => {
    if (!ptrs.has(e.pointerId)) return; ptrs.set(e.pointerId, pos(e)); const g = geste();
    if (!prev || prev.n !== g.n) { prev = g; return; }
    if (down && Math.hypot(pos(e)[0] - down.p[0], pos(e)[1] - down.p[1]) > 6) down.moved = true;
    const ratio = g.n === 2 && prev.d ? g.d / prev.d : 1, dAng = g.n === 2 ? g.ang - prev.ang : 0;
    const T = S.projet.T;
    if (outil === 'edit' && ED.drag && g.n === 1) { if (down.moved) edMove(pos(e)); prev = g; return; }
    if (outil === 'caler') {
      const cu0 = [(prev.c[0] - V.x) / V.z, (prev.c[1] - V.y) / V.z], cu1 = [(g.c[0] - V.x) / V.z, (g.c[1] - V.y) / V.z];
      const ds = S.projet.plan?.verrou ? 1 : ratio; const c = Math.cos(dAng), s = Math.sin(dAng);
      const dx = T.tx - cu0[0], dy = T.ty - cu0[1];
      T.s *= ds; T.rot += dAng; T.tx = cu1[0] + ds * (c * dx - s * dy); T.ty = cu1[1] + ds * (s * dx + c * dy);
    } else {
      const pu = [(prev.c[0] - V.x) / V.z, (prev.c[1] - V.y) / V.z];
      V.z = Math.min(200, Math.max(0.01, V.z * ratio)); V.x = g.c[0] - pu[0] * V.z; V.y = g.c[1] - pu[1] * V.z;
    }
    prev = g; dessiner();
  };
  const fin = e => {
    ptrs.delete(e.pointerId); prev = ptrs.size ? geste() : null;
    if (outil === 'edit' && !ptrs.size) edUp(e, pos(e), !!(down && !down.moved));
    else if (down && !down.moved && Date.now() - down.t < 450 && !ptrs.size) { if (outil === '2pts') tap2pts(pos(e)); else if (outil === 'couper') tapCouper(pos(e)); }
    if (!ptrs.size) { if (outil === 'caler') sauver('cloisos', S.projet); down = null; }
  };
  cv.onpointerup = fin; cv.onpointercancel = fin;
  cv.ondblclick = e => { if (outil === 'edit') edDouble(pos(e)); };
  cv.onwheel = e => { e.preventDefault(); const c = pos(e); const pu = [(c[0] - V.x) / V.z, (c[1] - V.y) / V.z]; V.z *= Math.exp(-e.deltaY * 0.0015); V.x = c[0] - pu[0] * V.z; V.y = c[1] - pu[1] * V.z; dessiner(); };
  majHint();
}
function majHint() {
  const h = $('#hint'); if (!h) return;
  const msg = { caler: 'Un doigt : déplacer les cloisos. Deux doigts : tourner' + (S.projet.plan?.verrou ? '.' : ' et ajuster la taille.'),
    edit: ({ select: '', ajout: 'Touchez un segment pour y ajouter un point.', ligne: 'Touchez le plan pour poser les points de la nouvelle ligne, puis « Terminer » (ou Entrée, ou double-clic).' })[ED.sousOutil],
    '2pts': ['Touchez un point repère sur les cloisos (une extrémité, par exemple).', 'Touchez le même endroit sur le plan.', 'Touchez un 2e point repère sur les cloisos, loin du premier.', 'Touchez ce 2e endroit sur le plan.'][pts2.length] }[outil];
  h.textContent = msg || ''; h.classList.toggle('hide', !msg);
  const e = $('#echAct');
  if (e) e.textContent = (planDims && S.projet.plan?.type === 'pdf') ? 'Échelle actuelle ≈ 1/' + Math.round(1000 / (S.projet.T.s * 25.4 / 72)) : '';
}
function tapCouper(s) {
  const p = S.projet; let best = null, bd = 26;
  p.lignes.forEach(l => { if (l.mode === 'masque') return; l.pts.forEach((w, k) => { if (k < 2 || k > l.pts.length - 3) return; const q = CP.appliquer(p.T, w); const d = Math.hypot(q[0] * V.z + V.x - s[0], q[1] * V.z + V.y - s[1]); if (d < bd) { bd = d; best = { l, k }; } }); });
  if (!best) return toast('Touchez plus près d\'un cloiso (pas à ses bouts).');
  const { l, k } = best; const reste = l.pts.slice(k);
  l.pts = l.pts.slice(0, k + 1); l.ext = null; l.analyse = CP.analyserLigne(l.pts);
  const n = { id: Math.max(...p.lignes.map(x => x.id)) + 1, numero: l.numero + 'b', obs: '', pts: reste, ext: null };
  n.analyse = CP.analyserLigne(n.pts); n.mode = n.analyse.modeConseille; l.mode = l.analyse.modeConseille;
  p.lignes.splice(p.lignes.indexOf(l) + 1, 0, n);
  sauver('cloisos', p); outil = 'vue'; vueProjet(); dessiner();
  toast('Cloiso ' + l.numero + ' coupé en ' + l.numero + ' et ' + n.numero + '.');
}
function tap2pts(s) {
  const p = S.projet, u = [(s[0] - V.x) / V.z, (s[1] - V.y) / V.z];
  if (pts2.length % 2 === 0) { // point sur les cloisos : on s'accroche au sommet le plus proche
    let best = null, bd = 28;
    geomsProjet(p).forEach(x => x.g.forEach(w => { const q = CP.appliquer(p.T, w); const d = Math.hypot(q[0] * V.z + V.x - s[0], q[1] * V.z + V.y - s[1]); if (d < bd) { bd = d; best = w; } }));
    pts2.push(best || CP.inverser(p.T, u));
  } else pts2.push(u);
  if (pts2.length === 4) {
    const [w1, p1, w2, p2] = pts2;
    if (Math.hypot(w2[0] - w1[0], w2[1] - w1[1]) < 5) { toast('Les deux repères sont trop proches, recommencez.'); pts2 = []; }
    else { p.T = CP.calage2Points(p.T, w1, w2, p1, p2); if (p.plan?.verrou) { p.plan.verrou = false; toast('Calage fait (verrou de taille retiré).'); } else toast('Calage fait. Affinez avec Caler si besoin.'); sauver('cloisos', p); pts2 = []; outil = 'vue'; document.querySelectorAll('.tools button').forEach(b => b.classList.toggle('on', b.dataset.v === 'vue')); }
  }
  majHint(); dessiner();
}
function dessiner() {
  if (!cv || !S.projet) return;
  const p = S.projet, dpr = window.devicePixelRatio || 1, r = cv.getBoundingClientRect();
  if (cv.width !== Math.round(r.width * dpr) || cv.height !== Math.round(r.height * dpr)) { cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr); }
  const ctx = cv.getContext('2d'); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height);
  ctx.setTransform(dpr * V.z, 0, 0, dpr * V.z, dpr * V.x, dpr * V.y);
  if (planImg) { ctx.imageSmoothingQuality = 'high'; ctx.drawImage(planImg, 0, 0, planDims.w, planDims.h); ctx.strokeStyle = 'rgba(0,0,0,.25)'; ctx.lineWidth = 1 / V.z; ctx.strokeRect(0, 0, planDims.w, planDims.h); }
  const T = p.T, lw = 1 / V.z;
  if (p.brut) { ctx.strokeStyle = 'rgba(90,110,100,.55)'; ctx.lineWidth = 1.2 * lw; p.lignes.forEach(l => { if (l.mode === 'masque') return; ctx.beginPath(); l.pts.forEach((w, i) => { const u = CP.appliquer(T, w); i ? ctx.lineTo(u[0], u[1]) : ctx.moveTo(u[0], u[1]); }); ctx.stroke(); }); }
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  geomsProjet(p).forEach(({ l, g }) => {
    ctx.strokeStyle = l.mode === 'droit' || l.mode === 'manuel' ? '#e8461a' : '#1f6fd1'; ctx.lineWidth = 2.6 * lw; ctx.beginPath();
    g.forEach((w, i) => { const u = CP.appliquer(T, w); i ? ctx.lineTo(u[0], u[1]) : ctx.moveTo(u[0], u[1]); }); ctx.stroke();
    if (p.numeros) { const u = CP.appliquer(T, g[0]); ctx.font = `700 ${12 * lw}px system-ui,sans-serif`; ctx.fillStyle = '#fff'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 3 * lw; ctx.strokeText(l.numero, u[0] + 4 * lw, u[1] - 4 * lw); ctx.fillStyle = '#14211a'; ctx.fillText(l.numero, u[0] + 4 * lw, u[1] - 4 * lw); }
  });
  edDessiner(ctx, lw);
  pts2.forEach((q, i) => { const u = i % 2 === 0 ? CP.appliquer(T, q) : q; ctx.fillStyle = i % 2 === 0 ? '#e8461a' : '#173d2b'; ctx.beginPath(); ctx.arc(u[0], u[1], 7 * lw, 0, 7); ctx.fill(); ctx.fillStyle = '#fff'; ctx.font = `700 ${10 * lw}px system-ui`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(String((i >> 1) + 1), u[0], u[1]); ctx.textAlign = 'start'; ctx.textBaseline = 'alphabetic'; });
  majHint();
}

/* ================= ÉDITION DES CLOISOS ================= */
const ED = { sousOutil: 'select', modeSel: 'simple', ajoutSel: false, aimant: true, sel: [], trace: null, drag: null, pile: [], refaire: [] };
const edCle = it => it.lid + ':' + it.t + ':' + it.i;
function edAngle(l) { const p = S.projet; return p.parallele ? CP.angleParallelePour(l, domProjet(p)) : null; }
function edPoints(l) { return CP.pointsModifiables(l, edAngle(l)); }
function edVisibles() { return S.projet.lignes.filter(l => l.mode !== 'masque'); }
const ecran = w => { const u = CP.appliquer(S.projet.T, w); return [u[0] * V.z + V.x, u[1] * V.z + V.y]; };
const monde = sc => CP.inverser(S.projet.T, [(sc[0] - V.x) / V.z, (sc[1] - V.y) / V.z]);
function edFiger(l) { // la ligne devient « manuelle » : ses points actuels deviennent modifiables
  if (l.mode === 'manuel') return;
  l.manuel = edPoints(l); l.rendu = CP.renduDepuisMode(l.mode); l.mode = 'manuel'; l.ext = null;
}
function edAvant() { // pour Annuler
  ED.pile.push(JSON.stringify(nettoyer(S.projet.lignes))); if (ED.pile.length > 60) ED.pile.shift(); ED.refaire = [];
}
function edApres(structure) {
  const p = S.projet; p.lignes.forEach(l => { if (!l.analyse) l.analyse = CP.analyserLigne(l.pts && l.pts.length > 1 ? l.pts : l.manuel); });
  sauver('cloisos', p);
  if (structure) { const el = $('#lignes'); if (el) el.innerHTML = p.lignes.map(lgnHTML).join(''); }
  else ED.sel.map(x => x.lid).filter((v, i, a) => a.indexOf(v) === i).forEach(id => { const l = p.lignes.find(x => x.id === id); const el = l && document.querySelector(`.lgn[data-lid="${id}"]`); if (el) el.outerHTML = lgnHTML(l); });
  majStatsProjet(); majEd(); dessiner();
}
function edRestaurer(depuis, vers) {
  if (!depuis.length) return toast('Rien à ' + (depuis === ED.pile ? 'annuler' : 'rétablir') + '.');
  vers.push(JSON.stringify(nettoyer(S.projet.lignes)));
  S.projet.lignes = JSON.parse(depuis.pop()); S.projet.lignes.forEach(l => (l.analyse = CP.analyserLigne(l.pts && l.pts.length > 1 ? l.pts : l.manuel)));
  ED.sel = []; edApres(true);
}
function edToucher(sc, tactile) {
  const rP = tactile ? 24 : 12, rS = tactile ? 18 : 9; let best = null, bd = rP;
  edVisibles().forEach(l => edPoints(l).forEach((w, i) => { const q = ecran(w); const d = Math.hypot(q[0] - sc[0], q[1] - sc[1]); if (d < bd) { bd = d; best = { lid: l.id, t: 'p', i }; } }));
  if (best) return best;
  bd = rS;
  edVisibles().forEach(l => { const pts = edPoints(l).map(ecran); for (let i = 0; i < pts.length - 1; i++) {
    const [a, b] = [pts[i], pts[i + 1]], dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((sc[0] - a[0]) * dx + (sc[1] - a[1]) * dy) / L2));
    const d = Math.hypot(a[0] + t * dx - sc[0], a[1] + t * dy - sc[1]); if (d < bd) { bd = d; best = { lid: l.id, t: 's', i, f: t }; } } });
  return best;
}
function edElements(hit, mode) {
  const l = S.projet.lignes.find(x => x.id === hit.lid), n = edPoints(l).length;
  const P = () => Array.from({ length: n }, (_, i) => ({ lid: l.id, t: 'p', i })), Sg = () => Array.from({ length: n - 1 }, (_, i) => ({ lid: l.id, t: 's', i }));
  if (mode === 'ligne') return [...P(), ...Sg()];
  if (mode === 'points') return P();
  if (mode === 'segments') return Sg();
  return [{ lid: hit.lid, t: hit.t, i: hit.i }];
}
function edSelectionner(hit, e) {
  const mode = e.shiftKey ? 'ligne' : (e.ctrlKey || e.metaKey) ? (hit.t === 'p' ? 'points' : 'segments') : ED.modeSel;
  const els = edElements(hit, mode), ajout = ED.ajoutSel || e.altKey;
  if (!ajout) ED.sel = els;
  else { const cles = new Set(ED.sel.map(edCle)); const tous = els.every(x => cles.has(edCle(x)));
    ED.sel = tous ? ED.sel.filter(x => !els.some(y => edCle(y) === edCle(x))) : [...ED.sel, ...els.filter(x => !cles.has(edCle(x)))]; }
}
function edIndicesPoints() { // points concernés par la sélection, par ligne (les segments entraînent leurs 2 bouts)
  const m = new Map(); ED.sel.forEach(x => { if (!m.has(x.lid)) m.set(x.lid, new Set()); const s = m.get(x.lid); s.add(x.i); if (x.t === 's') s.add(x.i + 1); }); return m;
}
function edDown(e, sc) {
  const tactile = e.pointerType !== 'mouse';
  if (ED.sousOutil !== 'select') { ED.drag = null; return; }
  const hit = edToucher(sc, tactile);
  if (!hit) { ED.drag = null; return; }
  if (!ED.sel.some(x => edCle(x) === edCle(hit)) || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey || ED.ajoutSel || ED.modeSel !== 'simple') edSelectionner(hit, e);
  ED.drag = { w0: monde(sc), fait: false, hit }; majEd(); dessiner();
}
function edMove(sc) {
  const d = ED.drag; if (!d || !ED.sel.length) return;
  const p = S.projet;
  if (!d.fait) { edAvant(); d.fait = true; d.idx = edIndicesPoints(); d.orig = new Map(); d.idx.forEach((_, lid) => { const l = p.lignes.find(x => x.id === lid); edFiger(l); d.orig.set(lid, l.manuel.map(q => q.slice())); }); }
  let w = monde(sc), dx = w[0] - d.w0[0], dy = w[1] - d.w0[1];
  // aimant : un seul point déplacé s'accroche au point le plus proche d'un autre cloiso
  const seul = d.idx.size === 1 && [...d.idx.values()][0].size === 1;
  if (ED.aimant && seul) {
    const [lid] = d.idx.keys(), [i] = d.idx.get(lid); const o = d.orig.get(lid)[i]; const cible = [o[0] + dx, o[1] + dy], ce = ecran(cible);
    let best = null, bd = 14; edVisibles().forEach(l => { const pts = l.id === lid ? [] : edPoints(l); pts.forEach(q => { const qe = ecran(q); const dd = Math.hypot(qe[0] - ce[0], qe[1] - ce[1]); if (dd < bd) { bd = dd; best = q; } }); });
    if (best) { dx = best[0] - o[0]; dy = best[1] - o[1]; }
  }
  d.idx.forEach((ids, lid) => { const l = p.lignes.find(x => x.id === lid), o = d.orig.get(lid); ids.forEach(i => { l.manuel[i] = [o[i][0] + dx, o[i][1] + dy]; }); });
  dessiner();
}
function edUp(e, sc, tap) {
  const d = ED.drag; ED.drag = null;
  if (d && d.fait) { edApres(false); return; }
  if (!tap) return;
  if (ED.sousOutil === 'select') { if (!d && !ED.ajoutSel) { ED.sel = []; majEd(); dessiner(); } return; }
  if (ED.sousOutil === 'ajout') { const hit = edToucher(sc, e.pointerType !== 'mouse'); if (hit && hit.t === 's') edInserer(hit, sc); else toast('Touchez un segment de cloiso.'); return; }
  if (ED.sousOutil === 'ligne') {
    let w = monde(sc); const hit = edToucher(sc, e.pointerType !== 'mouse');
    if (hit && hit.t === 'p') w = edPoints(S.projet.lignes.find(x => x.id === hit.lid))[hit.i].slice(); // s'accroche à un point existant
    (ED.trace ||= []).push(w); majEd(); dessiner();
  }
}
function edDouble(sc) {
  if (ED.sousOutil === 'ligne') { if (ED.trace && ED.trace.length > 2) ED.trace.pop(); edAction('terminer'); return; }
  const hit = edToucher(sc, false); if (hit && hit.t === 's') edInserer(hit, sc);
}
function edInserer(hit, sc) {
  const l = S.projet.lignes.find(x => x.id === hit.lid); edAvant(); edFiger(l);
  const a = l.manuel[hit.i], b = l.manuel[hit.i + 1], f = hit.f ?? 0.5;
  l.manuel.splice(hit.i + 1, 0, [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]);
  ED.sel = [{ lid: l.id, t: 'p', i: hit.i + 1 }]; edApres(false);
}
function edNouveauNumero() { const n = S.projet.lignes.map(l => parseInt(l.numero, 10)).filter(x => !isNaN(x)); return String((n.length ? Math.max(...n) : 0) + 1); }
function edNouvelleLigne(pts, numero, rendu) {
  const p = S.projet; const l = { id: Math.max(-1, ...p.lignes.map(x => x.id)) + 1, numero: numero || edNouveauNumero(), obs: '', pts: pts.map(q => q.slice()), mode: 'manuel', manuel: pts.map(q => q.slice()), rendu: rendu || 'droite', ext: null };
  l.analyse = CP.analyserLigne(l.pts); p.lignes.push(l); return l;
}
function edLignesSel() { return [...new Set(ED.sel.map(x => x.lid))].map(id => S.projet.lignes.find(l => l.id === id)).filter(Boolean); }
function edAction(a) {
  const p = S.projet;
  if (a === 'annuler') return edRestaurer(ED.pile, ED.refaire);
  if (a === 'retablir') return edRestaurer(ED.refaire, ED.pile);
  if (a === 'aide') return edAide();
  if (a === 'deselect') { ED.sel = []; ED.trace = null; majEd(); dessiner(); return; }
  if (a === 'tout') { ED.sel = edVisibles().flatMap(l => edElements({ lid: l.id, t: 'p', i: 0 }, 'ligne')); majEd(); dessiner(); return; }
  if (a === 'terminer') {
    if (!ED.trace || ED.trace.length < 2) { toast('Posez au moins 2 points.'); return; }
    edAvant(); const l = edNouvelleLigne(ED.trace); ED.trace = null; ED.sousOutil = 'select'; ED.sel = edElements({ lid: l.id }, 'ligne'); edApres(true); majHint();
    toast('Cloiso ' + l.numero + ' ajouté.'); return;
  }
  if (!ED.sel.length) { toast('Sélectionnez d\'abord un point, un segment ou une ligne.'); return; }
  const lignes = edLignesSel(), idx = edIndicesPoints();
  if (['droite', 'courbe', 'lisse'].includes(a)) { edAvant(); lignes.forEach(l => { edFiger(l); l.rendu = a; }); edApres(false); return; }
  if (a === 'redresser') {
    edAvant();
    lignes.forEach(l => { edFiger(l); const ids = [...idx.get(l.id)].sort((x, y) => x - y); const n = l.manuel.length;
      if (ids.length >= n || ids.length < 2) { const an = CP.analyserLigne(l.manuel.length > 2 ? l.manuel : l.manuel); l.manuel = an.droite.map(q => q.slice()); }
      else { const i0 = ids[0], i1 = ids[ids.length - 1]; l.manuel.splice(i0 + 1, i1 - i0 - 1); }
      l.rendu = 'droite'; });
    ED.sel = lignes.flatMap(l => edElements({ lid: l.id }, 'ligne')); edApres(false); return;
  }
  if (a === 'supprimer') {
    edAvant(); let structure = false;
    lignes.forEach(l => { edFiger(l); const n = l.manuel.length; const pts = new Set(ED.sel.filter(x => x.lid === l.id && x.t === 'p').map(x => x.i));
      const segs = new Set(ED.sel.filter(x => x.lid === l.id && x.t === 's').map(x => x.i));
      if (pts.size >= n || (pts.size === 0 && segs.size >= n - 1)) { p.lignes.splice(p.lignes.indexOf(l), 1); structure = true; return; }
      if (pts.size) { l.manuel = l.manuel.filter((_, i) => !pts.has(i)); if (l.manuel.length < 2) { p.lignes.splice(p.lignes.indexOf(l), 1); structure = true; } return; }
      // segments retirés : la ligne est coupée en morceaux
      const morceaux = []; let cur = [l.manuel[0]];
      for (let i = 0; i < n - 1; i++) { if (segs.has(i)) { morceaux.push(cur); cur = [l.manuel[i + 1]]; } else cur.push(l.manuel[i + 1]); }
      morceaux.push(cur); const ok = morceaux.filter(m => m.length >= 2);
      if (!ok.length) { p.lignes.splice(p.lignes.indexOf(l), 1); structure = true; return; }
      l.manuel = ok[0]; ok.slice(1).forEach((m, k) => edNouvelleLigne(m, l.numero + String.fromCharCode(98 + k), l.rendu)); structure = true; });
    ED.sel = []; edApres(structure); return;
  }
  if (a === 'couper') {
    const pt = ED.sel.filter(x => x.t === 'p'); if (pt.length !== 1) return toast('Sélectionnez un seul point, à l\'intérieur du cloiso.');
    const l = p.lignes.find(x => x.id === pt[0].lid); const i = pt[0].i; edAvant(); edFiger(l);
    if (i <= 0 || i >= l.manuel.length - 1) return toast('Ce point est déjà un bout du cloiso.');
    const reste = l.manuel.slice(i); l.manuel = l.manuel.slice(0, i + 1); const n = edNouvelleLigne(reste, l.numero + 'b', l.rendu);
    ED.sel = []; edApres(true); toast('Cloiso ' + l.numero + ' coupé en ' + l.numero + ' et ' + n.numero + '.'); return;
  }
  if (a === 'relier') {
    const pt = ED.sel.filter(x => x.t === 'p'); const ls = [...new Set(pt.map(x => x.lid))];
    if (pt.length !== 2 || ls.length !== 2) return toast('Sélectionnez 2 bouts de 2 cloisos différents (Alt+clic ou « Ajouter à la sélection »).');
    const [A, B] = ls.map(id => p.lignes.find(x => x.id === id)); edAvant(); edFiger(A); edFiger(B);
    const ia = pt.find(x => x.lid === A.id).i, ib = pt.find(x => x.lid === B.id).i;
    if (!(ia === 0 || ia === A.manuel.length - 1) || !(ib === 0 || ib === B.manuel.length - 1)) { ED.pile.pop(); return toast('Les deux points doivent être des bouts de cloiso.'); }
    const a1 = ia === 0 ? A.manuel.slice().reverse() : A.manuel, b1 = ib === 0 ? B.manuel : B.manuel.slice().reverse();
    const meme = Math.hypot(a1[a1.length - 1][0] - b1[0][0], a1[a1.length - 1][1] - b1[0][1]) < 0.01;
    A.manuel = [...a1, ...(meme ? b1.slice(1) : b1)]; p.lignes.splice(p.lignes.indexOf(B), 1);
    ED.sel = edElements({ lid: A.id }, 'ligne'); edApres(true); toast('Cloisos ' + A.numero + ' et ' + B.numero + ' reliés.'); return;
  }
  if (a === 'raccorder') {
    if (!planImg) return toast('Ajoutez d\'abord le plan vierge.');
    edAvant(); raccorderProjet(lignes.map(l => l.id));
    lignes.forEach(l => { if (l.mode === 'manuel' && l.ext) { l.manuel = CP.prolonger(l.manuel, l.ext); l.ext = null; } });
    ED.sel = []; edApres(true); return;
  }
  if (a.startsWith('dep')) { // flèches : déplacer la sélection de 0,5 m (5 m avec Maj)
    const [, dir, pas] = a.split(':'); const m = Number(pas) || 0.5; const v = { g: [-m, 0], d: [m, 0], h: [0, m], b: [0, -m] }[dir];
    edAvant(); idx.forEach((ids, lid) => { const l = p.lignes.find(x => x.id === lid); edFiger(l); ids.forEach(i => { l.manuel[i] = [l.manuel[i][0] + v[0], l.manuel[i][1] + v[1]]; }); }); edApres(false);
  }
}
function edResume() {
  if (ED.sousOutil === 'ligne') return ED.trace ? ED.trace.length + ' point(s) posé(s) pour la nouvelle ligne' : 'Nouvelle ligne : touchez le plan pour poser le premier point';
  if (!ED.sel.length) return 'Rien de sélectionné';
  const np = ED.sel.filter(x => x.t === 'p').length, ns = ED.sel.length - np, ls = edLignesSel();
  return [np ? np + ' point' + (np > 1 ? 's' : '') : '', ns ? ns + ' segment' + (ns > 1 ? 's' : '') : ''].filter(Boolean).join(' + ') + ' · cloiso' + (ls.length > 1 ? 's ' : ' ') + ls.map(l => l.numero).join(', ');
}
function edPanelHTML() {
  const b = (v, t, act = 'ed', on = false, k = '') => `<button data-act="${act}" data-v="${v}" class="${on ? 'on' : ''}" title="${esc(k)}">${t}</button>`;
  return `<div class="row" style="justify-content:space-between"><b>Modifier les cloisos</b><button class="btn" data-act="ed" data-v="aide" style="min-height:36px">? Aide et raccourcis</button></div>
  <div class="etat" id="edEtat">${esc(edResume())}</div>
  <div class="lab">Outil</div><div class="eg">${b('select', 'Sélection', 'edOutil', ED.sousOutil === 'select', 'S')}${b('ajout', '+ Point', 'edOutil', ED.sousOutil === 'ajout', 'A')}${b('ligne', '+ Ligne', 'edOutil', ED.sousOutil === 'ligne', 'N')}${ED.sousOutil === 'ligne' ? b('terminer', 'Terminer', 'ed', false, 'Entrée') : b('deselect', 'Désélect.', 'ed', false, 'Échap')}</div>
  <div class="lab">Un appui sélectionne</div><div class="eg">${b('simple', 'Point / segment', 'edSel', ED.modeSel === 'simple', 'clic')}${b('points', 'Tous les points', 'edSel', ED.modeSel === 'points', 'Ctrl+clic sur un point')}${b('segments', 'Tous les segments', 'edSel', ED.modeSel === 'segments', 'Ctrl+clic sur un segment')}${b('ligne', 'Ligne entière', 'edSel', ED.modeSel === 'ligne', 'Maj+clic')}</div>
  <div class="row"><label class="check"><input type="checkbox" data-act="edAjout" ${ED.ajoutSel ? 'checked' : ''}> Ajouter à la sélection <span class="muted small">(Alt+clic)</span></label><label class="check"><input type="checkbox" data-act="edAimant" ${ED.aimant ? 'checked' : ''}> Aimant</label></div>
  <div class="lab">Tracé de la sélection</div><div class="eg">${b('redresser', 'Redresser', 'ed', false, 'R')}${b('droite', 'Segments droits', 'ed', false, 'D')}${b('courbe', 'Courbe', 'ed', false, 'C')}${b('lisse', 'Lisse', 'ed', false, 'L')}</div>
  <div class="lab">Actions</div><div class="eg">${b('couper', 'Couper ici', 'ed', false, 'X')}${b('relier', 'Relier', 'ed', false, 'J')}${b('raccorder', 'Raccorder', 'ed', false, 'K')}${b('supprimer', 'Supprimer', 'ed', false, 'Suppr')}</div>
  <div class="eg" style="grid-template-columns:repeat(2,minmax(0,1fr))">${`<button data-act="ed" data-v="annuler" ${ED.pile.length ? '' : 'disabled'} title="Ctrl+Z">↶ Annuler</button><button data-act="ed" data-v="retablir" ${ED.refaire.length ? '' : 'disabled'} title="Ctrl+Y">↷ Rétablir</button>`}</div>`;
}
function majEd() { const el = $('#edPanel'); if (el && outil === 'edit') el.innerHTML = edPanelHTML(); }
function edAide() {
  const L = [['Clic / appui', 'Sélectionne le point ou le segment touché'], ['Ctrl + clic', 'Sur un point : tous les points du cloiso. Sur un segment : tous ses segments'], ['Maj + clic', 'Le cloiso entier (points et segments)'], ['Alt + clic', 'Ajoute à la sélection (ou retire)'],
    ['Glisser', 'Déplace la sélection (l\'aimant colle un point au cloiso voisin)'], ['Double-clic sur un segment', 'Ajoute un point'], ['A', 'Outil « + Point »'], ['N', 'Outil « + Ligne » (Entrée ou double-clic pour terminer)'], ['S', 'Outil Sélection'],
    ['R', 'Redresser : tout droit entre les points sélectionnés (le cloiso entier si tout est sélectionné)'], ['D / C / L', 'Tracé en segments droits / courbe qui passe par les points / lisse aux coins arrondis'],
    ['X', 'Couper le cloiso au point sélectionné'], ['J', 'Relier 2 bouts de 2 cloisos'], ['K', 'Raccorder la sélection aux limites du plan'], ['Suppr', 'Supprimer : points, segments (coupe le cloiso) ou cloiso entier'],
    ['Flèches', 'Déplacer la sélection de 0,5 m (5 m avec Maj)'], ['Ctrl + Z / Ctrl + Y', 'Annuler / rétablir'], ['Ctrl + A', 'Tout sélectionner'], ['Échap', 'Tout désélectionner, abandonner la ligne en cours'], ['?', 'Cette aide']];
  const m = document.createElement('div'); m.className = 'modal';
  m.innerHTML = `<div class="card" role="dialog" aria-modal="true" style="max-width:560px;max-height:86vh;overflow:auto"><h3 style="margin-top:0">Modifier les cloisos : raccourcis</h3>
  <table class="aide">${L.map(([k, t]) => `<tr><td style="width:40%">${k.split(' / ').map(x => x.split(' + ').map(y => `<kbd>${esc(y)}</kbd>`).join(' + ')).join(' / ')}</td><td>${esc(t)}</td></tr>`).join('')}</table>
  <p class="small muted">Sur téléphone, les boutons du panneau font la même chose : « Un appui sélectionne » remplace Ctrl et Maj, la case « Ajouter à la sélection » remplace Alt. Deux doigts : zoomer et déplacer la vue.</p>
  <div class="row" style="justify-content:flex-end"><button class="btn pri" data-r="1">Fermer</button></div></div>`;
  m.addEventListener('click', e => { if (e.target.closest('[data-r]') || e.target === m) m.remove(); });
  $('#layer').appendChild(m);
}
function edDessiner(ctx, lw) {
  if (outil !== 'edit') return;
  const p = S.projet, T = p.T, cles = new Set(ED.sel.map(edCle));
  edVisibles().forEach(l => {
    const pts = edPoints(l).map(w => CP.appliquer(T, w));
    if (l.mode === 'manuel' && l.rendu !== 'droite') { ctx.setLineDash([4 * lw, 4 * lw]); ctx.strokeStyle = 'rgba(20,33,26,.45)'; ctx.lineWidth = 1 * lw; ctx.beginPath(); pts.forEach((u, i) => i ? ctx.lineTo(u[0], u[1]) : ctx.moveTo(u[0], u[1])); ctx.stroke(); ctx.setLineDash([]); }
    for (let i = 0; i < pts.length - 1; i++) if (cles.has(l.id + ':s:' + i)) { ctx.strokeStyle = 'rgba(255,184,0,.9)'; ctx.lineWidth = 7 * lw; ctx.beginPath(); ctx.moveTo(pts[i][0], pts[i][1]); ctx.lineTo(pts[i + 1][0], pts[i + 1][1]); ctx.stroke(); }
    pts.forEach((u, i) => { const on = cles.has(l.id + ':p:' + i); const r = (on ? 6 : 4) * lw;
      ctx.fillStyle = on ? '#ffb800' : '#ffffff'; ctx.strokeStyle = '#14211a'; ctx.lineWidth = 1.5 * lw; ctx.beginPath(); ctx.rect(u[0] - r, u[1] - r, 2 * r, 2 * r); ctx.fill(); ctx.stroke(); });
  });
  if (ED.trace && ED.trace.length) { const u = ED.trace.map(w => CP.appliquer(T, w)); ctx.strokeStyle = '#1f6fd1'; ctx.lineWidth = 2.4 * lw; ctx.setLineDash([6 * lw, 4 * lw]); ctx.beginPath(); u.forEach((q, i) => i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1])); ctx.stroke(); ctx.setLineDash([]);
    u.forEach(q => { ctx.fillStyle = '#1f6fd1'; ctx.beginPath(); ctx.arc(q[0], q[1], 4.5 * lw, 0, 7); ctx.fill(); }); }
  const et = $('#edEtat'); if (et) et.textContent = edResume();
}
document.addEventListener('keydown', e => {
  if (S.vue !== 'projet' || outil !== 'edit' || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || $('.modal')) return;
  const k = e.key, ctrl = e.ctrlKey || e.metaKey; let fait = true;
  if (ctrl && (k === 'z' || k === 'Z') && !e.shiftKey) edAction('annuler');
  else if (ctrl && (k === 'y' || k === 'Y' || ((k === 'z' || k === 'Z') && e.shiftKey))) edAction('retablir');
  else if (ctrl && (k === 'a' || k === 'A')) edAction('tout');
  else if (ctrl) fait = false;
  else if (k === 'Delete' || k === 'Backspace') edAction('supprimer');
  else if (k === 'Escape') { if (ED.sousOutil === 'ligne' && ED.trace) { ED.trace = null; majEd(); dessiner(); } else edAction('deselect'); }
  else if (k === 'Enter') { if (ED.sousOutil === 'ligne') edAction('terminer'); else fait = false; }
  else if (k === 'ArrowLeft' || k === 'ArrowRight' || k === 'ArrowUp' || k === 'ArrowDown') edAction('dep:' + { ArrowLeft: 'g', ArrowRight: 'd', ArrowUp: 'h', ArrowDown: 'b' }[k] + ':' + (e.shiftKey ? 5 : 0.5));
  else if (k === '?' || k === 'h' || k === 'H') edAide();
  else { const m = { r: 'redresser', d: 'droite', c: 'courbe', l: 'lisse', x: 'couper', j: 'relier', k: 'raccorder' }[k.toLowerCase()];
    const o = { a: 'ajout', n: 'ligne', s: 'select' }[k.toLowerCase()];
    if (m) edAction(m); else if (o) { ED.sousOutil = o; if (o !== 'ligne') ED.trace = null; majEd(); majHint(); dessiner(); } else fait = false; }
  if (fait) e.preventDefault();
});

function centreCloisosU(p) { const b = boiteMonde(p); return CP.appliquer(p.T, [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2]); }
function nudge(v) {
  const p = S.projet, T = p.T, step = 3 / V.z;
  const autour = (ds, da) => { const c = centreCloisosU(p), co = Math.cos(da), si = Math.sin(da), dx = T.tx - c[0], dy = T.ty - c[1]; T.s *= ds; T.rot += da; T.tx = c[0] + ds * (co * dx - si * dy); T.ty = c[1] + ds * (si * dx + co * dy); };
  if (v === 'g') T.tx -= step; if (v === 'd') T.tx += step; if (v === 'h') T.ty -= step; if (v === 'b') T.ty += step;
  if (v === 'rg') autour(1, -0.2 * Math.PI / 180); if (v === 'rd') autour(1, 0.2 * Math.PI / 180);
  if (v === 's-' || v === 's+') { if (p.plan?.verrou) { toast('Taille verrouillée par l\'échelle'); return; } autour(v === 's+' ? 1.004 : 1 / 1.004, 0); }
  sauver('cloisos', p); dessiner();
}
async function choisirPlan() {
  const f = await choisirFichier('application/pdf,image/*,.pdf');
  if (!f) return;
  const p = S.projet; const type = /pdf/i.test(f.type) || /\.pdf$/i.test(f.name) ? 'pdf' : 'image';
  const fid = uid('p'); await DB.put('fichiers', { id: fid, nom: f.name, blob: f, cree: Date.now() });
  if (p.plan?.fichierId) DB.del('fichiers', p.plan.fichierId).catch(() => {});
  const m = f.name.match(/1\s*[:/]\s*(\d{3,6})/);
  p.plan = { fichierId: fid, type, nomFichier: f.name, page: 1, nbPages: 1, den: m ? +m[1] : null, verrou: false };
  p.T = null; await chargerPlan(p);
  // une page par parcelle : on cherche la page dont le texte… (plans scannés : pas de texte) → l'utilisateur choisit la page
  initT(p); sauver('cloisos', p); vueProjet(); ajusterVue();
  toast(type === 'pdf' && p.plan.nbPages > 1 ? 'Plan chargé : choisissez la page de la parcelle.' : 'Plan chargé. Calez les cloisos dessus.');
}
async function exportPDF() {
  const p = S.projet; if (!p.plan || !planDims) return;
  try {
    toast('Préparation du PDF…'); await chargerScript('lib/pdf-lib.js');
    const { PDFDocument, rgb, StandardFonts } = PDFLib;
    const rec = await DB.get('fichiers', p.plan.fichierId);
    const out = await PDFDocument.create(); let page, toPdf;
    if (p.plan.type === 'pdf') {
      const src = await PDFDocument.load(await rec.blob.arrayBuffer(), { ignoreEncryption: true });
      [page] = await out.copyPages(src, [p.plan.page - 1]); out.addPage(page);
      const mb = page.getMediaBox(); const rot = (page.getRotation().angle || 0) % 360;
      if (rot) toast('Page tournée dans le PDF : vérifiez le résultat.');
      toPdf = u => [mb.x + u[0], mb.y + mb.height - u[1]];
    } else {
      const bytes = new Uint8Array(await rec.blob.arrayBuffer());
      const img = /png/i.test(rec.blob.type) || /\.png$/i.test(rec.nom) ? await out.embedPng(bytes) : await out.embedJpg(bytes);
      const k = 72 / 150; page = out.addPage([planDims.w * k, planDims.h * k]); page.drawImage(img, { x: 0, y: 0, width: planDims.w * k, height: planDims.h * k });
      toPdf = u => [u[0] * k, (planDims.h - u[1]) * k];
    }
    const font = await out.embedFont(StandardFonts.HelveticaBold);
    const col = rgb(0.86, 0.2, 0.06);
    geomsProjet(p).forEach(({ l, g }) => {
      for (let i = 0; i < g.length - 1; i++) { const a = toPdf(CP.appliquer(p.T, g[i])), b = toPdf(CP.appliquer(p.T, g[i + 1])); page.drawLine({ start: { x: a[0], y: a[1] }, end: { x: b[0], y: b[1] }, thickness: 1.3, color: col, lineCap: 1 }); }
      if (p.numeros) { const a = toPdf(CP.appliquer(p.T, g[0])); page.drawText(String(l.numero), { x: a[0] + 2, y: a[1] + 2, size: 6.5, font, color: rgb(0.08, 0.13, 0.1) }); }
    });
    const nom = `Cloisos_${nomFichierSur(p.foret)}_${nomFichierSur(p.parcelle) || 'parcelle'}.pdf`.replace(/_+/g, '_');
    out.setTitle('Cloisos parcelle ' + (p.parcelle || '')); out.setProducer('Fieldrop ' + VERSION);
    await telecharger(nom, new Blob([await out.save()], { type: 'application/pdf' }));
  } catch (e) { toast('Export PDF impossible : ' + e.message); }
}
async function exportSHP() {
  const p = S.projet;
  try {
    const lignes = geomsProjet(p).map(({ l, g }) => ({ numero: l.numero, mode: l.mode, pts: g }));
    if (!lignes.length) return toast('Aucun cloiso à exporter');
    const f = CP.ecrireSHP(lignes, p.prj); const base = `cloisos_${nomFichierSur(p.parcelle) || 'parcelle'}_redresses`;
    const z = new JSZip(); ['shp', 'shx', 'dbf', 'prj', 'cpg'].forEach(k => z.file(base + '.' + k, f[k]));
    await telecharger(base + '.zip', await z.generateAsync({ type: 'blob' }));
  } catch (e) { toast('Export SHP impossible : ' + e.message); }
}
function raccorderProjet(cibles) {
  const p = S.projet; if (!planImg) return toast('Ajoutez d\'abord le plan vierge.');
  const Wd = planImg.width, Hd = planImg.height, data = planImg.getContext('2d').getImageData(0, 0, Wd, Hd).data;
  const sombre = (x, y) => { if (x < 0 || y < 0 || x >= Wd || y >= Hd) return false; const i = (y * Wd + x) * 4; return 0.3 * data[i] + 0.59 * data[i + 1] + 0.11 * data[i + 2] < 150; };
  const estSombre = w => { const u = CP.appliquer(p.T, w); const x = Math.round(u[0] * planK), y = Math.round(u[1] * planK); return sombre(x, y) || sombre(x + 1, y) || sombre(x, y + 1); };
  const dom = domProjet(p);
  const items = p.lignes.map(l => ({ id: l.id, g: CP.geometrieBase(l, p.parallele ? CP.angleParallelePour(l, dom) : null) })).filter(x => x.g);
  const res = CP.raccorder(items, estSombre, { maxM: 40, backM: 8, pas: 0.25, cibles });
  let n = 0; p.lignes.forEach(l => { if (cibles && !cibles.includes(l.id)) return; l.ext = res[l.id] || null; if (l.ext && (l.ext[0] || l.ext[1])) n++; });
  if (cibles) { toast(n + ' cloiso(s) raccordé(s).'); return; }
  sauver('cloisos', p); vueProjet(); dessiner(); majStatsProjet();
  toast(n + ' cloisos raccordés. Vérifiez les bouts, et passez un cloiso en Masqué si besoin.');
}
function menuProjet() {
  const m = document.createElement('div'); m.className = 'modal';
  m.innerHTML = `<div class="card" role="dialog" aria-modal="true"><h3 style="margin-top:0">Projet cloisos</h3><div class="list">
  <button class="btn" data-m="modesConseilles">Remettre les modes conseillés</button><button class="btn" data-m="recaler">Recommencer le calage</button><button class="btn danger" data-m="supprimer">Supprimer le projet</button><button class="btn" data-m="">Fermer</button></div></div>`;
  m.addEventListener('click', async e => {
    const b = e.target.closest('[data-m]'); if (!b && e.target !== m) return; m.remove(); const a = b?.dataset.m; const p = S.projet;
    if (a === 'modesConseilles') { p.lignes.forEach(l => (l.mode = l.analyse.modeConseille)); sauver('cloisos', p); vueProjet(); ajusterVue(); }
    if (a === 'recaler') { p.T = null; initT(p); sauver('cloisos', p); ajusterVue(); }
    if (a === 'supprimer' && await confirmer('Supprimer ce projet ?', 'Les cloisos et le plan de ce projet seront effacés de cet appareil.', 'Supprimer')) {
      if (p.plan?.fichierId) DB.del('fichiers', p.plan.fichierId).catch(() => {});
      await supprimer('cloisos', p.id); S.cloisos = S.cloisos.filter(x => x.id !== p.id); S.projet = null; go('cloisos');
    }
  });
  $('#layer').appendChild(m);
}

/* ================= INVENTAIRE EN PLEIN ================= */
const icoInv = `<svg viewBox="0 0 120 120" aria-hidden="true"><g fill="none" stroke="var(--soft)" stroke-width="7"><circle cx="82" cy="82" r="40"/><circle cx="82" cy="82" r="24"/></g><circle cx="82" cy="82" r="9" fill="var(--forest)"/><g fill="var(--paint)"><circle cx="40" cy="96" r="6"/><circle cx="58" cy="60" r="6"/><circle cx="104" cy="44" r="6"/></g></svg>`;
const titreInv = inv => inv.parcelle ? 'Parcelle ' + inv.parcelle : 'Inventaire';
const nbInv = inv => inv.tiges.reduce((a, t) => a + INV.nbTiges(t), 0);
const libTige = t => `${t.e} ${t.d}${INV.nbTiges(t) > 1 ? ' ×' + INV.nbTiges(t) : ''}`;
const stopInv = () => { GPS.stop(); $('#lastbar')?.remove(); };

/* GPS : suivi de position pendant la saisie, la tige prend la dernière position connue (moins de 2 min) */
const GPS = {
  id: null, pos: null, err: '',
  start() { if (this.id !== null || !navigator.geolocation) { if (!navigator.geolocation) this.err = 'GPS indisponible'; return; }
    this.err = ''; this.id = navigator.geolocation.watchPosition(p => { this.pos = { lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy, t: Date.now() }; this.err = ''; majGps(); },
      e => { this.err = e.code === 1 ? 'GPS refusé' : 'GPS en attente'; majGps(); }, { enableHighAccuracy: true, maximumAge: 10000, timeout: 60000 }); },
  stop() { if (this.id !== null) navigator.geolocation.clearWatch(this.id); this.id = null; },
  courant() { const p = this.pos; return p && Date.now() - p.t < 120000 ? [+p.lat.toFixed(6), +p.lon.toFixed(6), Math.round(p.acc)] : undefined; }
};
function majGps() {
  if (S.vue === 'lot' && LC.gps && LC.cv) lcDessiner();
  const el = $('#gpsEtat'); if (!el) return;
  const c = S.inv?.gps ? GPS.courant() : null;
  el.className = 'gps' + (c ? ' ok' : ''); el.textContent = !S.inv?.gps ? 'GPS coupé' : c ? 'GPS ±' + c[2] + ' m' : (GPS.err || 'GPS…');
}

function vueInventaires() {
  barre('Inventaire en plein', S.inventaires.length + ' inventaire' + (S.inventaires.length > 1 ? 's' : ''), true);
  const is = S.inventaires.slice().sort(CP.comparerFiches);
  let html = `<div class="row" style="justify-content:flex-end"><button class="btn" data-act="recevoir">Recevoir</button></div>`;
  if (!is.length) html += `<div class="empty"><svg viewBox="0 0 120 80"><g fill="none" stroke="var(--line)" stroke-width="5"><circle cx="60" cy="40" r="30"/><circle cx="60" cy="40" r="16"/></g><circle cx="60" cy="40" r="6" fill="var(--paint)"/></svg>Aucun inventaire.<br>Touchez <b>+</b> pour inventorier une parcelle tige par tige (essence, diamètre), seul ou à partir d'une fiche relascopique.</div>`;
  let grp = null; html += '<div class="list">';
  is.forEach(inv => {
    const g = (inv.foret || 'Sans forêt').trim();
    if (g !== grp) { grp = g; html += `<div class="grp">${esc(g)}</div>`; }
    const t = INV.tableau(inv, 'ess');
    html += `<button class="item" data-act="i:ouvrir" data-id="${esc(inv.id)}"><span class="t"><b>${esc(titreInv(inv))}</b><span class="pill">${esc(inv.date ? inv.date.split('-').reverse().join('/') : 'sans date')}</span><span class="pill">${fmt(t.nbTiges, 0)} tige${t.nbTiges > 1 ? 's' : ''}</span>${inv.ficheId && S.fiches.some(f => f.id === inv.ficheId) ? '<span class="pill">fiche liée</span>' : ''}</span><span class="k">${fmt(t.total.v, 1)} <small class="muted">m³</small></span></button>`;
  });
  html += '</div><button class="fab" data-act="i:nouveau" aria-label="Nouvel inventaire">+</button>';
  $('#app').innerHTML = html;
}
function nouvelInventaireDialogue() {
  if (!S.fiches.length) return creerInventaire(null);
  const fs = S.fiches.slice().sort(CP.comparerFiches);
  const m = document.createElement('div'); m.className = 'modal';
  m.innerHTML = `<div class="card" role="dialog" aria-modal="true" style="max-height:88vh;overflow:auto"><h3 style="margin-top:0">Nouvel inventaire</h3>
  <p class="small muted">À partir d'une fiche relascopique : forêt, parcelle et surface sont reprises et les deux restent liées (comparaison du G/ha, report du martelage).</p>
  <div class="list"><button class="btn pri" data-m="">Inventaire vierge</button>${fs.map(f => `<button class="btn choix" data-m="${esc(f.id)}"><span class="t">${esc(f.foret || '')} · Parcelle ${esc(f.parcelle || '?')}</span><span class="muted small d">${esc(f.date ? f.date.split('-').reverse().join('/') : '')}</span></button>`).join('')}
  <button class="btn" data-m="x">Annuler</button></div></div>`;
  m.addEventListener('click', e => { const b = e.target.closest('[data-m]'); if (!b && e.target !== m) return; m.remove(); if (!b || b.dataset.m === 'x') return; creerInventaire(S.fiches.find(f => f.id === b.dataset.m) || null); });
  $('#layer').appendChild(m);
}
async function creerInventaire(fiche) {
  const inv = INV.nouvelInventaire(fiche);
  if (!fiche) { const last = S.inventaires.slice().sort((x, y) => y.modifie - x.modifie)[0]; if (last) { inv.foret = last.foret; inv.essences = last.essences.slice(); inv.essPerso = JSON.parse(JSON.stringify(last.essPerso)); inv.calcul = JSON.parse(JSON.stringify(last.calcul)); } }
  S.inventaires.push(inv); await DB.put('inventaires', nettoyer(inv)); Sync.plusTard();
  ouvrirInventaire(inv.id, 'param'); S.invParam = 'entete'; S.invParamDepuis = 'menu'; panelInv(); // on commence par l'en-tête, « Valider » mène à l'accueil
  if (!fiche) setTimeout(() => document.querySelector('[data-ichamp="parcelle"]')?.focus(), 50);
}
function ouvrirInventaire(id, onglet = 'menu') {
  S.inv = S.inventaires.find(i => i.id === id); if (!S.inv) return;
  S.invOnglet = onglet; S.invParam = null; S.invDerniere = null; S.invTout = false; S.invSynth.vue = null;
  S.invSaisie = { etape: 'ess', b: null, editId: null, depuis: 'saisie', retourRecap: false };
  S.invDest = ''; S.invUG = '';
  S.vue = 'inventaire'; window.scrollTo(0, 0); vueInventaire();
  if (S.inv.gps) GPS.start();
}
const ECRANS_INV = { menu: '', saisie: 'Saisie', tiges: 'Tiges', synthese: 'Synthèses', param: 'Paramètres', carte: 'Carte des tiges' };
const NOMS_PARAM = { entete: 'En-tête de la parcelle', volume: 'Calcul du volume', saisie: 'Saisie', essences: 'Essences', exports: 'Exports et partage' };
function vueInventaire() { $('#app').innerHTML = `<div id="ipanel"></div>`; panelInv(); }
/* Barre du haut : nom de la parcelle + écran en cours ; la flèche revient toujours d'un écran */
function majBarreInv() {
  const inv = S.inv, k = S.invOnglet;
  let sous = k === 'menu' ? inv.foret : ECRANS_INV[k];
  if (k === 'param' && S.invParam) sous += ' · ' + NOMS_PARAM[S.invParam];
  if (k === 'synthese' && S.invSynth.vue) sous += ' · ' + INV.AXES.find(a => a[0] === S.invSynth.vue)[1];
  const globe = k === 'synthese' && !S.invSynth.vue ? `<button data-act="i:onglet" data-v="carte" aria-label="Carte des tiges" title="Carte des tiges" class="globe"><svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9.5"/><path d="M2.5 12h19M12 2.5c2.8 2.6 4.2 5.8 4.2 9.5s-1.4 6.9-4.2 9.5c-2.8-2.6-4.2-5.8-4.2-9.5S9.2 5.1 12 2.5z"/></svg></button>` : '';
  barre(titreInv(inv), sous, true, globe);
}
function panelInv() {
  const el = $('#ipanel'); if (!el) return;
  if (S.invOnglet !== 'carte' && carteInv) { carteInv.remove(); carteInv = null; }
  majBarreInv();
  ({ menu: panelMenuInv, saisie: panelSaisie, tiges: panelTiges, synthese: panelSynthInv, param: panelParamInv, carte: panelCarteInv })[S.invOnglet](el);
  majBarreActions();
}
/* Retour (flèche du haut) : un écran en arrière ; depuis l'accueil de la parcelle, retour à la liste des inventaires */
function retourInv() {
  const Z = S.invSaisie, k = S.invOnglet;
  if (k === 'saisie' && Z.etape === 'recap') { if (Z.editId) { allerOnglet(Z.depuis); return true; } Z.etape = 'diam'; panelInv(); return true; }
  if (k === 'saisie' && Z.etape !== 'ess') { Z.etape = Z.retourRecap ? 'recap' : 'ess'; Z.retourRecap = false; panelInv(); return true; }
  if (k === 'synthese' && S.invSynth.vue) { S.invSynth.vue = null; panelInv(); window.scrollTo(0, 0); return true; }
  if (k === 'param' && S.invParam) { if (S.invParamDepuis !== 'liste') { allerOnglet(S.invParamDepuis || 'menu'); return true; } S.invParam = null; panelInv(); window.scrollTo(0, 0); return true; }
  if (k === 'carte') { allerOnglet('synthese'); return true; }
  if (k !== 'menu') { allerOnglet('menu'); return true; }
  return false;
}
function allerOnglet(k) {
  S.invOnglet = k; S.invSynth.vue = null; S.invParam = null;
  if (k === 'saisie' || S.invSaisie.editId) S.invSaisie = { etape: 'ess', b: null, editId: null, depuis: 'saisie', retourRecap: false };
  panelInv(); window.scrollTo(0, 0);
}
/* Accueil de la parcelle : 4 gros boutons */
function panelMenuInv(el) {
  const inv = S.inv, t = INV.tableau(inv, 'ess').total;
  const ico = {
    saisie: '<svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="17" fill="none" stroke="currentColor" stroke-width="3.5"/><circle cx="24" cy="24" r="8" fill="none" stroke="currentColor" stroke-width="3.5"/><path d="M24 2v8M24 38v8M2 24h8M38 24h8" stroke="currentColor" stroke-width="3.5" stroke-linecap="round"/></svg>',
    tiges: '<svg viewBox="0 0 48 48" aria-hidden="true"><g stroke="currentColor" stroke-width="3.5" stroke-linecap="round"><path d="M17 12h24M17 24h24M17 36h24"/></g><g fill="currentColor"><circle cx="8" cy="12" r="3"/><circle cx="8" cy="24" r="3"/><circle cx="8" cy="36" r="3"/></g></svg>',
    synthese: '<svg viewBox="0 0 48 48" aria-hidden="true"><g fill="currentColor"><rect x="6" y="26" width="8" height="16" rx="2"/><rect x="20" y="16" width="8" height="26" rx="2"/><rect x="34" y="6" width="8" height="36" rx="2"/></g></svg>',
    param: '<svg viewBox="0 0 48 48" aria-hidden="true"><g stroke="currentColor" stroke-width="3.5" stroke-linecap="round"><path d="M6 12h22M38 12h4M6 24h6M22 24h20M6 36h26M42 36h0"/></g><g fill="none" stroke="currentColor" stroke-width="3.5"><circle cx="33" cy="12" r="5"/><circle cx="17" cy="24" r="5"/><circle cx="37" cy="36" r="5"/></g></svg>'
  };
  const tuiles = [
    ['saisie', 'Saisie', 'Essence, diamètre, puis les détails de la tige'],
    ['tiges', 'Tiges', fmt(t.n, 0) + ' tige' + (t.n > 1 ? 's' : '') + ' saisie' + (t.n > 1 ? 's' : '') + ' : revoir, corriger, supprimer'],
    ['synthese', 'Synthèses', 'Totaux, tableaux et carte · ' + fmt(t.v, 1) + ' m³'],
    ['param', 'Paramètres', 'Parcelle, volume, essences, exports']];
  el.innerHTML = `<p class="muted small" style="margin:0 2px 10px">${esc([inv.date ? inv.date.split('-').reverse().join('/') : '', inv.surface ? fmt(inv.surface, 2) + ' ha' : '', inv.peuplement].filter(Boolean).join(' · ') || 'Complète l\'en-tête dans Paramètres')}</p>
  <div class="mtiles">${tuiles.map(([k, n, d]) => `<button class="mtile ${k === 'saisie' ? 'pri' : ''}" data-act="i:onglet" data-v="${k}">${ico[k]}<b>${n}</b><span>${esc(d)}</span></button>`).join('')}</div>`;
}

/* ---------- Saisie : 1. essence  2. diamètre  3. récap tige ---------- */
function panelSaisie(el) {
  const inv = S.inv, Z = S.invSaisie, b = Z.b;
  const crumb = `<div class="crumb"><span>${esc(titreInv(inv))}</span><span class="sep">›</span>${b?.e && Z.etape !== 'ess' ? `<b>${esc(b.e)}</b>` : '<b>Essence</b>'}${Z.etape === 'diam' ? '<span class="sep">›</span><b>Diamètre</b>' : ''}${Z.etape === 'recap' ? `<span class="sep">›</span><b>${esc(b.d)}</b><span class="sep">›</span><b>${Z.editId ? 'Tige n° ' + (inv.tiges.findIndex(t => t.id === Z.editId) + 1) : 'Récap tige'}</b>` : ''}<span class="gps" id="gpsEtat"></span></div>`;
  if (Z.etape === 'ess') {
    const parEss = {}; inv.tiges.forEach(t => (parEss[t.e] = (parEss[t.e] || 0) + INV.nbTiges(t)));
    const der = inv.tiges.find(t => t.id === S.invDerniere);
    el.innerHTML = crumb + (der ? `<button class="item tg" data-act="i:tige" data-id="${esc(der.id)}" style="margin-bottom:10px;min-height:48px"><span class="t"><span class="muted small">Dernière tige</span> <b>${esc(libTige(der))}</b> <span class="muted small">${esc(INV.STATUT_NOM[der.s || ''])}</span></span><span class="small" style="color:var(--paintink);font-weight:700">Corriger</span></button>` : '')
      + `<div class="keys">${inv.essences.map(c => `<button class="key" data-act="i:ess" data-v="${esc(c)}"><b>${esc(c)}</b><small>${esc(INV.nomEss(c, inv.essPerso))}</small>${parEss[c] ? `<i>${parEss[c]}</i>` : ''}</button>`).join('')}<button class="key alt" data-act="i:essAutre">+ Autre</button></div>
      <p class="small muted">${fmt(nbInv(inv), 0)} tige${nbInv(inv) > 1 ? 's' : ''} saisie${nbInv(inv) > 1 ? 's' : ''}. Choisis l'essence, puis le diamètre, puis complète la tige.</p>`;
  } else if (Z.etape === 'diam') {
    el.innerHTML = crumb + `<div class="keys diam">${INV.classes(inv.dMin, inv.dMax).map(d => `<button class="key ${b.d === d && Z.retourRecap ? 'sel' : ''}" data-act="i:diam" data-v="${esc(d)}"><b>${esc(d)}</b></button>`).join('')}<button class="key alt" data-act="i:diamAutre">Autre Ø</button></div>`;
  } else el.innerHTML = crumb + recapHTML();
  majGps();
}
function nouveauBrouillon(e) {
  const inv = S.inv;
  return { e, d: null, n: 1, s: inv.statutDefaut || '', q: '', et: '', p: S.invDest || '', u: S.invUG || '', no: '', g: undefined, a: S.profil };
}
function recapHTML() {
  const inv = S.inv, Z = S.invSaisie, b = Z.b;
  const grp = (k, opts, cls = '') => `<div class="big ${cls}" data-bgrp="${k}">${opts.map(([v, l]) => `<button type="button" class="${(b[k] || '') === v ? 'on' : ''}" data-act="i:bset" data-k="${k}" data-v="${esc(v)}">${esc(l)}</button>`).join('')}</div>`;
  const dests = [...new Set([...inv.tiges.map(x => x.p).filter(Boolean).reverse(), ...INV.DESTINATIONS])].slice(0, 8);
  const ugl = [...new Set([inv.parcelle, ...INV.ugs(inv)].filter(Boolean))];
  const gpsTxt = b.g ? `${b.g[0]}, ${b.g[1]}${b.g[2] !== undefined ? ' (±' + b.g[2] + ' m)' : ''}` : 'aucune position';
  return `<div class="rtete"><button data-act="i:changerEss"><span>Essence</span><b>${esc(b.e)}</b><small>${esc(INV.nomEss(b.e, inv.essPerso))}</small></button><button data-act="i:changerDiam"><span>Diamètre</span><b>${esc(b.d)}</b><small>cm</small></button></div>
  <div class="rbloc"><div class="rlab">Réservée / Bio</div>${grp('s', INV.STATUTS, 'c3')}</div>
  <div class="rbloc"><div class="rlab">Prédestination</div>
    <div class="row" style="flex-wrap:nowrap"><input type="text" class="rin" data-bin="p" list="destList" value="${esc(b.p || '')}" placeholder="Choisir ou écrire" style="flex:1"><button class="btn" data-act="i:bclear" data-k="p" aria-label="Effacer">✕</button></div>
    <div class="chips" style="margin-top:6px">${dests.map(x => `<button type="button" class="${b.p === x ? 'on' : ''}" data-act="i:bset" data-k="p" data-v="${esc(x)}" style="padding:0 12px;font-size:14px">${esc(x)}</button>`).join('')}</div></div>
  <div class="rbloc"><div class="rlab">Qualité arbre</div>${grp('q', INV.QUALITES.map(q => [q, q]), 'c4')}</div>
  <div class="rbloc"><div class="rlab">État</div>${grp('et', INV.ETATS.map(q => [q, q]))}</div>
  <div class="rbloc"><div class="rlab">Nombre de tiges</div><div class="stepper"><button data-act="i:nb" data-v="-1" aria-label="Moins">−</button><b id="bN">${esc(b.n)}</b><button data-act="i:nb" data-v="1" aria-label="Plus">+</button></div></div>
  <div class="rbloc"><div class="rlab">Parcelle / UG</div><div class="row" style="flex-wrap:nowrap"><input type="text" class="rin" data-bin="u" list="ugList" value="${esc(b.u || '')}" placeholder="${esc(inv.parcelle || 'Parcelle')}" style="flex:1"><button class="btn" data-act="i:bclear" data-k="u" aria-label="Effacer">✕</button></div></div>
  <div class="rbloc"><div class="rlab">Note (charges d'exploitation, défaut…)</div><input type="text" class="rin" data-bin="no" value="${esc(b.no || '')}"></div>
  <div class="rbloc"><div class="rlab">GPS</div><div class="row" style="flex-wrap:nowrap"><span id="bGps" style="flex:1">${esc(gpsTxt)}</span><button class="btn" data-act="i:bgps">Reprendre</button>${b.g ? '<button class="btn" data-act="i:bclear" data-k="g" aria-label="Effacer la position">✕</button>' : ''}</div></div>
  <datalist id="destList">${[...new Set([...inv.tiges.map(x => x.p).filter(Boolean), ...INV.DESTINATIONS])].map(x => `<option value="${esc(x)}">`).join('')}</datalist><datalist id="ugList">${ugl.map(x => `<option value="${esc(x)}">`).join('')}</datalist>`;
}
/* Barre d'actions du récap : Supprimer / FIN / Valider */
function majBarreActions() {
  let bar = $('#lastbar');
  const actif = S.vue === 'inventaire' && S.invOnglet === 'saisie' && S.invSaisie.etape === 'recap';
  const param = S.vue === 'inventaire' && S.invOnglet === 'param' && S.invParam && S.invParam !== 'exports';
  if (!actif && !param) { bar?.remove(); return; }
  if (!bar) { bar = document.createElement('div'); bar.id = 'lastbar'; document.body.appendChild(bar); }
  bar.className = 'lastbar' + (actif ? ' acts' : '');
  if (param) { bar.innerHTML = `<button class="act a-ok a-seul" data-act="i:pvalider">✓<small>Valider${S.invParamDepuis === 'synthese' ? ' et revenir aux synthèses' : ''}</small></button>`; return; }
  bar.innerHTML = `<button class="act a-del" data-act="i:bsuppr" aria-label="${S.invSaisie.editId ? 'Supprimer la tige' : 'Abandonner cette tige'}">🗑<small>${S.invSaisie.editId ? 'Supprimer' : 'Abandonner'}</small></button><button class="act a-fin" data-act="i:bfin">FIN<small>valider et voir les synthèses</small></button><button class="act a-ok" data-act="i:bok">✓<small>Valider</small></button>`;
}
function validerBrouillon() {
  const inv = S.inv, Z = S.invSaisie, b = Z.b;
  if (!(b.d > 0)) { toast('Choisis un diamètre.'); return false; }
  const t = INV.nouvelleTige({ ...b, n: Math.max(1, Math.round(b.n || 1)) });
  if (Z.editId) { t.id = Z.editId; const k = inv.tiges.findIndex(y => y.id === Z.editId); if (k >= 0) inv.tiges[k] = t; else inv.tiges.push(t); }
  else inv.tiges.push(t);
  S.invDerniere = t.id; S.invDest = b.p || ''; S.invUG = b.u || '';
  sauver('inventaires', inv);
  try { navigator.vibrate && navigator.vibrate(15); } catch (x) {}
  toast('Tige ' + libTige(t) + (Z.editId ? ' modifiée' : ' enregistrée'));
  return true;
}
function choisirAutreEssence() {
  const inv = S.inv, deja = new Set(inv.essences);
  const autres = [...INV.ESSENCES, ...inv.essPerso].filter(e => !deja.has(e.c));
  const m = document.createElement('div'); m.className = 'modal';
  m.innerHTML = `<div class="card" role="dialog" aria-modal="true" style="max-height:88vh;overflow:auto"><h3 style="margin-top:0">Autre essence</h3><p class="small muted">Elle sera ajoutée à la grille de cet inventaire. Pour une essence absente de la liste, va dans Paramètres.</p>
  <div class="esschips">${autres.map(e => `<button data-m="${esc(e.c)}" title="${esc(e.nom)}">${esc(e.c)} <span class="muted small" style="font-weight:400">${esc(e.nom)}</span></button>`).join('') || '<span class="muted">Toutes les essences sont déjà dans la grille.</span>'}</div>
  <div class="row" style="justify-content:flex-end;margin-top:12px"><button class="btn" data-m="">Annuler</button></div></div>`;
  m.addEventListener('click', e => { const b = e.target.closest('[data-m]'); if (!b && e.target !== m) return; m.remove(); if (!b?.dataset.m) return;
    inv.essences.push(b.dataset.m); sauver('inventaires', inv); choisirEss(b.dataset.m); });
  $('#layer').appendChild(m);
}
function choisirEss(c) {
  const Z = S.invSaisie;
  if (Z.retourRecap && Z.b) { Z.b.e = c; Z.etape = 'recap'; Z.retourRecap = false; }
  else { Z.b = nouveauBrouillon(c); Z.etape = 'diam'; }
  panelInv(); window.scrollTo(0, 0);
}
function choisirDiam(d) {
  const Z = S.invSaisie, inv = S.inv;
  Z.b.d = d;
  if (!Z.retourRecap && !Z.editId) Z.b.g = inv.gps ? GPS.courant() : undefined; // position prise au moment de la mesure
  Z.etape = 'recap'; Z.retourRecap = false; panelInv(); window.scrollTo(0, 0);
}
function saisirDiametre() {
  const m = document.createElement('div'); m.className = 'modal';
  m.innerHTML = `<div class="card" role="dialog" aria-modal="true"><h3 style="margin-top:0">${esc(S.invSaisie.b.e)} : diamètre</h3><label class="f">Diamètre mesuré (cm), arrondi à la classe de 5 cm<input type="number" id="dAutre" inputmode="decimal" min="1" step="1"></label>
  <div class="row" style="justify-content:flex-end;margin-top:12px"><button class="btn" data-m="">Annuler</button><button class="btn pri" data-m="ok">OK</button></div></div>`;
  const ok = () => { const v = Number($('#dAutre').value); if (!(v > 0)) return toast('Diamètre invalide.'); m.remove(); choisirDiam(INV.arrondiClasse(v)); };
  m.addEventListener('click', e => { const b = e.target.closest('[data-m]'); if (!b && e.target !== m) return; if (b?.dataset.m === 'ok') return ok(); m.remove(); });
  m.addEventListener('keydown', e => { if (e.key === 'Enter') ok(); });
  $('#layer').appendChild(m); $('#dAutre').focus();
}
/* Modifier une tige existante : même écran récap */
function ouvrirTige(id) {
  const t = S.inv.tiges.find(x => x.id === id); if (!t) return;
  S.invSaisie = { etape: 'recap', editId: id, depuis: S.invOnglet === 'saisie' ? 'saisie' : S.invOnglet, retourRecap: false,
    b: { e: t.e, d: t.d, n: INV.nbTiges(t), s: t.s || '', q: t.q || '', et: t.et || '', p: t.p || '', u: t.u || '', no: t.no || '', g: t.g, a: t.a } };
  S.invOnglet = 'saisie'; panelInv(); window.scrollTo(0, 0);
}
function supprimerTige(id) {
  const inv = S.inv; const k = inv.tiges.findIndex(t => t.id === id); if (k < 0) return;
  const [t] = inv.tiges.splice(k, 1); inv.tigesSupprimees.push(id);
  if (S.invDerniere === id) S.invDerniere = null;
  sauver('inventaires', inv); toast('Tige ' + libTige(t) + ' supprimée');
}

/* ---------- Liste des tiges ---------- */
function panelTiges(el) {
  const inv = S.inv, n = inv.tiges.length, max = S.invTout ? n : 300;
  if (!n) { el.innerHTML = `<div class="empty">Aucune tige pour l'instant. Commence dans <b>Saisie</b>.</div>`; return; }
  let html = `<p class="small muted" style="margin-top:0">${fmt(nbInv(inv), 0)} tiges sur ${n} ligne${n > 1 ? 's' : ''}, la plus récente en haut. Touche une tige pour la modifier ou la supprimer.</p><div class="list">`;
  for (let i = n - 1; i >= Math.max(0, n - max); i--) {
    const t = inv.tiges[i];
    html += `<button class="item tg" data-act="i:tige" data-id="${esc(t.id)}"><span class="no">n° ${i + 1}</span><span class="t"><b>${esc(libTige(t))}</b> <span class="muted small">${esc(INV.nomEss(t.e, inv.essPerso))}</span><br>${t.s ? `<span class="pill">${esc(INV.STATUT_NOM[t.s])}</span>` : ''}${t.q ? `<span class="pill">Qualité ${esc(t.q)}</span>` : ''}${t.et ? `<span class="pill">${esc(t.et)}</span>` : ''}${t.p ? `<span class="pill">${esc(t.p)}</span>` : ''}${t.u ? `<span class="pill">UG ${esc(t.u)}</span>` : ''}${t.no ? `<span class="pill">${esc(t.no)}</span>` : ''}</span><span class="muted small">${t.g ? 'GPS' : ''}</span></button>`;
  }
  html += '</div>' + (n > max ? `<div class="row" style="margin-top:10px"><button class="btn" data-act="i:tout">Afficher les ${n - max} plus anciennes</button></div>` : '');
  el.innerHTML = html;
}

/* ---------- Synthèses : accueil (surface, calcul, répartition, liste des tableaux) puis un tableau ---------- */
function panelSynthInv(el) {
  const inv = S.inv, SY = S.invSynth, surf = INV.surfaceCalcul(inv);
  if (!surf) SY.parHa = false;
  const ugs = INV.ugs(inv); if (SY.ug && !ugs.includes(SY.ug)) SY.ug = '';
  const o = { filtre: SY.filtre, ug: SY.ug };
  const tot = INV.tableau(inv, 'ess', o).total;
  const ha = v => SY.parHa ? v / surf : v;
  const filtreNom = (INV.FILTRES.find(f => f[0] === SY.filtre) || INV.FILTRES[0])[1] + (SY.ug ? ' · UG ' + SY.ug : '');
  const resume = `<div class="tot" style="margin-top:0">
    <div class="stat"><span>Tiges${SY.parHa ? ' /ha' : ''}</span><b>${fmt(ha(tot.n), SY.parHa ? 1 : 0)}</b></div>
    <div class="stat"><span>G${SY.parHa ? ' /ha' : ''}</span><b>${fmtF(ha(tot.g), 2)} <small>m²</small></b></div>
    <div class="stat"><span>V${SY.parHa ? ' /ha' : ''}</span><b>${fmtF(ha(tot.v), 1)} <small>m³</small></b></div></div>`;
  if (!SY.vue) {
    el.innerHTML = `${resume}<div class="card" style="margin-top:12px">
      <button class="prow" data-act="i:paramDirect" data-v="entete"><span>Surface parcourue</span><b>${surf ? fmt(surf, 2) + ' ha' : '<span class="muted">à renseigner</span>'} ›</b></button>
      <button class="prow" data-act="i:paramDirect" data-v="volume"><span>Calcul du volume</span><b>${esc(INV.libelleReglage(inv.calcul).replace(' (V = G × FH)', ''))} ›</b></button>
      <label class="f" style="margin-top:8px">Répartition (tiges prises en compte)<select data-ichg="filtre">${INV.FILTRES.map(([k, l]) => `<option value="${k}" ${SY.filtre === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
      ${ugs.length > 1 ? `<label class="f" style="margin-top:8px">Parcelle / UG<select data-ichg="ug"><option value="">Toutes</option>${ugs.map(u => `<option ${SY.ug === u ? 'selected' : ''}>${esc(u)}</option>`).join('')}</select></label>` : ''}
      <label class="check"><input type="checkbox" data-ichg="parHa" ${SY.parHa ? 'checked' : ''} ${surf ? '' : 'disabled'}> Ramener à l'hectare</label>
      </div>
      <div class="list" style="margin-top:12px">${INV.AXES.map(([k, l]) => `<button class="item big1" data-act="i:svue" data-v="${k}"><span class="t"><b>${esc(l)}</b></span><span class="muted" style="font-size:22px">›</span></button>`).join('')}
      <button class="item big1" data-act="i:onglet" data-v="carte"><span class="t"><b>Carte des tiges</b><span class="muted small">position GPS de chaque tige</span></span><span class="muted" style="font-size:22px">›</span></button></div>
      ${carteFicheInv()}`;
    return;
  }
  const UN = { n: ['Nombre', 'tiges', 0], g: ['G', 'm²', 2], v: ['V', 'm³', SY.parHa ? 1 : 2] };
  const titre = INV.AXES.find(a => a[0] === SY.vue)[1];
  let html = `<div class="crumb"><button class="lienret" data-act="i:svue" data-v="">‹ Synthèses</button><span class="sep">›</span><b>${esc(titre)}</b><span class="gps">${esc(filtreNom)}</span></div>${resume}`;
  const unites = `<div class="mode c3 unites" role="group" aria-label="Unité">${Object.entries(UN).map(([k, [l, un]]) => `<button class="${SY.unite === k ? 'on' : ''}" data-act="i:unite" data-v="${k}">${l}${k === 'n' ? '' : ' (' + un + ')'}</button>`).join('')}</div>`;
  const haBtn = `<label class="check"><input type="checkbox" data-ichg="parHa" ${SY.parHa ? 'checked' : ''} ${surf ? '' : 'disabled'}> Ramener à l'hectare${surf ? '' : ' (surface à renseigner)'}</label>`;
  if (!tot.n) html += `<div class="empty">Aucune tige pour ce choix.</div>`;
  else if (SY.vue === 'essClasse' || SY.vue === 'essCat') {
    const u = SY.unite, [nomU, unite, dec] = UN[u];
    const mt = INV.matrice(inv, SY.vue === 'essCat' ? 'cat' : 'classe', o);
    const cell = a => { const v = ha(a[u]); return a.n ? `<td>${fmtF(v, u === 'n' && !SY.parHa ? 0 : dec)}</td>` : '<td class="z">·</td>'; };
    const lab = c => SY.vue === 'essCat' ? (INV.CATEGORIES.find(k => k[0] === c)?.[1] || c) : c;
    html += unites + haBtn + `<div class="card scroll"><table><thead><tr><th>${nomU} ${u === 'n' ? '' : unite}${SY.parHa ? ' /ha' : ''}</th>${mt.cols.map(c => `<th>${esc(lab(c))}</th>`).join('')}<th>Total</th></tr></thead>
    <tbody>${mt.lignes.map(l => `<tr><td><b>${esc(l.cle)}</b></td>${mt.cols.map(c => cell(l.cells[c])).join('')}${cell(l.tot).replace('<td>', '<td><b>').replace('</td>', '</b></td>')}</tr>`).join('')}</tbody>
    <tfoot><tr><td>Total</td>${mt.cols.map(c => cell(mt.totCol[c])).join('')}${cell(mt.total)}</tr></tfoot></table></div>
    ${SY.vue === 'essCat' ? '<p class="small muted">Perches 10-15, PB 20-25, BM 30-45, GB 50-65, TGB 70 et plus (classes de diamètre en cm).</p>' : ''}`;
  } else {
    const t = INV.tableau(inv, SY.vue, o);
    const tri = SY.tri; if (tri) t.lignes.sort((a, b) => { const x = a[tri.k], y = b[tri.k]; const c = typeof x === 'number' ? x - y : String(x).localeCompare(String(y), 'fr', { numeric: true }); return tri.desc ? -c : c; });
    const cols = [['cle', titre], ['n', 'Nombre'], ['dMoy', 'Ø moy'], ['dg', 'Dg'], ['g', 'G m²'], ['v', 'V m³']];
    const val = (l, k) => k === 'n' ? fmt(ha(l.n), SY.parHa ? 1 : 0) : k === 'dMoy' || k === 'dg' ? fmt(l[k], 1) : k === 'g' ? fmtF(ha(l.g), 2) : fmtF(ha(l.v), SY.parHa ? 1 : 2);
    const lab = l => SY.vue === 'ess' ? `<b>${esc(l.cle)}</b> <span class="muted small nom">${esc(INV.nomEss(l.cle, inv.essPerso))}</span>` : SY.vue === 'classe' ? esc(l.cle) + ' cm' : esc(l.cle);
    html += haBtn + `<div class="card scroll"><table><thead><tr>${cols.map(([k, l]) => `<th><button data-act="i:tri" data-k="${k}" ${tri?.k === k ? `aria-sort="${tri.desc ? 'descending' : 'ascending'}"` : ''}>${esc(l)}${tri?.k === k ? (tri.desc ? ' ↓' : ' ↑') : ' ⇅'}</button></th>`).join('')}</tr></thead>
    <tbody>${t.lignes.map(l => `<tr><td>${lab(l)}</td>${cols.slice(1).map(([k]) => `<td>${val(l, k)}</td>`).join('')}</tr>`).join('')}</tbody>
    <tfoot><tr><td>Total${SY.parHa ? ' /ha' : ''}</td>${cols.slice(1).map(([k]) => `<td>${val(t.total, k)}</td>`).join('')}</tr></tfoot></table></div>
    <p class="small muted">Touche un en-tête pour trier. Dg : diamètre de l'arbre de surface terrière moyenne.</p>`;
  }
  el.innerHTML = html;
}
/* ---------- Carte des tiges (fond IGN, en ligne ; les points restent visibles hors ligne) ---------- */
let carteInv = null;
async function chargerLeaflet() {
  if (!document.querySelector('link[data-leaflet]')) { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'lib/leaflet.css?v=' + VERSION; l.dataset.leaflet = '1'; document.head.appendChild(l); }
  await chargerScript('lib/leaflet.js'); return self.L;
}
const COUL_STATUT = { '': '#1d6b40', C: '#ff6a2b', R: '#2563eb', BV: '#0d9488', BM: '#6b7280' };
const FONDS_IGN = {
  plan: ['Plan', 'https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2&STYLE=normal&TILEMATRIXSET=PM&FORMAT=image/png&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}'],
  photo: ['Photo aérienne', 'https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=ORTHOIMAGERY.ORTHOPHOTOS&STYLE=normal&TILEMATRIXSET=PM&FORMAT=image/jpeg&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}']
};
async function panelCarteInv(el) {
  const inv = S.inv, SY = S.invSynth;
  S.invFond ||= 'photo';
  const pts = inv.tiges.map((t, i) => ({ t, i })).filter(({ t }) => t.g && INV.passeFiltre(t, SY.filtre, SY.ug));
  const sans = inv.tiges.filter(t => !t.g && INV.passeFiltre(t, SY.filtre, SY.ug)).length;
  el.innerHTML = `<div class="mode c3" role="group" aria-label="Fond de carte">${Object.entries(FONDS_IGN).map(([k, [l]]) => `<button class="${S.invFond === k ? 'on' : ''}" data-act="i:fond" data-v="${k}">${l}</button>`).join('')}<button data-act="i:centrer">Recentrer</button></div>
  <div id="carteInv" class="carte"></div>
  <div class="legende">${INV.STATUTS.map(([k, l]) => `<span><i style="background:${COUL_STATUT[k]}"></i>${l}</span>`).join('')}<span><i class="moi"></i>Ma position</span></div>
  <p class="small muted">${pts.length} tige${pts.length > 1 ? 's' : ''} placée${pts.length > 1 ? 's' : ''}${sans ? ` · ${sans} sans position GPS` : ''} · répartition : ${esc((INV.FILTRES.find(f => f[0] === SY.filtre) || INV.FILTRES[0])[1])}. Touche un point pour voir la tige. Le fond de carte demande du réseau.</p>`;
  let L; try { L = await chargerLeaflet(); } catch (e) { $('#carteInv').innerHTML = '<div class="empty">Carte indisponible hors ligne tant qu\'elle n\'a pas été ouverte une première fois.</div>'; return; }
  if (S.invOnglet !== 'carte' || !$('#carteInv')) return;
  if (carteInv) { carteInv.remove(); carteInv = null; }
  const m = carteInv = L.map('carteInv', { zoomControl: true, attributionControl: true }).setView([46.6, 2.5], 6); // vue initiale obligatoire avant d'ajouter les points
  m.attributionControl.setPrefix('<a href="https://leafletjs.com" target="_blank" rel="noopener noreferrer">Leaflet</a>');
  L.tileLayer(FONDS_IGN[S.invFond][1], { maxNativeZoom: 19, maxZoom: 21, attribution: '© IGN' }).addTo(m);
  const groupe = L.featureGroup().addTo(m);
  pts.forEach(({ t, i }) => L.circleMarker([t.g[0], t.g[1]], { radius: Math.max(5, Math.min(14, t.d / 6)), color: '#fff', weight: 1.5, fillColor: COUL_STATUT[t.s || ''] || '#1d6b40', fillOpacity: .9 })
    .bindPopup(`<b>n° ${i + 1} · ${esc(libTige(t))}</b><br>${esc(INV.nomEss(t.e, inv.essPerso))} · ${esc(INV.STATUT_NOM[t.s || ''])}${t.q ? ' · qualité ' + esc(t.q) : ''}${t.p ? '<br>' + esc(t.p) : ''}${t.g[2] !== undefined ? '<br><span style="color:#667">précision ±' + esc(t.g[2]) + ' m</span>' : ''}<br><button class="btn" style="margin-top:6px;min-height:36px" data-act="i:tige" data-id="${esc(t.id)}">Modifier</button>`).addTo(groupe));
  const moi = GPS.courant(); if (moi) L.circleMarker([moi[0], moi[1]], { radius: 8, color: '#fff', weight: 3, fillColor: '#2563eb', fillOpacity: 1 }).addTo(m);
  const centrer = () => { if (pts.length) m.fitBounds(groupe.getBounds().pad(0.15), { maxZoom: 19 }); else if (moi) m.setView([moi[0], moi[1]], 17); else m.setView([46.6, 2.5], 6); };
  m._centrer = centrer; centrer();
}
/* Comparaison avec la fiche relascopique liée, et report des tiges à couper dans son martelage */
function carteFicheInv() {
  const inv = S.inv, f = inv.ficheId && S.fiches.find(x => x.id === inv.ficheId);
  if (!f) return `<div class="card" style="margin-top:14px"><h3 style="margin-top:0">Fiche relascopique</h3><p class="small muted" style="margin:0">Lie cet inventaire à une fiche (Paramètres) pour comparer le G/ha avec le relascope et reporter les tiges à couper dans son martelage.</p></div>`;
  const gi = INV.gParHaFiche(inv, 'vivantes'), gc = INV.gParHaFiche(inv, 'C'), st = CP.statsFiche(f);
  const head = `<h3 style="margin-top:0">Fiche relascopique · ${esc(f.foret || '')} parcelle ${esc(f.parcelle || '?')}</h3>`;
  const btns = `<div class="row" style="margin-top:10px"><button class="btn" data-act="i:ouvrirFiche">Ouvrir la fiche</button>${gc && CP.ESS.some(e => gc.g[e].some(v => v > 0)) ? '<button class="btn paint" data-act="i:reporter">Reporter les tiges « À couper » dans le martelage</button>' : ''}</div>`;
  if (!gi) return `<div class="card" style="margin-top:14px">${head}<p class="small muted">Indique la surface parcourue (Paramètres) pour comparer en m²/ha.</p>${btns}</div>`;
  const totI = e => gi.g[e].reduce((a, b) => a + b, 0);
  const ecart = (a, b) => b ? fmt((a - b) / b * 100, 0) + ' %' : '–';
  const gfI = CP.ESS.reduce((a, e) => a + totI(e), 0);
  return `<div class="card scroll" style="margin-top:14px">${head}
  <table><thead><tr><th>G m²/ha</th><th>Relasc.</th><th>Invent.</th><th>Écart</th></tr></thead>
  <tbody>${CP.ESS.map(e => `<tr><td>${e} <span class="muted small nom">${CP.ESS_NOM[e]}</span></td><td>${st.n ? fmtF(st.totEss[e]) : '–'}</td><td>${fmtF(totI(e))}</td><td>${st.n ? ecart(totI(e), st.totEss[e]) : '–'}</td></tr>`).join('')}
  ${CP.CL.map((c, i) => `<tr class="muted"><td>dont ${c}</td><td>${st.n ? fmtF(st.totCl[i]) : '–'}</td><td>${fmtF(CP.ESS.reduce((a, e) => a + gi.g[e][i], 0))}</td><td></td></tr>`).join('')}</tbody>
  <tfoot><tr><td>G futaie</td><td>${st.n ? fmtF(st.gf) : '–'}</td><td>${fmtF(gfI)}</td><td>${st.n ? ecart(gfI, st.gf) : '–'}</td></tr></tfoot></table>
  <p class="small muted" style="margin-bottom:0">Tiges vivantes de l'inventaire (sans bio mort). Les perches (10-15 cm, ${fmtF(gi.perches, 2)} m²/ha) ne sont pas comptées, comme au relascope. Essences rangées dans les groupes de la fiche (chênes indigènes, hêtre, autres feuillus, résineux).</p>${btns}</div>`;
}
async function reporterMartelage() {
  const inv = S.inv, f = S.fiches.find(x => x.id === inv.ficheId), gc = INV.gParHaFiche(inv, 'C'); if (!f || !gc) return;
  const deja = CP.ESS.some(e => f.prelev[e].some(v => v !== null && v !== ''));
  if (deja && !await confirmer('Remplacer le martelage ?', 'La fiche a déjà des prélèvements. Ils seront remplacés par le G/ha des tiges « À couper » de l\'inventaire (le taillis n\'est pas touché).', 'Remplacer', false)) return;
  CP.ESS.forEach(e => (f.prelev[e] = gc.g[e].map(v => (v > 0 ? Math.round(v * 100) / 100 : null))));
  sauver('fiches', f); toast('Martelage de la fiche mis à jour.');
}

/* ---------- Paramètres : en-tête de la parcelle, calcul, saisie, essences, actions ---------- */
function panelParamInv(el) {
  const inv = S.inv, c = inv.calcul;
  const fs = S.fiches.slice().sort(CP.comparerFiches);
  const essReg = [...new Set([...inv.essences, ...inv.tiges.map(t => t.e)])];
  const toutes = [...INV.ESSENCES, ...inv.essPerso];
  const ordre = [...inv.essences.map(k => toutes.find(e => e.c === k) || { c: k, nom: k }), ...toutes.filter(e => !inv.essences.includes(e.c))];
  const sections = {
    entete: () => `  <div class="card">  <div class="fields">
    <label class="f">Forêt<input type="text" data-ichamp="foret" value="${esc(inv.foret)}" autocomplete="off"></label>
    <label class="f">Parcelle<input type="text" data-ichamp="parcelle" value="${esc(inv.parcelle)}" autocomplete="off"></label>
    <label class="f">Surface (ha)<input type="number" step="0.01" inputmode="decimal" data-ichamp="surface" value="${esc(inv.surface ?? '')}"></label>
    <label class="f">Date<input type="date" data-ichamp="date" value="${esc(inv.date || '')}"></label>
    <label class="f">Surface parcourue (ha)<input type="number" step="0.01" inputmode="decimal" data-ichamp="surfaceParcourue" value="${esc(inv.surfaceParcourue ?? '')}" placeholder="= surface"></label>
    <label class="f" style="grid-column:1/-1">Peuplement<input type="text" data-ichamp="peuplement" value="${esc(inv.peuplement)}" placeholder="ex. futaie irrégulière chêne-hêtre"></label>
  </div>
  <label class="f" style="margin-top:8px">Notes<textarea data-ichamp="notes">${esc(inv.notes)}</textarea></label>
  <label class="f" style="margin-top:8px">Fiche relascopique liée<select data-ichg="ficheId"><option value="">Aucune</option>${fs.map(f => `<option value="${esc(f.id)}" ${f.id === inv.ficheId ? 'selected' : ''}>${esc(f.foret || '')} · Parcelle ${esc(f.parcelle || '?')} (${esc(f.date || 'sans date')})</option>`).join('')}</select></label></div>`,
    volume: () => `  <div class="card">  <div class="mode" style="grid-template-columns:repeat(2,minmax(0,1fr))"><button class="${c.mode === 'fh' ? 'on' : ''}" data-act="i:modeCalc" data-v="fh">Coefficient FH</button><button class="${c.mode === 'tarif' ? 'on' : ''}" data-act="i:modeCalc" data-v="tarif">Tarif Schaeffer</button></div>
  ${c.mode === 'fh' ? `<label class="f">Coefficient FH (m) : V = G × FH<input type="number" step="0.1" inputmode="decimal" data-ichamp="calcul.fh" value="${esc(c.fh ?? '')}"></label>`
    : `<div class="fields" style="grid-template-columns:repeat(2,minmax(0,1fr))"><label class="f">Tarif<select data-ichg="tarif">${Object.entries(INV.TARIFS).map(([k, l]) => `<option value="${k}" ${c.tarif === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label><label class="f">Numéro de tarif<input type="number" step="1" inputmode="numeric" data-ichamp="calcul.num" value="${esc(c.num ?? '')}"></label></div>`}
  <p class="small muted">${c.mode === 'fh' ? 'FH = coefficient de forme × hauteur : 11 convient à beaucoup de futaies feuillues, à ajuster selon la hauteur des arbres.' : 'Tarifs à une entrée (diamètre seul), volume bois fort tige. Vérifie 2 ou 3 tiges avec ton barème avant de te fier aux totaux.'}</p>
  <details class="card"><summary style="cursor:pointer;font-weight:600">Réglage par essence (vide = réglage général)</summary>
    ${essReg.map(e => { const pe = c.parEss[e] || {}; return `<div class="pe"><span><b>${esc(e)}</b> <span class="muted small">${esc(INV.nomEss(e, inv.essPerso))}</span></span>${c.mode === 'fh'
      ? `<input type="number" step="0.1" inputmode="decimal" data-ipe="${esc(e)}" data-k="fh" value="${esc(pe.fh ?? '')}" placeholder="FH ${esc(c.fh ?? '')}" aria-label="FH ${esc(e)}"><span></span>`
      : `<select data-ipe="${esc(e)}" data-k="tarif" aria-label="Tarif ${esc(e)}"><option value="">Général</option>${Object.entries(INV.TARIFS).map(([k, l]) => `<option value="${k}" ${pe.tarif === k ? 'selected' : ''}>${l.replace('Schaeffer ', 'Sch. ')}</option>`).join('')}</select><input type="number" step="1" inputmode="numeric" data-ipe="${esc(e)}" data-k="num" value="${esc(pe.num ?? '')}" placeholder="n° ${esc(c.num ?? '')}" aria-label="Numéro ${esc(e)}">`}</div>`; }).join('')}
  </details></div>`,
    saisie: () => `  <div class="card">  <div class="fields">
    <label class="f">Plus petit diamètre<input type="number" step="5" min="5" inputmode="numeric" data-ichamp="dMin" value="${esc(inv.dMin)}"></label>
    <label class="f">Plus gros diamètre<input type="number" step="5" min="10" inputmode="numeric" data-ichamp="dMax" value="${esc(inv.dMax)}"></label>
    <label class="f" style="grid-column:span 2">Statut par défaut<select data-ichg="statutDefaut">${INV.STATUTS.map(([k, l]) => `<option value="${k}" ${inv.statutDefaut === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
  </div>
  <label class="check"><input type="checkbox" data-ichg="gps" ${inv.gps ? 'checked' : ''}> Enregistrer la position GPS de chaque tige</label>
  </div>`,
    essences: () => `  <div class="card">  <p class="small muted" style="margin-top:0">Touchez pour ajouter ou retirer. La grille suit l'ordre d'ajout.</p>
  <div class="esschips">${ordre.map(e => `<button class="${inv.essences.includes(e.c) ? 'on' : ''}" data-act="i:essToggle" data-v="${esc(e.c)}" title="${esc(e.nom)}">${esc(e.c)}</button>`).join('')}</div>
  <div class="fields" style="margin-top:10px">
    <label class="f">Nouveau code<input type="text" id="epCode" maxlength="4" placeholder="ex. COR" autocomplete="off"></label>
    <label class="f">Nom<input type="text" id="epNom" placeholder="ex. Cormier"></label>
    <label class="f">Groupe (fiche)<select id="epGrp">${CP.ESS.map(e => `<option value="${e}" ${e === 'AF' ? 'selected' : ''}>${CP.ESS_NOM[e]}</option>`).join('')}</select></label>
    <label class="f">&nbsp;<button class="btn" data-act="i:essPerso">Ajouter</button></label>
  </div></div>`,
    exports: () => `  <div class="card"><div class="list">
    <button class="btn paint" data-act="i:action" data-v="xlsx">Exporter en Excel</button><button class="btn" data-act="i:action" data-v="csv">Exporter les tiges en CSV</button>
    <button class="btn" data-act="i:action" data-v="envoyer">Envoyer (autre appareil, collègue)</button><button class="btn danger" data-act="i:action" data-v="supprimer">Supprimer l'inventaire</button></div></div>`
  };
  if (S.invParam && sections[S.invParam]) { el.innerHTML = sections[S.invParam](); return; }
  const lignes = [
    ['entete', 'En-tête de la parcelle', [inv.foret, inv.parcelle && 'parcelle ' + inv.parcelle, inv.surface ? fmt(inv.surface, 2) + ' ha' : '', inv.peuplement].filter(Boolean).join(' · ') || 'à remplir'],
    ['volume', 'Calcul du volume', INV.libelleReglage(c).replace(' (V = G × FH)', '')],
    ['saisie', 'Saisie', `diamètres ${inv.dMin} à ${inv.dMax} cm · GPS ${inv.gps ? 'activé' : 'coupé'}`],
    ['essences', 'Essences de la grille', inv.essences.length + ' essences'],
    ['exports', 'Exports et partage', 'Excel, CSV, envoyer, supprimer']];
  el.innerHTML = `<div class="list">${lignes.map(([k, t, d]) => `<button class="item big1" data-act="i:param" data-v="${k}"><span class="t"><b>${t}</b><span class="muted small">${esc(d)}</span></span><span class="muted" style="font-size:22px">›</span></button>`).join('')}</div>`;
}
async function actionInv(a) {
  const inv = S.inv;
  if (a === 'xlsx') exportInvExcel();
  if (a === 'csv') telecharger(INV.nomFichierInventaire(inv, 'csv'), INV.csv([INV.enTetesTiges, ...INV.lignesTiges(inv)]), 'text/csv;charset=utf-8');
  if (a === 'envoyer') envoyerInventaire(inv);
  if (a === 'supprimer' && await confirmer('Supprimer cet inventaire ?', `${titreInv(inv)} et ses ${inv.tiges.length} tiges seront effacés.`, 'Supprimer')) {
    await supprimer('inventaires', inv.id); S.inventaires = S.inventaires.filter(x => x.id !== inv.id); S.inv = null; stopInv(); go('inventaires');
  }
}
async function exportInvExcel() {
  try { const bytes = await INV.ecrireXlsx(JSZip, INV.feuillesExcel(S.inv, S.invSynth.filtre)); await telecharger(INV.nomFichierInventaire(S.inv, 'xlsx'), new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })); }
  catch (e) { toast('Export impossible : ' + e.message); }
}
async function envoyerInventaire(inv) {
  const s = x => String(x || '').replace(/[\\/:*?"<>|\s]+/g, '-');
  const nom = `Inventaire_${s(inv.foret)}_${s(inv.parcelle)}${S.profil ? '_' + s(S.profil) : ''}`.replace(/-+/g, '-').replace(/[-.]+$/, '') + '.json';
  const data = JSON.stringify({ app: 'centre-pro', type: 'inventaires', version: VERSION, de: S.profil, date: new Date().toISOString(), inventaires: [nettoyer(inv)] });
  try { const file = new File([data], nom, { type: 'application/json' }); if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: 'Inventaire ' + titreInv(inv) }); return; } }
  catch (e) { if (e && e.name === 'AbortError') return; }
  await telecharger(nom, data, 'application/json');
}
async function recevoirInventaires(d) {
  d.inventaires = d.inventaires.map(i => INV.assainirInventaire(i)).filter(i => i && !i.supprime);
  if (!d.inventaires.length) return toast('Aucun inventaire lisible dans ce fichier.');
  const bilan = [];
  for (const recu of d.inventaires) {
    INV.migrerInventaire(recu);
    const cible = S.inventaires.find(x => x.id === recu.id) || S.inventaires.find(x => INV.cleInventaire(x) === INV.cleInventaire(recu));
    if (cible) { const r = INV.fusionnerInventaires(cible, recu); Object.assign(cible, r.inv); sauver('inventaires', cible); bilan.push(`${titreInv(cible)} : ${r.ajoutees} tige(s) ajoutée(s)${r.majs ? ', ' + r.majs + ' mise(s) à jour' : ''}`); }
    else { recu.modifie = Date.now(); S.inventaires.push(recu); await DB.put('inventaires', nettoyer(recu)); Sync.plusTard(); bilan.push(`${titreInv(recu)} : nouvel inventaire ajouté (${recu.tiges.length} tiges)`); }
  }
  if (S.vue === 'inventaires') vueInventaires(); if (S.vue === 'inventaire') panelInv();
  const m = document.createElement('div'); m.className = 'modal';
  m.innerHTML = `<div class="card" role="dialog" aria-modal="true"><h3 style="margin-top:0">Inventaire${d.inventaires.length > 1 ? 's' : ''} reçu${d.inventaires.length > 1 ? 's' : ''}${d.de ? ' de ' + esc(d.de) : ''}</h3>${bilan.map(b => `<p class="small">${esc(b)}</p>`).join('')}<div class="row" style="justify-content:flex-end"><button class="btn pri" data-r="1">OK</button></div></div>`;
  m.addEventListener('click', e => { if (e.target.closest('[data-r]') || e.target === m) m.remove(); });
  $('#layer').appendChild(m);
}
async function invClic(a, b) {
  const inv = S.inv, SY = S.invSynth;
  if (a === 'nouveau') return nouvelInventaireDialogue();
  if (a === 'ouvrir') return ouvrirInventaire(b.dataset.id);
  if (!inv) return;
  const Z = S.invSaisie;
  if (a === 'onglet') allerOnglet(b.dataset.v);
  else if (a === 'fond') { S.invFond = b.dataset.v; panelInv(); }
  else if (a === 'centrer') carteInv?._centrer?.();
  else if (a === 'param') { S.invParam = b.dataset.v; S.invParamDepuis = 'liste'; panelInv(); window.scrollTo(0, 0); }
  else if (a === 'paramDirect') { allerOnglet('param'); S.invParam = b.dataset.v; S.invParamDepuis = 'synthese'; panelInv(); }
  else if (a === 'pvalider') { // enregistre tout de suite et revient à l'accueil de la parcelle (ou aux synthèses)
    document.activeElement?.blur?.(); await viderSauvegardes();
    const vers = S.invParamDepuis === 'synthese' ? 'synthese' : 'menu', ent = S.invParam === 'entete';
    allerOnglet(vers); toast(ent ? 'Parcelle enregistrée' : 'Réglages enregistrés');
  }
  else if (a === 'action') actionInv(b.dataset.v);
  else if (a === 'ess') choisirEss(b.dataset.v);
  else if (a === 'essAutre') choisirAutreEssence();
  else if (a === 'diam') choisirDiam(+b.dataset.v);
  else if (a === 'diamAutre') saisirDiametre();
  else if (a === 'changerEss') { Z.etape = 'ess'; Z.retourRecap = true; panelInv(); window.scrollTo(0, 0); }
  else if (a === 'changerDiam') { Z.etape = 'diam'; Z.retourRecap = true; panelInv(); window.scrollTo(0, 0); }
  else if (a === 'bset') { const k = b.dataset.k, v = b.dataset.v; Z.b[k] = (k === 'q' || k === 'et' || k === 'p') && Z.b[k] === v ? '' : v; // re-toucher retire le choix
    if (k === 'p') { const i = $('[data-bin="p"]'); if (i) i.value = Z.b.p; document.querySelectorAll('[data-k="p"][data-v]').forEach(x => x.classList.toggle('on', x.dataset.v === Z.b.p)); }
    else b.parentElement.querySelectorAll('button').forEach(x => x.classList.toggle('on', x.dataset.v === Z.b[k])); }
  else if (a === 'bclear') { const k = b.dataset.k; Z.b[k] = k === 'g' ? undefined : ''; panelInv(); }
  else if (a === 'nb') { Z.b.n = Math.max(1, (Z.b.n || 1) + Number(b.dataset.v)); $('#bN').textContent = Z.b.n; }
  else if (a === 'bgps') { const c = GPS.courant(); if (!c) { GPS.start(); return toast('Position pas encore disponible, réessaie dans quelques secondes.'); } Z.b.g = c; panelInv(); }
  else if (a === 'bok') { if (validerBrouillon()) { if (Z.editId) allerOnglet(Z.depuis); else { S.invSaisie = { etape: 'ess', b: null, editId: null, depuis: 'saisie', retourRecap: false }; panelInv(); window.scrollTo(0, 0); } } }
  else if (a === 'bfin') { if (validerBrouillon()) allerOnglet('synthese'); }
  else if (a === 'bsuppr') {
    if (Z.editId) { const t = inv.tiges.find(x => x.id === Z.editId); if (!t || !await confirmer('Supprimer cette tige ?', libTige(t) + ' sera retirée de l\'inventaire.', 'Supprimer')) return; supprimerTige(Z.editId); allerOnglet(Z.depuis); }
    else { S.invSaisie = { etape: 'ess', b: null, editId: null, depuis: 'saisie', retourRecap: false }; panelInv(); toast('Tige abandonnée'); }
  }
  else if (a === 'svue') { SY.vue = b.dataset.v || null; SY.tri = null; panelInv(); window.scrollTo(0, 0); }
  else if (a === 'tige') ouvrirTige(b.dataset.id);
  else if (a === 'tout') { S.invTout = true; panelInv(); }
  else if (a === 'unite') { SY.unite = b.dataset.v; panelInv(); }
  else if (a === 'tri') { const k = b.dataset.k; SY.tri = SY.tri?.k === k ? (SY.tri.desc ? null : { k, desc: true }) : { k, desc: k !== 'cle' }; panelInv(); }
  else if (a === 'ouvrirFiche') { const f = S.fiches.find(x => x.id === inv.ficheId); if (f) { stopInv(); S.fiche = f; S.onglet = 'martelage'; S.pIdx = 0; S.vue = 'fiche'; window.scrollTo(0, 0); vueFiche(); } }
  else if (a === 'reporter') reporterMartelage();
  else if (a === 'modeCalc') { inv.calcul.mode = b.dataset.v; sauver('inventaires', inv); panelInv(); }
  else if (a === 'essToggle') { const c = b.dataset.v, k = inv.essences.indexOf(c); if (k >= 0) inv.essences.splice(k, 1); else inv.essences.push(c); b.classList.toggle('on', k < 0); sauver('inventaires', inv); }
  else if (a === 'essPerso') {
    const c = ($('#epCode').value || '').trim().toUpperCase(), nom = ($('#epNom').value || '').trim() || c;
    if (!c) return toast('Écris un code d\'essence.');
    if (INV.ESS_PAR_CODE[c] || inv.essPerso.some(e => e.c === c)) { if (!inv.essences.includes(c)) inv.essences.push(c); }
    else { inv.essPerso.push({ c, nom, grp: $('#epGrp').value }); inv.essences.push(c); }
    sauver('inventaires', inv); panelInv(); toast(c + ' ajoutée à la grille');
  }
}
function invInput(t) {
  const inv = S.inv; if (!inv) return;
  if (t.dataset.bin && S.invSaisie.b) { const k = t.dataset.bin; S.invSaisie.b[k] = t.value.trim(); if (k === 'p') document.querySelectorAll('[data-k="p"][data-v]').forEach(x => x.classList.toggle('on', x.dataset.v === S.invSaisie.b.p)); return; }
  if (t.dataset.ichamp) {
    const k = t.dataset.ichamp, nums = ['surface', 'surfaceParcourue', 'dMin', 'dMax', 'calcul.fh', 'calcul.num'];
    let v = nums.includes(k) ? (t.value === '' ? null : Number(t.value)) : t.value;
    if (k === 'dMin' || k === 'dMax') { if (!(v >= 5)) return; v = INV.arrondiClasse(v); }
    if (k.startsWith('calcul.')) inv.calcul[k.slice(7)] = v ?? (k === 'calcul.fh' ? 11 : 10); else inv[k] = v;
    if (inv.dMax < inv.dMin) inv.dMax = inv.dMin;
    sauver('inventaires', inv);
    if (k === 'parcelle' || k === 'foret') majBarreInv();
  }
  if (t.dataset.ipe) {
    const e = t.dataset.ipe, k = t.dataset.k, pe = (inv.calcul.parEss[e] ||= {});
    if (t.value === '') delete pe[k]; else pe[k] = k === 'tarif' ? t.value : Number(t.value);
    if (!Object.keys(pe).length) delete inv.calcul.parEss[e];
    sauver('inventaires', inv);
  }
}
function invChange(t) {
  const inv = S.inv, k = t.dataset.ichg; if (!inv || !k) return;
  if (['filtre', 'ug', 'axe'].includes(k)) { S.invSynth[k] = t.value; if (k === 'axe') S.invSynth.tri = null; panelInv(); return; }
  if (k === 'parHa') { S.invSynth.parHa = t.checked; panelInv(); return; }
  if (k === 'ficheId') inv.ficheId = t.value || null;
  if (k === 'tarif') inv.calcul.tarif = t.value;
  if (k === 'statutDefaut') inv.statutDefaut = t.value;
  if (k === 'gps') { inv.gps = t.checked; if (t.checked) GPS.start(); else GPS.stop(); }
  sauver('inventaires', inv);
}

/* ================= LOTS ET AFFOUAGE ================= */
const icoLots = `<svg viewBox="0 0 120 120" aria-hidden="true"><path d="M26 120 L48 20 L120 14 L120 120Z" fill="var(--soft)"/><path d="M48 20 L42 120" stroke="var(--paint)" stroke-width="5"/><path d="M72 18 L70 120" stroke="var(--paint)" stroke-width="5"/><path d="M96 16 L96 120" stroke="var(--paint)" stroke-width="5"/><circle cx="58" cy="70" r="6" fill="var(--forest)"/><circle cx="84" cy="52" r="6" fill="var(--forest)"/><circle cx="108" cy="88" r="6" fill="var(--forest)"/></svg>`;
const titreLot = p => (p.parcelle ? 'Parcelle ' + p.parcelle : 'Lots');
const ECRANS_LOT = { menu: '', plan: 'Plan et contour', decoupe: 'Découper', lots: 'Lots et attributaires', mesure: 'Mesurer une forme', param: 'Paramètres', export: 'Exporter' };
const LC = { cv: null, ro: null, V: { z: 1, x: 0, y: 0 }, img: null, dims: null, k: 1, ctx: null, res: null, dens: null, densCv: null, outil: 'vue', but: null, trace: null, forme: null, mesure: null, drag: null, pts2: [], snap: null, gps: false, voirDens: false, voirTiges: true, Tl: null, geste: false };
const invDuLot = p => p && p.vol.mode === 'inv' ? S.inventaires.find(i => i.id === p.vol.invId) || null : null;
const vol = v => fmt(v, v >= 100 ? 0 : 1);
const surfHa = m2 => fmt(m2 / 10000, m2 >= 100000 ? 1 : 2);

function vueLots() {
  barre('Lots et affouage', S.lots.length + ' parcelle' + (S.lots.length > 1 ? 's' : ''), true);
  const ls = S.lots.slice().sort((a, b) => (a.foret || '').localeCompare(b.foret || '', 'fr') || String(a.parcelle).localeCompare(String(b.parcelle), 'fr', { numeric: true }));
  let html = '';
  if (!ls.length) html += `<div class="empty"><svg viewBox="0 0 120 80"><path d="M10 70 L30 10 L110 10 L110 70Z" fill="none" stroke="var(--line)" stroke-width="4"/><g stroke="var(--paint)" stroke-width="4"><path d="M50 10 L45 70"/><path d="M78 10 L76 70"/></g></svg>Aucune répartition.<br>Touchez <b>+</b> pour découper une parcelle en lots (affouage, ventes) à partir d'un inventaire ou d'un volume total.</div>`;
  let grp = null; html += '<div class="list">';
  ls.forEach(p => {
    const g = (p.foret || 'Sans forêt').trim(); if (g !== grp) { grp = g; html += `<div class="grp">${esc(g)}</div>`; }
    const n = (p.contour ? (p.dec.coupes || []).length + 1 : 0) + p.zones.filter(z => z.type === 'lot').length;
    html += `<button class="item" data-act="l:ouvrir" data-id="${esc(p.id)}"><span class="t"><b>${esc(titreLot(p))}</b><span class="pill">${n} lot${n > 1 ? 's' : ''}</span><span class="pill">${p.plan ? 'plan ✓' : 'sans plan'}</span><span class="pill">${esc({ inv: 'inventaire', total: 'volume total', ha: 'volume/ha' }[p.vol.mode])}</span></span><span class="muted small">${esc(new Date(p.modifie).toLocaleDateString('fr-FR'))}</span></button>`;
  });
  html += '</div><button class="fab" data-act="l:nouveau" aria-label="Nouvelle répartition">+</button>';
  $('#app').innerHTML = html;
}
function nouveauLotDialogue() {
  const is = S.inventaires.slice().sort(CP.comparerFiches);
  const m = document.createElement('div'); m.className = 'modal';
  m.innerHTML = `<div class="card" role="dialog" aria-modal="true" style="max-height:88vh;overflow:auto"><h3 style="margin-top:0">Nouvelle répartition</h3>
  <p class="small muted">À partir d'un inventaire en plein : le volume vient des tiges (celles qui ont une position GPS montrent où est le bois). Sans inventaire, tu saisiras un volume total ou un volume à l'hectare.</p>
  <div class="list"><button class="btn pri" data-m="">Sans inventaire</button>${is.map(i => { const g = i.tiges.filter(t => t.g).length; return `<button class="btn choix" data-m="${esc(i.id)}"><span class="t">${esc(i.foret || '')} · ${esc(titreInv(i))}</span><span class="muted small d">${fmt(i.tiges.length, 0)} tiges · ${fmt(g, 0)} GPS</span></button>`; }).join('')}
  <button class="btn" data-m="x">Annuler</button></div></div>`;
  m.addEventListener('click', async e => {
    const b = e.target.closest('[data-m]'); if (!b && e.target !== m) return; m.remove(); if (!b || b.dataset.m === 'x') return;
    const inv = S.inventaires.find(i => i.id === b.dataset.m) || null;
    const last = S.lots.slice().sort((x, y) => y.modifie - x.modifie)[0];
    const p = LOT.nouveauProjet({ invId: inv?.id, foret: inv?.foret || last?.foret || '', parcelle: inv?.parcelle || '', filtre: inv && inv.tiges.some(t => t.s === 'C') ? 'C' : 'tous' });
    S.lots.push(p); await DB.put('lots', nettoyer(p)); Sync.plusTard();
    ouvrirLot(p.id, 'param'); S.lotParamDepuis = 'nouveau';
  });
  $('#layer').appendChild(m);
}
async function ouvrirLot(id, ecran = 'menu') {
  const p = S.lots.find(x => x.id === id); if (!p) return;
  LOT.migrerProjet(p);
  S.lot = p; S.lotEcran = ecran; S.lotParamDepuis = 'menu';
  Object.assign(LC, { img: null, dims: null, k: 1, res: null, dens: null, densCv: null, outil: 'vue', but: null, trace: null, forme: null, mesure: null, drag: null, pts2: [], snap: null, Tl: null });
  S.vue = 'lot'; window.scrollTo(0, 0); lotCalc(false); panelLot();
  if (p.plan) { await chargerPlanLot(p); if (S.lot === p && LC.cv) { lcAjuster(); } }
}
function lotCalc(recouper) {
  const p = S.lot; if (!p) return;
  LC.Tl = null; LC.dens = null; LC.densCv = null;
  LC.ctx = LOT.preparer(p, invDuLot(p));
  if (p.contour && (recouper || !p.dec.o || !(p.dec.coupes || []).length && p.dec.n > 1)) { LOT.couper(p, LC.ctx); }
  if (LOT.assurerLots(p, (p.dec.coupes || []).length + 1)) sauver('lots', p);
  LC.res = LOT.repartir(p, LC.ctx);
  if (LC.forme) LC.mesure = LOT.mesurer(p, LC.ctx, LC.forme);
}
function densiteLot() { if (!LC.dens && LC.ctx) LC.dens = LOT.densite(S.lot, LC.ctx); return LC.dens; }
function panelLot() {
  const p = S.lot; if (!p) return;
  const k = S.lotEcran;
  barre(titreLot(p), k === 'menu' ? p.foret : ECRANS_LOT[k], true);
  const el = $('#app'); LC.cv = null; LC.ro?.disconnect();
  ({ menu: ecranMenuLot, plan: ecranPlanLot, decoupe: ecranDecoupe, lots: ecranLots, mesure: ecranMesure, param: ecranParamLot, export: ecranExportLot })[k](el);
  if ($('#lcv')) lcInit();
}
function allerLot(k) { S.lotEcran = k; LC.outil = 'vue'; LC.but = null; LC.trace = null; LC.pts2 = []; if (k !== 'mesure') { LC.forme = null; LC.mesure = null; } panelLot(); window.scrollTo(0, 0); }
function retourLot() { if (S.lotEcran !== 'menu') { allerLot('menu'); return true; } return false; }

/* ---------- Accueil du projet ---------- */
function ecranMenuLot(el) {
  const p = S.lot, r = LC.res, inv = invDuLot(p);
  const ico = {
    plan: '<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M6 10l12-4 12 4 12-4v32l-12 4-12-4-12 4z" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linejoin="round"/><path d="M18 6v32M30 10v32" stroke="currentColor" stroke-width="3"/></svg>',
    decoupe: '<svg viewBox="0 0 48 48" aria-hidden="true"><rect x="5" y="8" width="38" height="32" rx="3" fill="none" stroke="currentColor" stroke-width="3.5"/><path d="M17 8v32M29 8v32" stroke="currentColor" stroke-width="3.5" stroke-dasharray="4 3"/></svg>',
    lots: '<svg viewBox="0 0 48 48" aria-hidden="true"><g fill="currentColor"><rect x="5" y="8" width="9" height="9" rx="2"/><rect x="5" y="20" width="9" height="9" rx="2"/><rect x="5" y="32" width="9" height="9" rx="2"/></g><g stroke="currentColor" stroke-width="3.5" stroke-linecap="round"><path d="M20 12h22M20 24h22M20 36h22"/></g></svg>',
    mesure: '<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M10 34c-2-10 6-24 18-24 9 0 13 8 9 15s-14 4-17 11c-2 4-8 4-10-2z" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linejoin="round"/><path d="M34 40l8-8" stroke="currentColor" stroke-width="3.5" stroke-linecap="round"/></svg>'
  };
  const nL = r ? r.lots.length : 0;
  const tuiles = [
    ['plan', 'Plan', p.contour ? (p.plan ? 'Plan calé, contour ' + surfHa(LOT.aireContour(p.contour)) + ' ha' : 'Contour ' + surfHa(LOT.aireContour(p.contour)) + ' ha, sans plan') : 'Plan PDF, contour de la parcelle'],
    ['decoupe', 'Découper', p.contour ? nL + ' lot' + (nL > 1 ? 's' : '') + ' · ' + { volume: 'volume égal', surface: 'surface égale', largeur: 'largeur ' + fmt(p.dec.larg, 1) + ' m' }[p.dec.mode] : 'Bandes à volume égal'],
    ['lots', 'Lots', nL ? 'Attributaires, volumes, couleurs' : 'Attribuer chaque lot'],
    ['mesure', 'Mesurer', 'Dessiner une forme : volume instantané']];
  const prem = !p.contour ? 'plan' : 'decoupe';
  let resume = '';
  if (r && (r.lots.length || r.sans.n)) {
    const d = densiteLot();
    resume = `<div class="tot" style="margin:0 0 12px"><div class="stat"><span>Volume des lots</span><b>${vol(r.vol)} <small>m³</small></b></div><div class="stat"><span>Surface</span><b>${surfHa(r.surf)} <small>ha</small></b></div><div class="stat"><span>Par hectare</span><b>${r.surf ? fmt(r.vol / r.surf * 10000, 0) : '–'} <small>m³/ha</small></b></div></div>
    ${d ? `<p class="small" style="margin:-4px 2px 12px">Répartition du bois : <b style="color:${d.cv < 0.2 ? 'var(--ok)' : d.cv < 0.4 ? 'var(--paintink)' : 'var(--danger)'}">${esc(d.avis)}</b> <span class="muted">(de ${fmt(d.min, 0)} à ${fmt(d.max, 0)} m³/ha, variation ${fmt(d.cv * 100, 0)} %)</span></p>` : ''}`;
  }
  const alerte = p.vol.mode === 'inv' && !inv ? 'L\'inventaire lié n\'est pas sur cet appareil : choisis-en un autre dans Paramètres.' : p.vol.mode === 'total' && !(p.vol.total > 0) ? 'Saisis le volume total dans Paramètres.' : p.vol.mode === 'ha' && !(p.vol.ha > 0) ? 'Saisis le volume à l\'hectare dans Paramètres.' : '';
  el.innerHTML = `<p class="muted small" style="margin:0 2px 10px">${esc(LOT.libelleSource(p, inv))}</p>
  ${alerte ? `<div class="card" style="border:2px solid var(--paint);margin-bottom:12px"><span class="small">${esc(alerte)}</span></div>` : ''}${resume}
  <div class="mtiles">${tuiles.map(([k, n, d]) => `<button class="mtile ${k === prem ? 'pri' : ''}" data-act="l:ecran" data-v="${k}">${ico[k]}<b>${n}</b><span>${esc(d)}</span></button>`).join('')}</div>
  <div class="list" style="margin-top:12px"><button class="item big1" data-act="l:ecran" data-v="param"><span class="t"><b>Paramètres</b><span class="muted small">Parcelle, origine du volume</span></span><span aria-hidden="true">›</span></button>
  <button class="item big1" data-act="l:ecran" data-v="export" ${r && r.lots.length ? '' : 'disabled'}><span class="t"><b>Exporter</b><span class="muted small">PDF du plan avec les lots, Excel, CSV, SHP</span></span><span aria-hidden="true">›</span></button></div>`;
}

/* ---------- Plan et contour ---------- */
function ecranPlanLot(el) {
  const p = S.lot, pdf = p.plan && p.plan.type === 'pdf';
  const inconnue = p.plan && !(pdf && p.plan.den) && !p.plan.calee && !aDesDonneesMonde();
  el.innerHTML = `${stageLot()}
  <div class="tools" role="group" aria-label="Outil">
    ${[['vue', 'Vue'], ['caler', 'Caler'], ['2pts', 'Calage 2 pts'], ['ici', '📍 Je suis ici']].map(([k, t]) => `<button data-act="l:outil" data-v="${k}" class="${LC.outil === k ? 'on' : ''}" ${k !== 'vue' && !p.plan ? 'disabled' : ''}>${t}</button>`).join('')}
  </div>
  <button class="btn pri ${LC.outil === 'poly' ? '' : 'hide'}" id="lfin" data-act="l:finPoly" style="width:100%;margin-bottom:8px">Terminer le contour</button>
  <div class="two" style="gap:8px"><button class="btn ${p.plan ? '' : 'pri'}" data-act="l:menuPlan">${p.plan ? 'Plan : ' + esc(p.plan.nomFichier || 'chargé') : 'Ajouter le plan (PDF ou image)'}</button><button class="btn ${p.contour ? '' : 'paint'}" data-act="l:menuContour">${p.contour ? 'Contour : ' + surfHa(LOT.aireContour(p.contour)) + ' ha' : 'Contour de la parcelle'}</button></div>
  ${inconnue ? '<p class="small" style="color:var(--danger);margin:8px 2px 0">Échelle du plan inconnue : saisis l\'échelle 1/… (PDF) ou mesure une distance connue (menu Plan), sinon les surfaces seront fausses.</p>' : ''}
  ${p.plan ? `<div class="fields" style="margin-top:10px;grid-template-columns:repeat(2,minmax(0,1fr))">
    ${pdf ? `<label class="f">Échelle du plan 1/…<input type="number" inputmode="numeric" data-lchg="echelle" placeholder="ex. 5000" value="${esc(p.plan.den ?? '')}"></label>` : ''}
    ${pdf && p.plan.nbPages > 1 ? `<label class="f">Page<select data-lchg="page">${Array.from({ length: p.plan.nbPages }, (_, i) => `<option value="${i + 1}" ${p.plan.page === i + 1 ? 'selected' : ''}>${i + 1}</option>`).join('')}</select></label>` : ''}
  </div>
  <label class="check"><input type="checkbox" data-lchg="verrou" ${p.plan.verrou ? 'checked' : ''} ${pdf && p.plan.den ? '' : 'disabled'}> Verrouiller la taille (échelle sûre)</label>` : ''}
  ${calquesLot()}
  <p class="small muted">${p.plan ? 'Caler : un doigt déplace les tiges et le contour importé sur le plan, deux doigts les tournent. « Je suis ici » : debout à un endroit repérable (coin de parcelle, carrefour), touche ce point sur le plan.' : 'Le plan est facultatif : avec un inventaire GPS, le contour peut être tracé autour des tiges.'}</p>`;
}
const aDesDonneesMonde = () => { const p = S.lot; return (p.contour && ['shp', 'tiges', 'dessin'].includes(p.contourSrc)) || (LC.ctx && LC.ctx.tiges.length > 0) || p.zones.some(z => z.src === 'monde'); };
function stageLot(h) {
  return `<div class="stage lstage" id="lstage" ${h ? `style="height:${h}"` : ''}><canvas id="lcv"></canvas><div class="hint hide" id="lhint"></div>
  <button class="lgps ${LC.gps ? 'on' : ''}" data-act="l:gps" aria-label="Ma position GPS" title="Ma position GPS"><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="4"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/></svg></button>
  <button class="lrec" data-act="l:recentrer" aria-label="Recentrer">⤢</button></div><div class="small" id="lstatut" style="min-height:20px;margin:4px 2px 0"></div>`;
}
function calquesLot() {
  const p = S.lot, dens = p.vol.mode === 'inv' && p.contour && LC.ctx?.tiges.length;
  return `<div class="row" style="margin-top:6px">${dens ? `<label class="check"><input type="checkbox" data-lchg="voirDens" ${LC.voirDens ? 'checked' : ''}> Carte de densité</label>` : ''}${LC.ctx?.tiges.length ? `<label class="check"><input type="checkbox" data-lchg="voirTiges" ${LC.voirTiges ? 'checked' : ''}> Tiges</label>` : ''}</div>
  ${dens && LC.voirDens ? legendeDens() : ''}`;
}
function legendeDens() {
  const d = densiteLot(); if (!d) return '';
  return `<div class="legende" style="align-items:center"><span style="display:inline-block;width:140px;height:12px;border-radius:6px;background:linear-gradient(90deg,${RAMPE.map(c => `rgb(${c[0]},${c[1]},${c[2]})`).join(',')})"></span><span>${fmt(d.min, 0)} → ${fmt(d.max, 0)} m³/ha · <b>${esc(d.avis)}</b></span></div>`;
}
function menuPlanLot() {
  const p = S.lot, m = document.createElement('div'); m.className = 'modal';
  m.innerHTML = `<div class="card" role="dialog" aria-modal="true"><h3 style="margin-top:0">Plan</h3><div class="list">
  <button class="btn pri" data-m="choisir">${p.plan ? 'Changer de plan' : 'Choisir un PDF ou une image'}</button>
  ${p.plan ? '<button class="btn" data-m="dist">Mesurer une distance connue (échelle)</button><button class="btn" data-m="recaler">Recommencer le calage</button><button class="btn danger" data-m="retirer">Retirer le plan</button>' : ''}
  <button class="btn" data-m="">Fermer</button></div></div>`;
  m.addEventListener('click', async e => {
    const b = e.target.closest('[data-m]'); if (!b && e.target !== m) return; m.remove(); const a = b?.dataset.m;
    if (a === 'choisir') choisirPlanLot();
    if (a === 'dist') { LC.outil = 'dist'; LC.pts2 = []; majOutilsLot(); }
    if (a === 'recaler') { lcSnap(); p.T = null; initTLot(p); lcReproj(); LC.snap = null; p.plan.calee = false; sauver('lots', p); lotCalc(false); lcAjuster(); }
    if (a === 'retirer' && await confirmer('Retirer le plan ?', 'Le plan sera retiré de ce projet. Le contour, les lots et les attributaires restent.', 'Retirer')) {
      lcSnap(); if (p.plan.fichierId) DB.del('fichiers', p.plan.fichierId).catch(() => {});
      p.plan = null; LC.img = null; LC.dims = null; LC.Tl = null; lcReproj(); LC.snap = null; p.T = null;
      p.zones.forEach(z => (z.src = 'monde')); if (p.contourSrc === 'plan') p.contourSrc = 'dessin';
      sauver('lots', p); lotCalc(false); panelLot(); lcAjuster();
    }
  });
  $('#layer').appendChild(m);
}
function menuContourLot() {
  const p = S.lot, m = document.createElement('div'); m.className = 'modal';
  const ti = LC.ctx?.tiges.length || 0;
  m.innerHTML = `<div class="card" role="dialog" aria-modal="true"><h3 style="margin-top:0">Contour de la parcelle</h3><div class="list">
  <button class="btn" data-m="crayon">✎ Dessiner au doigt${p.plan ? ' sur le plan' : ''}</button>
  <button class="btn" data-m="poly">⬠ Dessiner point par point</button>
  <button class="btn" data-m="shp">Importer un SHP (zip, Lambert 93)</button>
  ${ti ? `<button class="btn" data-m="tiges">Autour des ${ti} tiges GPS</button>` : ''}
  ${p.contour ? '<button class="btn danger" data-m="effacer">Effacer le contour</button>' : ''}
  <button class="btn" data-m="">Fermer</button></div></div>`;
  m.addEventListener('click', async e => {
    const b = e.target.closest('[data-m]'); if (!b && e.target !== m) return; m.remove(); const a = b?.dataset.m;
    if (a === 'crayon' || a === 'poly') { LC.outil = a; LC.but = 'contour'; LC.trace = null; majOutilsLot(); }
    if (a === 'shp') importerContour();
    if (a === 'tiges') { definirContour(LOT.contourAutour(LC.ctx.tiges.map(t => [t.x, t.y]), 10), 'tiges'); toast('Contour tracé à 10 m autour des tiges. Tu peux le redessiner sur le plan.'); }
    if (a === 'effacer' && await confirmer('Effacer le contour ?', 'Les bandes disparaissent avec lui ; les attributaires sont gardés.', 'Effacer')) { p.contour = null; p.contourSrc = ''; p.dec.coupes = []; p.dec.o = null; sauver('lots', p); lotCalc(false); panelLot(); }
  });
  $('#layer').appendChild(m);
}
function definirContour(rings, src) {
  const p = S.lot; p.contour = rings; p.contourSrc = src; p.dec.o = null; p.dec.angle = null; p.dec.coupes = [];
  sauver('lots', p); lotCalc(true); panelLot(); lcAjuster();
}
async function importerContour() {
  const f = await choisirFichier('.zip,application/zip'); if (!f) return;
  try {
    const r = await LOT.lireZipContour(JSZip, await f.arrayBuffer());
    const choisir = ents => { definirContour(ents.flatMap(x => x.rings), 'shp'); S.lot.prj = r.prj || ''; sauver('lots', S.lot); toast('Contour importé : ' + surfHa(LOT.aireContour(S.lot.contour)) + ' ha'); };
    if (r.entites.length === 1) return choisir(r.entites);
    // plusieurs polygones (toute la forêt) : on propose d'abord ceux qui portent le numéro de la parcelle
    const num = String(S.lot.parcelle || '').trim().toLowerCase();
    const score = e => num && Object.values(e.attrs).some(v => String(v).trim().toLowerCase() === num) ? 1 : 0;
    const ents = r.entites.map((e, i) => ({ e, i })).sort((a, b) => score(b.e) - score(a.e) || b.e.aire - a.e.aire).slice(0, 60);
    const m = document.createElement('div'); m.className = 'modal';
    m.innerHTML = `<div class="card" role="dialog" aria-modal="true" style="max-height:88vh;overflow:auto"><h3 style="margin-top:0">${r.entites.length} polygones dans la couche</h3><p class="small muted">Choisis celui de la parcelle.</p><div class="list">
    ${ents.map(({ e, i }) => `<button class="btn choix" data-m="${i}"><span class="t">${esc(Object.entries(e.attrs).slice(0, 3).map(([k, v]) => k + ' ' + v).join(' · ') || 'Polygone ' + (i + 1))}</span><span class="muted small d">${surfHa(e.aire)} ha</span></button>`).join('')}
    <button class="btn" data-m="tous">Tous ensemble</button><button class="btn" data-m="x">Annuler</button></div></div>`;
    m.addEventListener('click', e => { const b = e.target.closest('[data-m]'); if (!b && e.target !== m) return; m.remove(); if (!b || b.dataset.m === 'x') return; choisir(b.dataset.m === 'tous' ? r.entites : [r.entites[+b.dataset.m]]); });
    $('#layer').appendChild(m);
  } catch (e) { toast('Import impossible : ' + e.message); }
}
async function rendrePlan(plan) { // plan PDF (une page) ou image → canevas
  const rec = await DB.get('fichiers', plan.fichierId);
  if (!rec) throw new Error('plan introuvable sur cet appareil');
  if (plan.type === 'pdf') {
    const lib = await chargerPdfjs();
    const doc = await lib.getDocument({ data: new Uint8Array(await rec.blob.arrayBuffer()), isEvalSupported: false }).promise;
    plan.nbPages = doc.numPages; if (!plan.page || plan.page > doc.numPages) plan.page = 1;
    const page = await doc.getPage(plan.page), v1 = page.getViewport({ scale: 1 }), k = Math.min(3, 2400 / Math.max(v1.width, v1.height)), vp = page.getViewport({ scale: k });
    const c = document.createElement('canvas'); c.width = Math.round(vp.width); c.height = Math.round(vp.height);
    const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    return { img: c, dims: { w: v1.width, h: v1.height, rot: page.rotate || 0 }, k };
  }
  const bmp = await createImageBitmap(rec.blob), k = Math.min(1, 4000 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return { img: c, dims: { w: bmp.width, h: bmp.height, rot: 0 }, k };
}
async function chargerPlanLot(p) {
  try { const r = await rendrePlan(p.plan); if (S.lot !== p) return; LC.img = r.img; LC.dims = r.dims; LC.k = r.k; }
  catch (e) { toast('Lecture du plan impossible : ' + e.message); LC.img = null; LC.dims = null; }
}
function boiteMondeLot(p) {
  const pts = [...(p.contour || []).flat(), ...p.zones.flatMap(z => z.poly), ...(LC.ctx?.tiges || []).map(t => [t.x, t.y])];
  return pts.length ? LOT.boite(pts) : null;
}
function initTLot(p) {
  if (p.T) return;
  const W = LC.dims ? LC.dims.w : 600, H = LC.dims ? LC.dims.h : 800, b = boiteMondeLot(p), pdf = p.plan?.type === 'pdf';
  const ox = b ? (b.x0 + b.x1) / 2 : 700000, oy = b ? (b.y0 + b.y1) / 2 : 6600000;
  let s = pdf && p.plan.den ? CP.pxParMetre(p.plan.den, 1) : b ? 0.6 * Math.min(W / Math.max(20, b.x1 - b.x0), H / Math.max(20, b.y1 - b.y0)) : pdf ? CP.pxParMetre(5000, 1) : W / 500;
  p.T = { ox, oy, s, rot: 0, tx: W / 2, ty: H / 2 };
}
async function choisirPlanLot() {
  const f = await choisirFichier('application/pdf,image/*,.pdf'); if (!f) return;
  const p = S.lot, type = /pdf/i.test(f.type) || /\.pdf$/i.test(f.name) ? 'pdf' : 'image';
  if (f.size > 40 * 1024 * 1024) return toast('Fichier trop gros (40 Mo au plus).');
  const fid = uid('p'); await DB.put('fichiers', { id: fid, nom: f.name, blob: f, cree: Date.now() });
  lcSnap();
  if (p.plan?.fichierId) DB.del('fichiers', p.plan.fichierId).catch(() => {});
  const m = f.name.match(/1\s*[:/]\s*(\d{3,6})/);
  p.plan = { fichierId: fid, type, nomFichier: f.name, page: 1, nbPages: 1, den: m ? +m[1] : null, verrou: false };
  p.T = null; LC.Tl = null; await chargerPlanLot(p); initTLot(p);
  // ce qui avait été dessiné sans plan reste à sa place dans le monde (snap ignoré : pas d'ancien plan)
  LC.snap = null; sauver('lots', p); lotCalc(false); LC.outil = 'vue'; panelLot(); lcAjuster();
  toast(type === 'pdf' && p.plan.nbPages > 1 ? 'Plan chargé : choisis la page de la parcelle.' : aDesDonneesMonde() ? 'Plan chargé. Cale-le avec « Je suis ici », Caler ou le calage 2 points.' : 'Plan chargé. Dessine le contour de la parcelle dessus.');
}

/* ---------- Canevas : vue, gestes, dessin ---------- */
function tLot() { const p = S.lot; if (p.plan && p.T) return p.T; if (!LC.Tl) { const b = boiteMondeLot(p); LC.Tl = { ox: b ? (b.x0 + b.x1) / 2 : 700000, oy: b ? (b.y0 + b.y1) / 2 : 6600000, s: 1, rot: 0, tx: 0, ty: 0 }; } return LC.Tl; }
const lcU = sc => [(sc[0] - LC.V.x) / LC.V.z, (sc[1] - LC.V.y) / LC.V.z];
const lcEcran = w => { const u = CP.appliquer(tLot(), w); return [u[0] * LC.V.z + LC.V.x, u[1] * LC.V.z + LC.V.y]; };
const lcMonde = sc => CP.inverser(tLot(), lcU(sc));
function lcAjuster() {
  const cv = LC.cv; if (!cv) return; const r = cv.getBoundingClientRect(), p = S.lot, T = tLot();
  let b = null; const bm = boiteMondeLot(p);
  if (bm) { const cs = [[bm.x0, bm.y0], [bm.x1, bm.y0], [bm.x1, bm.y1], [bm.x0, bm.y1]].map(w => CP.appliquer(T, w)); b = LOT.boite(cs); const mx = Math.max(10, (b.x1 - b.x0) * 0.08); b = { x0: b.x0 - mx, y0: b.y0 - mx, x1: b.x1 + mx, y1: b.y1 + mx }; }
  else if (LC.dims) b = { x0: 0, y0: 0, x1: LC.dims.w, y1: LC.dims.h };
  else b = { x0: -100, y0: -100, x1: 100, y1: 100 };
  const m = 10; LC.V.z = Math.min((r.width - 2 * m) / Math.max(1, b.x1 - b.x0), (r.height - 2 * m) / Math.max(1, b.y1 - b.y0));
  LC.V.x = (r.width - (b.x1 - b.x0) * LC.V.z) / 2 - b.x0 * LC.V.z; LC.V.y = (r.height - (b.y1 - b.y0) * LC.V.z) / 2 - b.y0 * LC.V.z;
  lcDessiner();
}
/* Ce qui a été dessiné sur le plan suit le plan pendant le calage (le reste suit le monde : tiges, SHP) */
function lcSnap() {
  const p = S.lot; if (!p.plan || !p.T) { LC.snap = null; return; }
  const T = { ...p.T }, A = w => CP.appliquer(T, w), suit = p.contourSrc === 'plan';
  const ax = LOT.axe(p);
  LC.snap = { s: T.s, contour: suit && p.contour ? p.contour.map(r => r.map(A)) : null, zones: p.zones.filter(z => z.src === 'plan').map(z => [z, z.poly.map(A)]),
    dec: suit && p.dec.o ? { o: A(p.dec.o), o2: A([p.dec.o[0] + 100 * ax.u[0], p.dec.o[1] + 100 * ax.u[1]]), coupes: p.dec.coupes.slice() } : null };
}
function lcReproj() {
  const s = LC.snap, p = S.lot; if (!s) return; const T = tLot(), I = u => CP.inverser(T, u);
  if (s.contour) p.contour = s.contour.map(r => r.map(I));
  s.zones.forEach(([z, u]) => (z.poly = u.map(I)));
  if (s.dec) { const o = I(s.dec.o), o2 = I(s.dec.o2); p.dec.o = o; p.dec.angle = Math.atan2(o2[1] - o[1], o2[0] - o[0]) * 180 / Math.PI; p.dec.coupes = s.dec.coupes.map(t => t * s.s / T.s); }
}
function lcInit() {
  const cv = LC.cv = $('#lcv'), stage = $('#lstage');
  LC.ro?.disconnect(); LC.ro = new ResizeObserver(() => lcDessiner()); LC.ro.observe(stage);
  const ptrs = new Map(); let prev = null, down = null;
  const pos = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const geste = () => { const a = [...ptrs.values()]; if (a.length === 1) return { c: a[0], d: 0, ang: 0, n: 1 }; const [p, q] = a; return { c: [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], d: Math.hypot(q[0] - p[0], q[1] - p[1]), ang: Math.atan2(q[1] - p[1], q[0] - p[0]), n: 2 }; };
  cv.onpointerdown = e => {
    cv.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, pos(e)); prev = geste(); down = { p: pos(e), t: Date.now(), moved: false };
    if (ptrs.size === 1) {
      if (LC.outil === 'crayon') LC.trace = [lcMonde(pos(e))];
      else if (LC.outil === 'vue' && S.lotEcran === 'decoupe') LC.drag = coupeSous(pos(e));
      else if (LC.outil === 'caler') { lcSnap(); LC.geste = true; }
    } else { if (LC.outil === 'crayon') LC.trace = null; LC.drag = null; }
  };
  cv.onpointermove = e => {
    if (!ptrs.has(e.pointerId)) return; ptrs.set(e.pointerId, pos(e)); const g = geste();
    if (!prev || prev.n !== g.n) { prev = g; return; }
    if (down && Math.hypot(pos(e)[0] - down.p[0], pos(e)[1] - down.p[1]) > 6) down.moved = true;
    if (g.n === 1 && LC.outil === 'crayon' && LC.trace) { const w = lcMonde(pos(e)), l = LC.trace[LC.trace.length - 1], q = lcEcran(l); if (Math.hypot(q[0] - pos(e)[0], q[1] - pos(e)[1]) > 3) LC.trace.push(w); prev = g; lcDessiner(); return; }
    if (g.n === 1 && LC.drag !== null && LC.drag !== undefined) { deplacerCoupe(LC.drag, lcMonde(pos(e))); prev = g; return; }
    const ratio = g.n === 2 && prev.d ? g.d / prev.d : 1, dAng = g.n === 2 ? g.ang - prev.ang : 0;
    if (LC.outil === 'caler' && S.lot.plan && S.lot.T) {
      const T = S.lot.T, cu0 = lcU(prev.c), cu1 = lcU(g.c), ds = S.lot.plan.verrou ? 1 : ratio, c = Math.cos(dAng), s = Math.sin(dAng), dx = T.tx - cu0[0], dy = T.ty - cu0[1];
      T.s *= ds; T.rot += dAng; T.tx = cu1[0] + ds * (c * dx - s * dy); T.ty = cu1[1] + ds * (s * dx + c * dy); lcReproj();
    } else { const pu = lcU(prev.c); LC.V.z = Math.min(400, Math.max(0.002, LC.V.z * ratio)); LC.V.x = g.c[0] - pu[0] * LC.V.z; LC.V.y = g.c[1] - pu[1] * LC.V.z; }
    prev = g; lcDessiner();
  };
  const fin = e => {
    ptrs.delete(e.pointerId); prev = ptrs.size ? geste() : null;
    if (ptrs.size) return;
    const tap = down && !down.moved && Date.now() - down.t < 450;
    if (LC.outil === 'crayon' && LC.trace) { const t = LC.trace; LC.trace = null; if (t.length >= 3 && !tap) finirForme(t, true); else lcDessiner(); }
    else if (LC.drag !== null && LC.drag !== undefined) { LC.drag = null; sauver('lots', S.lot); lotCalc(false); lcDessiner(); majDecoupeInfos(); }
    else if (LC.outil === 'caler' && LC.geste) { LC.geste = false; LC.snap = null; S.lot.plan.calee = true; sauver('lots', S.lot); lotCalc(false); lcDessiner(); }
    else if (tap) lcTap(pos(e));
    down = null;
  };
  cv.onpointerup = fin; cv.onpointercancel = fin;
  cv.ondblclick = () => { if (LC.outil === 'poly' && LC.trace && LC.trace.length >= 3) { const t = LC.trace; LC.trace = null; finirForme(t, false); } };
  cv.onwheel = e => { e.preventDefault(); const c = pos(e), pu = lcU(c); LC.V.z *= Math.exp(-e.deltaY * 0.0015); LC.V.x = c[0] - pu[0] * LC.V.z; LC.V.y = c[1] - pu[1] * LC.V.z; lcDessiner(); };
  requestAnimationFrame(() => { lcAjuster(); majHintLot(); });
}
function lcTap(sc) {
  const p = S.lot, w = lcMonde(sc);
  if (LC.outil === 'poly') { (LC.trace ||= []).push(w); majHintLot(); lcDessiner(); return; }
  if (LC.outil === 'ici') {
    const g = GPS.courant(); if (!g) { LC.gps = true; GPS.start(); return toast('Position GPS pas encore disponible : attends quelques secondes et touche à nouveau le plan.'); }
    if (g[2] > 25) toast('GPS peu précis (±' + g[2] + ' m) : le calage le sera aussi.');
    lcSnap(); const T = p.T, u = CP.appliquer(T, LOT.versL93(g[0], g[1])), cible = lcU(sc); T.tx += cible[0] - u[0]; T.ty += cible[1] - u[1]; lcReproj(); LC.snap = null;
    p.plan.calee = true; sauver('lots', p); lotCalc(false); LC.outil = 'vue'; majOutilsLot(); toast('Plan calé sur ta position. Affine avec Caler si besoin.'); return;
  }
  if (LC.outil === '2pts') {
    if (LC.pts2.length % 2 === 0) { // repère du monde : on s'accroche à une tige ou à un sommet du contour importé
      let best = null, bd = 28; const cand = [...(LC.ctx?.tiges || []).map(t => [t.x, t.y]), ...(p.contour && p.contourSrc !== 'plan' ? p.contour.flat() : [])];
      cand.forEach(q => { const s = lcEcran(q), d = Math.hypot(s[0] - sc[0], s[1] - sc[1]); if (d < bd) { bd = d; best = q; } });
      if (!best) return toast('Touche une tige ou un coin du contour importé.');
      LC.pts2.push(best);
    } else LC.pts2.push(lcU(sc));
    if (LC.pts2.length === 4) {
      const [w1, p1, w2, p2] = LC.pts2;
      if (Math.hypot(w2[0] - w1[0], w2[1] - w1[1]) < 5) toast('Les deux repères sont trop proches, recommence.');
      else { lcSnap(); p.T = CP.calage2Points(p.T, w1, w2, p1, p2); p.plan.verrou = false; lcReproj(); LC.snap = null; p.plan.calee = true; sauver('lots', p); lotCalc(false); toast('Calage fait.'); }
      LC.pts2 = []; LC.outil = 'vue'; majOutilsLot();
    }
    majHintLot(); lcDessiner(); return;
  }
  if (LC.outil === 'dist') {
    LC.pts2.push(lcU(sc)); lcDessiner();
    if (LC.pts2.length === 2) {
      const [a, b] = LC.pts2, du = Math.hypot(b[0] - a[0], b[1] - a[1]); LC.pts2 = [];
      demanderNombre('Distance entre les deux points', 'En mètres sur le terrain (ex. la barre d\'échelle du plan, ou un côté connu).', 'm').then(D => {
        if (!(D > 0) || du < 2) { LC.outil = 'vue'; majOutilsLot(); return; }
        lcSnap(); const T = p.T, c = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], ds = (du / D) / T.s;
        T.s *= ds; T.tx = c[0] + ds * (T.tx - c[0]); T.ty = c[1] + ds * (T.ty - c[1]); lcReproj(); LC.snap = null;
        p.plan.calee = true; p.plan.verrou = false; sauver('lots', p); lotCalc(false); LC.outil = 'vue'; panelLot(); toast('Échelle réglée : ' + fmt(D, 1) + ' m.');
      });
    }
    majHintLot(); return;
  }
  if (LC.outil === 'dir') {
    LC.pts2.push(w); lcDessiner();
    if (LC.pts2.length === 2) {
      const [a, b] = LC.pts2; LC.pts2 = [];
      if (Math.hypot(b[0] - a[0], b[1] - a[1]) > 1) { p.dec.angle = ((Math.round(Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI * 10) / 10) % 180 + 180) % 180; /* lot 1 à l'ouest ou au nord */ LOT.couper(p, LC.ctx); sauver('lots', p); lotCalc(false); }
      LC.outil = 'vue'; panelLot();
    }
    majHintLot(); return;
  }
  // vue : touche un lot → sa fiche (écran Lots et Découper)
  if (['decoupe', 'lots'].includes(S.lotEcran)) { const o = lotSous(w); if (o) editerLot(o); }
}
function demanderNombre(titre, texte, unite) {
  return new Promise(res => {
    const m = document.createElement('div'); m.className = 'modal';
    m.innerHTML = `<div class="card" role="dialog" aria-modal="true"><h3 style="margin-top:0">${esc(titre)}</h3><p class="small muted">${esc(texte)}</p><div class="row" style="flex-wrap:nowrap"><input type="number" inputmode="decimal" id="dnb" style="flex:1"><span>${esc(unite)}</span></div><div class="row" style="justify-content:flex-end;margin-top:10px"><button class="btn" data-r="0">Annuler</button><button class="btn pri" data-r="1">OK</button></div></div>`;
    const fin = ok => { const v = Number(($('#dnb')?.value || '').replace(',', '.')); m.remove(); res(ok ? v : null); };
    m.addEventListener('click', e => { const b = e.target.closest('[data-r]'); if (b || e.target === m) fin(b?.dataset.r === '1'); });
    m.addEventListener('keydown', e => { if (e.key === 'Enter') fin(true); });
    $('#layer').appendChild(m); setTimeout(() => $('#dnb')?.focus(), 30);
  });
}
function finirForme(pts, mainLevee) {
  const T = tLot(), tolM = 2 / (LC.V.z * T.s);
  let poly = mainLevee ? LOT.simplifier(pts, tolM) : pts.slice();
  if (poly.length > 400) poly = LOT.simplifier(poly, tolM * 3);
  if (poly.length < 3 || LOT.aire(poly) < 1) { toast('Forme trop petite.'); lcDessiner(); return; }
  poly = poly.map(q => [Math.round(q[0] * 100) / 100, Math.round(q[1] * 100) / 100]);
  if (LC.but === 'contour') { LC.but = null; LC.outil = 'vue'; definirContour([poly], S.lot.plan ? 'plan' : 'dessin'); toast('Contour enregistré : ' + surfHa(LOT.aire(poly)) + ' ha'); return; }
  LC.forme = poly; LC.mesure = LOT.mesurer(S.lot, LC.ctx, poly);
  if (S.lotEcran === 'mesure') { ecranMesureMaj(); majHintLot(); }
  lcDessiner();
}
const coupeLigne = (p, t) => { const ax = LOT.axe(p), c = [ax.o[0] + ax.n[0] * t, ax.o[1] + ax.n[1] * t]; return [c, [c[0] + ax.u[0], c[1] + ax.u[1]]]; };
function coupeSous(sc) {
  const p = S.lot; if (!p.contour || !p.dec.o) return null;
  let best = null, bd = 24;
  (p.dec.coupes || []).forEach((t, k) => {
    const [a, b] = coupeLigne(p, t).map(lcEcran), dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1;
    const d = Math.abs((sc[0] - a[0]) * dy - (sc[1] - a[1]) * dx) / L; if (d < bd) { bd = d; best = k; }
  });
  if (best !== null && !LOT.dansContour(...lcMonde(sc), p.contour) && LOT.distContour(...lcMonde(sc), p.contour) > 30 / (LC.V.z * tLot().s)) return null;
  return best;
}
function deplacerCoupe(k, w) {
  const p = S.lot, c = p.dec.coupes, t = LOT.tDe(LOT.axe(p), w[0], w[1]);
  const lo = k > 0 ? c[k - 1] + 0.5 : -Infinity, hi = k < c.length - 1 ? c[k + 1] - 0.5 : Infinity;
  c[k] = Math.round(Math.min(hi, Math.max(lo, t)) * 100) / 100;
  LC.res = LOT.repartir(p, LC.ctx); lcDessiner(); majDecoupeInfos();
}
function lotSous(w) { const r = LC.res; if (!r) return null; const p = S.lot;
  for (const o of r.lots.filter(x => x.type === 'zone')) if (LOT.dansAnneau(w[0], w[1], o.ref.poly)) return o;
  if (!p.contour || !r.nbBandes || !LOT.dansContour(w[0], w[1], p.contour)) return null;
  const b = LOT.bandeDe(p.dec.coupes, LOT.tDe(LOT.axe(p), w[0], w[1])); return r.lots[LOT.numeroBande(p, b)];
}
function lotGps() { const g = LC.gps ? GPS.courant() : null; if (!g) return null; const w = LOT.versL93(g[0], g[1]); return { w, acc: g[2], lot: lotSous(w) }; }
const RAMPE = [[255, 247, 188], [254, 196, 79], [236, 112, 20], [204, 52, 20], [127, 29, 29]];
function couleurRampe(t) { t = Math.max(0, Math.min(1, t)) * (RAMPE.length - 1); const i = Math.min(RAMPE.length - 2, Math.floor(t)), f = t - i, a = RAMPE[i], b = RAMPE[i + 1]; return [0, 1, 2].map(k => Math.round(a[k] + (b[k] - a[k]) * f)); }
function canevasDensite(d) {
  const c = document.createElement('canvas'); c.width = d.nx; c.height = d.ny; const ctx = c.getContext('2d'), im = ctx.createImageData(d.nx, d.ny);
  const span = Math.max(1e-9, d.max - d.min);
  for (let j = 0; j < d.ny; j++) for (let i = 0; i < d.nx; i++) {
    const k = j * d.nx + i, o = ((d.ny - 1 - j) * d.nx + i) * 4; if (!d.dedans[k]) continue;
    const col = couleurRampe((d.val[k] - d.min) / span); im.data[o] = col[0]; im.data[o + 1] = col[1]; im.data[o + 2] = col[2]; im.data[o + 3] = 170;
  }
  ctx.putImageData(im, 0, 0); return c;
}
function cheminAnneaux(ctx, rings) { const T = tLot(); ctx.beginPath(); rings.forEach(r => r.forEach((w, i) => { const u = CP.appliquer(T, w); i ? ctx.lineTo(u[0], u[1]) : ctx.moveTo(u[0], u[1]); })); rings.forEach(() => ctx.closePath()); }
function lcDessiner() {
  const cv = LC.cv, p = S.lot; if (!cv || !p) return;
  const dpr = window.devicePixelRatio || 1, r = cv.getBoundingClientRect();
  if (cv.width !== Math.round(r.width * dpr) || cv.height !== Math.round(r.height * dpr)) { cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr); }
  const ctx = cv.getContext('2d'); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height);
  ctx.setTransform(dpr * LC.V.z, 0, 0, dpr * LC.V.z, dpr * LC.V.x, dpr * LC.V.y);
  const T = tLot(), lw = 1 / LC.V.z, A = w => CP.appliquer(T, w);
  if (LC.img && p.plan) { ctx.imageSmoothingQuality = 'high'; ctx.drawImage(LC.img, 0, 0, LC.dims.w, LC.dims.h); ctx.strokeStyle = 'rgba(0,0,0,.25)'; ctx.lineWidth = lw; ctx.strokeRect(0, 0, LC.dims.w, LC.dims.h); }
  const res = LC.geste ? null : LC.res, voirLots = S.lotEcran !== 'plan' || !LC.voirDens;
  // carte de densité
  if (LC.voirDens && p.contour && S.lotEcran !== 'lots') {
    const d = densiteLot();
    if (d) { LC.densCv ||= canevasDensite(d); const c = Math.cos(T.rot), sn = Math.sin(T.rot), k = T.s * d.pas, o = A([d.x0, d.y0 + d.ny * d.pas]);
      ctx.save(); cheminAnneaux(ctx, p.contour); ctx.clip('evenodd'); ctx.transform(k * c, k * sn, -k * sn, k * c, o[0], o[1]); ctx.imageSmoothingEnabled = true; ctx.drawImage(LC.densCv, 0, 0); ctx.restore(); }
  }
  // lots (bandes puis zones dessinées)
  if (res && p.contour && voirLots && S.lotEcran !== 'plan') {
    const ax = LOT.axe(p), c = p.dec.coupes || [];
    for (let b = 0; b <= c.length && res.nbBandes; b++) {
      const o = res.lots[LOT.numeroBande(p, b)]; if (!o) continue;
      cheminAnneaux(ctx, LOT.anneauxBande(p.contour, ax, b ? c[b - 1] : null, b < c.length ? c[b] : null)); if (!LC.voirDens) { ctx.fillStyle = o.col + '55'; ctx.fill('evenodd'); }
    }
  }
  if (S.lotEcran !== 'plan' || res) p.zones.forEach(z => { cheminAnneaux(ctx, [z.poly]); ctx.fillStyle = z.type === 'exclu' ? 'rgba(90,90,90,.45)' : z.col + '66'; ctx.fill(); ctx.strokeStyle = z.type === 'exclu' ? '#444' : z.col; ctx.lineWidth = 2 * lw; ctx.setLineDash(z.type === 'exclu' ? [6 * lw, 4 * lw] : []); ctx.stroke(); ctx.setLineDash([]); });
  // contour
  if (p.contour) { cheminAnneaux(ctx, p.contour); ctx.strokeStyle = '#173d2b'; ctx.lineWidth = 3 * lw; ctx.stroke(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 1 * lw; ctx.stroke(); }
  // limites entre bandes
  if (p.contour && p.dec.o && S.lotEcran !== 'plan' && (p.dec.coupes || []).length) {
    ctx.save(); cheminAnneaux(ctx, p.contour); ctx.clip('evenodd');
    const b = LOT.boite(p.contour.flat()), L = Math.hypot(b.x1 - b.x0, b.y1 - b.y0) * 1.5, ax = LOT.axe(p);
    p.dec.coupes.forEach((t, k) => {
      const c = [ax.o[0] + ax.n[0] * t, ax.o[1] + ax.n[1] * t], a = A([c[0] - ax.u[0] * L, c[1] - ax.u[1] * L]), z = A([c[0] + ax.u[0] * L, c[1] + ax.u[1] * L]);
      ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(z[0], z[1]); ctx.strokeStyle = LC.drag === k ? '#ff6a2b' : '#14211a'; ctx.lineWidth = (LC.drag === k ? 4 : 2.4) * lw; ctx.stroke();
    });
    ctx.restore();
  }
  // tiges
  if (LC.voirTiges && LC.ctx?.tiges.length && !(S.lotEcran === 'plan' && LC.voirDens && !LC.geste)) {
    const vmax = Math.max(...LC.ctx.tiges.map(t => t.v / t.n)) || 1;
    LC.ctx.tiges.forEach(t => { const u = A([t.x, t.y]); ctx.beginPath(); ctx.arc(u[0], u[1], (1.6 + 2.8 * Math.sqrt(t.v / t.n / vmax)) * lw, 0, 7); ctx.fillStyle = t.pos === 'hors' ? '#9aa39d' : (t.z >= 0 && LC.ctx.zs[t.z].type === 'exclu') ? '#6b7280' : '#173d2b'; ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 1 * lw; ctx.stroke(); });
  }
  // étiquettes des lots
  const cps = p.dec.coupes || [], largB = k => { const b = p.dec.inverse ? cps.length - k : k; return b > 0 && b < cps.length ? cps[b] - cps[b - 1] : Infinity; };
  if (res && voirLots && S.lotEcran !== 'plan') res.lots.forEach((o, i) => {
    if (o.cx === null) return; const u = A([o.cx, o.cy]);
    const taille = Math.min(Math.sqrt(o.surf), o.type === 'bande' ? largB(i) : Infinity) * T.s * LC.V.z; // largeur du lot à l'écran (px) : moins de texte si petit
    const l1 = String(o.num), l2 = taille > 54 ? vol(o.vol) + ' m³' : '', l3 = o.pers && taille > 80 ? o.pers.slice(0, 18) : '';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
    const txt = (s, y, px, w) => { ctx.font = `${w} ${px * lw}px system-ui,sans-serif`; ctx.strokeStyle = 'rgba(255,255,255,.95)'; ctx.lineWidth = 4 * lw; ctx.strokeText(s, u[0], u[1] + y * lw); ctx.fillStyle = '#14211a'; ctx.fillText(s, u[0], u[1] + y * lw); };
    if (!l2) txt(l1, 0, 13, 800); else { txt(l1, l3 ? -14 : -8, 17, 800); txt(l2, l3 ? 3 : 9, 12.5, 700); if (l3) txt(l3, 18, 11.5, 600); }
    ctx.textAlign = 'start'; ctx.textBaseline = 'alphabetic';
  });
  // forme mesurée, tracé en cours
  const forme = (pts, ferme) => { if (!pts || pts.length < 2) return; ctx.beginPath(); pts.forEach((w, i) => { const u = A(w); i ? ctx.lineTo(u[0], u[1]) : ctx.moveTo(u[0], u[1]); }); if (ferme) ctx.closePath(); };
  if (LC.forme && S.lotEcran === 'mesure') { forme(LC.forme, true); ctx.fillStyle = 'rgba(255,106,43,.25)'; ctx.fill(); ctx.strokeStyle = '#ff6a2b'; ctx.lineWidth = 3 * lw; ctx.stroke(); }
  if (LC.trace) { forme(LC.trace, LC.outil === 'poly'); ctx.strokeStyle = '#ff6a2b'; ctx.lineWidth = 3 * lw; ctx.setLineDash([8 * lw, 5 * lw]); ctx.stroke(); ctx.setLineDash([]); if (LC.outil === 'poly') LC.trace.forEach(w => { const u = A(w); ctx.beginPath(); ctx.arc(u[0], u[1], 5 * lw, 0, 7); ctx.fillStyle = '#ff6a2b'; ctx.fill(); }); }
  // repères de calage / direction / distance
  LC.pts2.forEach((q, i) => { const monde = LC.outil === 'dir' || (LC.outil === '2pts' && i % 2 === 0); const u = monde ? A(q) : q; ctx.fillStyle = monde ? '#e8461a' : '#173d2b'; ctx.beginPath(); ctx.arc(u[0], u[1], 7 * lw, 0, 7); ctx.fill(); });
  // position GPS
  const gp = lotGps();
  if (gp) { const u = A(gp.w); ctx.beginPath(); ctx.arc(u[0], u[1], Math.max(8 * lw, gp.acc * T.s), 0, 7); ctx.fillStyle = 'rgba(37,99,235,.15)'; ctx.fill(); ctx.beginPath(); ctx.arc(u[0], u[1], 7 * lw, 0, 7); ctx.fillStyle = '#2563eb'; ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 3 * lw; ctx.stroke(); }
  majStatutLot(gp);
}
function majStatutLot(gp) {
  const el = $('#lstatut'); if (!el) return;
  if (gp === undefined) gp = lotGps();
  let t = '';
  if (LC.gps && !gp) t = GPS.err || 'GPS : recherche de la position…';
  else if (gp) t = gp.lot ? `📍 Tu es dans le <b>lot ${gp.lot.num}</b>${gp.lot.pers ? ' (' + esc(gp.lot.pers) + ')' : ''} · ±${gp.acc} m` : `📍 Hors des lots · ±${gp.acc} m`;
  el.innerHTML = t;
}
function majHintLot() {
  const h = $('#lhint'); if (!h) return;
  const msg = { caler: 'Un doigt : déplacer les tiges et le contour importé sur le plan. Deux doigts : tourner' + (S.lot.plan?.verrou ? '.' : ' et ajuster la taille.'),
    ici: 'Touche sur le plan l\'endroit où tu te trouves.',
    '2pts': ['Touche une tige ou un coin du contour importé.', 'Touche le même endroit sur le plan.', 'Touche un 2e repère, loin du premier.', 'Touche ce 2e endroit sur le plan.'][LC.pts2.length],
    dist: ['Touche le début d\'une distance connue (barre d\'échelle…).', 'Touche la fin de cette distance.'][LC.pts2.length],
    dir: ['Touche un point de la future limite entre deux lots.', 'Touche un 2e point dans la même direction.'][LC.pts2.length],
    crayon: 'Dessine au doigt sans lever, la forme se ferme toute seule. Deux doigts : déplacer la vue.',
    poly: 'Touche les sommets un par un, puis « Terminer » (ou double-clic).' }[LC.outil];
  const cache = S.lotEcran === 'mesure' && LC.forme && LC.outil === 'crayon'; // déjà compris : on libère la vue
  h.textContent = cache ? '' : msg || ''; h.classList.toggle('hide', cache || !msg);
}
function majOutilsLot() {
  document.querySelectorAll('[data-act="l:outil"]').forEach(b => b.classList.toggle('on', b.dataset.v === LC.outil));
  const fin = $('#lfin'); if (fin) fin.classList.toggle('hide', LC.outil !== 'poly');
  majHintLot(); lcDessiner();
}

/* ---------- Découper ---------- */
function ecranDecoupe(el) {
  const p = S.lot, d = p.dec;
  if (!p.contour) { el.innerHTML = `<div class="empty">Il faut d'abord le contour de la parcelle.<br><br><button class="btn pri" data-act="l:ecran" data-v="plan">Aller au plan</button></div>`; return; }
  el.innerHTML = `${stageLot('min(56vh,600px)')}
  <div class="mode c3" role="group" aria-label="Découpage" style="margin-top:10px">${[['volume', 'Volume égal'], ['surface', 'Surface égale'], ['largeur', 'Largeur fixe']].map(([k, t]) => `<button class="${d.mode === k ? 'on' : ''}" data-act="l:dmode" data-v="${k}" ${k === 'volume' && p.vol.mode !== 'inv' ? 'disabled' : ''}>${t}</button>`).join('')}</div>
  ${d.mode === 'largeur' ? `<div class="rbloc"><div class="rlab">Largeur des bandes</div><div class="stepper"><button data-act="l:larg" data-v="-5" aria-label="Moins">−</button><b>${fmt(d.larg, 1)} <small class="muted" style="font-size:16px">m</small></b><button data-act="l:larg" data-v="5" aria-label="Plus">+</button></div></div>`
    : `<div class="rbloc"><div class="rlab">Nombre de lots</div><div class="stepper"><button data-act="l:nlots" data-v="-1" aria-label="Moins">−</button><b>${d.n}</b><button data-act="l:nlots" data-v="1" aria-label="Plus">+</button></div></div>`}
  <div class="tools" role="group" aria-label="Direction"><button data-act="l:angle" data-v="-5" aria-label="Tourner les limites à gauche">⟲ 5°</button><button data-act="l:angle" data-v="5" aria-label="Tourner les limites à droite">⟳ 5°</button><button data-act="l:outil" data-v="dir" class="${LC.outil === 'dir' ? 'on' : ''}">Tracer</button><button data-act="l:inverse" aria-label="Numéroter dans l'autre sens">1 ⇄ ${d.n}</button></div>
  <div id="ldinfos"></div>
  ${calquesLot()}
  <p class="small muted">Glisse une limite au doigt pour l'ajuster : les volumes se recalculent tout de suite. Touche un lot pour l'attribuer. « Tracer » : touche deux points pour donner la direction des limites.</p>`;
  majDecoupeInfos();
}
function majDecoupeInfos() {
  const el = $('#ldinfos'), r = LC.res; if (!el || !r) return;
  const bandes = r.lots.filter(o => o.type === 'bande');
  el.innerHTML = `<div class="tot" style="margin:6px 0"><div class="stat"><span>Lots</span><b>${r.lots.length}</b></div><div class="stat"><span>Moyenne / lot</span><b>${vol(r.moyBande)} <small>m³</small></b></div><div class="stat"><span>Écart max</span><b style="color:${r.ecartMax < 0.1 ? 'var(--ok)' : r.ecartMax < 0.25 ? 'var(--paintink)' : 'var(--danger)'}">${fmt(r.ecartMax * 100, 0)} <small>%</small></b></div></div>
  <div class="lchips">${bandes.map(o => `<button data-act="l:lot" data-k="${o.num - 1}" style="border-color:${o.col}"><i style="background:${o.col}"></i><b>${o.num}</b> ${vol(o.vol)} m³</button>`).join('')}</div>`;
}

/* ---------- Lots et attributaires ---------- */
function ecranLots(el) {
  const r = LC.res, p = S.lot;
  if (!r || !r.lots.length) { el.innerHTML = `<div class="empty">Aucun lot pour l'instant.<br><br><button class="btn pri" data-act="l:ecran" data-v="${p.contour ? 'decoupe' : 'plan'}">${p.contour ? 'Découper la parcelle' : 'Aller au plan'}</button></div>`; return; }
  const moy = r.vol / r.lots.length;
  el.innerHTML = `<div class="tot" style="margin:0 0 10px"><div class="stat"><span>Lots</span><b>${r.lots.length}</b></div><div class="stat"><span>Volume</span><b>${vol(r.vol)} <small>m³</small></b></div><div class="stat"><span>Surface</span><b>${surfHa(r.surf)} <small>ha</small></b></div></div>
  ${alertesLot(r)}
  <div class="list">${r.lots.map((o, i) => { const e = moy ? (o.vol - moy) / moy : 0;
    return `<button class="item lotrow" data-act="l:lotI" data-i="${i}"><span class="sw" style="background:${o.col}">${o.num}</span><span class="t"><b>${esc(o.pers || (o.type === 'zone' && o.ref.nom ? o.ref.nom : 'À attribuer'))}</b><span class="muted small">${surfHa(o.surf)} ha${o.n ? ' · ' + fmt(o.n, 0) + ' tiges' : ''}${o.type === 'zone' ? ' · dessiné' : ''}</span></span><span class="k">${vol(o.vol)} <small class="muted">m³</small><small class="d" style="display:block;font-size:12px;font-weight:600;color:${Math.abs(e) < 0.1 ? 'var(--mute)' : 'var(--paintink)'}">${Math.round(Math.abs(e) * 100) === 0 ? '' : e > 0 ? '+' : '−'}${fmt(Math.abs(e) * 100, 0)} %</small></span></button>`; }).join('')}</div>
  ${stageLot('min(46vh,460px)')}`;
}
function alertesLot(r) {
  const a = [];
  if (r.sans.n) a.push(`${fmt(r.sans.n, 0)} tige${r.sans.n > 1 ? 's' : ''} sans GPS (${vol(r.sans.v)} m³) ${S.lot.vol.sansGps === 'prorata' ? 'réparties au prorata de la surface' : 'non réparties'}.`);
  if (r.hors.n) a.push(`${fmt(r.hors.n, 0)} tige${r.hors.n > 1 ? 's' : ''} hors de la parcelle (${vol(r.hors.v)} m³) non comptée${r.hors.n > 1 ? 's' : ''}.`);
  if (r.exclu.surf) a.push(`Zones exclues : ${surfHa(r.exclu.surf)} ha${r.exclu.vol ? ', ' + vol(r.exclu.vol) + ' m³' : ''}.`);
  return a.length ? `<p class="small muted" style="margin:0 2px 10px">${a.map(esc).join('<br>')}</p>` : '';
}
function editerLot(o) {
  const p = S.lot, z = o.type === 'zone' ? o.ref : null, meta = z || p.lots[o.num - 1]; if (!meta) return;
  const m = document.createElement('div'); m.className = 'modal';
  let col = meta.col;
  m.innerHTML = `<div class="card" role="dialog" aria-modal="true"><h3 style="margin-top:0">Lot ${o.num} <span class="muted small">${vol(o.vol)} m³ · ${surfHa(o.surf)} ha</span></h3>
  ${z ? `<label class="f">Nom du lot<input type="text" id="leNom" value="${esc(z.nom)}" placeholder="ex. Lot du chemin"></label>` : ''}
  <label class="f" style="margin-top:8px">Attributaire<input type="text" id="lePers" value="${esc(meta.pers)}" placeholder="Nom et prénom" autocomplete="off"></label>
  <div class="lab">Couleur</div><div class="couls">${LOT.PALETTE.map(c => `<button data-c="${c}" class="${c === col ? 'on' : ''}" style="background:${c}" aria-label="Couleur ${c}"></button>`).join('')}</div>
  <label class="f" style="margin-top:8px">Note<input type="text" id="leNote" value="${esc(meta.note)}"></label>
  <div class="row" style="justify-content:space-between;margin-top:12px">${z ? '<button class="btn danger" data-r="suppr">Supprimer ce lot</button>' : '<span></span>'}<span class="row"><button class="btn" data-r="0">Annuler</button><button class="btn pri" data-r="1">Enregistrer</button></span></div></div>`;
  m.addEventListener('click', async e => {
    const c = e.target.closest('[data-c]'); if (c) { col = c.dataset.c; m.querySelectorAll('[data-c]').forEach(x => x.classList.toggle('on', x === c)); return; }
    const b = e.target.closest('[data-r]'); if (!b && e.target !== m) return;
    const r = b?.dataset.r;
    if (r === '1') { meta.pers = ($('#lePers').value || '').trim(); meta.note = ($('#leNote').value || '').trim(); meta.col = col; if (z) z.nom = ($('#leNom').value || '').trim(); meta.m = Date.now(); sauver('lots', p); }
    if (r === 'suppr') { if (!await confirmer('Supprimer ce lot dessiné ?', 'Son contenu revient aux bandes.', 'Supprimer')) return; p.zones = p.zones.filter(x => x !== z); (p.zonesSupprimees ||= []).push(z.id); sauver('lots', p); m.remove(); lotCalc(true); panelLot(); return; }
    m.remove(); if (r === '1') { lotCalc(false); panelLot(); }
  });
  $('#layer').appendChild(m); setTimeout(() => $('#lePers')?.focus(), 30);
}

/* ---------- Mesurer une forme ---------- */
function ecranMesure(el) {
  const p = S.lot, excl = p.zones.filter(z => z.type === 'exclu');
  if (LC.outil === 'vue' && !LC.forme) LC.outil = 'crayon';
  el.innerHTML = `${stageLot('min(56vh,600px)')}
  <div class="tools" role="group" aria-label="Outil">${[['crayon', '✎ Crayon'], ['poly', '⬠ Points'], ['vue', '✋ Vue']].map(([k, t]) => `<button data-act="l:outil" data-v="${k}" class="${LC.outil === k ? 'on' : ''}">${t}</button>`).join('')}<button data-act="l:effacerForme">Effacer</button></div>
  <button class="btn pri ${LC.outil === 'poly' ? '' : 'hide'}" id="lfin" data-act="l:finPoly" style="width:100%;margin-bottom:8px">Terminer la forme</button>
  <div id="lmes"></div>
  ${calquesLot()}
  ${excl.length ? `<h3>Zones exclues</h3><div class="list">${excl.map(z => `<div class="item"><span class="t"><b>${esc(z.nom || 'Zone exclue')}</b><span class="muted small">${surfHa(LOT.aire(z.poly))} ha</span></span><button class="btn danger" data-act="l:supprZone" data-id="${esc(z.id)}">Retirer</button></div>`).join('')}</div>` : ''}`;
  ecranMesureMaj();
}
function ecranMesureMaj() {
  const el = $('#lmes'); if (!el) return; const m = LC.mesure;
  if (!m) { el.innerHTML = '<p class="small muted" style="margin:4px 2px">Dessine une forme sur la carte : le volume qu\'elle contient s\'affiche tout de suite.</p>'; return; }
  el.innerHTML = `<div class="tot" style="margin:4px 0 8px"><div class="stat"><span>Volume</span><b>${m.vol === null ? '–' : vol(m.vol)} <small>m³</small></b></div><div class="stat"><span>Surface</span><b>${surfHa(m.surf)} <small>ha</small></b></div><div class="stat"><span>${m.n ? 'Tiges' : 'Par hectare'}</span><b>${m.n ? fmt(m.n, 0) : m.volHa === null ? '–' : fmt(m.volHa, 0) + ' <small>m³/ha</small>'}</b></div></div>
  ${m.n && m.volHa !== null ? `<p class="small muted" style="margin:0 2px 8px">${fmt(m.volHa, 0)} m³/ha${m.vol - m.vGps > 0.05 ? ' · dont ' + vol(m.vol - m.vGps) + ' m³ des tiges sans GPS, au prorata' : ''}</p>` : ''}
  <div class="two" style="gap:8px"><button class="btn paint" data-act="l:garder" data-v="lot">Garder comme lot</button><button class="btn" data-act="l:garder" data-v="exclu">Zone exclue</button></div>`;
}

/* ---------- Paramètres ---------- */
function ecranParamLot(el) {
  const p = S.lot, v = p.vol, inv = invDuLot(p), is = S.inventaires.slice().sort(CP.comparerFiches);
  el.innerHTML = `<div class="fields" style="grid-template-columns:repeat(2,minmax(0,1fr))">
    <label class="f">Forêt<input type="text" data-lchamp="foret" value="${esc(p.foret)}"></label><label class="f">Parcelle<input type="text" data-lchamp="parcelle" value="${esc(p.parcelle)}"></label>
    <label class="f">Date<input type="date" data-lchamp="date" value="${esc(p.date)}"></label></div>
  <h3>Origine du volume</h3>
  <div class="mode c3" role="group" aria-label="Origine du volume">${[['inv', 'Inventaire'], ['total', 'Volume total'], ['ha', 'Volume / ha']].map(([k, t]) => `<button class="${v.mode === k ? 'on' : ''}" data-act="l:vmode" data-v="${k}">${t}</button>`).join('')}</div>
  ${v.mode === 'inv' ? `<label class="f">Inventaire<select data-lchg="invId"><option value="">— choisir —</option>${is.map(i => `<option value="${esc(i.id)}" ${i.id === v.invId ? 'selected' : ''}>${esc((i.foret ? i.foret + ' · ' : '') + titreInv(i) + ' (' + i.tiges.length + ' tiges, ' + i.tiges.filter(t => t.g).length + ' GPS)')}</option>`).join('')}</select></label>
    <label class="f" style="margin-top:8px">Tiges comptées<select data-lchg="filtre">${INV.FILTRES.map(([k, t]) => `<option value="${esc(k)}" ${k === v.filtre ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>
    <div class="lab small muted" style="margin:10px 0 4px">Tiges sans position GPS</div>
    <div class="mode" style="grid-template-columns:repeat(2,minmax(0,1fr))"><button class="${v.sansGps === 'prorata' ? 'on' : ''}" data-act="l:sansGps" data-v="prorata">Au prorata de la surface</button><button class="${v.sansGps === 'ignorer' ? 'on' : ''}" data-act="l:sansGps" data-v="ignorer">Ne pas compter</button></div>
    ${inv ? `<p class="small muted">Volume calculé comme dans l'inventaire : ${esc(INV.libelleReglage(inv.calcul))}.</p>` : ''}`
    : v.mode === 'total' ? `<label class="f">Volume total à répartir (m³)<input type="number" inputmode="decimal" data-lchamp="vol.total" value="${esc(v.total ?? '')}"></label><p class="small muted">Réparti au prorata de la surface de chaque lot.</p>`
    : `<label class="f">Volume à l'hectare (m³/ha)<input type="number" inputmode="decimal" data-lchamp="vol.ha" value="${esc(v.ha ?? '')}"></label>`}
  <label class="f" style="margin-top:12px">Notes<textarea data-lchamp="notes">${esc(p.notes)}</textarea></label>
  <button class="btn pri" data-act="l:pvalider" style="width:100%;min-height:56px;margin-top:14px;font-size:18px">✓ Valider</button>
  <button class="btn danger" data-act="l:supprimer" style="width:100%;margin-top:22px">Supprimer cette répartition</button>`;
}

/* ---------- Exports ---------- */
function ecranExportLot(el) {
  el.innerHTML = `<div class="list">
  <button class="item big1" data-act="l:exp" data-v="pdf"><span class="t"><b>Plan des lots (PDF)</b><span class="muted small">${S.lot.plan ? 'Le plan avec les lots, leurs volumes et les attributaires' : 'Carte des lots à l\'échelle'} + tableau</span></span></button>
  <button class="item big1" data-act="l:exp" data-v="xlsx"><span class="t"><b>Tableau Excel</b><span class="muted small">Lots, attributaires, surfaces, volumes</span></span></button>
  <button class="item big1" data-act="l:exp" data-v="csv"><span class="t"><b>Tableau CSV</b><span class="muted small">Même tableau, texte séparé par des points-virgules</span></span></button>
  <button class="item big1" data-act="l:exp" data-v="shp"><span class="t"><b>Couche SIG (SHP)</b><span class="muted small">Polygones des lots en Lambert 93, pour QGIS</span></span></button></div>`;
}
const winAnsi = s => String(s ?? '').replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/œ/g, 'oe').replace(/Œ/g, 'OE').replace(/…/g, '...').replace(/[^ -~ -ÿ€]/g, '?');
async function exportLot(type) {
  const p = S.lot, r = LC.res, inv = invDuLot(p); if (!r || !r.lots.length) return toast('Aucun lot à exporter.');
  try {
    if (type === 'xlsx') return telecharger(LOT.nomFichier(p, 'xlsx'), new Blob([await INV.ecrireXlsx(JSZip, LOT.feuilles(p, r, inv))], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    if (type === 'csv') return telecharger(LOT.nomFichier(p, 'csv'), INV.csv(LOT.feuilles(p, r, inv)[0].lignes), 'text/csv;charset=utf-8');
    if (type === 'shp') {
      const ax = LOT.axe(p), c = p.dec.coupes || [], ents = [];
      for (let b = 0; b < r.nbBandes; b++) { const o = r.lots[LOT.numeroBande(p, b)], rings = LOT.anneauxBande(p.contour, ax, b ? c[b - 1] : null, b < c.length ? c[b] : null); if (rings.length) ents.push({ lot: o.num, type: 'bande', attrib: o.pers, surf: o.surf, vol: o.vol, note: o.ref?.note || '', rings }); }
      ents.sort((a, b) => a.lot - b.lot);
      r.lots.filter(o => o.type === 'zone').forEach(o => ents.push({ lot: o.num, type: 'dessine', attrib: o.pers, surf: o.surf, vol: o.vol, note: o.ref.nom || o.ref.note || '', rings: [o.ref.poly] }));
      p.zones.filter(z => z.type === 'exclu').forEach(z => ents.push({ lot: '', type: 'exclue', attrib: '', surf: LOT.aire(z.poly), vol: 0, note: z.nom || '', rings: [z.poly] }));
      const f = LOT.ecrireSHPPolygones(ents, p.contourSrc === 'shp' ? p.prj : ''), base = LOT.nomFichier(p, '').replace(/\.$/, '');
      const z = new JSZip(); ['shp', 'shx', 'dbf', 'prj', 'cpg'].forEach(k => z.file(base + '.' + k, f[k]));
      return telecharger(base + '.zip', await z.generateAsync({ type: 'blob' }));
    }
    if (type === 'pdf') return exportPDFLot();
  } catch (e) { toast('Export impossible : ' + e.message); }
}
async function exportPDFLot() {
  const p = S.lot, r = LC.res, inv = invDuLot(p);
  toast('Préparation du PDF…'); await chargerScript('lib/pdf-lib.js');
  const { PDFDocument, rgb, StandardFonts } = PDFLib;
  const out = await PDFDocument.create(), font = await out.embedFont(StandardFonts.Helvetica), gras = await out.embedFont(StandardFonts.HelveticaBold);
  let page, U, origine, echelle = 1; // U : monde → unités de la page (y vers le bas depuis « origine »)
  if (p.plan && p.T && LC.dims) {
    const rec = await DB.get('fichiers', p.plan.fichierId); if (!rec) throw new Error('plan introuvable sur cet appareil');
    if (p.plan.type === 'pdf') {
      const src = await PDFDocument.load(await rec.blob.arrayBuffer(), { ignoreEncryption: true });
      [page] = await out.copyPages(src, [p.plan.page - 1]); out.addPage(page);
      const mb = page.getMediaBox(); origine = [mb.x, mb.y + mb.height]; U = w => CP.appliquer(p.T, w);
    } else {
      const bytes = new Uint8Array(await rec.blob.arrayBuffer());
      const img = /png/i.test(rec.blob.type) || /\.png$/i.test(rec.nom) ? await out.embedPng(bytes) : await out.embedJpg(bytes);
      const k = Math.min(1, 842 / Math.max(LC.dims.w, LC.dims.h)) * 1.5; page = out.addPage([LC.dims.w * k, LC.dims.h * k]); page.drawImage(img, { x: 0, y: 0, width: LC.dims.w * k, height: LC.dims.h * k });
      origine = [0, LC.dims.h * k]; echelle = k; U = w => { const u = CP.appliquer(p.T, w); return [u[0] * k, u[1] * k]; };
    }
  } else {
    const b = boiteMondeLot(p), bw = Math.max(10, b.x1 - b.x0), bh = Math.max(10, b.y1 - b.y0), pays = bw > bh;
    const W = pays ? 842 : 595, H = pays ? 595 : 842, m = 40, s = Math.min((W - 2 * m) / bw, (H - 2 * m - 30) / bh);
    page = out.addPage([W, H]); origine = [0, H];
    U = w => [m + (w[0] - b.x0) * s + ((W - 2 * m) - bw * s) / 2, m + 30 + (b.y1 - w[1]) * s];
    // barre d'échelle et nord
    const pas = [10, 20, 25, 50, 100, 200, 250, 500, 1000].find(x => x * s > 60) || 1000;
    page.drawLine({ start: { x: m, y: 24 }, end: { x: m + pas * s, y: 24 }, thickness: 2, color: rgb(0, 0, 0) });
    page.drawText(pas + ' m', { x: m + pas * s + 6, y: 20, size: 9, font });
    page.drawText('N ↑'.replace('↑', '^'), { x: W - m - 20, y: H - m, size: 12, font: gras });
  }
  const P = w => { const u = U(w); return [origine[0] + u[0], origine[1] - u[1]]; };
  const chemin = rings => rings.map(rg => rg.map((w, i) => { const u = U(w); return (i ? 'L' : 'M') + u[0].toFixed(2) + ' ' + u[1].toFixed(2); }).join(' ') + ' Z').join(' ');
  const hex = c => rgb(parseInt(c.slice(1, 3), 16) / 255, parseInt(c.slice(3, 5), 16) / 255, parseInt(c.slice(5, 7), 16) / 255);
  const ax = LOT.axe(p), c = p.dec.coupes || [];
  for (let b = 0; b < r.nbBandes; b++) { const o = r.lots[LOT.numeroBande(p, b)], rings = LOT.anneauxBande(p.contour, ax, b ? c[b - 1] : null, b < c.length ? c[b] : null); if (rings.length) page.drawSvgPath(chemin(rings), { x: origine[0], y: origine[1], color: hex(o.col), opacity: 0.3, borderColor: rgb(0.08, 0.13, 0.1), borderWidth: 1 }); }
  p.zones.forEach(z => page.drawSvgPath(chemin([z.poly]), { x: origine[0], y: origine[1], color: z.type === 'exclu' ? rgb(0.4, 0.4, 0.4) : hex(z.col), opacity: z.type === 'exclu' ? 0.35 : 0.4, borderColor: z.type === 'exclu' ? rgb(0.25, 0.25, 0.25) : hex(z.col), borderWidth: 1.2, borderDashArray: z.type === 'exclu' ? [3, 2] : undefined }));
  if (p.contour) page.drawSvgPath(chemin(p.contour), { x: origine[0], y: origine[1], borderColor: rgb(0.09, 0.24, 0.17), borderWidth: 2 });
  const fs = Math.max(6, Math.min(14, 9 * echelle * 1.2));
  r.lots.forEach(o => {
    if (o.cx === null) return; const q = P([o.cx, o.cy]);
    const ls = [[String(o.num), gras, fs * 1.3], [vol(o.vol) + ' m³', font, fs], ...(o.pers ? [[winAnsi(o.pers).slice(0, 26), font, fs * 0.9]] : [])];
    let y = q[1] + (ls.length - 1) * fs * 0.6;
    ls.forEach(([t, f, sz]) => { const w = f.widthOfTextAtSize(t, sz); page.drawRectangle({ x: q[0] - w / 2 - 1.5, y: y - sz * 0.25, width: w + 3, height: sz * 1.05, color: rgb(1, 1, 1), opacity: 0.75 }); page.drawText(t, { x: q[0] - w / 2, y, size: sz, font: f, color: rgb(0.08, 0.13, 0.1) }); y -= sz * 1.15; });
  });
  // page tableau
  const T2 = out.addPage([595, 842]); let y = 800; const L = (t, x, sz = 10, f = font) => T2.drawText(winAnsi(t), { x, y, size: sz, font: f, color: rgb(0.08, 0.13, 0.1) });
  L('Répartition des lots - ' + [p.foret, p.parcelle ? 'parcelle ' + p.parcelle : ''].filter(Boolean).join(' '), 40, 15, gras); y -= 20;
  L((p.date ? p.date.split('-').reverse().join('/') + ' · ' : '') + LOT.libelleSource(p, inv), 40, 9); y -= 14;
  const d = densiteLot(); if (d) { L('Répartition du bois sur la parcelle : ' + d.avis + ' (de ' + fmt(d.min, 0) + ' à ' + fmt(d.max, 0) + ' m3/ha)', 40, 9); y -= 14; }
  y -= 10; const cols = [40, 80, 290, 360, 430, 500];
  ['Lot', 'Attributaire', 'Surface (ha)', 'Volume (m3)', 'm3/ha', 'Part'].forEach((t, i) => L(t, cols[i], 9.5, gras)); y -= 6;
  T2.drawLine({ start: { x: 40, y }, end: { x: 555, y }, thickness: 0.8, color: rgb(0.6, 0.6, 0.6) }); y -= 14;
  for (const o of r.lots) {
    if (y < 60) break;
    T2.drawRectangle({ x: 40, y: y - 2, width: 9, height: 9, color: hex(o.col) });
    L(String(o.num), 53, 10, gras); L((o.pers || (o.type === 'zone' ? o.ref.nom : '') || '').slice(0, 38), cols[1]); L(surfHa(o.surf), cols[2]); L(vol(o.vol), cols[3]); L(fmt(o.volHa, 0), cols[4]); L(fmt(o.part * 100, 1) + ' %', cols[5]); y -= 16;
  }
  T2.drawLine({ start: { x: 40, y: y + 10 }, end: { x: 555, y: y + 10 }, thickness: 0.8, color: rgb(0.6, 0.6, 0.6) }); y -= 4;
  L('Total', 53, 10, gras); L(surfHa(r.surf), cols[2], 10, gras); L(vol(r.vol), cols[3], 10, gras); L(r.surf ? fmt(r.vol / r.surf * 10000, 0) : '', cols[4], 10, gras); y -= 22;
  alertesLot(r).replace(/<[^>]+>/g, '\n').split('\n').map(s => s.replace(/&#39;/g, "'").replace(/&amp;/g, '&').trim()).filter(Boolean).forEach(s => { if (y > 40) { L(s, 40, 9); y -= 13; } });
  L('Fieldrop ' + VERSION, 40, 7.5);
  out.setTitle('Lots parcelle ' + (p.parcelle || '')); out.setProducer('Fieldrop ' + VERSION);
  await telecharger(LOT.nomFichier(p, 'pdf'), new Blob([await out.save()], { type: 'application/pdf' }));
}

/* ---------- Actions ---------- */
async function lotClic(a, b) {
  if (a === 'nouveau') return nouveauLotDialogue();
  if (a === 'ouvrir') return ouvrirLot(b.dataset.id);
  const p = S.lot; if (!p) return;
  if (a === 'ecran') allerLot(b.dataset.v);
  else if (a === 'menuPlan') menuPlanLot();
  else if (a === 'menuContour') menuContourLot();
  else if (a === 'outil') { LC.outil = LC.outil === b.dataset.v && b.dataset.v !== 'vue' ? 'vue' : b.dataset.v; LC.pts2 = []; LC.trace = null; if (LC.outil === 'ici') { LC.gps = true; GPS.start(); } if (!['crayon', 'poly'].includes(LC.outil)) LC.but = null; majOutilsLot(); }
  else if (a === 'gps') { LC.gps = !LC.gps; if (LC.gps) GPS.start(); else GPS.stop(); b.classList.toggle('on', LC.gps); lcDessiner(); }
  else if (a === 'recentrer') lcAjuster();
  else if (a === 'finPoly') { if (LC.trace && LC.trace.length >= 3) { const t = LC.trace; LC.trace = null; finirForme(t, false); } else toast('Touche au moins 3 sommets.'); }
  else if (a === 'effacerForme') { LC.forme = null; LC.mesure = null; LC.trace = null; ecranMesureMaj(); lcDessiner(); }
  else if (a === 'garder') {
    if (!LC.forme) return; const t = b.dataset.v, n = p.zones.filter(z => z.type === 'lot').length;
    p.zones.push({ id: uid('z'), type: t, nom: '', pers: '', col: t === 'exclu' ? '#777777' : LOT.PALETTE[((p.dec.coupes || []).length + 1 + n) % LOT.PALETTE.length], note: '', poly: LC.forme, src: p.plan ? 'plan' : 'monde', m: Date.now() });
    LC.forme = null; LC.mesure = null; sauver('lots', p); lotCalc(true); panelLot(); toast(t === 'exclu' ? 'Zone exclue : son bois n\'est compté dans aucun lot.' : 'Lot ajouté. Les bandes ont été recalculées sans lui.');
  }
  else if (a === 'supprZone') { const z = p.zones.find(x => x.id === b.dataset.id); if (!z) return; p.zones = p.zones.filter(x => x !== z); (p.zonesSupprimees ||= []).push(z.id); sauver('lots', p); lotCalc(true); panelLot(); }
  else if (a === 'dmode') { p.dec.mode = b.dataset.v; LOT.couper(p, LC.ctx); sauver('lots', p); lotCalc(false); panelLot(); }
  else if (a === 'nlots') { p.dec.n = Math.max(1, Math.min(200, p.dec.n + Number(b.dataset.v))); LOT.couper(p, LC.ctx); sauver('lots', p); lotCalc(false); panelLot(); }
  else if (a === 'larg') { const v = Number(b.dataset.v), l = p.dec.larg; p.dec.larg = Math.max(2, l + (l + v <= 5 || (v < 0 && l <= 10) ? Math.sign(v) : v)); LOT.couper(p, LC.ctx); sauver('lots', p); lotCalc(false); panelLot(); }
  else if (a === 'angle') { p.dec.angle = (((p.dec.angle ?? 0) + Number(b.dataset.v)) % 180 + 180) % 180; LOT.couper(p, LC.ctx); sauver('lots', p); lotCalc(false); lcDessiner(); majDecoupeInfos(); }
  else if (a === 'inverse') { p.dec.inverse = !p.dec.inverse; sauver('lots', p); lotCalc(false); lcDessiner(); majDecoupeInfos(); toast('Lot 1 à l\'autre bout. Les attributaires suivent les numéros.'); }
  else if (a === 'lot') { const o = LC.res?.lots[+b.dataset.k]; if (o) editerLot(o); }
  else if (a === 'lotI') { const o = LC.res?.lots[+b.dataset.i]; if (o) editerLot(o); }
  else if (a === 'vmode') { p.vol.mode = b.dataset.v; if (p.vol.mode !== 'inv' && p.dec.mode === 'volume') p.dec.mode = 'surface'; if (p.vol.mode === 'inv' && p.dec.mode === 'surface') p.dec.mode = 'volume'; sauver('lots', p); lotCalc(true); panelLot(); }
  else if (a === 'sansGps') { p.vol.sansGps = b.dataset.v; sauver('lots', p); lotCalc(true); panelLot(); }
  else if (a === 'pvalider') { document.activeElement?.blur?.(); await viderSauvegardes(); lotCalc(true); const nv = S.lotParamDepuis === 'nouveau'; allerLot(nv ? 'plan' : 'menu'); toast(nv ? 'Ajoute maintenant le plan ou le contour de la parcelle.' : 'Paramètres enregistrés'); }
  else if (a === 'supprimer') {
    if (!await confirmer('Supprimer cette répartition ?', 'Le découpage, les attributaires et le plan de ce projet seront effacés de cet appareil. L\'inventaire n\'est pas touché.', 'Supprimer')) return;
    if (p.plan?.fichierId) DB.del('fichiers', p.plan.fichierId).catch(() => {});
    await supprimer('lots', p.id); S.lots = S.lots.filter(x => x.id !== p.id); S.lot = null; go('lotsListe');
  }
  else if (a === 'exp') exportLot(b.dataset.v);
}
function lotInput(t) {
  const p = S.lot; if (!p) return; const k = t.dataset.lchamp;
  if (k === 'vol.total' || k === 'vol.ha') { const v = t.value === '' ? null : Number(t.value.replace(',', '.')); p.vol[k.slice(4)] = isFinite(v) ? v : null; sauver('lots', p); lotCalc(false); return; }
  p[k] = t.value; sauver('lots', p); if (k === 'parcelle' || k === 'foret') barre(titreLot(p), ECRANS_LOT[S.lotEcran] || p.foret, true);
}
async function lotChange(t) {
  const p = S.lot; if (!p) return; const k = t.dataset.lchg;
  if (k === 'voirDens') { LC.voirDens = t.checked; panelLot(); return; }
  if (k === 'voirTiges') { LC.voirTiges = t.checked; lcDessiner(); return; }
  if (k === 'invId') { p.vol.invId = t.value; const inv = invDuLot(p); if (inv) p.vol.filtre = inv.tiges.some(x => x.s === 'C') ? 'C' : 'tous'; sauver('lots', p); lotCalc(true); panelLot(); return; }
  if (k === 'filtre') { p.vol.filtre = t.value; sauver('lots', p); lotCalc(true); return; }
  if (k === 'verrou') { p.plan.verrou = t.checked; sauver('lots', p); majHintLot(); return; }
  if (k === 'page') { lcSnap(); p.plan.page = +t.value; await chargerPlanLot(p); LC.snap = null; sauver('lots', p); lcAjuster(); return; }
  if (k === 'echelle') {
    const den = Number(t.value); p.plan.den = den > 0 ? den : null;
    if (p.plan.den && p.T) { lcSnap(); const b = boiteMondeLot(p), c = b ? CP.appliquer(p.T, [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2]) : [p.T.tx, p.T.ty], ds = CP.pxParMetre(den, 1) / p.T.s; p.T.s *= ds; p.T.tx = c[0] + ds * (p.T.tx - c[0]); p.T.ty = c[1] + ds * (p.T.ty - c[1]); lcReproj(); LC.snap = null; }
    sauver('lots', p); lotCalc(false); panelLot();
  }
}

/* ================= COMPTE ET SYNCHRO ================= */
const CFG = self.CP_CONFIG || {};
const Sync = (() => {
  let B = null, user = null, enCours = false, encore = false, timer = null, jetonFrais = false, reessai = false;
  const etat = { texte: '', erreur: '', derniere: null, erreurInv: '', erreurLots: '' };
  const okDomaine = u => !CFG.domaine || (u?.email || '').toLowerCase().endsWith('@' + CFG.domaine);
  const pret = () => B && user && user.emailVerified && okDomaine(user);
  const CHUNK = 700000;
  async function init() {
    if (self.CPFirebaseMock) B = self.CPFirebaseMock;
    else if (CFG.firebase) { try { await chargerScript('lib/firebase-sync.js'); B = self.CPFirebase; B.init(CFG.firebase); } catch (e) { etat.erreur = 'Module de synchro indisponible'; return; } }
    else return;
    B.onAuth(async u => {
      user = u; majCompte();
      if (u && u.email && !S.profil) { // nom par défaut tiré de prenom.nom@…
        const [pr, no] = u.email.split('@')[0].split(/[._-]/); const cap = x => x ? x[0].toUpperCase() + x.slice(1) : '';
        S.profil = (cap(pr) + (no ? ' ' + no[0].toUpperCase() + '.' : '')).trim(); await DB.put('meta', { id: 'profil', nom: S.profil });
        const el = $('#profilNom'); if (el && !el.value) el.value = S.profil;
      }
      if (pret()) lancer();
    });
    window.addEventListener('online', () => lancer());
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { if (user && !user.emailVerified) verifierSilencieux(); else lancer(); } });
    setInterval(() => { if (user && !user.emailVerified && document.visibilityState === 'visible') verifierSilencieux(); }, 15000);
  }
  async function verifierSilencieux() { // la messagerie pro ouvre souvent le lien avant l'utilisateur : on revérifie tout seul
    try { const u = await B.recharger(); if (u.emailVerified) { user = u; majCompte(); toast('Adresse confirmée, synchro lancée.'); lancer(); } } catch (e) {}
  }
  function plusTard() { if (!pret()) return; clearTimeout(timer); timer = setTimeout(lancer, 4000); }
  async function lancer() {
    if (!pret()) return;
    if (enCours) { encore = true; return; }
    if (navigator.onLine === false) { etat.texte = 'Hors ligne : la synchro se fera au retour du réseau'; majCompte(); return; }
    enCours = true; etat.texte = 'Synchro en cours…'; etat.erreur = ''; majCompte();
    try {
      // Le jeton gardé sur l'appareil peut dater d'avant la confirmation de l'adresse : on le renouvelle une fois par ouverture
      if (!jetonFrais) { try { user = await B.recharger(); } catch (e) {} jetonFrais = true; }
      const mid = 'sync_' + user.uid;
      const meta = (await DB.get('meta', mid)) || { id: mid, push: 0, pull: 0 };
      const debut = Date.now(); let recus = 0;
      // 1) réception d'abord (marge de 10 min pour les horloges décalées), pour ne jamais écraser un changement fait ailleurs
      const depuis = Math.max(0, meta.pull - 600000); let maxVu = meta.pull; const recusIci = {};
      for (const st of ['fiches', 'cloisos']) {
        for (const d of await B.lireDepuis(st, depuis)) {
          maxVu = Math.max(maxVu, d.modifie || 0);
          const ouvert = st === 'fiches' && S.fiche && S.fiche.id === d.id ? nettoyer(S.fiche) : null; // la fiche à l'écran peut avoir une saisie pas encore écrite
          const loc = ouvert || await DB.get(st, d.id);
          if (loc && (loc.modifie || 0) === (d.modifie || 0)) continue;
          let rec = d.supprime ? { id: d.id, supprime: true, modifie: d.modifie } : (st === 'fiches' ? CP.assainirFiche : CP.assainirCloiso)({ ...lireJSON(d.json), id: d.id, modifie: d.modifie });
          if (!rec) continue;
          const locPlusRecente = loc && (loc.modifie || 0) > (d.modifie || 0);
          if (st === 'fiches' && loc && !loc.supprime && !rec.supprime && (loc.modifie || 0) > meta.push) {
            // fiche modifiée ici ET ailleurs depuis la dernière synchro : on fusionne au lieu d'écraser, même si la copie d'ici est la plus récente
            // (aucune placette perdue ; en cas de valeur différente, la version la plus récente garde la sienne)
            const r = locPlusRecente ? CP.fusionnerFiches(loc, rec) : CP.fusionnerFiches(rec, loc);
            if (locPlusRecente && memeContenu(r.fiche, loc)) continue; // rien de neuf venant de l'autre appareil
            rec = r.fiche;
          } else if (locPlusRecente) continue;
          else recusIci[st + d.id] = d.modifie;
          await DB.put(st, rec); recus++;
          if (st === 'fiches' && S.fiche && S.fiche.id === d.id && !rec.supprime) { Object.assign(S.fiche, rec); if (S.vue === 'fiche') panel(); }
        }
      }
      const morceaux = {};
      for (const d of await B.lireDepuis('fichiers', depuis)) { maxVu = Math.max(maxVu, d.modifie || 0); (morceaux[d.parent] ||= []).push(d); }
      for (const [pid, ms] of Object.entries(morceaux)) {
        if (await DB.get('fichiers', pid)) continue;
        if (ms.length < ms[0].n) continue; // morceaux incomplets : on réessaiera
        ms.sort((a, b) => a.k - b.k);
        await DB.put('fichiers', { id: pid, nom: ms[0].nom, blob: new Blob(ms.map(m => m.octets), { type: ms[0].type }), cree: ms[0].modifie, syncOK: true });
      }
      // 2) envoi de ce qui a changé ici (sauf ce qu'on vient de recevoir tel quel)
      for (const st of ['fiches', 'cloisos']) {
        for (const x of (await DB.all(st)) || []) {
          if ((x.modifie || 0) <= meta.push || recusIci[st + x.id] === x.modifie) continue;
          await B.ecrire(st, x.id, { json: x.supprime ? '' : JSON.stringify(nettoyer(x)), modifie: x.modifie || debut, supprime: !!x.supprime });
        }
      }
      for (const f of (await DB.all('fichiers')) || []) {
        if (f.syncOK) continue;
        const octets = new Uint8Array(await f.blob.arrayBuffer()); const n = Math.max(1, Math.ceil(octets.length / CHUNK)); const t = Date.now();
        for (let k = 0; k < n; k++) await B.ecrire('fichiers', f.id + '_' + k, { parent: f.id, k, n, nom: f.nom || '', type: f.blob.type || '', octets: octets.subarray(k * CHUNK, (k + 1) * CHUNK), modifie: t });
        await DB.put('fichiers', { ...f, syncOK: true });
      }
      meta.push = debut;
      meta.pull = maxVu; await DB.put('meta', meta); reessai = false;
      // Inventaires : synchro à part, pour qu'un refus (règles Firestore sans la collection « inventaires ») ne bloque pas les fiches et les cloisos
      try { recus += await syncInventaires(); etat.erreurInv = ''; }
      catch (e) { etat.erreurInv = /permission|PERMISSION|insufficient/.test((e.code || '') + ' ' + (e.message || '')) ? 'Inventaires non synchronisés : le serveur refuse la collection « inventaires » (règles Firestore à compléter).' : 'Inventaires non synchronisés : ' + (e.message || e); }
      // Lots : collection indépendante, même principe (un refus ne bloque rien d'autre)
      let lotOuvertRecu = false;
      try { const r = await syncLots(); recus += r.recus; lotOuvertRecu = r.ouvert; etat.erreurLots = ''; }
      catch (e) { etat.erreurLots = /permission|PERMISSION|insufficient/.test((e.code || '') + ' ' + (e.message || '')) ? 'Lots non synchronisés : le serveur refuse la collection « lots » (règles Firestore à compléter, voir firestore.rules).' : 'Lots non synchronisés : ' + (e.message || e); }
      etat.derniere = new Date(); etat.texte = '';
      if (recus) { await charger(); if (['accueil', 'fiches', 'cloisos', 'inventaires', 'lotsListe'].includes(S.vue)) go(S.vue); else { if (S.vue === 'inventaire') panelInv(); if (S.vue === 'lot' && lotOuvertRecu) { if (!S.lot) go('lotsListe'); else { lotCalc(false); if (LC.cv) lcDessiner(); else panelLot(); } } toast(recus + ' élément(s) reçu(s) d\'un autre appareil'); } }
    } catch (e) {
      const refus = /permission|PERMISSION|insufficient/.test((e.code || '') + ' ' + (e.message || ''));
      if (refus && !reessai) { reessai = true; jetonFrais = false; encore = true; etat.texte = 'Renouvellement de la connexion…'; return; }
      etat.erreur = refus ? 'Accès refusé par le serveur pour ' + (user?.email || '?') + ' (adresse non confirmée côté serveur ou hors @' + (CFG.domaine || '') + '). Déconnecte-toi puis reconnecte-toi.' : /network|unavailable|offline|fetch/i.test((e.code || '') + (e.message || '')) ? 'Pas de réseau, nouvel essai plus tard' : 'Erreur de synchro : ' + (e.message || e);
      etat.texte = '';
    } finally { enCours = false; majCompte(); if (encore) { encore = false; lancer(); } }
  }
  async function syncInventaires() {
    const mid = 'syncinv_' + user.uid, st = 'inventaires';
    const meta = (await DB.get('meta', mid)) || { id: mid, push: 0, pull: 0 };
    const debut = Date.now(); let recus = 0, maxVu = meta.pull; const recusIci = {};
    for (const d of await B.lireDepuis(st, Math.max(0, meta.pull - 600000))) {
      maxVu = Math.max(maxVu, d.modifie || 0);
      const ouvert = S.inv && S.inv.id === d.id ? S.inv : null; // l'inventaire en cours de saisie peut avoir des tiges pas encore écrites
      const loc = ouvert || await DB.get(st, d.id);
      if (loc && (loc.modifie || 0) === (d.modifie || 0)) continue;
      let rec = d.supprime ? { id: d.id, supprime: true, modifie: d.modifie } : INV.assainirInventaire({ ...lireJSON(d.json), id: d.id, modifie: d.modifie });
      if (!rec) continue;
      if (loc && !loc.supprime && !rec.supprime && (loc.modifie || 0) > meta.push) {
        // modifié ici ET ailleurs depuis la dernière synchro : on fusionne, même si la copie locale est la plus récente
        INV.migrerInventaire(rec);
        const r = INV.fusionnerInventaires(loc, rec);
        if (!r.ajoutees && !r.majs && r.inv.tiges.length === loc.tiges.length && r.inv.tigesSupprimees.length === (loc.tigesSupprimees || []).length) continue; // rien de neuf
        rec = r.inv;
      } else if (loc && (loc.modifie || 0) > (d.modifie || 0)) continue;
      else recusIci[d.id] = d.modifie;
      await DB.put(st, nettoyer(rec)); recus++;
      if (ouvert && !rec.supprime) Object.assign(S.inv, rec);
    }
    let trop = [];
    for (const x of (await DB.all(st)) || []) {
      if ((x.modifie || 0) <= meta.push || recusIci[x.id] === x.modifie) continue;
      const json = x.supprime ? '' : JSON.stringify(nettoyer(x));
      if (json.length > 1000000) { trop.push(x.parcelle || x.id); continue; } // limite d'un document Firestore
      await B.ecrire(st, x.id, { json, modifie: x.modifie || debut, supprime: !!x.supprime });
    }
    meta.push = debut; meta.pull = maxVu; await DB.put('meta', meta);
    if (trop.length) throw new Error('inventaire trop gros pour la synchro (' + trop.join(', ') + ') : exporte-le ou scinde-le');
    return recus;
  }
  async function syncLots() {
    const mid = 'synclots_' + user.uid, st = 'lots';
    const meta = (await DB.get('meta', mid)) || { id: mid, push: 0, pull: 0 };
    const debut = Date.now(); let recus = 0, maxVu = meta.pull, ouvert = false; const recusIci = {};
    for (const d of await B.lireDepuis(st, Math.max(0, meta.pull - 600000))) {
      maxVu = Math.max(maxVu, d.modifie || 0);
      const enCours = S.lot && S.lot.id === d.id ? nettoyer(S.lot) : null; // le projet à l'écran peut avoir une modification pas encore écrite
      const loc = enCours || await DB.get(st, d.id);
      if (loc && (loc.modifie || 0) === (d.modifie || 0)) continue;
      let rec = d.supprime ? { id: d.id, supprime: true, modifie: d.modifie } : LOT.assainirProjet({ ...lireJSON(d.json), id: d.id, modifie: d.modifie });
      if (!rec) continue;
      if (loc && !loc.supprime && !rec.supprime && (loc.modifie || 0) > meta.push) {
        // modifié ici ET ailleurs depuis la dernière synchro : attributaires et zones fusionnés, rien de perdu
        const r = LOT.fusionnerProjets(loc, rec);
        if (!r.changements && (loc.modifie || 0) >= (rec.modifie || 0)) continue;
        rec = r.projet; rec.modifie = Math.max(Date.now(), rec.modifie);
      } else if (loc && (loc.modifie || 0) > (d.modifie || 0)) continue;
      else recusIci[d.id] = d.modifie;
      await DB.put(st, nettoyer(rec)); recus++;
      if (enCours) { ouvert = true; if (rec.supprime) S.lot = null; else { Object.keys(S.lot).forEach(k => delete S.lot[k]); Object.assign(S.lot, rec); } }
    }
    for (const x of (await DB.all(st)) || []) {
      if ((x.modifie || 0) <= meta.push || recusIci[x.id] === x.modifie) continue;
      const json = x.supprime ? '' : JSON.stringify(nettoyer(x));
      if (json.length > 1000000) throw new Error('répartition trop grosse pour la synchro (' + (x.parcelle || x.id) + ')');
      await B.ecrire(st, x.id, { json, modifie: x.modifie || debut, supprime: !!x.supprime });
    }
    meta.push = debut; meta.pull = maxVu; await DB.put('meta', meta);
    return { recus, ouvert };
  }
  const msgErr = e => ({ 'auth/invalid-credential': 'Adresse ou mot de passe incorrect.', 'auth/wrong-password': 'Adresse ou mot de passe incorrect.', 'auth/user-not-found': 'Aucun compte avec cette adresse.',
    'auth/email-already-in-use': 'Un compte existe déjà avec cette adresse : connecte-toi.', 'auth/weak-password': 'Mot de passe trop court (6 caractères minimum).', 'auth/invalid-email': 'Adresse e-mail invalide.',
    'auth/network-request-failed': 'Pas de réseau.', 'auth/too-many-requests': 'Trop d\'essais, réessaie dans quelques minutes.' }[e?.code] || ('Erreur : ' + (e?.message || e)));
  function carteHTML() {
    if (!B) return `<p class="small muted" style="margin:0">${CFG.firebase || self.CPFirebaseMock ? esc(etat.erreur || 'Chargement…') : 'Synchro pas encore configurée sur cette version.'}</p>`;
    if (!user) return `<p class="small muted" style="margin-top:0">Connecte-toi avec ton adresse ${CFG.domaine ? '@' + esc(CFG.domaine) : ''} pour retrouver tes fiches, tes cloisos, tes inventaires et tes lots sur tous tes appareils.</p>
      <div class="fields" style="grid-template-columns:minmax(0,1fr)"><label class="f">Adresse e-mail<input type="text" id="cEmail" inputmode="email" autocomplete="username" placeholder="prenom.nom@${esc(CFG.domaine || 'exemple.fr')}"></label>
      <label class="f">Mot de passe<input type="password" id="cMdp" autocomplete="current-password" style="min-height:44px;border:1px solid var(--line);border-radius:10px;background:var(--card);padding:8px 10px;font-size:16px;width:100%"></label></div>
      <div class="row" style="margin-top:10px"><button class="btn pri" data-act="cConnexion">Se connecter</button><button class="btn" data-act="cCreer">Créer mon compte</button><button class="btn" data-act="cOubli" style="border:0">Mot de passe oublié</button></div>`;
    if (!user.emailVerified) return `<p style="margin-top:0">Un mail de confirmation a été envoyé à <b>${esc(user.email)}</b>. Ouvre le lien qu'il contient (regarde aussi dans les indésirables). Si la page dit que le lien est expiré ou déjà utilisé, c'est souvent que la messagerie l'a déjà ouvert pour toi : touche simplement « J'ai confirmé ». Si tu renvoies un mail, seul le dernier reçu marche.</p>
      <div class="row"><button class="btn pri" data-act="cVerifie">J'ai confirmé</button><button class="btn" data-act="cRenvoyer">Renvoyer le mail</button><button class="btn" data-act="cDeco">Se déconnecter</button></div>`;
    if (!okDomaine(user)) return `<p style="margin-top:0">Connecté avec <b>${esc(user.email)}</b>, mais seules les adresses @${esc(CFG.domaine)} peuvent synchroniser.</p><div class="row"><button class="btn" data-act="cDeco">Se déconnecter</button></div>`;
    return `<p style="margin-top:0">Connecté : <b>${esc(user.email)}</b><br><span class="small ${etat.erreur ? '' : 'muted'}" style="${etat.erreur ? 'color:var(--danger)' : ''}">${esc(etat.erreur || etat.texte || (etat.derniere ? 'Dernière synchro à ' + etat.derniere.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : 'Synchro automatique dès qu\'il y a du réseau'))}</span>${etat.erreurInv && !etat.erreur ? `<br><span class="small" style="color:var(--danger)">${esc(etat.erreurInv)}</span>` : ''}${etat.erreurLots && !etat.erreur ? `<br><span class="small" style="color:var(--danger)">${esc(etat.erreurLots)}</span>` : ''}</p>
      <div class="row"><button class="btn pri" data-act="cSync">Synchroniser maintenant</button><button class="btn" data-act="cDeco">Se déconnecter</button></div>`;
  }
  function majCompte() { const el = $('#compte'); if (el) el.innerHTML = carteHTML(); }
  async function action(a) {
    const email = ($('#cEmail')?.value || '').trim(), mdp = $('#cMdp')?.value || '';
    try {
      if (a === 'cConnexion') { if (!email || !mdp) return toast('Remplis l\'adresse et le mot de passe.'); await B.connexion(email, mdp); }
      if (a === 'cCreer') {
        if (!email || !mdp) return toast('Remplis l\'adresse et le mot de passe.');
        if (CFG.domaine && !email.toLowerCase().endsWith('@' + CFG.domaine)) return toast('Utilise ton adresse @' + CFG.domaine + '.');
        await B.creerCompte(email, mdp); toast('Compte créé : confirme ton adresse avec le mail reçu.');
      }
      if (a === 'cOubli') { if (!email) return toast('Écris ton adresse e-mail d\'abord.'); await B.motDePasseOublie(email); toast('Mail de réinitialisation envoyé à ' + email); }
      if (a === 'cVerifie') { user = await B.recharger(); majCompte(); if (user.emailVerified) { toast('Adresse confirmée, synchro lancée.'); lancer(); } else toast('Pas encore confirmée : ouvre le lien du mail.'); }
      if (a === 'cRenvoyer') { await B.renvoyerMail(); toast('Mail renvoyé.'); }
      if (a === 'cDeco') { await B.deconnexion(); toast('Déconnecté. Tes données restent sur cet appareil.'); }
      if (a === 'cSync') { reessai = false; lancer(); }
    } catch (e) { toast(msgErr(e)); }
  }
  return { init, plusTard, lancer, carteHTML, majCompte, action, get actif() { return !!B; } };
})();

/* ================= SAUVEGARDE ================= */
/* Copie de secours locale : à la première ouverture d'une nouvelle version, tout ce qui est sur l'appareil (fiches, cloisos,
   inventaires, tels quels) est copié avant que cette version n'y touche. Les deux dernières copies sont gardées.
   Les plans (fichiers) ne sont jamais modifiés par une mise à jour : ils restent à leur place. */
async function copieDeSecours() {
  try {
    if (!DB.persistant) return;
    const mv = await DB.get('meta', 'version');
    if (mv && mv.v === VERSION) return;
    const [fiches, cloisos, inventaires, lots] = await Promise.all(['fiches', 'cloisos', 'inventaires', 'lots'].map(st => DB.all(st)));
    if ((fiches || []).length || (cloisos || []).length || (inventaires || []).length || (lots || []).length) {
      const prec = await DB.get('meta', 'secours');
      if (prec) await DB.put('meta', { ...prec, id: 'secours_prec' });
      await DB.put('meta', { id: 'secours', avant: mv?.v || '', vers: VERSION, date: Date.now(), fiches: fiches || [], cloisos: cloisos || [], inventaires: inventaires || [], lots: lots || [] });
    }
    await DB.put('meta', { id: 'version', v: VERSION });
  } catch (e) {}
}
async function exportSecours() {
  const c = await DB.get('meta', 'secours'); if (!c) return toast('Aucune copie de secours sur cet appareil.');
  const data = { app: 'centre-pro', version: c.avant || 'copie', date: new Date(c.date).toISOString(), copieDeSecours: true, fiches: c.fiches, inventaires: c.inventaires, cloisos: c.cloisos, lots: c.lots || [], fichiers: [] };
  await telecharger(`Fieldrop_copie_secours_${new Date(c.date).toISOString().slice(0, 10)}.json`, JSON.stringify(data), 'application/json');
}
async function exportTout() {
  const fichiers = [];
  for (const p of [...S.cloisos, ...S.lots]) if (p.plan?.fichierId) { const r = await DB.get('fichiers', p.plan.fichierId); if (r) fichiers.push({ id: r.id, nom: r.nom, type: r.blob.type, b64: await blobToB64(r.blob) }); }
  // app: 'centre-pro' gardé volontairement (ancien nom) : compatibilité avec les sauvegardes existantes et les collègues pas encore à jour
  const data = { app: 'centre-pro', version: VERSION, date: new Date().toISOString(), fiches: S.fiches, inventaires: S.inventaires, cloisos: S.cloisos.map(p => JSON.parse(JSON.stringify(p, (k, v) => k === 'analyse' ? undefined : v))), lots: S.lots, fichiers };
  await telecharger(`Fieldrop_sauvegarde_${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(data), 'application/json');
}
async function importTout() {
  const f = await choisirFichier('.json,application/json'); if (!f) return;
  try {
    const d = lireJSON(await f.text()); if (!d || d.app !== 'centre-pro') throw new Error('ce fichier ne vient pas de Fieldrop (ni de Centre Pro)');
    const liste = (v, fn) => (Array.isArray(v) ? v : []).map(x => fn(x)).filter(x => x && !x.supprime);
    d.fiches = liste(d.fiches, CP.assainirFiche); d.cloisos = liste(d.cloisos, CP.assainirCloiso); d.inventaires = liste(d.inventaires, INV.assainirInventaire); d.lots = liste(d.lots, LOT.assainirProjet);
    let nf = 0, nc = 0, ni = 0, nl = 0;
    for (const r of Array.isArray(d.fichiers) ? d.fichiers : []) {
      if (!r || typeof r.id !== 'string' || !r.id || typeof r.b64 !== 'string') continue;
      const type = typeof r.type === 'string' && /^[\w.+-]+\/[\w.+-]+$/.test(r.type) ? r.type : '';
      await DB.put('fichiers', { id: r.id, nom: typeof r.nom === 'string' ? r.nom : '', blob: new Blob([b64ToBytes(r.b64)], { type }) });
    }
    for (const x of d.fiches) { const cur = S.fiches.find(y => y.id === x.id); if (!cur || (x.modifie || 0) > (cur.modifie || 0)) { await DB.put('fiches', x); nf++; } }
    for (const x of d.cloisos) { const cur = S.cloisos.find(y => y.id === x.id); if (!cur || (x.modifie || 0) > (cur.modifie || 0)) { await DB.put('cloisos', x); nc++; } }
    for (const x of d.inventaires) { const cur = S.inventaires.find(y => y.id === x.id); if (!cur || (x.modifie || 0) > (cur.modifie || 0)) { await DB.put('inventaires', x); ni++; } }
    for (const x of d.lots) { const cur = S.lots.find(y => y.id === x.id); if (!cur || (x.modifie || 0) > (cur.modifie || 0)) { await DB.put('lots', x); nl++; } }
    await charger(); vueAccueil(); toast(`Importé : ${nf} fiche(s), ${nc} projet(s) cloisos, ${ni} inventaire(s), ${nl} répartition(s) de lots (le plus récent est gardé).`);
  } catch (e) { toast('Import impossible : ' + e.message); }
}

/* ================= NAVIGATION ET ÉVÉNEMENTS ================= */
function go(v) { stopInv(); LC.gps = false; LC.ro?.disconnect(); LC.cv = null; S.vue = v; window.scrollTo(0, 0); ({ accueil: vueAccueil, fiches: vueFiches, cloisos: vueCloisos, inventaires: vueInventaires, lotsListe: vueLots })[v](); }
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-act]'); if (!b) return; const a = b.dataset.act;
  if (a.startsWith('i:')) return invClic(a.slice(2), b);
  if (a.startsWith('l:')) return lotClic(a.slice(2), b);
  if (a === 'retour') { if (S.vue === 'lot') { if (!retourLot()) { S.lot = null; go('lotsListe'); } } else if (S.vue === 'inventaire') { if (!retourInv()) { S.inv = null; go('inventaires'); } } else if (S.vue === 'fiche') { S.fiche = null; go('fiches'); } else if (S.vue === 'projet') { S.projet = null; cv = null; roStage?.disconnect(); go('cloisos'); } else go('accueil'); }
  else if (a === 'go') go(b.dataset.v);
  else if (a === 'nouvelleFiche') { const f = CP.nouvelleFiche(); f.placettes[0].auteur = S.profil; const last = S.fiches.slice().sort((x, y) => y.modifie - x.modifie)[0]; if (last) f.foret = last.foret; S.fiches.push(f); await DB.put('fiches', f); S.fiche = f; S.onglet = 'placettes'; S.pIdx = 0; S.vue = 'fiche'; vueFiche(); document.querySelector('[data-champ="parcelle"]')?.focus(); }
  else if (a === 'ouvrirFiche') { S.fiche = S.fiches.find(f => f.id === b.dataset.id); S.onglet = 'placettes'; S.pIdx = 0; S.vue = 'fiche'; window.scrollTo(0, 0); vueFiche(); }
  else if (a === 'onglet') { S.onglet = b.dataset.v; document.querySelectorAll('.tabs button').forEach(t => t.setAttribute('aria-selected', t.dataset.v === S.onglet)); panel(); }
  else if (a === 'placette') { S.pIdx = +b.dataset.i; panel(); }
  else if (a === 'ajoutPlacette') { S.fiche.placettes.push(CP.placetteVide(S.fiche.placettes.length + 1, S.profil)); S.pIdx = S.fiche.placettes.length - 1; sauver('fiches', S.fiche); panel(); }
  else if (a === 'supprPlacette') { if (await confirmer('Supprimer la placette ' + (S.pIdx + 1) + ' ?', 'Ses valeurs seront effacées.', 'Supprimer')) { (S.fiche.placettesSupprimees ||= []).push(S.fiche.placettes[S.pIdx].id); S.fiche.placettes.splice(S.pIdx, 1); S.fiche.placettes.forEach((p, i) => (p.n = i + 1)); S.pIdx = Math.max(0, S.pIdx - 1); sauver('fiches', S.fiche); panel(); } }
  else if (a === 'mode') { S.mode = b.dataset.v; panel(); }
  else if (a === 'cell') tapCell(b);
  else if (a === 'exportExcel') exportExcel();
  else if (a === 'recevoir') recevoirFiches();
  else if (a === 'profil') { const v = ($('#profilNom')?.value || '').trim(); S.profil = v; await DB.put('meta', { id: 'profil', nom: v }); toast(v ? 'Nom enregistré : ' + v : 'Nom effacé'); }
  else if (a === 'menuFiche') menuFiche();
  else if (a === 'nouveauProjet') nouveauProjet();
  else if (a === 'ouvrirProjet') ouvrirProjet(b.dataset.id);
  else if (a === 'lmode') { const l = S.projet.lignes.find(x => String(x.id) === b.dataset.lid); l.mode = b.dataset.v; ED.sel = ED.sel.filter(x => x.lid !== l.id); majEd(); const el = document.querySelector(`.lgn[data-lid="${l.id}"]`); el.outerHTML = lgnHTML(l); sauver('cloisos', S.projet); majStatsProjet(); dessiner(); }
  else if (a === 'outil') { outil = b.dataset.v; pts2 = []; ED.sel = []; ED.trace = null; ED.sousOutil = 'select'; document.querySelectorAll('.tools button').forEach(t => t.classList.toggle('on', t.dataset.v === outil));
    $('#edPanel')?.classList.toggle('hide', outil !== 'edit'); document.querySelector('.nudge')?.classList.toggle('hide', outil === 'edit'); majEd(); majHint(); dessiner(); }
  else if (a === 'ed') edAction(b.dataset.v);
  else if (a === 'edSel') { ED.modeSel = b.dataset.v; majEd(); }
  else if (a === 'edOutil') { ED.sousOutil = b.dataset.v; if (b.dataset.v !== 'ligne') ED.trace = null; majEd(); majHint(); dessiner(); }
  else if (a === 'nudge') nudge(b.dataset.v);
  else if (a === 'ajusterVue') ajusterVue();
  else if (a === 'choisirPlan') choisirPlan();
  else if (a === 'exportPDF') exportPDF();
  else if (a === 'raccorder') raccorderProjet();
  else if (a === 'annulerRaccord') { S.projet.lignes.forEach(l => (l.ext = null)); sauver('cloisos', S.projet); vueProjet(); dessiner(); majStatsProjet(); }
  else if (a === 'exportSHP') exportSHP();
  else if (a === 'menuProjet') menuProjet();
  else if (a === 'exportTout') exportTout();
  else if (a === 'exportSecours') exportSecours();
  else if (a.startsWith('c') && ['cConnexion', 'cCreer', 'cOubli', 'cVerifie', 'cRenvoyer', 'cDeco', 'cSync'].includes(a)) Sync.action(a);
  else if (a === 'importTout') importTout();
});
document.addEventListener('change', async e => {
  const t = e.target, a = t.dataset.act, p = S.projet;
  if (t.dataset.ichg) return invChange(t);
  if (t.dataset.lchg) return lotChange(t);
  if (a === 'parallele') { p.parallele = t.checked; sauver('cloisos', p); majStatsProjet(); dessiner(); }
  if (a === 'numeros') { p.numeros = t.checked; sauver('cloisos', p); dessiner(); }
  if (a === 'brut') { p.brut = t.checked; sauver('cloisos', p); dessiner(); }
  if (a === 'edAjout') { ED.ajoutSel = t.checked; }
  if (a === 'edAimant') { ED.aimant = t.checked; }
  if (a === 'verrou') { p.plan.verrou = t.checked; sauver('cloisos', p); majHint(); }
  if (a === 'page') { p.plan.page = +t.value; await chargerPlan(p); sauver('cloisos', p); ajusterVue(); }
  if (a === 'echelle') {
    const den = Number(t.value); p.plan.den = den > 0 ? den : null;
    if (p.plan.den && planDims) { const c = centreCloisosU(p), ds = CP.pxParMetre(den, 1) / p.T.s; p.T.s *= ds; p.T.tx = c[0] + ds * (p.T.tx - c[0]); p.T.ty = c[1] + ds * (p.T.ty - c[1]); }
    const v = document.querySelector('[data-act="verrou"]'); if (v) { v.disabled = !p.plan.den; if (!p.plan.den) { v.checked = false; p.plan.verrou = false; } }
    sauver('cloisos', p); dessiner();
  }
});
document.addEventListener('input', e => {
  const t = e.target;
  if ((t.dataset.ichamp || t.dataset.ipe || t.dataset.bin) && S.vue === 'inventaire') return invInput(t);
  if (t.dataset.lchamp && S.vue === 'lot') return lotInput(t);
  if (t.dataset.champ && S.fiche) {
    const k = t.dataset.champ; S.fiche[k] = k === 'surface' ? (t.value === '' ? null : Number(t.value)) : t.value; sauver('fiches', S.fiche);
    if (k === 'parcelle' || k === 'foret') barre('Parcelle ' + (S.fiche.parcelle || '?'), S.fiche.foret, true, `<button data-act="menuFiche" aria-label="Actions">&#8942;</button>`);
  }
  if (t.dataset.pchamp && S.projet) { S.projet[t.dataset.pchamp] = t.value; sauver('cloisos', S.projet); }
});

async function charger() {
  S.profil = (await DB.get('meta', 'profil'))?.nom || S.profil || '';
  const sec = await DB.get('meta', 'secours'); S.secours = sec ? { date: sec.date, vers: sec.vers, avant: sec.avant } : null;
  S.fiches = ((await DB.all('fiches')) || []).filter(x => !x.supprime);
  for (const f of S.fiches) if (CP.migrerFiche(f, S.profil)) await DB.put('fiches', nettoyer(f)); S.cloisos = ((await DB.all('cloisos')) || []).filter(x => !x.supprime);
  S.inventaires = ((await DB.all('inventaires')) || []).filter(x => !x.supprime);
  for (const i of S.inventaires) if (INV.migrerInventaire(i)) await DB.put('inventaires', nettoyer(i));
  if (S.inv) { const k = S.inventaires.findIndex(i => i.id === S.inv.id); if (k >= 0) S.inventaires[k] = S.inv; } // l'inventaire ouvert reste le même objet
  S.lots = ((await DB.all('lots')) || []).filter(x => !x.supprime); S.lots.forEach(LOT.migrerProjet); // champs manquants complétés en mémoire seulement
  if (S.lot) { const k = S.lots.findIndex(x => x.id === S.lot.id); if (k >= 0) S.lots[k] = S.lot; } // le projet ouvert reste le même objet (modification peut-être pas encore écrite)
}
(async () => {
  await DB.open(); await copieDeSecours(); await charger(); vueAccueil(); Sync.init();
  window.CPdebug = { S, V, CP, INV, LOT, LC, ED, GPS, lotCalc, panelLot, lcAjuster, edToucher, rafraichir: () => { vueProjet(); ajusterVue(); } };
  try {
    if ('serviceWorker' in navigator && window.top === window.self && (location.protocol === 'https:' || location.hostname === 'localhost')) {
      navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(reg => { reg.update().catch(() => {}); document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); }); }).catch(() => {});
      // Le service worker annonce sa version : si elle diffère de celle de la page, la page est périmée
      navigator.serviceWorker.addEventListener('message', e => { if (e.data?.type === 'version' && plusRecente(e.data.version, VERSION)) nouvelleVersion(e.data.version); });
      navigator.serviceWorker.addEventListener('controllerchange', () => navigator.serviceWorker.controller?.postMessage('version'));
      navigator.serviceWorker.ready.then(r => r.active?.postMessage('version')).catch(() => {});
    }
  } catch (e) {}
  try { navigator.storage?.persist?.(); } catch (e) {}
})();
}
