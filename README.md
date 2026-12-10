# Fieldrop

Appli web de terrain pour l'ONF, utilisable hors ligne et installable depuis Chrome (Android, iPhone, PC).

- **Fiches relascopiques** : saisie des surfaces terrières par placette (CHE, HET, AF, AR × PB, BM, GB + taillis), moyennes, structure, martelage, export dans le modèle Excel Diag_G.
- **Cloisos** : import de la couche Relevé (zip SHP), redressement, calage sur le plan vierge, raccord aux limites, éditeur (points, segments, lignes, tracé droit / courbe / lisse, raccourcis clavier), export PDF tamponné et SHP Lambert 93.
- **Inventaire en plein** : saisie tige par tige en deux touches (essence, classe de diamètre) avec position GPS, statut (sur pied, à couper, réservée, bio), qualité, état, destination ; volume au coefficient FH ou aux tarifs Schaeffer ; synthèses par essence, classe de diamètre, catégorie de grosseur, destination, qualité (total ou /ha) ; export Excel et CSV ; carte des tiges sur fond IGN (plan ou photo aérienne, Leaflet embarqué dans `lib/`, licence BSD-2). Un inventaire peut être lié à une fiche relascopique : comparaison du G/ha et report des tiges à couper dans le martelage.
- **Synchro** : compte @onf.fr (Firebase), chacun ne voit que ses données.
- **Partage entre collègues** : une fiche s'envoie en fichier ; la même parcelle se fusionne sans perte, chaque placette garde son auteur.

Adresse : https://fieldrop.github.io/Fieldrop/

Anciennement « Centre Pro » (https://lekiwish1.github.io/Centre-Pro/). Les identifiants techniques `centre-pro` (base locale IndexedDB, champ `app` des fichiers exportés, projet Firebase) sont gardés volontairement pour ne perdre aucune donnée.

## Tests

`node tests/inventaire.test.js` (logique du module Inventaire), `node tests/securite.test.js` (données reçues, imports) et `node tests/donnees.test.js` (données saisies avec les versions 1.1.0, 1.4.0 et 1.6.1 : une mise à jour ne perd ni ne modifie rien), sans navigateur.

## Sécurité

- Le code de l'appli est dans `app.js` (plus de JavaScript dans `index.html`) : la page déclare une politique de sécurité (CSP) qui n'autorise que les scripts du site, Firebase et les fonds IGN.
- Toute donnée venue d'ailleurs (fichier reçu d'un collègue, sauvegarde, synchro) est remise au bon type avant affichage (`CP.assainirFiche`, `CP.assainirCloiso`, `INV.assainirInventaire`).
- La restriction aux adresses @onf.fr faite dans l'appli ne protège rien à elle seule : ce sont les règles Firestore qui protègent les données. Règles de référence : [`firestore.rules`](firestore.rules), à coller dans la console Firebase (Firestore Database > Règles).

## Données et mises à jour

- Une mise à jour ne réécrit jamais les données : la base locale ne fait que gagner des tables (jamais de suppression), les anciennes fiches reçoivent seulement les champs ajoutés depuis.
- À la première ouverture d'une nouvelle version, une copie de secours de tout ce qui est sur l'appareil est faite automatiquement (accueil > Sauvegarde fichier > « Exporter la copie de secours »). Les deux dernières sont gardées.
- Synchro : une fiche modifiée sur deux appareils est fusionnée (aucune placette perdue), même quand la copie locale est la plus récente.

## Synchro des inventaires

Les inventaires vont dans la collection Firestore `users/{uid}/inventaires`. Si les règles de sécurité listent les collections une par une, il faut y ajouter `inventaires` (sinon l'appli l'indique sur l'accueil ; fiches et cloisos continuent de se synchroniser).

Version 1.6.3
