require('dotenv').config();
const express = require('express');
const crypto = require('crypto');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const app = express();
const PORT = Number(process.env.PORT || 3000);
const IS_PRODUCTION = process.env.NODE_ENV === 'production' || process.env.RENDER === 'true';
const NUMERO_WHATSAPP = cleanEnv(process.env.WHATSAPP_NUMBER, '').replace(/\D/g, '');
const ADMIN_IDENTIFIANT = cleanEnv(process.env.ADMIN_IDENTIFIANT, '');
const ADMIN_NAME = cleanEnv(process.env.ADMIN_NAME, 'Administrateur');
const ADMIN_PASSWORD = cleanEnv(process.env.ADMIN_PASSWORD, '');
const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
const CLIENT_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const fs = require('fs');
const DB_PATH_DEFAULT = path.join(__dirname, 'tissus.db');
let DB_PATH = process.env.DB_PATH || DB_PATH_DEFAULT;
try {
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
} catch (err) {
  if (DB_PATH !== DB_PATH_DEFAULT && ['EACCES', 'EPERM', 'ENOENT', 'EROFS'].includes(err.code)) {
    console.warn(`[DB] Impossible d'utiliser ${DB_PATH} (${err.code}). Vérifiez le disque persistant Render (monté sur /var/data). Repli sur ${DB_PATH_DEFAULT} : données NON persistantes sans disque.`);
    DB_PATH = DB_PATH_DEFAULT;
    fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  } else {
    throw err;
  }
}
const bundledDb = DB_PATH_DEFAULT;
if (path.resolve(DB_PATH) !== path.resolve(bundledDb) && !fs.existsSync(DB_PATH) && fs.existsSync(bundledDb)) {
  fs.copyFileSync(bundledDb, DB_PATH);
}
const db = new DatabaseSync(DB_PATH);
const loginAttempts = new Map();

function cleanEnv(v, fallback = '') { return String(v ?? fallback).trim(); }

const STATUTS = ['en_attente', 'confirmee', 'preparation', 'livraison', 'livree', 'terminee', 'annulee'];
const STATUT_LABELS = {
  en_attente: 'En attente', confirmee: 'Confirmée', preparation: 'En préparation',
  livraison: 'En livraison', livree: 'Livrée', terminee: 'Terminée', annulee: 'Annulée'
};

db.exec(`CREATE TABLE IF NOT EXISTS tissus (
  id INTEGER PRIMARY KEY AUTOINCREMENT, nom TEXT NOT NULL, description TEXT,
  prix INTEGER DEFAULT 0, categorie TEXT, image TEXT, stock INTEGER DEFAULT 0,
  date_ajout TEXT NOT NULL, couleur TEXT DEFAULT '', reference TEXT DEFAULT '',
  promotion_prix INTEGER, est_nouveau INTEGER DEFAULT 0, actif INTEGER DEFAULT 1
)`);
db.exec(`CREATE TABLE IF NOT EXISTS commandes (
  id INTEGER PRIMARY KEY AUTOINCREMENT, client_id INTEGER, nom_client TEXT NOT NULL,
  telephone TEXT NOT NULL, adresse TEXT NOT NULL, ville TEXT, notes TEXT,
  articles TEXT NOT NULL, total INTEGER DEFAULT 0, statut TEXT DEFAULT 'en_attente',
  date_commande TEXT NOT NULL, date_modification TEXT
)`);
db.exec(`CREATE TABLE IF NOT EXISTS utilisateurs (
  id INTEGER PRIMARY KEY AUTOINCREMENT, nom TEXT NOT NULL, telephone TEXT UNIQUE NOT NULL,
  email TEXT UNIQUE, mot_de_passe TEXT NOT NULL, role TEXT DEFAULT 'client',
  actif INTEGER DEFAULT 1, date_creation TEXT NOT NULL
)`);
db.exec(`CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT, client_id INTEGER NOT NULL, commande_id INTEGER,
  message TEXT NOT NULL, lu INTEGER DEFAULT 0, date_creation TEXT NOT NULL
)`);
db.exec(`CREATE TABLE IF NOT EXISTS admin_users (
  id INTEGER PRIMARY KEY AUTOINCREMENT, nom TEXT NOT NULL, identifiant TEXT UNIQUE NOT NULL,
  mot_de_passe TEXT NOT NULL, role TEXT DEFAULT 'gestionnaire', actif INTEGER DEFAULT 1,
  date_creation TEXT NOT NULL
)`);
db.exec(`CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT, nom TEXT UNIQUE NOT NULL, actif INTEGER DEFAULT 1
)`);
db.exec(`CREATE TABLE IF NOT EXISTS sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT, token_hash TEXT UNIQUE NOT NULL, type TEXT NOT NULL, user_id INTEGER NOT NULL,
  role TEXT NOT NULL, nom TEXT NOT NULL, expires_at INTEGER NOT NULL, date_creation TEXT NOT NULL
)`);
for (const c of db.prepare("SELECT DISTINCT categorie FROM tissus WHERE categorie IS NOT NULL AND TRIM(categorie)<>''").all())
  db.prepare("INSERT OR IGNORE INTO categories(nom) VALUES(?)").run(c.categorie);


