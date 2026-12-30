# Repères pour modifier Basecamp

- Dépôt **public** : jamais de donnée personnelle, de clé ni de position dans le code, les tests ou les messages de commit.
- `site/index.html` contient toute l'interface. `site/cloud.js` gère connexion, fusion Garmin + saisies, mises à jour. `site/sw.js` : cache hors ligne ; `VERSION` y est remplacé au déploiement.
- Base : `seances`, `jours`, `synchros` (écrites par la fonction `garmin-sync`), `saisies` (écrites par l'application). Garmin prime sur les champs listés dans `GAR` (`cloud.js`).
- Toute nouvelle table : RLS active et règle `prive.est_moi()`.
- Textes en français, tutoiement, termes techniques définis. Clair et sombre à vérifier, en 390 et 1200 px.
- Les séances se font sur la montre : pas de chronomètre de course dans l'application.
- Tests : `python3 tests/app.py` (faux serveur, aucune vraie donnée).
