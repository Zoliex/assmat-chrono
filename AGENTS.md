# Instructions pour agents de codage - Assmat Chrono

Lire et appliquer `.github/copilot-instructions.md` avant toute modification.

## Objectif
MVP centré sur la gestion des enfants et leurs heures réelles d'arrivée et de départ, par journée.

## Contraintes non négociables
- Directus pour le backend et l'accès à une base SQL (PostgreSQL recommandé).
- Aucun kilomètre. Les comparaisons contractuelles, repères A/B, déclarations manuelles HC/HS/récup et HN de report ont été explicitement demandés ; les conserver sans les transformer en qualification juridique ou en calcul automatique de paie.
- Préserver les pointages bruts : les HN sont un reste calculé après déduction HC/HS/récup, sans retirer l'excédent déclaré HC autorisé avec motif. Ne pas ajouter les présences totales aux catégories à reporter.
- Interface française, mobile-first, données d'enfants privées.
- Ne jamais exposer de token administrateur ou d'identifiants secrets dans le navigateur.
- Respecter le code existant, réaliser des changements incrémentaux, documenter les commandes et les choix.
- Les scripts `setup-*.mjs` et le test API réel ciblent uniquement Directus local. Pour une production distante, suivre la checklist du README ; ne jamais annoncer le distant opérationnel sur la seule base d'un build ou de tests locaux.

## Avant de coder
1. Examiner le README et la structure actuelle.
2. Vérifier si Directus est disponible ; sinon proposer la configuration locale et les variables requises.
3. Décrire brièvement les fichiers modifiés et les tests à exécuter.
4. Ne pas annoncer une intégration Directus comme fonctionnelle tant qu'elle n'est pas effectivement configurée et testée.