function cols(table) { return db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name); }
function addColumn(table, name, type, def = '') { if (!cols(table).includes(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}${def ? ` DEFAULT ${def}` : ''}`); }
addColumn('tissus', 'couleur', 'TEXT', "''"); addColumn('tissus', 'reference', 'TEXT', "''");
addColumn('tissus', 'promotion_prix', 'INTEGER', 'NULL'); addColumn('tissus', 'est_nouveau', 'INTEGER', '0'); addColumn('tissus', 'actif', 'INTEGER', '1');
addColumn('commandes', 'client_id', 'INTEGER', 'NULL'); addColumn('commandes', 'date_modification', 'TEXT', 'NULL');
db.prepare("UPDATE commandes SET statut='en_attente' WHERE statut='En attente'").run();
db.prepare("UPDATE commandes SET statut='confirmee' WHERE statut='Confirmee'").run();
db.prepare("UPDATE commandes SET statut='livree' WHERE statut='Livree'").run();
db.prepare("UPDATE tissus SET est_nouveau=1 WHERE date_ajout >= date('now','-14 days') AND est_nouveau=0").run();

function clean(v, max = 5000) { return String(v ?? '').trim().slice(0, max); }
function parseMoney(v) { const n = Number(String(v ?? '').replace(/[^\d]/g, '')); return Number.isFinite(n) ? Math.max(0, Math.round(n)) : 0; }
function token() { return crypto.randomBytes(32).toString('hex'); }
function hashToken(value) { return crypto.createHash('sha256').update(String(value)).digest('hex'); }
function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  return new Promise((resolve, reject) => crypto.scrypt(String(password), salt, 64, (e, d) => e ? reject(e) : resolve(`${salt}:${d.toString('hex')}`)));
}
function hashPasswordSync(password, salt = crypto.randomBytes(16).toString('hex')) {
  const d = crypto.scryptSync(String(password), salt, 64); return `${salt}:${d.toString('hex')}`;
}
function verifyPassword(password, stored) {
  return new Promise(resolve => {
    const [salt, hex] = String(stored || '').split(':'); if (!salt || !hex) return resolve(false);
    crypto.scrypt(String(password), salt, 64, (e, d) => {
      if (e) return resolve(false);
      const a = Buffer.from(hex, 'hex'), b = Buffer.from(d);
      resolve(a.length === b.length && crypto.timingSafeEqual(a, b));
    });
  });
}
function cookieSession(req, name) { const raw = req.headers.cookie || ''; const m = raw.match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`)); return m ? m[1] : null; }
function setSessionCookie(res, name, value, maxAge) {
  const secure = IS_PRODUCTION ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${name}=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${secure}`);
}
function createSession(type, userId, role, nom, ttl) {
  const raw = token();
  db.prepare('INSERT INTO sessions(token_hash,type,user_id,role,nom,expires_at,date_creation) VALUES(?,?,?,?,?,?,?)')
    .run(hashToken(raw), type, userId, role, nom, Date.now() + ttl, new Date().toISOString());
  return raw;
}
function destroySession(raw) { if (raw) db.prepare('DELETE FROM sessions WHERE token_hash=?').run(hashToken(raw)); }
function getSession(raw) {
  if (!raw) return null;
  const s = db.prepare('SELECT type,user_id AS id,role,nom,expires_at AS expires FROM sessions WHERE token_hash=?').get(hashToken(raw));
  if (!s) return null;
  if (Number(s.expires) < Date.now()) { destroySession(raw); return null; }
  return { ...s, expires: Number(s.expires) };
}
function requireSession(type, roles = []) {
  return (req, res, next) => {
    const name = type === 'admin' ? 'admin_session' : 'client_session';
    const key = cookieSession(req, name), s = getSession(key);
    if (!s || s.type !== type) { if (key) destroySession(key); return res.status(401).json({ erreur: 'Authentification requise' }); }
    const account = type === 'admin'
      ? db.prepare('SELECT role,actif FROM admin_users WHERE id=?').get(s.id)
      : db.prepare('SELECT role,actif FROM utilisateurs WHERE id=?').get(s.id);
    if (!account || !account.actif) {
      destroySession(key);
      setSessionCookie(res, name, '', 0);
      return res.status(401).json({ erreur: 'Compte désactivé ou introuvable.' });
    }
    if (roles.length && !roles.includes(account.role)) return res.status(403).json({ erreur: 'Accès refusé' });
    req.auth = { ...s, role: account.role }; next();
  };
}
const requireAdmin = requireSession('admin');
const requireSuperAdmin = requireSession('admin', ['super_admin']);
const requireClient = requireSession('client');

function tooMany(ip) {
  const now = Date.now(), x = loginAttempts.get(ip) || { count: 0, until: 0 };
  if (x.until < now) { x.count = 0; x.until = now + 10 * 60 * 1000; }
  x.count++; loginAttempts.set(ip, x); return x.count > 8;
}
setInterval(() => {
  const now = Date.now();
  db.prepare('DELETE FROM sessions WHERE expires_at<?').run(now);
  for (const [k, v] of loginAttempts) if (v.until < now) loginAttempts.delete(k);
}, 60 * 60 * 1000).unref();

app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (IS_PRODUCTION) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  next();
});
app.use(express.json({ limit: '1mb' }));
app.use((req, res, next) => {
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    const origin = req.get('origin');
    if (origin) {
      const expected = `${req.protocol}://${req.get('host')}`;
      if (origin !== expected) return res.status(403).json({ erreur: 'Origine de requête refusée.' });
    }
  }
  next();
});
app.use(express.static(path.join(__dirname, 'public'), { etag: true, maxAge: IS_PRODUCTION ? '1h' : 0 }));

