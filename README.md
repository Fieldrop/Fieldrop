# Fieldrop

Appli web de terrain pour l'ONF, utilisable hors ligne et installable depuis Chrome (Android, iPhone, PC).

- **Fiches relascopiques** : saisie des surfaces terrières par placette (CHE, HET, AF, AR × PB, BM, GB + taillis), moyennes, structure, martelage, export dans le modèle Excel Diag_G.
- **Cloisos** : import de la couche Relevé (zip SHP), redressement, calage sur le plan vierge, raccord aux limites, éditeur (points, segments, lignes, tracé droit / courbe / lisse, raccourcis clavier), export PDF tamponné et SHP Lambert 93.
- **Synchro** : compte @onf.fr (Firebase), chacun ne voit que ses données.
- **Partage entre collègues** : une fiche s'envoie en fichier ; la même parcelle se fusionne sans perte, chaque placette garde son auteur.

Adresse : https://fieldrop.github.io/Fieldrop/

Anciennement « Centre Pro » (https://lekiwish1.github.io/Centre-Pro/). Les identifiants techniques `centre-pro` (base locale IndexedDB, champ `app` des fichiers exportés, projet Firebase) sont gardés volontairement pour ne perdre aucune donnée.

Version 1.4.0
