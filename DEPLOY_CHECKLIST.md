# Élégance Tissus — checklist de mise en ligne (Render gratuit)

## 1. Tester localement

```powershell
npm ci
$env:ADMIN_IDENTIFIANT="admin"
$env:ADMIN_NAME="Administrateur"
$env:ADMIN_PASSWORD="REMPLACEZ_PAR_UN_MOT_DE_PASSE_LONG_ET_UNIQUE"
$env:WHATSAPP_NUMBER="228XXXXXXXX"
npm start
```

Ouvrir : `http://localhost:3000` et vérifier `/health`.

Pour tester le backend PostgreSQL localement, renseigner `DATABASE_URL` puis lancer `npm run start:postgres`.

## 2. Mettre le projet dans un dépôt Git

Le dossier doit contenir `server.js`, `server-pg.js`, `package.json`, `package-lock.json`, `public/`, `render.yaml`, `.env.example` et `README.md`.

Ne jamais publier `.env` ni un mot de passe réel. Les fichiers `*.db` et `*.bak` ne sont pas nécessaires au déploiement Render.

## 3. Render — offre gratuite (sans carte bancaire)

Le `render.yaml` du dépôt configure un Blueprint gratuit :

- Web Service Node.js `plan: free`, région `oregon`, sans disque persistant
- `npm ci` comme build
- `npm run start:postgres` comme démarrage
- `/health` comme health check
- une base Render Postgres gratuite `elegance-tissus-db` (`plan: free`, région `oregon`)
- `DATABASE_URL` reliée automatiquement à cette base

### Option A — Blueprint

1. Render Dashboard : **New > Blueprint**, choisir le dépôt GitHub `Roi12122525/ATM` (branche `main`).
2. Renseigner les variables demandées :
   - `WHATSAPP_NUMBER` = `22893885659`
   - `ADMIN_IDENTIFIANT` = `admin`
   - `ADMIN_NAME` = `Administrateur`
   - `ADMIN_PASSWORD` = votre mot de passe administrateur (12 caractères minimum, sans guillemets)
3. Appliquer le Blueprint. Comme tous les plans sont `free` et qu'il n'y a pas de disque, aucune information bancaire n'est requise.
4. Si un ancien Web Service ou une ancienne base gratuite du même nom existe déjà dans le workspace, le supprimer d'abord (une seule base gratuite active par workspace ; une base gratuite expirée après 30 jours est inaccessible).

### Option B — Création manuelle

1. **New > Postgres** : plan **Free**, région **Oregon**. Copier l'**Internal Database URL**.
2. **New > Web Service** depuis `Roi12122525/ATM` : plan **Free**, région **Oregon**.
   - Build Command : `npm ci`
   - Start Command : `npm run start:postgres`
   - Health Check Path : `/health`
3. Variables d'environnement :
   - `NODE_ENV` = `production`
   - `DATABASE_URL` = l'Internal Database URL de la base
   - `WHATSAPP_NUMBER` = `22893885659`
   - `ADMIN_IDENTIFIANT` = `admin`
   - `ADMIN_NAME` = `Administrateur`
   - `ADMIN_PASSWORD` = votre mot de passe administrateur (12 caractères minimum)
4. Déployer.

### Option C — Importer les données SQLite existantes (facultatif)

Sur une base PostgreSQL vide :

```powershell
$env:DATABASE_URL="<External Database URL>"
node migrate-sqlite-to-postgres.js
```

## 4. Après le premier déploiement

1. Ouvrir l'URL `onrender.com` fournie par Render (le premier réveil peut prendre ~1 minute).
2. Vérifier la page d'accueil.
3. Vérifier `/health` (doit répondre `{"ok":true,...}`).
4. Se connecter à `/admin.html` avec `admin` et le mot de passe défini dans `ADMIN_PASSWORD`.
5. Changer le mot de passe depuis l'onglet **Sécurité**.
6. Ajouter/modifier un produit.
7. Créer un compte client.
8. Passer une commande test.
9. Vérifier la commande dans l'administration.
10. Changer son statut et vérifier la notification côté client.
11. Se déconnecter, se reconnecter, puis forcer un redéploiement (ou attendre la mise en veille) et vérifier que produits, commandes et comptes sont toujours là.

## Important — limites de l'offre gratuite

- **Render Postgres gratuit expire 30 jours après sa création** (puis 14 jours de grâce pour passer à un plan payant avant suppression). Créer une nouvelle base gratuite et mettre à jour `DATABASE_URL` avant l'expiration ; les données ne sont pas conservées d'une base expirée à une nouvelle.
- **Le Web Service gratuit s'endort après 15 minutes sans trafic** et se réveille en environ 1 minute.
- 1 Go de stockage, une seule base gratuite par workspace, aucune sauvegarde automatique.
- Le disque du Web Service est éphémère : ne pas compter sur des fichiers locaux pour conserver des données.
