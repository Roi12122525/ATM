# ATM — Anani Thop Model

Site de vente ATM, une marque de vêtements dont la vision relie le corps, l'esprit et l'identité profonde.

## Démarrage local

Prérequis : Node.js 22.5+ (Node 24 est également compatible).

```powershell
npm ci
$env:ADMIN_IDENTIFIANT="admin"
$env:ADMIN_NAME="Administrateur"
$env:ADMIN_PASSWORD="VotreMotDePasseFortDe12CaracteresMinimum"
$env:WHATSAPP_NUMBER="228XXXXXXXX"
npm start
```

`npm start` lance `server.js` avec SQLite (`./tissus.db`). Pour utiliser PostgreSQL, renseignez `DATABASE_URL` dans `.env` (voir `.env.example`) puis lancez :

```powershell
npm run start:postgres
```

Le serveur PostgreSQL (`server-pg.js`) crée automatiquement les tables et index manquants au démarrage.

Puis ouvrir `http://localhost:3000`.

- Boutique : `/`
- Santé serveur : `/health`
- Produit : `/produit.html?id=1`
- Panier : `/commande.html`
- Connexion client : `/connexion.html`
- Compte client : `/compte.html`
- Favoris : `/favoris.html`
- Administration : `/admin.html`

### Premier administrateur

Il n'existe plus de mot de passe par défaut. Si la table des administrateurs est vide, le serveur crée un Super Admin à partir de `ADMIN_IDENTIFIANT`, `ADMIN_NAME` et `ADMIN_PASSWORD`. Le mot de passe doit contenir au moins 12 caractères.

Après le premier démarrage, le mot de passe peut être changé depuis l'onglet **Sécurité** de l'administration.

## Mise en ligne Render (offre gratuite, sans carte bancaire)

Le dépôt contient un `render.yaml` prêt pour l'offre gratuite de Render :

- un **Web Service gratuit** (`plan: free`, sans disque persistant) qui démarre avec `npm run start:postgres` ;
- une **base Render Postgres gratuite** (`plan: free`, région `oregon`) reliée au service par la variable `DATABASE_URL`.

Les produits, commandes, comptes clients, administrateurs et sessions sont enregistrés dans PostgreSQL : ils survivent aux redéploiements, aux redémarrages et à la mise en veille du service. Les fichiers du service Render restent éphémères (les images doivent être des URL ou être hébergées ailleurs).

### Méthode 1 — Blueprint (recommandé)

1. Pousser ce dépôt sur GitHub (`main`).
2. Dans le dashboard Render : **New > Blueprint**, sélectionner le dépôt `Roi12122525/ATM`.
3. Renseigner les variables demandées (`sync: false`) :
   - `WHATSAPP_NUMBER` : `22893885659`
   - `ADMIN_IDENTIFIANT` : `admin`
   - `ADMIN_NAME` : `Administrateur`
   - `ADMIN_PASSWORD` : votre mot de passe administrateur (12 caractères minimum, sans guillemets)
4. Appliquer : Render crée la base Postgres gratuite et le Web Service gratuit. Aucun disque ni plan payant n'est demandé, donc aucune information bancaire n'est nécessaire.

### Méthode 2 — Manuelle

1. Dans Render : **New > Postgres**, choisir le plan **Free** et la région **Oregon**. Copier l'**Internal Database URL**.
2. **New > Web Service** depuis le dépôt GitHub, choisir le plan **Free** et la région **Oregon** :
   - Build Command : `npm ci`
   - Start Command : `npm run start:postgres`
   - Health Check Path : `/health`
3. Variables d'environnement du Web Service :
   - `NODE_ENV` = `production`
   - `DATABASE_URL` = l'Internal Database URL de la base créée (ou la connection string fournie par Render)
   - `WHATSAPP_NUMBER` = `22893885659`
   - `ADMIN_IDENTIFIANT` = `admin`
   - `ADMIN_NAME` = `Administrateur`
   - `ADMIN_PASSWORD` = votre mot de passe administrateur (12 caractères minimum)