app.get('/health', (req, res) => res.json({ ok: true, service: 'elegance-tissus' }));

app.get('/api/config', (req, res) => res.json({ numero_whatsapp: NUMERO_WHATSAPP, boutique: 'Élégance Tissus', livraison: '2 à 3 jours ouvrés' }));

function productSelect(where = '') {
  return `SELECT id,nom,description,prix,categorie,image,stock,date_ajout,couleur,reference,promotion_prix,est_nouveau,actif,
    CASE WHEN promotion_prix IS NOT NULL AND promotion_prix>0 AND promotion_prix<prix THEN promotion_prix ELSE prix END AS prix_final
    FROM tissus ${where}`;
}
app.get('/api/tissus', (req, res) => res.json(db.prepare(productSelect('WHERE actif=1 ORDER BY date_ajout DESC,id DESC')).all()));
app.get('/api/tissus/:id', (req, res) => {
  const p = db.prepare(productSelect('WHERE id=? AND actif=1')).get(req.params.id);
  if (!p) return res.status(404).json({ erreur: 'Produit introuvable' }); res.json(p);
});
app.get('/api/nouveautes', (req, res) => res.json(db.prepare(productSelect("WHERE actif=1 AND (est_nouveau=1 OR date_ajout>=date('now','-14 days')) ORDER BY date_ajout DESC,id DESC LIMIT 8")).all()));
app.get('/api/categories', (req, res) => res.json(db.prepare("SELECT categorie,COUNT(*) n FROM tissus WHERE actif=1 GROUP BY categorie ORDER BY categorie").all()));

