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

## Mise en ligne Render

Le dépôt contient un `render.yaml` prêt pour un Web Service Node.js avec SQLite sur un disque persistant monté sur `/var/data`. La persistance est indispensable pour conserver les commandes, comptes et produits entre redéploiements. Render indique que les fichiers sont éphémères sans disque persistant et que les disques persistants sont disponibles sur les services payants ; un disque impose une seule instance et de courts arrêts lors des redéploiements.

Variables secrètes à renseigner dans Render :

- `WHATSAPP_NUMBER`
- `ADMIN_IDENTIFIANT`
- `ADMIN_NAME`
- `ADMIN_PASSWORD`

Le serveur écoute sur `PORT` et sur `0.0.0.0`, et expose `/health` pour le contrôle de santé.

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
- Gestion des catégories (ajout/suppression).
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

La base SQLite est conservée et enrichie automatiquement. Les anciennes commandes/produits de la V2 restent utilisables autant que possible grâce aux migrations au démarrage.

## Limites restantes

- L'upload direct d'images depuis l'admin n'est pas encore intégré : le champ accepte une URL ou un chemin. Pour une première mise en ligne, utiliser des URLs/chemins d'images déjà hébergés.
- Les notifications sont visibles dans le compte client ; un vrai système push/SMS/e-mail pourra être ajouté dans une prochaine version.
- Pour une boutique à grande échelle, PostgreSQL et un stockage d'images dédié seront préférables à SQLite.