4. Déployer puis vérifier `https://<votre-service>.onrender.com/health` et `/admin.html`.

Le serveur écoute sur `PORT` et sur `0.0.0.0`, et expose `/health` pour le contrôle de santé.

### Limites de l'offre gratuite Render

- La base Render Postgres gratuite **expire 30 jours après sa création**. Elle reste inaccessible pendant 14 jours de grâce (pour passer à un plan payant), puis Render la supprime avec toutes ses données. Il faut donc créer une nouvelle base gratuite et mettre à jour `DATABASE_URL` avant l'expiration.
- Une seule base gratuite active par workspace, 1 Go de stockage, sans sauvegarde automatique.
- Le Web Service gratuit s'endort après 15 minutes sans trafic ; le réveil prend environ 1 minute à la première requête.
- Les fichiers ajoutés sur le disque du Web Service sont perdus à chaque redéploiement, redémarrage ou mise en veille.

### Migrer les données SQLite locales vers PostgreSQL (optionnel)

Le fichier `tissus.db` (produits, commandes, comptes, administrateurs) peut être importé dans une base PostgreSQL vide, par exemple une nouvelle base Render via son **External Database URL** :

```powershell
$env:DATABASE_URL="postgresql://utilisateur:motdepasse@hote:5432/base"
node migrate-sqlite-to-postgres.js
```

Le script refuse de migrer si les tables PostgreSQL contiennent déjà des données. L'administrateur local `admin` est conservé avec son mot de passe existant.

## V3 — fonctionnalités

### Design
- Accueil responsive autour du manifeste ATM, de cartes de récit liées et de la collection.
- Logo ATM fourni par le propriétaire, utilisé sur les pages du site.
- Catalogue avec nouveautés, catégories, recherche, tri et contact.
- Cartes produits avec badges, favoris, prix promotionnels et stock.
- Page détail d'un produit.

### Client
- Création de compte et connexion.
- Compte client avec informations personnelles.
- Changement de mot de passe.
- Favoris.
- Historique des commandes.
- Suivi par étapes.
- Notifications lors des changements de statut.
- Commande possible avec ou sans compte.
- WhatsApp conservé comme option.

### Commandes
Statuts :
- En attente
- Confirmée
- En préparation
- En livraison
- Livrée
- Terminée
- Annulée

Le dashboard affiche le nombre de commandes par statut. Le total est recalculé côté serveur à partir des prix présents en base, y compris les promotions.

### Admin
- Dashboard.
- Gestion des produits, prix, promotions, stocks, photos par URL/chemin, couleurs, références, visibilité et nouveautés.
- Gestion des commandes et changement de statut.
- Gestion des catégories (ajout, renommage, suppression).
- Gestion des clients et activation/désactivation.
- Statistiques de ventes, produits, clients et stock faible.
- Gestion des administrateurs pour le Super Admin.
- Rôles `super_admin` et `gestionnaire`.

### Sécurité
- Sessions HttpOnly + SameSite.
- Expiration des sessions.
- Hashage des mots de passe client et des comptes admin créés.
- Limitation des tentatives de connexion.
- Contrôle d'accès côté serveur.
- Secrets configurables via variables d'environnement.
- HTTPS recommandé en production.

## Données

- En local, `npm start` utilise SQLite (`tissus.db`), conservée et enrichie automatiquement. Les anciennes commandes/produits de la V2 restent utilisables autant que possible grâce aux migrations au démarrage.
- En production sur Render, `npm run start:postgres` utilise PostgreSQL (`server-pg.js`) et crée les tables/index au démarrage si nécessaire.

## Limites restantes

- L'upload direct d'images depuis l'admin n'est pas encore intégré : le champ accepte une URL ou un chemin. Pour une première mise en ligne, utiliser des URLs/chemins d'images déjà hébergés (par exemple sur Cloudinary).
- Les notifications sont visibles dans le compte client ; un vrai système push/SMS/e-mail pourra être ajouté dans une prochaine version.
- L'offre gratuite Render Postgres expire au bout de 30 jours et le Web Service gratuit s'endort après 15 minutes d'inactivité.