app.post('/api/tissus', requireAdmin, (req, res) => {
  const nom = clean(req.body.nom, 150); if (!nom) return res.status(400).json({ erreur: 'Nom obligatoire' });
  const prix = parseMoney(req.body.prix), promo = req.body.promotion_prix ? parseMoney(req.body.promotion_prix) : null;
  if (promo !== null && (promo <= 0 || promo >= prix)) return res.status(400).json({ erreur: 'Le prix promotionnel doit être inférieur au prix normal.' });
  const d = new Date().toISOString();
  const r = db.prepare(`INSERT INTO tissus(nom,description,prix,categorie,image,stock,date_ajout,couleur,reference,promotion_prix,est_nouveau,actif)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`).run(nom, clean(req.body.description, 1500), prix, clean(req.body.categorie, 80) || 'Autre', clean(req.body.image, 1500),
    Math.max(0, parseInt(req.body.stock, 10) || 0), d, clean(req.body.couleur, 100), clean(req.body.reference, 100), promo, req.body.est_nouveau ? 1 : 0, req.body.actif === false ? 0 : 1);
  res.json({ succes: true, id: r.lastInsertRowid });
});
app.put('/api/tissus/:id', requireAdmin, (req, res) => {
  const prix = parseMoney(req.body.prix), promo = req.body.promotion_prix ? parseMoney(req.body.promotion_prix) : null;
  if (promo !== null && (promo <= 0 || promo >= prix)) return res.status(400).json({ erreur: 'Le prix promotionnel doit être inférieur au prix normal.' });
  const r = db.prepare(`UPDATE tissus SET nom=?,description=?,prix=?,categorie=?,image=?,stock=?,couleur=?,reference=?,promotion_prix=?,est_nouveau=?,actif=? WHERE id=?`)
    .run(clean(req.body.nom, 150), clean(req.body.description, 1500), prix, clean(req.body.categorie, 80) || 'Autre', clean(req.body.image, 1500),
    Math.max(0, parseInt(req.body.stock, 10) || 0), clean(req.body.couleur, 100), clean(req.body.reference, 100), promo, req.body.est_nouveau ? 1 : 0, req.body.actif === false ? 0 : 1, req.params.id);
  if (!r.changes) return res.status(404).json({ erreur: 'Produit introuvable' }); res.json({ succes: true });
});
app.delete('/api/tissus/:id', requireAdmin, (req, res) => { const r = db.prepare('DELETE FROM tissus WHERE id=?').run(req.params.id); if (!r.changes) return res.status(404).json({ erreur: 'Introuvable' }); res.json({ succes: true }); });

app.post('/api/clients/register', async (req, res) => {
  const nom = clean(req.body.nom, 150), telephone = clean(req.body.telephone, 50), email = clean(req.body.email, 150).toLowerCase() || null, password = String(req.body.password || '');
  if (!nom || !telephone || password.length < 8) return res.status(400).json({ erreur: 'Nom, téléphone et mot de passe (8 caractères minimum) sont obligatoires.' });
  if (db.prepare('SELECT id FROM utilisateurs WHERE telephone=? OR (email IS NOT NULL AND email=?)').get(telephone, email || ''))
    return res.status(409).json({ erreur: 'Ce téléphone ou cet email est déjà utilisé.' });
  const hash = await hashPassword(password), d = new Date().toISOString();
  const r = db.prepare('INSERT INTO utilisateurs(nom,telephone,email,mot_de_passe,role,date_creation) VALUES(?,?,?,?,?,?)').run(nom, telephone, email, hash, 'client', d);
  const sid = createSession('client', Number(r.lastInsertRowid), 'client', nom, CLIENT_SESSION_TTL_MS); setSessionCookie(res, 'client_session', sid, CLIENT_SESSION_TTL_MS / 1000);
  res.json({ succes: true });
});
app.post('/api/clients/login', async (req, res) => {
  const ip = req.ip; if (tooMany(ip)) return res.status(429).json({ erreur: 'Trop de tentatives. Réessayez plus tard.' });
  const ident = clean(req.body.identifiant, 150), password = String(req.body.password || '');
  const u = db.prepare('SELECT * FROM utilisateurs WHERE (telephone=? OR email=?) AND actif=1').get(ident, ident);
  if (!u || !(await verifyPassword(password, u.mot_de_passe))) return res.status(401).json({ erreur: 'Identifiants incorrects' });
  const sid = createSession('client', u.id, u.role, u.nom, CLIENT_SESSION_TTL_MS); setSessionCookie(res, 'client_session', sid, CLIENT_SESSION_TTL_MS / 1000);
  res.json({ succes: true, user: { id: u.id, nom: u.nom, telephone: u.telephone, email: u.email } });
});
app.post('/api/clients/logout', requireClient, (req, res) => { const sid = cookieSession(req, 'client_session'); destroySession(sid); setSessionCookie(res, 'client_session', '', 0); res.json({ succes: true }) });
app.get('/api/clients/me', requireClient, (req, res) => { const u = db.prepare('SELECT id,nom,telephone,email,role FROM utilisateurs WHERE id=? AND actif=1').get(req.auth.id); if (!u) return res.status(401).json({ erreur: 'Compte introuvable' }); res.json(u) });
app.put('/api/clients/me', requireClient, (req, res) => { const nom = clean(req.body.nom, 150), telephone = clean(req.body.telephone, 50), email = clean(req.body.email, 150).toLowerCase() || null; if (!nom || !telephone) return res.status(400).json({ erreur: 'Nom et téléphone obligatoires' }); try { db.prepare('UPDATE utilisateurs SET nom=?,telephone=?,email=? WHERE id=?').run(nom, telephone, email, req.auth.id); res.json({ succes: true }) } catch { return res.status(409).json({ erreur: 'Téléphone ou email déjà utilisé' }) } });
app.put('/api/clients/password', requireClient, async (req, res) => {
  const old = String(req.body.ancien_mot_de_passe || ''), next = String(req.body.nouveau_mot_de_passe || '');
  const u = db.prepare('SELECT mot_de_passe FROM utilisateurs WHERE id=?').get(req.auth.id);
  if (!u || !(await verifyPassword(old, u.mot_de_passe))) return res.status(401).json({ erreur: 'Ancien mot de passe incorrect.' });
  if (next.length < 8) return res.status(400).json({ erreur: 'Le nouveau mot de passe doit contenir au moins 8 caractères.' });
  db.prepare('UPDATE utilisateurs SET mot_de_passe=? WHERE id=?').run(await hashPassword(next), req.auth.id); res.json({ succes: true });
});
app.get('/api/clients/notifications', requireClient, (req, res) => res.json(db.prepare('SELECT * FROM notifications WHERE client_id=? ORDER BY date_creation DESC LIMIT 50').all(req.auth.id)));
app.put('/api/clients/notifications/:id/lue', requireClient, (req, res) => { db.prepare('UPDATE notifications SET lu=1 WHERE id=? AND client_id=?').run(req.params.id, req.auth.id); res.json({ succes: true }) });

