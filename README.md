# Assmat Chrono

Première version locale d'une application de suivi des heures réelles d'arrivée et de départ des enfants. L'interface est en français et conçue pour être utilisée sur smartphone comme sur ordinateur.

## Voir la maquette sans installation

Ouvrir [maquette.html](maquette.html) directement dans un navigateur (par exemple en double-cliquant sur le fichier). Aucun serveur, Node.js, Docker ou Directus n'est nécessaire.

Cette page est une illustration indépendante avec des données fictives. Les onglets Pointage, Historique et Enfants permettent de parcourir la maquette ; les autres commandes sont désactivées et aucune donnée n'est enregistrée. Elle ne modifie pas les données de l'application.

Pour essayer l'application interactive actuelle sans backend, installer Node.js 20 ou supérieur, puis lancer `npm install` et `npm run dev`. Ouvrir l'adresse indiquée dans le terminal : les données restent dans le navigateur, sans connexion à Directus.

## Stack technique

- Frontend : JavaScript, Vite et CSS.
- Backend d'intégration : Directus 11.
- Base de données : PostgreSQL 16, avec un volume Docker persistant.
- Aucun secret administrateur ni mot de passe n'est exposé par une variable `VITE_*`.

## Environnements

| Environnement | Frontend | Directus et PostgreSQL | Données de l'application |
| --- | --- | --- | --- |
| Développement (`dev`) | Vite sans Docker | Non nécessaires | `localStorage` du navigateur |
| Intégration (`integ`) | Vite sur Windows | Docker dans WSL | Directus, avec un compte privé |
| Production (`production`) | Build Vite | Directus distant en HTTPS à configurer | Directus, avec un compte privé |

Les fichiers `.env.dev`, `.env.integ` et `.env.production` contiennent uniquement des paramètres frontend publics. `VITE_DIRECTUS_URL` indique au navigateur l'adresse de l'API Directus. Ne jamais placer de secret, token ou mot de passe dans une variable `VITE_*`.

Le mode `dev` conserve les données par origine du navigateur (protocole, hôte et port) : `localhost` et `127.0.0.1` ne partagent pas leur `localStorage`. Les modes Directus ne lisent ni ne modifient ces données locales, même à la même adresse. Aucun import n'est automatique : conserver les données locales jusqu'à la mise en place d'un import explicite ultérieur.

## Prérequis

- Node.js 20 ou supérieur et npm pour le frontend.
- Pour l'intégration uniquement : Docker et Docker Compose dans WSL (ou Docker Desktop).

## Utiliser VS Code avec WSL

1. Installer l'extension **WSL** de Microsoft dans VS Code.
2. Ouvrir la palette de commandes et choisir **WSL: Connect to WSL** (ou **WSL: Connect to WSL using Distro**, puis Ubuntu). La fenêtre doit indiquer `WSL: Ubuntu` en bas à gauche.
3. Dans le terminal de cette fenêtre, accéder au projet Windows existant :

   ```bash
   cd "$(wslpath 'C:\projets\copilot\perso\assmatchrono\assmat-chrono')"
   ```

