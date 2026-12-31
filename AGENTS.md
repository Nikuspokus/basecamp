# Repères pour modifier Basecamp

- Dépôt **public** : jamais de donnée personnelle, de clé ni de position dans le code, les tests ou les messages de commit.
- `site/index.html` contient toute l'interface. `site/cloud.js` gère connexion, fusion Garmin + saisies, mises à jour. `site/sw.js` : cache hors ligne ; `VERSION` y est remplacé au déploiement.
- Base : `seances`, `jours`, `mesures` (VO2max, poids, âge physique, zones), `synchros` (écrites par la fonction `garmin-sync`), `saisies` (écrites par l'application). Garmin prime, sauf pour le titre d’une séance (`cloud.js`).
- Toute nouvelle table : RLS active et règle `prive.est_moi()`.
- Textes en français, tutoiement, termes techniques définis. Clair et sombre à vérifier, en 390 et 1200 px.
- Les séances se font sur la montre : pas de chronomètre de course dans l'application.
- Tests : `python3 tests/app.py` (faux serveur, aucune vraie donnée).
- `site/logic.js` : toutes les décisions (plan, verdict, propositions, coucher, messages). Partagé avec `supabase/functions/rappels`, qui l'importe à un identifiant de commit figé : après un changement de règles, mettre à jour cet identifiant et redéployer la fonction.
- Notifications : table `abonnements`, clés dans Vault, envois notés dans `prive.envois`. Deux messages seulement : matin de course, bilan du dimanche 19 h. Pas d'autre notification sans demande.
- Tests des règles : `node tests/logic.mjs`.