app.post('/api/commandes', requireClient, (req, res) => {
  const clientId = req.auth.id;
  if (!db.prepare('SELECT id FROM utilisateurs WHERE id=? AND actif=1').get(clientId))
    return res.status(403).json({ erreur: 'Votre compte est désactivé.' });
  const nom_client = clean(req.body.nom_client, 150), telephone = clean(req.body.telephone, 50), adresse = clean(req.body.adresse, 500), ville = clean(req.body.ville, 100), notes = clean(req.body.notes, 1000), items = Array.isArray(req.body.articles) ? req.body.articles : [];
  if (!nom_client || !telephone || !adresse || !items.length) return res.status(400).json({ erreur: 'Nom, téléphone, adresse et panier sont obligatoires.' });
  const articles = []; let total = 0;
  try {
    db.exec('BEGIN IMMEDIATE');
    for (const item of items) {
      const id = Number(item.id), q = Math.max(1, parseInt(item.quantite, 10) || 1), p = db.prepare('SELECT id,nom,prix,image,stock,promotion_prix FROM tissus WHERE id=? AND actif=1').get(id);
      if (!p) throw new Error(`Le produit #${id} n'existe plus.`);
      if (p.stock > 0 && q > p.stock) throw new Error(`Stock insuffisant pour ${p.nom}.`);
      const prixFinal = (p.promotion_prix && p.promotion_prix > 0 && p.promotion_prix < p.prix) ? p.promotion_prix : p.prix;
      total += prixFinal * q; articles.push({ id: p.id, nom: p.nom, prix: prixFinal, image: p.image, quantite: q });
    }
    const dc = new Date().toISOString();
    const r = db.prepare(`INSERT INTO commandes(client_id,nom_client,telephone,adresse,ville,notes,articles,total,statut,date_commande,date_modification) VALUES(?,?,?,?,?,?,?,?,?,?,?)`)
      .run(clientId, nom_client, telephone, adresse, ville, notes, JSON.stringify(articles), total, 'en_attente', dc, dc);
    for (const x of articles) db.prepare('UPDATE tissus SET stock=CASE WHEN stock>0 THEN stock-? ELSE stock END WHERE id=?').run(x.quantite, x.id);
    db.exec('COMMIT');
    if (clientId) db.prepare('INSERT INTO notifications(client_id,commande_id,message,date_creation) VALUES(?,?,?,?)').run(clientId, r.lastInsertRowid, `Votre commande #${r.lastInsertRowid} a été reçue.`, dc);
    res.json({ succes: true, id: r.lastInsertRowid, livraison_estimee: calculerLivraison() });
  } catch (e) { try { db.exec('ROLLBACK') } catch { } res.status(400).json({ erreur: e.message || 'Impossible de créer la commande.' }) }
});
app.get('/api/clients/commandes', requireClient, (req, res) => res.json(db.prepare('SELECT id,total,statut,date_commande,date_modification,articles FROM commandes WHERE client_id=? ORDER BY date_commande DESC').all(req.auth.id)));
app.get('/api/clients/commandes/:id', requireClient, (req, res) => { const c = db.prepare('SELECT * FROM commandes WHERE id=? AND client_id=?').get(req.params.id, req.auth.id); if (!c) return res.status(404).json({ erreur: 'Commande introuvable' }); res.json(c) });
app.put('/api/clients/commandes/:id/confirmation', requireClient, (req, res) => {
  const commande = db.prepare('SELECT id,statut FROM commandes WHERE id=? AND client_id=?').get(req.params.id, req.auth.id);
  if (!commande) return res.status(404).json({ erreur: 'Commande introuvable.' });
  if (commande.statut !== 'livree') return res.status(409).json({ erreur: 'La confirmation est possible uniquement après la livraison.' });

  const date = new Date().toISOString();
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = db.prepare("UPDATE commandes SET statut='terminee',date_modification=? WHERE id=? AND client_id=? AND statut='livree'").run(date, commande.id, req.auth.id);
    if (!result.changes) {
      db.exec('ROLLBACK');
      return res.status(409).json({ erreur: 'Cette commande a déjà été mise à jour.' });
    }
    db.prepare('INSERT INTO notifications(client_id,commande_id,message,date_creation) VALUES(?,?,?,?)')
      .run(req.auth.id, commande.id, `Vous avez confirmé la réception de votre commande #${commande.id}.`, date);
    db.exec('COMMIT');
    res.json({ succes: true, statut: 'terminee' });
  } catch (error) {
    try { db.exec('ROLLBACK') } catch (rollbackError) { console.error('[DELIVERY CONFIRMATION ROLLBACK ERROR]', rollbackError); }
    throw error;
  }
});

