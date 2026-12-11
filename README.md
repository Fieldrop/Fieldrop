# Fieldrop

Appli web de terrain pour l'ONF, utilisable hors ligne et installable depuis Chrome (Android, iPhone, PC).

- **Fiches relascopiques** : saisie des surfaces terrières par placette (CHE, HET, AF, AR × PB, BM, GB + taillis), moyennes, structure, martelage, export dans le modèle Excel Diag_G.
- **Cloisos** : import de la couche Relevé (zip SHP), redressement, calage sur le plan vierge, raccord aux limites, éditeur (points, segments, lignes, tracé droit / courbe / lisse, raccourcis clavier), export PDF tamponné et SHP Lambert 93.
- **Inventaire en plein** : saisie tige par tige en deux touches (essence, classe de diamètre) avec position GPS, statut (sur pied, à couper, réservée, bio), qualité, état, destination ; volume au coefficient FH ou aux tarifs Schaeffer ; synthèses par essence, classe de diamètre, catégorie de grosseur, destination, qualité (total ou /ha) ; export Excel et CSV ; carte des tiges sur fond IGN (plan ou photo aérienne, Leaflet embarqué dans `lib/`, licence BSD-2). Un inventaire peut être lié à une fiche relascopique : comparaison du G/ha et report des tiges à couper dans le martelage.
- **Lots et affouage** (1.7.0) : découpe d'une parcelle en lots (affouage, ventes). Plan PDF ou image calé (échelle 1/…, Caler, calage 2 points, « Je suis ici » au GPS, distance connue), contour de la parcelle (SHP Lambert 93 ou GPS, dessiné sur le plan, ou tracé autour des tiges). Volume tiré des tiges GPS d'un inventaire en plein (tiges sans GPS au prorata de la surface), ou volume total, ou volume/ha. Carte de densité (m³/ha) avec un avis sur l'homogénéité. Bandes à volume égal, à surface égale ou de largeur fixe, direction réglable, limites déplaçables au doigt avec recalcul immédiat. Attributaire et couleur par lot, lots ou zones exclues dessinés au doigt, mesure instantanée du volume dans une forme, position GPS (« tu es dans le lot 3 »). Exports : PDF du plan avec les lots + tableau, Excel, CSV, SHP Lambert 93. Logique dans `lots.js`.
- **Synchro** : compte @onf.fr (Firebase), chacun ne voit que ses données.
- **Partage entre collègues** : une fiche s'envoie en fichier ; la même parcelle se fusionne sans perte, chaque placette garde son auteur.

Adresse : https://fieldrop.github.io/Fieldrop/

Anciennement « Centre Pro » (https://lekiwish1.github.io/Centre-Pro/). Les identifiants techniques `centre-pro` (base locale IndexedDB, champ `app` des fichiers exportés, projet Firebase) sont gardés volontairement pour ne perdre aucune donnée.

## Tests

`node tests/inventaire.test.js` (logique du module Inventaire), `node tests/lots.test.js` (Lambert 93, surfaces, découpage, densité, SHP, fusion), `node tests/securite.test.js` (données reçues, imports) et `node tests/donnees.test.js` (données saisies avec les versions 1.1.0, 1.4.0 et 1.6.1 : une mise à jour ne perd ni ne modifie rien), sans navigateur.

## Sécurité

- Le code de l'appli est dans `app.js` (plus de JavaScript dans `index.html`) : la page déclare une politique de sécurité (CSP) qui n'autorise que les scripts du site, Firebase et les fonds IGN.
- Toute donnée venue d'ailleurs (fichier reçu d'un collègue, sauvegarde, synchro) est remise au bon type avant affichage (`CP.assainirFiche`, `CP.assainirCloiso`, `INV.assainirInventaire`, `LOT.assainirProjet`).
- La restriction aux adresses @onf.fr faite dans l'appli ne protège rien à elle seule : ce sont les règles Firestore qui protègent les données. Règles de référence : [`firestore.rules`](firestore.rules), à coller dans la console Firebase (Firestore Database > Règles).

## Données et mises à jour

- Une mise à jour ne réécrit jamais les données : la base locale ne fait que gagner des tables (jamais de suppression ; table `lots` ajoutée en 1.7.0), les anciennes fiches reçoivent seulement les champs ajoutés depuis.
- À la première ouverture d'une nouvelle version, une copie de secours de tout ce qui est sur l'appareil est faite automatiquement (accueil > Sauvegarde fichier > « Exporter la copie de secours »). Les deux dernières sont gardées.
- Synchro : une fiche modifiée sur deux appareils est fusionnée (aucune placette perdue), même quand la copie locale est la plus récente.

## Synchro des inventaires et des lots

Les inventaires vont dans la collection Firestore `users/{uid}/inventaires`. Si les règles de sécurité listent les collections une par une, il faut y ajouter `inventaires` (sinon l'appli l'indique sur l'accueil ; fiches et cloisos continuent de se synchroniser).

Les répartitions de lots vont dans `users/{uid}/lots` (1.7.0), même principe : collection indépendante, un refus n'empêche rien d'autre de se synchroniser. Une répartition modifiée sur deux appareils est fusionnée (attributaires et zones dessinées : le plus récent de chaque élément gagne ; plan, contour et découpage : la version la plus récente). Les règles de [`firestore.rules`](firestore.rules) incluent déjà `lots`.

Version 1.7.0