4. Ouvrir ce dossier dans la fenêtre WSL avec **Fichier > Ouvrir le dossier** ; le chemin Linux correspondant est affiché par la commande `pwd`.
5. Vérifier `docker --version`, `docker compose version`, `docker info`, `node --version` et `npm --version` dans le terminal WSL. Node.js doit être installé **dans Ubuntu**, indépendamment de Windows. Sur Ubuntu 26.04, les paquets de la distribution fournissent une version compatible :

   ```bash
   sudo apt update
   sudo apt install nodejs npm
   node --version
   npm --version
   ```

   Pour une autre distribution, vérifier que Node.js est en version 20 ou supérieure ; consulter si nécessaire la [documentation Node.js](https://nodejs.org/fr/download).

Docker Desktop n'est pas obligatoire si le moteur Docker d'Ubuntu fonctionne déjà. Si Docker Desktop est utilisé, activer son intégration WSL pour la distribution concernée. Le projet peut rester sur le disque Windows ; pour de meilleures performances Linux, il pourra être copié ultérieurement dans le dossier personnel WSL, après sauvegarde et vérification. La copie ne déplace pas les données `localStorage` des navigateurs.

Après installation de Node.js dans WSL, lancer `npm install`, puis `npm run dev -- --host 127.0.0.1`. Ouvrir <http://localhost:5173> depuis Windows. Ne pas exposer le serveur de développement sur un réseau partagé avec des données personnelles. Le stockage étant lié à l'adresse et au port, utiliser la même adresse que précédemment : `localhost` et `127.0.0.1` ne partagent pas leurs données locales.

## Développement local sans Docker

Depuis PowerShell à la racine du projet :

```powershell
npm.cmd install
npm.cmd run dev
```

Ouvrir l'adresse indiquée par Vite, habituellement <http://localhost:5173>. Ce mode utilise `.env.dev` et ne nécessite ni Directus ni PostgreSQL. Pour arrêter Vite, utiliser `Ctrl+C`.

## Intégration avec Docker dans WSL

Le frontend reste exécuté sur Windows. Docker fournit Directus et PostgreSQL. Sur l'instance d'intégration existante, les collections, contraintes et rôle privé décrits ci-dessous ont été créés ; il reste à créer votre utilisateur privé.

1. Si `.env` n'existe pas déjà, copier `.env.example` vers `.env`. Conserver le fichier existant et ses identifiants si les services ont déjà été initialisés.
2. Remplacer toutes les valeurs `CHANGE_ME_*` par des valeurs uniques et secrètes. Depuis le terminal PowerShell du projet, générer quatre valeurs indépendantes avec :

   ```powershell
   node -e "const c=require('node:crypto'); for(const n of ['POSTGRES_PASSWORD','DIRECTUS_KEY','DIRECTUS_SECRET','DIRECTUS_ADMIN_PASSWORD']) console.log(n+'='+c.randomBytes(32).toString('hex'))"
   ```

   Copier chaque valeur sur la ligne correspondante de `.env`, sans guillemets ni espaces autour du `=`. Définir `DIRECTUS_ADMIN_EMAIL` avec votre adresse locale d'administration. Utiliser au moins 16 caractères pour les mots de passe ; ne jamais réutiliser le mot de passe PostgreSQL comme mot de passe Directus.

   - `POSTGRES_PASSWORD` initialise le mot de passe de l'utilisateur PostgreSQL défini par `POSTGRES_USER`.
   - `DIRECTUS_KEY` et `DIRECTUS_SECRET` restent stables pour les sessions et le chiffrement Directus.
   - `DIRECTUS_ADMIN_EMAIL` et `DIRECTUS_ADMIN_PASSWORD` initialisent le premier compte administrateur Directus.

   Aucun des quatre secrets ne doit être préfixé par `VITE_` ni être copié dans le code frontend.
3. Démarrer Directus et PostgreSQL :

   ```powershell
   wsl --exec docker compose up -d
   wsl --exec docker compose ps
   ```

4. Ouvrir Directus sur <http://localhost:8055> et se connecter avec `DIRECTUS_ADMIN_EMAIL` et `DIRECTUS_ADMIN_PASSWORD` définis dans `.env`.

   Au premier démarrage, Directus crée automatiquement ses tables système dans PostgreSQL et le compte administrateur initial. Le mot de passe PostgreSQL sert à la connexion technique entre Directus et PostgreSQL : ne pas l'utiliser dans l'écran de connexion Directus.

5. Vérifier la santé des deux services :

   ```powershell
   wsl --exec docker compose ps
   Invoke-WebRequest http://localhost:8055/server/health
   ```

   Les deux conteneurs doivent être `healthy`, et la requête de santé doit répondre avec le statut HTTP 200.

6. Dans un autre terminal PowerShell, installer et démarrer le frontend avec le profil d'intégration :

   ```powershell
   npm.cmd install
   npm.cmd run dev:integ
   ```

7. Créer un utilisateur privé comme expliqué dans « Accès et données privées ». Ouvrir l'adresse indiquée par Vite, habituellement <http://localhost:5173>, puis se connecter avec cet utilisateur, pas avec l'administrateur.

Les services écoutent uniquement sur l'ordinateur local : `localhost:8055` ne désigne pas cet ordinateur depuis un smartphone. Les essais mobiles connectés nécessiteront une configuration réseau et HTTPS sécurisée distincte.

Les services ne sont publiés que sur l'ordinateur local. PostgreSQL conserve ses données dans le volume `assmat-chrono-db`. Pour arrêter les services sans effacer les données : `wsl --exec docker compose down`. Ne lancez pas `wsl --exec docker compose down -v` sauf si vous souhaitez supprimer définitivement la base locale.

Les identifiants d'initialisation PostgreSQL et Directus sont uniquement lus lorsque le volume est vide. Modifier ensuite `.env` ne réinitialise pas un compte ou un mot de passe déjà stocké dans le volume. Pour recommencer volontairement un environnement local sans données, arrêter les conteneurs puis supprimer le volume nommé `assmat-chrono-db` avec `wsl --exec docker compose down -v` ; cette opération est destructive et efface PostgreSQL.

Avant le premier démarrage, vérifier aussi :

```powershell
wsl --exec docker compose config --quiet
```

La commande doit réussir sans afficher d'erreur. Ensuite, les journaux Directus et PostgreSQL sont consultables avec `wsl --exec docker compose logs -f directus database`.

## Préparer la production

Pour une **première installation dédiée sans données métier**, utiliser le [kit de mise en production](deployment/README.md) : schéma Directus complet à importer avec votre compte administrateur, SQL à faire appliquer par l'hébergeur et procédure ordonnée. Le kit a été validé sur Directus **11.17.4 / PostgreSQL** ; vérifier la compatibilité avec la version distante avant import. Il ne transfère ni données, ni utilisateurs, ni secrets.

Le profil `.env.production` configure l'URL HTTPS du Directus hébergé sur le Raspberry Pi :

```dotenv
VITE_DIRECTUS_URL=https://rpi4.orthrus-betelgeuse.ts.net:3500
```

Pour une autre installation, remplacer cette valeur dans un fichier local non versionné `.env.production.local`, sans identifiant ni token. Construire ensuite le frontend avec `npm.cmd run build` : Vite incorpore les variables `VITE_*` au moment du build, qui doit donc être relancé après modification de l'URL.

Le frontend demande une connexion à Directus et utilise cette URL pour les données. L'instance distante doit disposer des mêmes collections, contraintes et permissions privées que l'intégration. Configurer CORS sur le Directus distant pour autoriser uniquement l'origine HTTPS réelle du frontend. La production distante n'a pas encore été configurée ni testée. Ne pas utiliser la configuration Docker d'intégration comme configuration de production.

### Checklist de première mise en production

**Le code et les essais locaux ne valident pas une instance distante.** Un build réussi avec une URL vide reste possible : l'erreur est alors affichée à la connexion. Le dossier `dist/` contient le dernier build exécuté, qui peut être un build d'intégration pointant vers `localhost`. Ne pas le publier sans reconstruire explicitement pour la production avec la bonne URL.

1. **Préparer le serveur distant.** Utiliser Directus 11 avec PostgreSQL, en HTTPS, avec des versions choisies et testées. La configuration [compose.yaml](compose.yaml) et les scripts `setup-*.mjs` servent uniquement à l'intégration locale : ils ne provisionnent pas le serveur distant. Configurer l'URL publique de Directus (`PUBLIC_URL` en installation autohébergée), des secrets propres à la production, la persistance et des sauvegardes. Vérifier la possibilité de restaurer la base, les éventuels fichiers et la configuration serveur avant d'y confier les données réelles.
2. **Créer le modèle complet.** Configurer les quatre collections et les relations décrites dans [Modèle à configurer dans Directus](#modèle-à-configurer-dans-directus), y compris les UUID automatiques, les valeurs par défaut, les champs obligatoires, les dates système et les suppressions en cascade. Les seules collections enfants/présences ne suffisent pas : `contract_schedule_periods` et `contract_week_resets` sont aussi chargées au démarrage.
3. **Appliquer les contraintes PostgreSQL, après sauvegarde.**
   - Pour la première installation vide avec le kit, suivre [sa procédure](deployment/README.md) et utiliser son fichier SQL complet après l'import du schéma ; les blocs et scripts ci-dessous décrivent l'autre parcours, manuel, et ne sont pas à cumuler avec le kit.
   - Sur une base nouvellement configurée, appliquer le bloc des contraintes de base et des périodes décrit plus bas, puis celui de `contract_week_resets`. Ces blocs de création ne sont pas réexécutables tels quels sur une base déjà configurée : vérifier les contraintes existantes avant de les appliquer.
   - Créer `attendance.extra_hours_allocation` et `children.allow_complementary_overrun` (obligatoire, défaut `false`), puis appliquer [extra-hours.sql](scripts/extra-hours.sql), qui inclut la validation du motif de dérogation HC.
   - Appliquer [absence-reasons.sql](scripts/absence-reasons.sql) pour autoriser notamment `caregiver_absence` (`Absence assmat`). Si une liste de choix ou validation Directus existe aussi sur le champ, la mettre en cohérence.
   - Les fichiers SQL s'exécutent avec `psql -v ON_ERROR_STOP=1` sur **la base distante de l'application**, via l'accès d'administration de cette installation, et non dans la base locale WSL. Les scripts ne créent pas les collections ni leurs champs.
4. **Configurer l'accès privé avant toute ouverture aux utilisatrices.** Créer un rôle et une politique privés selon [Accès et données privées](#accès-et-données-privées), puis un utilisateur actif non administrateur. Autoriser les opérations nécessaires sur tous les champs métier utilisés par le frontend :

   | Collection | Lecture | Création | Modification | Suppression |
   | --- | --- | --- | --- | --- |
   | `children` | Oui | Oui | Oui | Oui |
   | `attendance` | Oui | Oui | Oui | Oui |
   | `contract_schedule_periods` | Oui | Oui | Oui | Oui |
   | `contract_week_resets` | Oui | Oui | Non nécessaire | Oui |

   Inclure les nouveaux champs de répartition, de dérogation HC et de motif d'absence. Ne pas donner de droits administrateur ni d'accès public aux données métier. Les personnes de ce rôle partagent les mêmes données : ce n'est pas une séparation des données par famille. Conserver l'historisation des modifications Directus et vérifier son fonctionnement.
5. **Configurer les origines autorisées.** Autoriser dans CORS l'origine HTTPS exacte du frontend (protocole, domaine et port éventuel). Ne pas recopier les origines `localhost` de l'intégration ni ouvrir toutes les origines. La base PostgreSQL ne doit pas être exposée au navigateur.
6. **Décider du transfert des données existantes.** Aucun import `localStorage` ou transfert du Directus local vers le distant n'est implémenté automatiquement. Conserver une sauvegarde complète de la source avant toute opération. Le CSV de relevé n'est pas une sauvegarde complète des enfants, contrats, périodes et repères A/B ; ne pas le considérer comme un import prêt à l'emploi. Si ces données doivent être reprises, préparer et vérifier explicitement leur transfert avec leurs identifiants et relations avant de commencer la saisie réelle.
7. **Produire la livraison frontend.** Sur une installation propre, restaurer les dépendances avec `npm.cmd ci` à partir de `package-lock.json`. Vérifier l'URL HTTPS dans `.env.production`, ainsi que les éventuelles surcharges `.env.production.local` et variables d'environnement du même nom, puis exécuter :

   ```powershell
   npm.cmd test
   npm.cmd run build
   ```

   Arrêter la préparation si une commande échoue. Utiliser uniquement le `dist/` généré par ce dernier build de production, pas celui de `build:integ`. Le succès du build ne prouve ni l'accès à Directus ni la présence du schéma ou des permissions.
8. **Publier uniquement le frontend statique.** Héberger le contenu de `dist/` en HTTPS, par défaut à la racine du site. Un hébergement sous un sous-chemin nécessite de configurer et tester le chemin de base Vite. Ne pas publier `.env`, les scripts d'administration, les identifiants, `node_modules/` ou le dossier du projet entier. Les serveurs Vite `dev`/`preview` ne remplacent pas un hébergement de production.
9. **Vérifier sur les vrais domaines, avec un enfant de test sans données personnelles.**
   - Connexion avec l'utilisateur privé, refus d'identifiants incorrects, déconnexion et reconnexion après rechargement. Les jetons restent en mémoire, une nouvelle connexion après rechargement est normale.
   - Création/modification d'un enfant, horaires A/B, période datée et repère de reprise ; vérification du contrat applicable à la date.
   - Arrivée seule, journée complète, correction et refus des heures inversées ; une fiche unique par enfant/date.
   - Absence assmat et codes CO/ABSO/ABS + initiale/FER ; absence d'heures sur les absences.
   - Dépassement réel : formulaire visible ; sans dépassement : formulaire masqué. Déclaration HC/HS/récup, éventuelle dérogation HC avec motif, revalidation et effacement.
   - Historique mensuel, HN/HC/HS/récup séparées et export CSV ouvert dans Excel. La présence totale reste un contrôle, pas une catégorie à ajouter.
   - Confirmation de suppression, absence d'accès anonyme aux données et affichage d'une erreur en cas de perte réseau, sans faux message de sauvegarde.
   - Contrôle sur smartphone et ordinateur, puis suppression des seules données de test.

**Feu vert uniquement après ces vérifications distantes.** Garder la version précédente du frontend et la sauvegarde de la base pour un retour arrière maîtrisé ; ne pas supprimer de champs ni restaurer une sauvegarde sans tenir compte des nouvelles saisies.

## Modèle à configurer dans Directus

Les quatre collections `children`, `attendance`, `contract_schedule_periods` et `contract_week_resets` existent déjà sur l'instance Docker d'intégration actuelle. Pour une nouvelle instance distante vide et dédiée, préférer le [kit d'initialisation](deployment/README.md). À défaut, les créer dans **Paramètres > Modèle de données** depuis un compte administrateur avant de déployer le frontend. Configurer les champs, les valeurs par défaut et les relations ci-dessous, puis les contraintes PostgreSQL ; cette opération n'importe pas les données locales.

Ne pas réutiliser aveuglément un export natif de l'intégration : des éléments créés directement en SQL sans métadonnées Directus peuvent être omis du snapshot. Le schéma fourni dans le kit complète ces métadonnées ; les contraintes PostgreSQL personnalisées restent à appliquer séparément.

### `children`

| Champ | Type | Règles |
| --- | --- | --- |
| `id` | UUID | Clé primaire, valeur UUID générée automatiquement |
| `name` | Texte | Obligatoire, longueur maximale 80 |
| `active` | Booléen | Obligatoire, valeur par défaut `true` |
| `contract_start_date` | Date | Date réelle de début du contrat ; nullable pour les fiches historiques à compléter |
| `contract_end_date` | Date | Date réelle de fin, facultative pour un contrat en cours |
| `allow_complementary_overrun` | Booléen | Obligatoire, défaut `false` ; autorise une dérogation manuelle HC avec motif |
| `contract_mode` | Texte | `weekly` (défaut) ou `alternating` |
| `contract_reference_week` | Date | Lundi de référence de la semaine A, pour l'alternance |
| `contract_schedules` | JSON | Horaires de référence A/B par jour du lundi au vendredi |
| `date_created` | Date de création Directus | Champ système |
| `date_updated` | Date de mise à jour Directus | Champ système |

### `contract_schedule_periods`

| Champ | Type | Règles |
| --- | --- | --- |
| `id` | UUID | Clé primaire, valeur UUID générée automatiquement |
| `child` | Relation vers `children` (plusieurs périodes vers un enfant) | Obligatoire, suppression en cascade |
| `effective_from` | Date | Obligatoire, premier jour inclus de la période |
| `effective_to` | Date | Facultatif, dernier jour inclus ; vide signifie sans date de fin |
| `contract_mode` | Texte | `weekly` (défaut) ou `alternating` |
| `contract_reference_week` | Date | Lundi de référence de la semaine A si le mode est `alternating` |
| `contract_schedules` | JSON | Horaires A/B de cette période, par jour du lundi au vendredi |
| `note` | Texte | Facultatif, longueur maximale 500 |
| `date_created` | Date de création Directus | Champ système |
| `date_updated` | Date de mise à jour Directus | Champ système |

Les horaires de référence de `children` restent applicables pendant le contrat, sauf sur les dates couvertes par une période datée, qui les remplace. Les périodes sont inclusives, ne doivent pas se chevaucher pour un même enfant et sont protégées par une contrainte PostgreSQL. Une fois la période terminée, les horaires de référence s'appliquent de nouveau. Dans la vue Enfants, les horaires de référence et chaque période affichent leur total hebdomadaire en heures et minutes, ainsi qu'en heures décimales (par exemple `16 h 15 (16,25 h)`); les semaines A et B sont totalisées séparément en cas d'alternance. La durée d'un contrat n'est pas présumée : renseignez les dates réelles, sans durée fixe de trois ans. Les fiches existantes gardent leurs horaires et données ; leurs dates restent à compléter avec les dates réelles, sans historique inventé.

### `contract_week_resets`

| Champ | Type | Règles |
| --- | --- | --- |
| `id` | UUID | Clé primaire, UUID généré automatiquement |
| `child` | Relation M2O vers `children` | Obligatoire, suppression en cascade |
| `date` | Date | Obligatoire, lundi de reprise, sans conversion UTC |
| `week` | Texte | Obligatoire, choix `A` ou `B` |
| `date_created` | Date de création Directus | Champ système |
| `date_updated` | Date de mise à jour Directus | Champ système |

Dans Enfants, « Reprise de l'alternance A/B » permet de forcer un lundi en A ou B. Le dernier repère antérieur ou égal à la semaine consultée relance le cycle jusqu'au repère suivant. Sans repère, le lundi de référence existant reste utilisé. Le repère s'applique uniquement en mode alternant, mais reste conservé lors d'un changement d'horaires ou de mode ; il reprend effet si le contrat revient à l'alternance. Les dates réelles du contrat continuent de limiter les rappels. Les anciennes semaines, les horaires et les pointages bruts ne sont pas modifiés. L'ajout d'un repère passé demande confirmation car les rappels contractuels depuis ce lundi peuvent changer ; supprimer un repère restaure le cycle précédent.

Avant de déployer le frontend, créer cette collection vide, configurer sa relation et accorder à la politique privée les droits de lecture, création et suppression sur ses champs. Aucun accès public. Les repères locaux restent dans les fiches enfant ; aucun import automatique vers Directus.

Pour l'installation locale Windows avec Docker dans WSL, le script [setup-week-resets.mjs](scripts/setup-week-resets.mjs) effectue ces ajouts sans modifier les contrats ni les pointages :

```powershell
node scripts\setup-week-resets.mjs
```

Il nécessite Node.js 20.12 ou supérieur, la politique `Assmat Chrono - accès privé` existante et les identifiants administrateur locaux dans `.env`. Il ne cible que `http://localhost:8055`. Il peut être relancé après une interruption ; il n'écrase pas les permissions déjà configurées. Si les identifiants initiaux ont changé, les actualiser localement. Pour une instance distante, effectuer la configuration manuelle ci-dessous. Ne jamais inclure ce script d'administration ni ses identifiants dans le frontend.

Après création, appliquer dans PostgreSQL :

```sql
ALTER TABLE public.contract_week_resets
  ADD CONSTRAINT contract_week_resets_monday CHECK (EXTRACT(ISODOW FROM date) = 1),
  ADD CONSTRAINT contract_week_resets_week_valid CHECK (week IN ('A', 'B')),
  ADD CONSTRAINT contract_week_resets_child_date_unique UNIQUE (child, date);
```

La relation doit avoir une clé étrangère avec `ON DELETE CASCADE`, et `child`, `date`, `week` doivent être `NOT NULL`. L'interface vérifie aussi que le lundi est compris dans le contrat et en alternance A/B. Si la collection ou les permissions manquent, le chargement signale une erreur : aucune reprise n'est ignorée silencieusement.

### `attendance`

| Champ | Type | Règles |
| --- | --- | --- |
| `id` | UUID | Clé primaire, valeur UUID générée automatiquement |
| `child` | Relation vers `children` (plusieurs présences vers un enfant) | Obligatoire, suppression en cascade |
| `date` | Date | Obligatoire, date locale au format `YYYY-MM-DD` |
| `status` | Texte | Obligatoire, valeurs `present` ou `absent`, défaut `present` |
| `absence_reason` | Texte | Facultatif ; `not_scheduled`, `planned`, `caregiver_leave`, `caregiver_absence` ou `public_holiday`, uniquement pour une absence |
| `arrival` | Heure | Facultatif |
| `departure` | Heure | Facultatif |
| `activities` | JSON | Facultatif, tableau de libellés d'activités |
| `extra_hours_allocation` | JSON | Facultatif : déclaration manuelle HC/HS/récup en minutes et référence des horaires validés ; `null` si non réparti |
| `exceptional` | Booléen | Obligatoire, défaut `false`, indique un jour hors contrat |
| `note` | Texte | Facultatif, longueur maximale 500 |
| `date_created` | Date de création Directus | Champ système |
| `date_updated` | Date de mise à jour Directus | Champ système |

Une arrivée seule est autorisée. Quand les deux heures sont renseignées, le départ doit être strictement après l'arrivée ; les présences de nuit ne sont pas prises en charge. La durée est calculée à partir des horaires et ne doit pas être enregistrée comme donnée de référence.

Pour la version actuelle, une journée peut être marquée comme `Présent` ou `Absent`. Une absence ne comporte ni heures ni activités ; un commentaire reste possible. Ses motifs sont `Jour non prévu au contrat`, `Absence prévue (malade, gardé par les parents)`, `Congés assmat`, `Absence assmat` et `Jour férié`. Le premier n'est proposé que lorsqu'aucun horaire n'est prévu et est alors présélectionné ; sinon, `Absence prévue` est présélectionné. Si le contrat change après l'enregistrement, le motif déjà enregistré reste conservé. Les anciennes absences sans motif restent `Motif non renseigné`. Le motif figure dans l'historique et l'export CSV.

Les horaires de contrat habituels sont facultatifs dans la fiche enfant, avec une arrivée et un départ distincts pour chaque jour du lundi au vendredi. Lors de l'ajout d'un enfant, les cases `Non accueilli ce jour` sont décochées : pour chaque jour, renseignez les deux horaires ou cochez la case correspondante. Lors de la modification d'une fiche existante, la case est cochée lorsqu'aucun horaire n'est prévu. Si vous la cochez sur un jour déjà renseigné, ses horaires sont retirés à l'enregistrement ; la décocher avant d'enregistrer les rétablit.

Les jours fériés nationaux de France métropolitaine sont détectés automatiquement : les 8 dates fixes et le lundi de Pâques, l'Ascension et le lundi de Pentecôte. Les jours spécifiques à l'Alsace-Moselle et aux territoires d'Outre-mer ne sont pas inclus. Pour une nouvelle saisie à une date fériée, `Absent` et le motif `Jour férié` sont sélectionnés par défaut, même si des horaires de contrat sont prévus. Le statut reste modifiable, aucune journée n'est créée automatiquement et les journées déjà enregistrées conservent leur statut et leur motif.

Hors jour férié, pour une nouvelle saisie quotidienne, `Absent` est sélectionné par défaut lorsqu'aucun horaire n'est prévu pour l'enfant ce jour-là. Le statut reste modifiable et aucune journée n'est créée automatiquement.

Lors du pointage d'un jour prévu au contrat, le bouton `Utiliser les horaires du contrat` préremplit les champs réels. Ces valeurs restent modifiables avant l'enregistrement et ne remplacent pas une saisie déjà présente.

Pour les accueils alternés, choisir le mode `Alternance A / B`, définir un lundi de référence comme semaine A, puis saisir les horaires des semaines A et B. Le rappel de la journée indique automatiquement la semaine applicable.

Une journée peut être marquée `Jour non prévu au contrat` uniquement lorsqu'aucun horaire n'est défini dans le contrat pour ce jour et cette semaine. Le marqueur est alors affiché avant les horaires réels et coché par défaut pour une nouvelle saisie ; une saisie existante conserve son choix. Il est conservé dans l'historique et l'export CSV, sans modifier le contrat.

Quand des horaires contractuels existent, les périodes réellement effectuées avant l'arrivée prévue ou après le départ prévu sont signalées séparément dans le pointage, le récapitulatif mensuel et l'export CSV, avec leurs heures et leur durée. Une arrivée anticipée n'est donc pas compensée par un départ anticipé. Ce repère décrit uniquement les pointages bruts hors plage prévue ; il ne calcule pas d'heures supplémentaires ni de paie.

L'historique mensuel affiche, par enfant, les jours de présence avec horaires complets et valides, la durée totale, le nombre de jours de moins de 8 heures et leur durée cumulée, ainsi que le total des durées quotidiennes au-delà de 9 heures. Le seuil de 8 heures est évalué sur la durée exacte : 7 h 59 est inclus, mais pas 8 h. Chaque journée complète affiche aussi sa durée décimale et son dépassement quotidien ; ces deux colonnes sont ajoutées à l'export CSV pour Excel, avec une virgule décimale. Les absences et les présences incomplètes ou invalides n'entrent pas dans les totaux ; ces dernières sont signalées afin de les corriger.

La vue « Heures par jour » présente tous les jours du mois sur plusieurs lignes adaptées à la largeur de l'écran. Pour faciliter le report manuel sans double compte, elle affiche **HN** (heures normales restantes), puis les déclarations non nulles : **HC** en bleu, **HS** en violet et **Récup** en ocre, en heures décimales. La présence réelle totale reste consultable dans le détail des journées et ne doit pas être ajoutée aux HN/HC/HS. Une répartition périmée affiche **À revalider**, sans montant HN/HC/HS/récup ; ce bouton ouvre le pointage pour correction. Si les HN ne sont pas calculables, la présence est explicitement libellée **Prés.**, sans la présenter comme des HN. Les absences enregistrées affichent **CO** pour `Congés assmat`, **ABSO** pour `Absence assmat`, **ABS + première lettre du nom d'usage de l'enfant en majuscule** pour `Absence prévue` (ex. **ABSL** pour Louis), et **FER** pour `Jour férié`. Les accents sont conservés ; sans nom disponible, le code générique est **ABS**. Ces codes ne créent aucune heure. Les jours non prévus au contrat, les absences sans motif connu et les jours sans saisie restent vides ; `!` signale un pointage incomplet ou invalide et permet de le corriger. Le CSV conserve les libellés complets dans la colonne `Motif d’absence`.

Les valeurs décimales sont arrondies au quart d'heure le plus proche (égalité vers le haut). Les totaux sont calculés en additionnant les minutes exactes avant arrondi : ils peuvent donc différer de la somme des valeurs journalières affichées ou exportées, elles-mêmes arrondies. Ces repères sont à vérifier dans le fichier Excel ; ils ne calculent ni indemnité ni salaire.

L'historique affiche aussi, pour chaque enfant, les semaines du lundi au dimanche, leur durée et leur dépassement arithmétique au-delà de 45 h, ainsi que le cumul mensuel de ces dépassements. Une semaine est affectée entièrement au mois où tombe son dimanche, y compris si elle commence le mois ou l'année précédente. La semaine en cours est affichée à titre provisoire avec les seuls pointages datés jusqu'à aujourd'hui ; les semaines futures ne sont pas affichées. Pour ce seul calcul, chaque durée journalière complète est arrondie au quart d'heure le plus proche avant addition (7 minutes vers le bas, 8 vers le haut). Les absences comptent pour zéro ; les horaires incomplets ou invalides sont exclus et rendent la semaine et le total mensuel provisoires. Seuls les pointages enregistrés sont pris en compte : les journées sans saisie ne sont pas détectées. Ce calcul ne qualifie pas des heures supplémentaires et ne calcule ni majoration ni paie ; les règles juridiques applicables restent à vérifier. Les pointages bruts ne sont pas modifiés.

### Répartition facultative HC / HS / récup

Lors d'un pointage complet, le formulaire propose de répartir les périodes réellement effectuées avant ou après les horaires contractuels, sans compenser une arrivée anticipée par un départ anticipé. Sur un jour non prévu, toute la présence est proposée si le contrat est renseigné. Un contrat manquant, des horaires invalides ou une date hors contrat rendent cette détection non calculable, et non égale à zéro. L'alternance A/B, les périodes et les repères de reprise sont respectés.

La section **Répartir le dépassement (facultatif)** apparaît uniquement lorsqu'un dépassement réel est détecté, même s'il est inférieur au quart d'heure ; les règles d'arrondi et de saisie restent inchangées. Sans dépassement, pour une absence ou des horaires/contrat non calculables, elle est masquée. Si une ancienne répartition devient périmée, son avertissement et la possibilité de l'effacer restent accessibles séparément, sans afficher le formulaire de répartition ni supprimer automatiquement la déclaration.

- Les minutes hors plage d'une journée sont additionnées puis arrondies une seule fois au quart d'heure le plus proche (7 minutes vers le bas, 8 vers le haut). Le compteur hebdomadaire des 45 h garde son calcul indépendant sur les journées de présence arrondies.
- L'utilisatrice peut saisir des heures décimales par pas de `0,25` dans **HC déclarées**, **HS déclarées** et **Récup à récupérer**. Ces déclarations ne constituent pas une qualification juridique validée. Aucun taux, majoration ni salaire n'est calculé.
- Par défaut, la somme ne peut pas dépasser le hors-plage arrondi. Dans **Enfants > Modifier > Autoriser une dérogation HC avec motif**, une option propre à chaque contrat permet de dépasser ce plafond uniquement en HC, avec un motif obligatoire (500 caractères maximum). Enregistrer avec **Enregistrer les paramètres du contrat**. Aucun arrondi à l'heure entamée n'est appliqué automatiquement : l'utilisatrice renseigne la quantité convenue et le motif selon l'accord applicable. La règle de l'heure entamée n'est pas considérée comme universelle.
- Exemple : pour 15 minutes hors plage, déclarer 1 h de HC avec le motif « heure entamée selon accord du contrat ». Le récapitulatif conserve 0,25 h de hors-plage arrondi et distingue 0,75 h d'**excédent déclaré HC**, sans ajouter de présence. Le total **HS + récup** reste toujours limité au hors-plage arrondi. Il faut une présence réelle hors plage : même 5 minutes arrondies à zéro peuvent justifier une dérogation HC, mais pas une journée sans dépassement, absente ou incomplète.
- Le reliquat reste **À répartir**, sans jamais devenir négatif en cas de dérogation. Il est toujours possible d'enregistrer uniquement le pointage ; aucune catégorie HC/HS n'est imposée automatiquement. L'option s'applique à l'enfant, y compris pendant ses périodes d'horaires ; la désactiver rend les dérogations existantes incompatibles **À revalider**, sans les supprimer.
- La récup correspond uniquement à des heures effectuées à récupérer plus tard : pas de saisie des prises, de solde ou de déduction des présences et du seuil des 45 h.
- Les **HN** sont un reste arithmétique destiné au report manuel : présence journalière arrondie au quart d'heure − HC − HS − récup **+ excédent déclaré HC**. L'excédent de dérogation ne correspond pas à du temps réellement effectué et n'est donc pas retiré des HN. Exemple ordinaire : 10 h de présence, 0,25 h HC, 0,50 h HS et 0,25 h récup donnent **9 h HN**. Avec dérogation : 9,25 h de présence dont 0,25 h hors contrat, déclarée comme 1 h HC, donnent **9 h HN + 1 h HC** ; le total déclaré de 10 h reste distinct de la présence réelle de 9,25 h. Aucun salaire ni taux n'est calculé.
- Le hors-plage non encore réparti reste inclus dans les **HN provisoires** avec avertissement. Une répartition périmée, des horaires incomplets/invalides ou un contrat non calculable empêchent de fournir des HN fiables : pas de montant HN, et cumul hebdomadaire/mensuel HN non calculable tant que les journées concernées ne sont pas corrigées. Les absences ne génèrent pas de HN ni d'heures assimilées. Les HN hebdomadaires et mensuelles additionnent les HN journalières déjà arrondies ; la présence mensuelle conserve son calcul distinct sur les minutes exactes avant arrondi.
- Si les horaires réels ou contractuels applicables changent, l'ancienne déclaration est conservée mais marquée **À revalider** et exclue des compteurs déclarés. Le formulaire montre ses anciennes valeurs ; les ressaisir permet de confirmer une nouvelle répartition. Une case permet de l'effacer explicitement. Les pointages bruts restent inchangés par une répartition.
- Les semaines avec absence, congé ou férié enregistré sont signalées **à vérifier** : aucune heure assimilée pour la paie n'est inventée. Les jours sans saisie ne sont pas détectés. Les déclarations restent distinctes du dépassement observé de 45 h, qui peut aussi porter sur des heures prévues au contrat.

Dans **Historique > Heures par jour > Détail HN / HC / HS / récup par jour pour Excel**, les HN, déclarations, le hors-plage et le reliquat sont consultables par journée. Le récapitulatif séparé totalise les semaines du lundi au dimanche au mois de leur dimanche, y compris avec des jours du mois précédent. La semaine en cours est provisoire et limitée aux dates jusqu'à aujourd'hui. Les journées futures restent consultables mais ne sont pas incluses dans ces cumuls hebdomadaires.

Le CSV conserve ses colonnes existantes (notamment les douze premières) et ajoute **Heures normales (h)** en dernière colonne, sur les lignes journalières et hebdomadaires. Pour le report, utiliser séparément **Heures normales (h)**, **HC déclarées (h)** et **HS déclarées (h)** ; la récup reste à part. **Durée décimale (h)** et **Présence semaine (h)** restent des totaux de présence pour contrôle : ne pas les additionner aux catégories à reporter. Les avertissements précisent les HN provisoires ou non calculables (cellule vide), et le cas d'excédent HC. Le CSV conserve aussi hors-plage, reliquat, état de validation, excédent déclaré HC et motif, ainsi que le dépassement observé de 45 h. **Filtrer la colonne Type de ligne : ne pas additionner les lignes Journée et Semaine ensemble.** Les lignes journalières suivent leur date réelle, contrairement aux cumuls hebdomadaires affectés au mois du dimanche. Les valeurs sont décimales avec virgule ; les déclarations périmées ne sont pas additionnées et leur état est exporté.

#### Installer le champ sur Directus

Sauvegarder la base avant toute évolution. Sur l'installation locale Windows / Docker WSL, lancer :

```powershell
node scripts\setup-extra-hours.mjs
```

Le script [setup-extra-hours.mjs](scripts/setup-extra-hours.mjs) nécessite Node.js 20.12+, les identifiants administrateur locaux dans `.env` et la politique privée existante. Il cible uniquement `http://localhost:8055`, ajoute le champ JSON nullable sans modifier les pointages et l'option booléenne de dérogation HC (défaut `false`) sur `children`, applique [extra-hours.sql](scripts/extra-hours.sql) et complète seulement les champs des permissions privées de lecture/création/modification. Il peut être relancé pour ajouter la souplesse à une installation qui possède déjà le champ de répartition, sans écraser les autres permissions ni activer la dérogation sur les contrats existants. Aucun accès public n'est ajouté.

Sur une autre instance, créer manuellement `attendance.extra_hours_allocation` (JSON nullable, sans valeur par défaut) et `children.allow_complementary_overrun` (booléen non nullable, défaut `false`), appliquer le SQL et autoriser ces champs dans les permissions privées de lecture/création/modification **avant** de déployer le frontend. Si la répartition existe déjà, ajouter uniquement l'option et relancer le SQL pour la contrainte du motif facultatif. Les anciennes déclarations sans motif restent compatibles tant qu'elles respectent le plafond normal. Exemple de déclaration sans dérogation :

```json
{
  "complementaryMinutes": 15,
  "supplementaryMinutes": 0,
  "recoveryMinutes": 30,
  "basis": "[1,\"uuid-enfant\",\"2026-12-21\",\"07:30\",\"17:30\",\"08:00\",\"17:00\"]"
}
```

Le motif est stocké dans la propriété facultative `overrunReason` de ce JSON. `basis` est un instantané de validation (version, enfant, date, horaires réels et plage contractuelle), pas une source de durée : le hors-plage est recalculé à chaque lecture. PostgreSQL vérifie la forme, les valeurs non négatives par multiples de 15, un total maximal de 24 h et le type/la longueur du motif. L'application vérifie en plus la concordance avec les horaires courants et la limite du hors-plage ou les conditions de la dérogation HC autorisée par contrat ; une déclaration externe incohérente est signalée à revalider, jamais comptée comme valide. Les écritures restent soumises aux permissions et à l'historisation Directus.

Après création des collections sur une nouvelle instance, garantir l'unicité enfant/date et les validations essentielles au niveau PostgreSQL. Ces contraintes sont déjà présentes sur l'instance Docker actuelle : ne pas les recréer.

```sql
CREATE UNIQUE INDEX attendance_child_date_unique
ON public.attendance (child, date);
ALTER TABLE public.attendance
  ADD CONSTRAINT attendance_hours_order CHECK (arrival IS NULL OR departure IS NULL OR departure > arrival),
  ADD CONSTRAINT attendance_status_valid CHECK (status IN ('present', 'absent')),
  ADD CONSTRAINT attendance_absence_no_hours CHECK (status <> 'absent' OR (arrival IS NULL AND departure IS NULL)),
  ADD CONSTRAINT attendance_absence_no_activities CHECK (status <> 'absent' OR activities IS NULL OR activities::jsonb = '[]'::jsonb),
  ADD CONSTRAINT attendance_absence_reason_valid CHECK (absence_reason IS NULL OR (status = 'absent' AND absence_reason IN ('not_scheduled', 'planned', 'caregiver_leave', 'caregiver_absence', 'public_holiday'))),
  ADD CONSTRAINT attendance_note_length CHECK (note IS NULL OR char_length(note) <= 500);
ALTER TABLE public.children
  ADD CONSTRAINT children_name_not_empty CHECK (length(trim(name)) > 0),
  ADD CONSTRAINT children_contract_mode_valid CHECK (contract_mode IN ('weekly', 'alternating')),
  ADD CONSTRAINT children_contract_dates_valid CHECK (contract_start_date IS NULL OR contract_end_date IS NULL OR contract_end_date >= contract_start_date);
CREATE EXTENSION IF NOT EXISTS btree_gist;
ALTER TABLE public.contract_schedule_periods
  ADD CONSTRAINT contract_schedule_periods_dates_valid CHECK (effective_to IS NULL OR effective_to >= effective_from),
  ADD CONSTRAINT contract_schedule_periods_mode_valid CHECK (contract_mode IN ('weekly', 'alternating')),
  ADD CONSTRAINT contract_schedule_periods_reference_week_valid CHECK (contract_mode <> 'alternating' OR (contract_reference_week IS NOT NULL AND EXTRACT(ISODOW FROM contract_reference_week) = 1)),
  ADD CONSTRAINT contract_schedule_periods_note_length CHECK (note IS NULL OR char_length(note) <= 500),
  ADD CONSTRAINT contract_schedule_periods_no_overlap EXCLUDE USING gist (child WITH =, daterange(effective_from, effective_to, '[]') WITH &&);
```

Exécuter cette instruction dans une base vide ou après avoir vérifié qu'aucune fiche en doublon n'existe. En local, ouvrir `psql` avec `wsl --exec docker compose exec database psql -U assmat -d assmat_chrono` (adapter `assmat` si `POSTGRES_USER` a été modifié).

Lors de la création d'une nouvelle instance, créer également `contract_schedule_periods` et ses champs dans le modèle de données Directus avant d'appliquer les contraintes ci-dessus. Pour une instance existante, sauvegarder la base, ajouter les colonnes de dates à `children`, créer la collection et sa relation, appliquer les contraintes de période, puis ajouter ces champs et les droits CRUD à la politique privée de l'application avant de déployer le frontend. Ne donnez aucun droit à un rôle public. L'instance d'intégration locale possède déjà cette collection et ces contraintes ; ne pas réexécuter la migration dessus.

Pour les permissions Directus, la politique privée doit pouvoir lire `contract_start_date` et `contract_end_date` sur `children`, et lire/créer/modifier/supprimer les périodes dans `contract_schedule_periods`. Les permissions ne doivent pas rendre ces collections accessibles anonymement.

Au chargement, l'application bloque aussi l'accès aux données si plusieurs fiches ont le même enfant et la même date. Ce contrôle complète l'index PostgreSQL ; il ne le remplace pas, car seule la contrainte en base protège aussi contre des créations simultanées ou effectuées via l'API.

### Ajouter les motifs à une instance Directus existante

Le champ texte facultatif `absence_reason` existe déjà sur l'instance Docker d'intégration actuelle. Pour une autre instance existante, sauvegarder la base, créer ce champ s'il est absent, puis autoriser sa lecture, création et modification dans la politique privée de l'application. La contrainte `attendance_absence_reason_valid` doit accepter `caregiver_absence` (`Absence assmat`) avant de déployer le frontend. Le script transactionnel et réexécutable [absence-reasons.sql](scripts/absence-reasons.sql) remplace uniquement cette contrainte, sans modifier les pointages ni les autres contraintes. En local :

```powershell
Get-Content -Raw .\scripts\absence-reasons.sql | wsl --exec docker compose exec -T database sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1'
```

Sur une autre installation PostgreSQL, exécuter ce même fichier avec `psql -v ON_ERROR_STOP=1` sur la base de l'application. Si Directus impose aussi une liste de choix ou une validation pour le champ, y ajouter `caregiver_absence` sans retirer les anciens motifs. Ne pas renseigner automatiquement les anciennes lignes : leur motif reste inconnu. Appliquer et tester cette évolution sur la production distante avant d'y déployer le nouveau frontend.

## Accès et données privées

### Pourquoi un utilisateur plutôt qu'une clé API ?

Le navigateur se connecte directement à Directus : l'adresse de l'API est configurée dans `.env.integ` ou `.env.production` (surcharge possible dans `.env.production.local`), mais les variables `VITE_*` sont publiques. Une clé API ou un mot de passe placé dans ces fichiers serait visible par les personnes ayant accès au frontend.

L'application demande donc l'adresse e-mail et le mot de passe d'un utilisateur Directus privé. Elle conserve les jetons de session uniquement en mémoire dans l'onglet : après un rechargement, il faut se reconnecter. Si une connexion automatisée par clé est nécessaire plus tard, la clé devra rester sur un serveur sécurisé, jamais dans le frontend.

### Créer son utilisateur d'intégration

1. Ouvrir <http://localhost:8055> et se connecter avec le compte administrateur Directus défini dans `.env`.
2. Ouvrir **Gestion des utilisateurs** et ajouter un utilisateur actif avec son adresse e-mail et un mot de passe personnel.
3. Lui attribuer le rôle `Assmat Chrono`, déjà créé sur l'instance Docker actuelle, puis enregistrer.
4. Lancer `npm.cmd run dev:integ` et se connecter dans l'application avec ce nouvel utilisateur, et non avec le compte administrateur.

Ce rôle donne accès aux données métier via l'application, mais pas à l'interface d'administration Directus. Le mot de passe PostgreSQL n'est pas nécessaire pour se connecter à l'application.

- Ne pas activer les permissions du rôle public sur `children`, `attendance`, `contract_schedule_periods` ou `contract_week_resets`.
- Sur l'instance d'intégration actuelle, le rôle `Assmat Chrono` et la politique `Assmat Chrono - accès privé` existent déjà. La politique donne les droits de lecture, création, modification et suppression sur les enfants, présences et périodes, et les droits de lecture, création et suppression sur les repères A/B ; elle ne donne ni les droits administrateur ni l'accès à l'interface d'administration.
- Sur une nouvelle instance, créer ce rôle et une politique privée équivalente dans **Paramètres > Contrôle d'accès**, accorder les opérations ci-dessus uniquement sur les quatre collections métier, et associer la politique au rôle. Tous les utilisateurs de ce rôle voient et modifient les mêmes données : réserver ce rôle aux personnes autorisées à accéder à l'ensemble des données.
- Garder les mots de passe et les secrets dans `.env`, qui est ignoré par Git. Ne jamais les préfixer avec `VITE_`.
- La configuration CORS locale autorise uniquement les origines Vite `localhost` et `127.0.0.1` sur les ports `5173` et `4173`.
- En cas d'échec réseau, la modification n'est pas considérée comme enregistrée.

## État de l'intégration

L'interface permet de gérer les enfants, saisir et corriger une présence quotidienne, consulter l'historique mensuel, calculer une durée et exporter les relevés en CSV. Le client Directus a été vérifié sur l'instance Docker d'intégration avec un compte et des données temporaires. La production distante reste à configurer et à tester. Les données `localStorage` existantes ne sont pas importées automatiquement.

Les repères A/B ont été configurés sur le Directus local et vérifiés avec un utilisateur privé temporaire : création, relecture, suppression, refus des doublons, des dates autres qu'un lundi et des semaines invalides, absence d'accès public et suppression en cascade. L'ajout et la suppression ont aussi été exercés dans l'interface mobile avec des réponses API fictives, sans modifier les données existantes.

Le champ de répartition HC/HS/récup et l'option de dérogation HC par contrat sont aussi configurés localement : écriture, relecture, effacement, motif de dérogation et refus des valeurs invalides ont été testés avec un compte privé temporaire, sans accès public. Le motif `Absence assmat` est accepté et relu via l'API privée locale. Les HN, les catégories séparées, les codes d'absence et la visibilité conditionnelle du formulaire ont été vérifiés avec des données fictives dans le navigateur, sur un serveur de test isolé. Ce n'est pas une validation complète du navigateur contre un Directus distant réel. Les données existantes n'ont pas été modifiées et les données temporaires ont été supprimées. La production distante nécessite encore la configuration complète décrite dans la checklist.

## Vérification et production

```powershell
npm.cmd test
npm.cmd run build:integ
npm.cmd run build
```

Les commandes `build:integ` et `build` écrivent toutes deux dans `dist/` : la dernière remplace la précédente. Pour démarrer le serveur de développement Vite sur le port **1311** (`0.0.0.0:1311`, par exemple sur Raspberry Pi), lancer `pnpm start` (ou `npm run start`). Pour prévisualiser localement le build de production dans `dist/`, lancer `npm.cmd run build` puis `npm.cmd run preview` et ouvrir <http://localhost:1311>. Les deux commandes échouent si ce port est déjà utilisé. `npm.cmd test` n'active pas à lui seul le test API réel.

Le script `start` démarre le serveur de développement Vite sur `0.0.0.0:1311` en utilisant `VITE_DIRECTUS_URL` depuis `.env`.

Pour tester les repères, répartitions et le motif d'absence contre le Directus local configuré (Node.js 20.12+), avec création puis suppression d'un utilisateur privé et d'un enfant temporaires :

```powershell
$env:ASSMAT_DIRECTUS_TEST = '1'
node --test tests\directus.integration.test.js
Remove-Item Env:\ASSMAT_DIRECTUS_TEST
```

Ce test API vise uniquement `http://localhost:8055` et ne valide pas la production distante ; il ne génère pas `dist/`. Les builds compilent le frontend, mais ne provisionnent ni ne testent l'instance distante. Avant tout déploiement partagé, suivre la checklist de production ci-dessus.
