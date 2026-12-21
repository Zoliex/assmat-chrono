# Première mise en production

## Choix retenu : démarrer sans données métier

Utiliser l'instance Directus/PostgreSQL distante déjà installée, dédiée à Assmat Chrono, sans collections métier existantes. **Ne pas vider sa base PostgreSQL** : ses tables système et votre compte administrateur restent en place.

Ne transférer ni enfants, ni pointages, ni comptes, ni mots de passe de l'intégration. Créer ensuite les vrais contrats dans l'application. Aucun import du navigateur n'est prévu pour cette installation.

## Le kit à transmettre

| Fichier | Usage | Responsable |
| --- | --- | --- |
| [directus-schema.json](directus-schema.json) | Créer 4 collections, 40 champs et 3 relations, avec leurs métadonnées | Vous, avec l'API administrateur Directus |
| [postgresql-constraints.sql](postgresql-constraints.sql) | Ajouter 19 contraintes métier et l'index unique enfant/date | Hébergeur, avec accès PostgreSQL |
| Ce guide | Configuration, ordre des opérations et vérifications | Vous et l'hébergeur |

Le schéma ne contient aucune donnée métier, aucun utilisateur, aucune permission ni aucun secret. Il vise **Directus 11.17.4 et PostgreSQL**. Si la version distante diffère, faire préparer et tester un kit compatible avant de continuer : ne pas modifier le numéro dans le JSON, utiliser `force=true`, ni rétrograder une installation pour contourner ce contrôle.

Ce kit est une **initialisation**, pas une migration d'une application déjà utilisée. Un snapshot Directus standard n'embarque pas les contraintes PostgreSQL personnalisées ni les comptes/permissions. De plus, l'export local brut omettait des champs et une collection créés en SQL sans métadonnées : le fichier fourni complète ces éléments et a été testé sur une instance neuve.

## 1. Faire préparer l'hébergement

Transmettre à l'hébergeur :

> Je déploie Assmat Chrono sur une instance Directus dédiée, sans données métier. Merci de confirmer la version Directus et PostgreSQL, de sauvegarder l'installation et de vérifier sa restauration. Après mon import du schéma, il faudra appliquer le fichier SQL joint sur la même base PostgreSQL, avant toute saisie. L'extension `btree_gist` doit être disponible. Merci également de configurer HTTPS, `PUBLIC_URL` et CORS pour l'origine exacte de mon frontend.

À confirmer avant l'import :

- Directus accessible en HTTPS, certificat valide, compte administrateur opérationnel.
- PostgreSQL privé, accessible par Directus mais pas par le navigateur.
- Secrets de production propres à cette installation ; ne pas recopier le fichier `.env` local.
- Sauvegardes automatiques de PostgreSQL, configuration et éventuels fichiers, avec procédure de restauration testée.
- Aucun droit public sur les collections métier ; pas d'extension ou d'automatisation accordant un accès anonyme.
- CORS : origine du frontend telle que `https://chrono.example.com`, sans chemin ni barre finale, sans joker `*`. Autoriser les méthodes utilisées (`GET`, `POST`, `PATCH`, `DELETE`, `OPTIONS`) et les en-têtes `Authorization`, `Content-Type`.

En installation autohébergée, l'hébergeur peut notamment configurer `CORS_ENABLED=true`, `CORS_ORIGIN=https://chrono.example.com` et `PUBLIC_URL=https://directus.example.com`, puis redémarrer Directus selon sa procédure. Les noms de domaines sont des exemples à remplacer.

**L'accès administrateur Directus suffit pour le schéma, pas pour exécuter ce SQL.** Si l'hébergeur ne peut pas appliquer les contraintes, arrêter ici et résoudre ce point avant la saisie réelle.

## 2. Importer le schéma avec votre compte administrateur

Depuis PowerShell, à la racine du projet. Aucune connexion au serveur ni installation de Directus sur votre PC n'est nécessaire.

Le script demande les identifiants sans les inscrire dans la commande, vérifie que la cible n'a aucune collection métier, contrôle la version et affiche les ajouts avant confirmation. Il ne doit proposer **aucune suppression, modification ou opération sur les champs système**.

