# Élégance Tissus — checklist de mise en ligne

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

## 2. Mettre le projet dans un dépôt Git

Le dossier doit contenir `server.js`, `package.json`, `package-lock.json`, `public/`, `tissus.db`, `render.yaml`, `.env.example` et `README.md`.

Ne jamais publier `.env` ni un mot de passe réel.

## 3. Render

Créer un Web Service depuis le dépôt. Le `render.yaml` configure :

- Node.js
- `npm ci` comme build
- `npm start` comme démarrage
- `/health` comme health check
- SQLite sur `/var/data/tissus.db`
- un disque persistant de 1 Go
- une seule instance

Dans les variables d'environnement du service, renseigner les valeurs réelles de :

- `WHATSAPP_NUMBER`
- `ADMIN_IDENTIFIANT`
- `ADMIN_NAME`
- `ADMIN_PASSWORD`

## 4. Après le premier déploiement

1. Ouvrir l'URL `onrender.com` fournie par Render.
2. Vérifier la page d'accueil.
3. Vérifier `/health`.
4. Se connecter à `/admin.html`.
5. Changer le mot de passe depuis l'onglet **Sécurité**.
6. Ajouter/modifier un produit.
7. Créer un compte client.
8. Passer une commande test.
9. Vérifier la commande dans l'administration.
10. Changer son statut et vérifier la notification côté client.
11. Tester la déconnexion/reconnexion.

## Important

Le disque persistant est nécessaire avec SQLite pour conserver les données entre redéploiements. Le service doit rester sur une seule instance. Pour une architecture multi-instance, il faudra migrer la base vers PostgreSQL et prévoir un stockage d'images adapté.