app.post('/api/admin/login', async (req, res) => {
  const ip = req.ip; if (tooMany('admin:' + ip)) return res.status(429).json({ erreur: 'Trop de tentatives. Réessayez plus tard.' });
  const ident = clean(req.body.identifiant, 150), password = String(req.body.password || '');
  const a = db.prepare('SELECT * FROM admin_users WHERE identifiant=? AND actif=1').get(ident);
  if (!a || !(await verifyPassword(password, a.mot_de_passe))) return res.status(401).json({ erreur: 'Identifiants administrateur incorrects' });
  const sid = createSession('admin', a.id, a.role, a.nom, SESSION_TTL_MS);
  setSessionCookie(res, 'admin_session', sid, SESSION_TTL_MS / 1000);
  res.json({ succes: true, admin: { nom: a.nom, role: a.role } });
});
app.post('/api/admin/logout', requireAdmin, (req, res) => { const sid = cookieSession(req, 'admin_session'); destroySession(sid); setSessionCookie(res, 'admin_session', '', 0); res.json({ succes: true }) });
app.get('/api/admin/me', requireAdmin, (req, res) => res.json({ authentifie: true, nom: req.auth.nom, role: req.auth.role }));

app.put('/api/admin/password', requireAdmin, async (req, res) => {
  const old = String(req.body.ancien_mot_de_passe || ''), next = String(req.body.nouveau_mot_de_passe || '');
  if (next.length < 12) return res.status(400).json({ erreur: 'Le nouveau mot de passe doit contenir au moins 12 caractères.' });
  const a = db.prepare('SELECT mot_de_passe FROM admin_users WHERE id=? AND actif=1').get(req.auth.id);
  if (!a || !(await verifyPassword(old, a.mot_de_passe))) return res.status(401).json({ erreur: 'Ancien mot de passe incorrect.' });
  db.prepare('UPDATE admin_users SET mot_de_passe=? WHERE id=?').run(await hashPassword(next), req.auth.id);
  const sid = cookieSession(req, 'admin_session'); destroySession(sid);
  setSessionCookie(res, 'admin_session', '', 0);
  res.json({ succes: true });
});

function adminProducts() { return db.prepare(productSelect('ORDER BY date_ajout DESC,id DESC')).all(); }
app.get('/api/admin/produits', requireAdmin, (req, res) => res.json(adminProducts()));
app.get('/api/admin/commandes', requireAdmin, (req, res) => res.json(db.prepare('SELECT * FROM commandes ORDER BY date_commande DESC').all()));