```powershell
$ErrorActionPreference = 'Stop'
$DirectusUrl = 'https://directus.example.com'
$DirectusUrl = $DirectusUrl.TrimEnd('/')
if (([uri]$DirectusUrl).Scheme -ne 'https') {
    throw 'Une URL HTTPS est obligatoire.'
}
$Schema = Get-Content '.\deployment\directus-schema.json' -Raw -Encoding UTF8 |
    ConvertFrom-Json
$Collections = @('children', 'attendance', 'contract_schedule_periods', 'contract_week_resets')
$Headers = @{}
$Session = $null
$Credential = $null
$LoginBody = $null

function Invoke-AdminApi {
    param([string]$Path, [string]$Method = 'GET', $Body = $null)
    $Request = @{
        Uri = "$DirectusUrl$Path"
        Method = $Method
        Headers = $Headers
        ErrorAction = 'Stop'
    }
    if ($null -ne $Body) {
        $Request.ContentType = 'application/json; charset=utf-8'
        $Request.Body = [System.Text.Encoding]::UTF8.GetBytes(
            ($Body | ConvertTo-Json -Depth 100 -Compress)
        )
    }
    Invoke-RestMethod @Request
}

try {
    $Credential = Get-Credential -Message 'Compte administrateur Directus : adresse e-mail et mot de passe'
    if ($null -eq $Credential) { throw 'Connexion annulée.' }
    $LoginBody = @{
        email = $Credential.UserName
        password = $Credential.GetNetworkCredential().Password
        mode = 'json'
    }
    $Session = (Invoke-AdminApi '/auth/login' 'POST' $LoginBody).data
    $LoginBody = $null
    $Headers = @{ Authorization = "Bearer $($Session.access_token)" }

    $Existing = @((Invoke-AdminApi '/collections').data | Where-Object {
        -not $_.collection.StartsWith('directus_')
    })
    if ($Existing.Count -ne 0) {
        throw 'Des collections métier existent déjà : ne pas appliquer ce kit.'
    }
    $Target = (Invoke-AdminApi '/schema/snapshot').data
    if ($Target.directus -ne $Schema.directus -or $Target.vendor -ne $Schema.vendor) {
        throw 'Version Directus ou moteur SQL incompatible avec le kit.'
    }

    $Plan = (Invoke-AdminApi '/schema/diff' 'POST' $Schema).data
    if ($null -eq $Plan -or $null -eq $Plan.diff) {
        throw 'Aucun plan exploitable reçu. Vérifier la cible sans forcer.'
    }
    if (@($Plan.diff.systemFields | Where-Object { $null -ne $_ }).Count -gt 0) {
        throw 'Le plan touche des champs système : arrêter et analyser.'
    }
    foreach ($Section in @('collections', 'fields', 'relations')) {
        foreach ($Item in $Plan.diff.$Section) {
            if ($Collections -notcontains $Item.collection) {
                throw 'Le plan touche une collection inattendue.'
            }
            foreach ($Change in $Item.diff) {
                if ($Change.kind -ne 'N') {
                    throw 'Le plan ne contient pas uniquement des ajouts.'
                }
            }
        }
    }
    $Plan.diff | ConvertTo-Json -Depth 100
    if ((Read-Host 'Après vérification, saisir INITIALISER pour appliquer') -cne 'INITIALISER') {
        throw 'Import annulé.'
    }
    # L'API attend hash + diff, pas seulement diff.
    Invoke-AdminApi '/schema/apply' 'POST' $Plan | Out-Null
    $Result = (Invoke-AdminApi '/schema/snapshot').data
    if ($Result.collections.Count -ne 4 -or $Result.fields.Count -ne 40 -or $Result.relations.Count -ne 3) {
        throw 'Le résultat ne correspond pas au modèle attendu : vérifier avant toute saisie.'
    }
    Write-Host 'Schéma créé. Attendre maintenant la validation SQL de votre hébergeur.'
}
finally {
    try {
        if ($null -ne $Session -and $Session.refresh_token) {
            Invoke-AdminApi '/auth/logout' 'POST' @{
                refresh_token = $Session.refresh_token
                mode = 'json'
            } | Out-Null
        }
    }
    finally {
        $Credential = $null
        $LoginBody = $null
        $Session = $null
        $Headers = @{}
    }
}
```

