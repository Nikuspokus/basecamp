# Basecamp

Application personnelle de reprise de la course à pied, jusqu'au 10 km. Installable sur Mac et Android (PWA : site qui s'installe comme une application).

- `site/` : l'application (HTML, CSS, JavaScript, sans étape de construction)
- `supabase/functions/garmin-sync/` : la synchro Garmin (lecture seule, toutes les 2 heures)
- Mise en ligne automatique sur GitHub Pages à chaque envoi sur `main`

Ce dépôt ne contient ni donnée de santé ni secret. La clé Garmin est dans les secrets Supabase, et les règles de la base réservent les données à un seul compte.

L'application aide à s'entraîner, elle ne remplace pas un avis médical.