// ✅ CORRECTION 1 : requête préparée pour "clients" (plus de role="client" buggé)
app.get('/api/admin/stats', requireAdmin, (req, res) => {
  const row = q => db.prepare(q).get().n;
  const counts = {};
  for (const s of STATUTS) counts[s] = row(`SELECT COUNT(*) n FROM commandes WHERE statut='${s}'`);
  res.json({
    produits: row('SELECT COUNT(*) n FROM tissus WHERE actif=1'),
    stock: row('SELECT COALESCE(SUM(stock),0) n FROM tissus WHERE actif=1'),
    commandes: row('SELECT COUNT(*) n FROM commandes'),
    ventes: row("SELECT COALESCE(SUM(total),0) n FROM commandes WHERE statut NOT IN ('annulee')"),
    counts,
    clients: db.prepare("SELECT COUNT(*) n FROM utilisateurs WHERE role=?").get('client').n,
    rupture: row('SELECT COUNT(*) n FROM tissus WHERE actif=1 AND stock>0 AND stock<=3')
  });
});

app.put('/api/admin/commandes/:id/statut', requireAdmin, (req, res) => {
  const statut = clean(req.body.statut, 30); if (!STATUTS.includes(statut)) return res.status(400).json({ erreur: 'Statut invalide' });
  const c = db.prepare('SELECT * FROM commandes WHERE id=?').get(req.params.id); if (!c) return res.status(404).json({ erreur: 'Introuvable' });
  const now = new Date().toISOString(); db.prepare('UPDATE commandes SET statut=?,date_modification=? WHERE id=?').run(statut, now, req.params.id);
  if (c.client_id) db.prepare('INSERT INTO notifications(client_id,commande_id,message,date_creation) VALUES(?,?,?,?)').run(c.client_id, c.id, `Votre commande #${c.id} est maintenant : ${STATUT_LABELS[statut]}.`, now);
  res.json({ succes: true });
});
app.delete('/api/admin/commandes/:id', requireAdmin, (req, res) => { const r = db.prepare('DELETE FROM commandes WHERE id=?').run(req.params.id); if (!r.changes) return res.status(404).json({ erreur: 'Introuvable' }); res.json({ succes: true }); });

app.get('/api/admin/clients', requireAdmin, (req, res) => res.json(db.prepare(`SELECT u.id,u.nom,u.telephone,u.email,u.actif,u.date_creation,COUNT(c.id) commandes,COALESCE(SUM(CASE WHEN c.statut!='annulee' THEN c.total ELSE 0 END),0) depense FROM utilisateurs u LEFT JOIN commandes c ON c.client_id=u.id WHERE u.role='client' GROUP BY u.id ORDER BY u.date_creation DESC`).all()));

// ✅ CORRECTION 2 : idem pour l'activation/désactivation d'un client
app.put('/api/admin/clients/:id', requireAdmin, (req, res) => {
  const actif = req.body.actif ? 1 : 0;
  db.prepare("UPDATE utilisateurs SET actif=? WHERE id=? AND role=?").run(actif, req.params.id, 'client');
  res.json({ succes: true });
});

app.get('/api/admin/categories', requireAdmin, (req, res) => res.json(db.prepare('SELECT c.id,c.nom categorie,COUNT(t.id) n FROM categories c LEFT JOIN tissus t ON t.categorie=c.nom GROUP BY c.id ORDER BY c.nom').all()));
app.post('/api/admin/categories', requireAdmin, (req, res) => {
  const nom = clean(req.body.nom, 80); if (!nom) return res.status(400).json({ erreur: 'Nom obligatoire' });
  try { const r = db.prepare('INSERT INTO categories(nom) VALUES(?)').run(nom); res.json({ succes: true, id: r.lastInsertRowid }) }
  catch { return res.status(409).json({ erreur: 'Cette catégorie existe déjà.' }) }
});
app.put('/api/admin/categories/:id', requireAdmin, (req, res) => {
  const nom = clean(req.body.nom, 80); if (!nom) return res.status(400).json({ erreur: 'Nom obligatoire' });
  const old = db.prepare('SELECT nom FROM categories WHERE id=?').get(req.params.id); if (!old) return res.status(404).json({ erreur: 'Catégorie introuvable' });
  try { db.prepare('UPDATE categories SET nom=? WHERE id=?').run(nom, req.params.id); db.prepare('UPDATE tissus SET categorie=? WHERE categorie=?').run(nom, old.nom); res.json({ succes: true }) }
  catch { return res.status(409).json({ erreur: 'Cette catégorie existe déjà.' }) }
});
app.delete('/api/admin/categories/:id', requireAdmin, (req, res) => {
  const c = db.prepare('SELECT nom FROM categories WHERE id=?').get(req.params.id); if (!c) return res.status(404).json({ erreur: 'Catégorie introuvable' });
  const used = db.prepare('SELECT COUNT(*) n FROM tissus WHERE categorie=?').get(c.nom).n; if (used) return res.status(409).json({ erreur: 'Cette catégorie est utilisée par des produits. Changez leur catégorie avant de la supprimer.' });
  db.prepare('DELETE FROM categories WHERE id=?').run(req.params.id); res.json({ succes: true });
});