Le jeton reste en mémoire pendant l'opération : ne pas l'afficher, l'enregistrer, le communiquer à l'hébergeur ou le mettre dans une variable `VITE_*`. Fermer cette session PowerShell après usage.

En cas d'erreur, ne pas forcer ni supprimer de collections pour recommencer. Faire vérifier l'état atteint. Si l'import a déjà réussi, ne pas relancer ce script : le refus sur des collections existantes est volontaire. Référence : [API de schéma Directus](https://directus.com/docs/api/schema).

## 3. Faire appliquer les contraintes PostgreSQL

Après l'import, **avant tout enfant ou pointage**, transmettre [postgresql-constraints.sql](postgresql-constraints.sql) à l'hébergeur. Il doit viser la base utilisée par cette instance Directus, avec un compte habilité à modifier les quatre tables et à installer/utiliser `btree_gist`.

Exemple PowerShell, à adapter par l'hébergeur ; le mot de passe PostgreSQL est demandé, pas écrit dans la commande :

```powershell
psql -h SERVEUR_POSTGRES -p 5432 -U COMPTE_SQL -d BASE_DIRECTUS -W -v ON_ERROR_STOP=1 -f '.\postgresql-constraints.sql'
if ($LASTEXITCODE -ne 0) { throw 'Échec SQL : ne pas ouvrir la saisie.' }
```

Le fichier est transactionnel et refuse les tables métier non vides. Sur cette première installation vide, il peut être réexécuté sans dupliquer ses contraintes ; ce n'est pas un outil de réparation de contraintes préexistantes.

Il protège notamment l'unicité enfant/date, l'ordre arrivée-départ, les absences, la structure des déclarations HC/HS/récup, les périodes sans chevauchement et les repères A/B du lundi. Les clés primaires et relations avec suppression en cascade sont créées par le schéma Directus.

Demander une confirmation écrite de réussite, avec **19 contraintes métier** et l'index unique `attendance_child_date_unique`. Conserver cette confirmation avec les informations de sauvegarde.

## 4. Créer l'accès privé de l'utilisatrice

Dans les paramètres Directus, avec votre administrateur :

1. Créer une politique **Assmat Chrono privé**, sans accès administrateur et sans accès à l'application d'administration Directus.
2. Créer un rôle privé et lui associer cette politique.
3. Configurer les permissions API ci-dessous, sans filtre de lignes pour cet usage privé partagé :

   | Collection | Lecture | Création | Modification | Suppression |
   | --- | --- | --- | --- | --- |
   | `children` | Oui | Oui | Oui | Oui |
   | `attendance` | Oui | Oui | Oui | Oui |
   | `contract_schedule_periods` | Oui | Oui | Oui | Oui |
   | `contract_week_resets` | Oui | Oui | Non nécessaire | Oui |

   Lecture : tous les champs des quatre collections, y compris les identifiants et dates système. Création : champs métier et `id` UUID. Modification : champs métier. Laisser `date_created` et `date_updated` automatiques, sans permission d'écriture. Les noms de champs figurent dans le [modèle détaillé](../README.md#modèle-à-configurer-dans-directus).

4. Ne donner aucun droit sur ces collections à la politique publique ni sur les collections système à ce rôle métier.
5. Créer un **nouvel utilisateur actif**, avec ce rôle et un mot de passe propre à la production. Conserver votre compte administrateur distinct.
6. Vérifier l'historisation Directus : les collections du kit ont `accountability: all`.

Les personnes ayant ce rôle partagent tous les enfants et pointages de cette instance. Il ne s'agit pas d'une isolation par famille.

## 5. Construire et publier le frontend