app.get('/api/admin/notifications', requireAdmin, (req, res) => res.json(db.prepare('SELECT COUNT(*) n FROM notifications WHERE lu=0').get()));

app.get('/api/admin/admins', requireSuperAdmin, (req, res) => res.json(db.prepare('SELECT id,nom,identifiant,role,actif,date_creation FROM admin_users ORDER BY id DESC').all()));
app.post('/api/admin/admins', requireSuperAdmin, async (req, res) => {
  const nom = clean(req.body.nom, 120), identifiant = clean(req.body.identifiant, 120), password = String(req.body.password || ''), role = req.body.role === 'super_admin' ? 'super_admin' : 'gestionnaire';
  if (!nom || !identifiant || password.length < 12) return res.status(400).json({ erreur: 'Nom, identifiant et mot de passe (12 caractères minimum) sont obligatoires.' });
  try { const hash = await hashPassword(password); const r = db.prepare('INSERT INTO admin_users(nom,identifiant,mot_de_passe,role,date_creation) VALUES(?,?,?,?,?)').run(nom, identifiant, hash, role, new Date().toISOString()); res.json({ succes: true, id: r.lastInsertRowid }) } catch { return res.status(409).json({ erreur: 'Cet identifiant existe déjà.' }) }
});
app.put('/api/admin/admins/:id', requireSuperAdmin, (req, res) => {
  const actif = req.body.actif ? 1 : 0;
  const target = db.prepare('SELECT id,role,actif FROM admin_users WHERE id=?').get(req.params.id);
  if (!target) return res.status(404).json({ erreur: 'Administrateur introuvable.' });
  if (!actif && Number(target.id) === Number(req.auth.id)) return res.status(400).json({ erreur: 'Vous ne pouvez pas désactiver votre propre compte.' });
  if (!actif && target.role === 'super_admin' && target.actif && Number(db.prepare("SELECT COUNT(*) n FROM admin_users WHERE role='super_admin' AND actif=1").get().n) <= 1)
    return res.status(400).json({ erreur: 'Impossible de désactiver le dernier Super Admin actif.' });
  db.prepare('UPDATE admin_users SET actif=? WHERE id=?').run(actif, req.params.id);
  res.json({ succes: true });
});

function ensureInitialAdmin() {
  const n = Number(db.prepare('SELECT COUNT(*) n FROM admin_users').get().n);
  if (n > 0) return;
  if (!ADMIN_IDENTIFIANT || !ADMIN_PASSWORD) {
    throw new Error('Aucun administrateur configuré. Définissez ADMIN_IDENTIFIANT et ADMIN_PASSWORD avant de démarrer le serveur.');
  }
  if (ADMIN_PASSWORD.length < 12) throw new Error('ADMIN_PASSWORD doit contenir au moins 12 caractères.');
  const hash = hashPasswordSync(ADMIN_PASSWORD);
  db.prepare('INSERT INTO admin_users(nom,identifiant,mot_de_passe,role,date_creation) VALUES(?,?,?,?,?)').run(ADMIN_NAME, ADMIN_IDENTIFIANT, hash, 'super_admin', new Date().toISOString());
  console.log(`[SECURITY] Administrateur initial créé : ${ADMIN_IDENTIFIANT}`);
}

function calculerLivraison() { const d = new Date(); let j = 0; while (j < 3) { d.setDate(d.getDate() + 1); if (d.getDay() !== 0 && d.getDay() !== 6) j++; } return d.toISOString().split('T')[0]; }
app.get('/admin', (req, res) => res.sendFile(path.join(__dirname, 'public', 'admin.html')));
app.use('/api', (req, res) => res.status(404).json({ erreur: 'Route API introuvable' }));
app.use((err, req, res, next) => { console.error('[ERROR]', err); if (res.headersSent) return next(err); res.status(500).json({ erreur: 'Une erreur interne est survenue.' }); });
ensureInitialAdmin();
app.listen(PORT, '0.0.0.0', () => console.log(`[OK] Serveur sur http://0.0.0.0:${PORT}`));