Sur votre ordinateur, à la racine du projet :

1. Sur une nouvelle installation du projet seulement, restaurer les dépendances avec `npm.cmd ci`.
2. Vérifier l'URL déjà configurée dans `.env.production` :

   ```dotenv
   VITE_DIRECTUS_URL=https://rpi4.orthrus-betelgeuse.ts.net:3500
   ```

   Pour une autre installation, surcharger cette valeur dans un fichier local non versionné `.env.production.local`. Aucun identifiant, mot de passe ni jeton. Vérifier que ce fichier ou une variable d'environnement `VITE_DIRECTUS_URL` du terminal ne remplace pas involontairement la valeur attendue.

3. Exécuter dans l'ordre, et arrêter en cas d'erreur :

   ```powershell
   npm.cmd test
   if ($LASTEXITCODE -ne 0) { throw 'Tests en échec.' }
   npm.cmd run build
   if ($LASTEXITCODE -ne 0) { throw 'Build en échec.' }
   ```

4. Publier **uniquement le contenu du nouveau dossier `dist`** sur l'hébergement statique HTTPS, à la racine du site. Ne pas publier le projet entier, `.env`, les scripts, les dépendances ou ce kit d'administration.

`build:integ` et `build` écrasent le même dossier : un ancien `dist` peut pointer vers `localhost`. Un changement d'URL exige un nouveau build et un redéploiement. Un build réussi ne teste pas le serveur distant. Pour un sous-chemin d'hébergement, configurer et tester d'abord le chemin de base Vite.

## 6. Vérifier avant la saisie réelle

Depuis les **vrais domaines**, sur smartphone et ordinateur, avec un enfant fictif :

- Se connecter avec le compte privé, jamais l'administrateur ; vérifier le refus de mauvais identifiants et l'absence d'accès anonyme aux quatre collections.
- Créer l'enfant, ses dates de contrat, horaires A/B, une période datée et un repère de reprise ; recharger et vérifier leur persistance.
- Saisir une arrivée seule, puis le départ, corriger la fiche ; vérifier le refus d'une fiche en double, d'heures inversées et d'une période chevauchante.
- Vérifier les absences et codes CO, ABSO, ABS + initiale, FER.
- Vérifier le formulaire de dépassement uniquement lorsqu'il existe, les déclarations HC/HS/récup, la dérogation HC avec motif si activée et les répartitions à revalider.
- Contrôler le récap mensuel et le CSV ouvert dans Excel : HN/HC/HS/récup distinctes, sans ajouter les présences totales aux catégories.
- Tester la perte de connexion : message d'erreur, aucune fausse confirmation d'enregistrement.
- Vérifier déconnexion/reconnexion. Une nouvelle connexion après rechargement est normale : les jetons ne sont pas conservés.
- Supprimer uniquement l'enfant fictif avec confirmation et vérifier la suppression de ses fiches, périodes et repères.

Après accord de l'utilisatrice, créer les vrais contrats. Conserver la sauvegarde et le frontend précédent pour le retour arrière ; une restauration après le début de la saisie nécessite de préserver les nouvelles données.

## Validation du kit et limites

Validation locale réussie sur une **instance Directus 11.17.4 neuve et une base PostgreSQL temporaire distincte** :

- Import natif : 4 collections, 40 champs, 3 relations, aucun enregistrement métier, aucune modification des champs système.
- SQL appliqué deux fois : 19 contraintes métier, unicité des présences opérationnelle.
- Connexion d'un utilisateur privé, chargement vide, création/lecture d'un enfant, d'une période, d'un repère et d'une absence assmat, puis suppression en cascade.
- Refus des doublons, chevauchements, motifs inconnus et heures inversées ; accès anonyme refusé.
- Commande de validation terminée avec le code **0** ; conteneur et base temporaires supprimés.

Cette validation ne remplace pas les essais distants : **aucune instance de production n'a été contactée**, et ses versions, CORS, permissions, sauvegardes et parcours navigateur restent à vérifier.

Voir aussi la [checklist générale](../README.md#préparer-la-production).
