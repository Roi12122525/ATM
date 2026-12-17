require('dotenv').config();

const express = require('express');
const crypto = require('crypto');
const path = require('path');
const { Pool } = require('pg');

const app = express();

const PORT = Number(process.env.PORT || 3000);

const IS_PRODUCTION =
  process.env.NODE_ENV === 'production' ||
  process.env.RENDER === 'true';

function cleanEnv(v, fallback = '') {
  let value = String(v ?? fallback).trim();

  // Retire d'éventuels guillemets collés lors d'un copier-coller dans Render.
  if (
    value.length >= 2 &&
    (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    )
  ) {
    value = value.slice(1, -1).trim();
  }

  return value;
}

const NUMERO_WHATSAPP = cleanEnv(
  process.env.WHATSAPP_NUMBER,
  ''
).replace(/\D/g, '');

const ADMIN_IDENTIFIANT = cleanEnv(
  process.env.ADMIN_IDENTIFIANT,
  ''
);

const ADMIN_NAME = cleanEnv(
  process.env.ADMIN_NAME,
  'Administrateur'
);

const ADMIN_PASSWORD = cleanEnv(
  process.env.ADMIN_PASSWORD,
  ''
);

const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
const CLIENT_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;


/* =========================================================
   POSTGRESQL
   ========================================================= */

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL && !/localhost|127\.0\.0\.1/.test(process.env.DATABASE_URL)
    ? { rejectUnauthorized: false }
    : false
});

pool.on('error', (err) => {
  console.error('[POSTGRES ERROR]', err);
});


/* =========================================================
   CONSTANTES
   ========================================================= */

const STATUTS = [
  'en_attente',
  'confirmee',
  'preparation',
  'livraison',
  'livree',
  'terminee',
  'annulee'
];

const STATUT_LABELS = {
  en_attente: 'En attente',
  confirmee: 'Confirmée',
  preparation: 'En préparation',
  livraison: 'En livraison',
  livree: 'Livrée',
  terminee: 'Terminée',
  annulee: 'Annulée'
};

const loginAttempts = new Map();


/* =========================================================
   OUTILS
   ========================================================= */

function clean(v, max = 5000) {
  return String(v ?? '')
    .trim()
    .slice(0, max);
}

function parseMoney(v) {
  const n = Number(
    String(v ?? '').replace(/[^\d]/g, '')
  );

  return Number.isFinite(n)
    ? Math.max(0, Math.round(n))
    : 0;
}

function token() {
  return crypto.randomBytes(32).toString('hex');
}

function hashToken(value) {
  return crypto
    .createHash('sha256')
    .update(String(value))
    .digest('hex');
}


/* =========================================================
   MOTS DE PASSE
   ========================================================= */

function hashPassword(
  password,
  salt = crypto.randomBytes(16).toString('hex')
) {
  return new Promise((resolve, reject) => {

    crypto.scrypt(
      String(password),
      salt,
      64,
      (error, derivedKey) => {

        if (error) {
          return reject(error);
        }

        resolve(
          `${salt}:${derivedKey.toString('hex')}`
        );
      }
    );
  });
}


function hashPasswordSync(
  password,
  salt = crypto.randomBytes(16).toString('hex')
) {
  const derivedKey = crypto.scryptSync(
    String(password),
    salt,
    64
  );

  return `${salt}:${derivedKey.toString('hex')}`;
}


function verifyPassword(password, stored) {

  return new Promise((resolve) => {

    const [salt, hex] =
      String(stored || '').split(':');

    if (!salt || !hex) {
      return resolve(false);
    }

    crypto.scrypt(
      String(password),
      salt,
      64,
      (error, derivedKey) => {

        if (error) {
          return resolve(false);
        }

        const a = Buffer.from(hex, 'hex');
        const b = Buffer.from(derivedKey);

        resolve(
          a.length === b.length &&
          crypto.timingSafeEqual(a, b)
        );
      }
    );
  });
}


/* =========================================================
   COOKIES / SESSIONS
   ========================================================= */

function cookieSession(req, name) {

  const raw = req.headers.cookie || '';

  const regex =
    new RegExp(`(?:^|;\\s*)${name}=([^;]+)`);

  const match = raw.match(regex);

  return match ? match[1] : null;
}


function setSessionCookie(
  res,
  name,
  value,
  maxAge
) {

  const secure =
    IS_PRODUCTION ? '; Secure' : '';

  res.setHeader(
    'Set-Cookie',
    `${name}=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${secure}`
  );
}


/* =========================================================
   CRÉER UNE SESSION POSTGRESQL
   ========================================================= */

async function createSession(
  type,
  userId,
  role,
  nom,
  ttl
) {

  const raw = token();

  await pool.query(
    `
    INSERT INTO sessions
      (
        token_hash,
        type,
        user_id,
        role,
        nom,
        expires_at,
        date_creation
      )
    VALUES
      ($1, $2, $3, $4, $5, $6, $7)
    `,
    [
      hashToken(raw),
      type,
      userId,
      role,
      nom,
      Date.now() + ttl,
      new Date().toISOString()
    ]
  );

  return raw;
}


async function destroySession(raw) {

  if (!raw) {
    return;
  }

  await pool.query(
    `
    DELETE FROM sessions
    WHERE token_hash = $1
    `,
    [hashToken(raw)]
  );
}


async function getSession(raw) {

  if (!raw) {
    return null;
  }

  const result = await pool.query(
    `
    SELECT
      type,
      user_id AS id,
      role,
      nom,
      expires_at AS expires
    FROM sessions
    WHERE token_hash = $1
    `,
    [hashToken(raw)]
  );

  if (result.rows.length === 0) {
    return null;
  }

  const session = result.rows[0];

  if (Number(session.expires) < Date.now()) {

    await destroySession(raw);

    return null;
  }

  return {
    ...session,
    expires: Number(session.expires)
  };
}


/* =========================================================
   AUTHENTIFICATION
   ========================================================= */

function requireSession(type, roles = []) {

  return async (req, res, next) => {

    try {

      const name =
        type === 'admin'
          ? 'admin_session'
          : 'client_session';

      const key = cookieSession(req, name);

      const session =
        await getSession(key);

      if (!session || session.type !== type) {

        if (key) {
          await destroySession(key);
        }

        return res.status(401).json({
          erreur: 'Authentification requise'
        });
      }

      const table =
        type === 'admin'
          ? 'admin_users'
          : 'utilisateurs';

      const accountResult =
        await pool.query(
          `SELECT role, actif FROM ${table} WHERE id = $1`,
          [session.id]
        );

      const account =
        accountResult.rows[0];

      if (
        !account ||
        !(account.actif === true || Number(account.actif) === 1)
      ) {
        await destroySession(key);
        setSessionCookie(res, name, '', 0);

        return res.status(401).json({
          erreur: 'Compte désactivé ou introuvable.'
        });
      }

      session.role = account.role;

      if (
        roles.length &&
        !roles.includes(session.role)
      ) {

        return res.status(403).json({
          erreur: 'Accès refusé'
        });
      }

      req.auth = session;

      next();

    } catch (error) {

      console.error(
        '[SESSION ERROR]',
        error
      );

      res.status(500).json({
        erreur: 'Erreur d’authentification.'
      });
    }
  };
}


const requireAdmin =
  requireSession('admin');

const requireSuperAdmin =
  requireSession(
    'admin',
    ['super_admin']
  );

const requireClient =
  requireSession('client');


/* =========================================================
   LIMITATION DES TENTATIVES DE CONNEXION
   ========================================================= */

function tooMany(ip) {

  const now = Date.now();

  const data =
    loginAttempts.get(ip) || {
      count: 0,
      until: 0
    };

  if (data.until < now) {

    data.count = 0;

    data.until =
      now + 10 * 60 * 1000;
  }

  data.count++;

  loginAttempts.set(ip, data);

  return data.count > 8;
}


/* =========================================================
   NETTOYAGE DES SESSIONS EXPIRÉES
   ========================================================= */

setInterval(async () => {

  try {

    const now = Date.now();

    await pool.query(
      `
      DELETE FROM sessions
      WHERE expires_at < $1
      `,
      [now]
    );

    for (
      const [key, value]
      of loginAttempts
    ) {

      if (value.until < now) {
        loginAttempts.delete(key);
      }
    }

  } catch (error) {

    console.error(
      '[SESSION CLEANUP ERROR]',
      error
    );
  }

}, 60 * 60 * 1000).unref();


/* =========================================================
   EXPRESS
   ========================================================= */

app.set('trust proxy', 1);

app.disable('x-powered-by');


/* =========================================================
   HEADERS DE SÉCURITÉ
   ========================================================= */

app.use((req, res, next) => {

  res.setHeader(
    'X-Content-Type-Options',
    'nosniff'
  );

  res.setHeader(
    'X-Frame-Options',
    'DENY'
  );

  res.setHeader(
    'Referrer-Policy',
    'strict-origin-when-cross-origin'
  );

  res.setHeader(
    'Permissions-Policy',
    'camera=(), microphone=(), geolocation=()'
  );

  if (IS_PRODUCTION) {

    res.setHeader(
      'Strict-Transport-Security',
      'max-age=31536000; includeSubDomains'
    );
  }

  next();
});


app.use(
  express.json({
    limit: '1mb'
  })
);


/* =========================================================
   PROTECTION ORIGIN
   ========================================================= */

app.use((req, res, next) => {

  if (
    ['POST', 'PUT', 'PATCH', 'DELETE']
      .includes(req.method)
  ) {

    const origin = req.get('origin');

    if (origin) {

      const expected =
        `${req.protocol}://${req.get('host')}`;

      if (origin !== expected) {

        return res.status(403).json({
          erreur:
            'Origine de requête refusée.'
        });
      }
    }
  }

  next();
});


/* =========================================================
   FICHIERS PUBLICS
   ========================================================= */

app.use(
  express.static(
    path.join(__dirname, 'public'),
    {
      etag: true,
      maxAge:
        IS_PRODUCTION
          ? '1h'
          : 0
    }
  )
);


/* =========================================================
   HEALTH CHECK
   ========================================================= */

app.get(
  '/health',
  async (req, res) => {

    try {

      await pool.query(
        'SELECT NOW()'
      );

      res.json({
        ok: true,
        service: 'elegance-tissus',
        database: 'postgresql'
      });

    } catch (error) {

      console.error(
        '[HEALTH ERROR]',
        error
      );

      res.status(500).json({
        ok: false,
        database: 'postgresql'
      });
    }
  }
);


/* =========================================================
   CONFIGURATION
   ========================================================= */

app.get(
  '/api/config',
  (req, res) => {

    res.json({
      numero_whatsapp:
        NUMERO_WHATSAPP,

      boutique:
        'Élégance Tissus',

      livraison:
        '2 à 3 jours ouvrés'
    });
  }
);

function calculerLivraison() {
  const date = new Date();
  let joursOuvres = 0;

  while (joursOuvres < 3) {
    date.setDate(date.getDate() + 1);

    const jour = date.getDay();

    // 0 = dimanche, 6 = samedi
    if (jour !== 0 && jour !== 6) {
      joursOuvres++;
    }
  }

  return date.toISOString().slice(0, 10);
}

/* =========================================================
   PRODUITS
   ========================================================= */

function productSelect(where = '') {
  return `
    SELECT
      id,
      nom,
      description,
      prix,
      categorie,
      image,
      stock,
      date_ajout,
      couleur,
      reference,
      promotion_prix,
      est_nouveau,
      actif,

      CASE
        WHEN promotion_prix IS NOT NULL
          AND promotion_prix > 0
          AND promotion_prix < prix
        THEN promotion_prix
        ELSE prix
      END AS prix_final

    FROM tissus

    ${where}
  `;
}


/* =========================================================
   LISTE DES PRODUITS
   ========================================================= */

app.get(
  '/api/tissus',
  async (req, res) => {

    try {

      const result = await pool.query(
        productSelect(`
          WHERE actif = 1
          ORDER BY date_ajout DESC, id DESC
        `)
      );

      res.json(result.rows);

    } catch (error) {

      console.error(
        '[GET PRODUITS ERROR]',
        error
      );

      res.status(500).json({
        erreur:
          'Impossible de récupérer les produits.'
      });
    }
  }
);


/* =========================================================
   UN PRODUIT
   ========================================================= */

app.get(
  '/api/tissus/:id',
  async (req, res) => {

    try {

      const result = await pool.query(
        productSelect(`
          WHERE id = $1
          AND actif = 1
        `),
        [req.params.id]
      );

      if (result.rows.length === 0) {

        return res.status(404).json({
          erreur:
            'Produit introuvable'
        });
      }

      res.json(result.rows[0]);

    } catch (error) {

      console.error(
        '[GET PRODUIT ERROR]',
        error
      );

      res.status(500).json({
        erreur:
          'Impossible de récupérer le produit.'
      });
    }
  }
);


/* =========================================================
   NOUVEAUTÉS
   ========================================================= */

app.get(
  '/api/nouveautes',
  async (req, res) => {

    try {

      const result = await pool.query(
        productSelect(`
          WHERE actif = 1

          AND (
            est_nouveau = 1
            OR date_ajout::timestamp >=
              CURRENT_TIMESTAMP - INTERVAL '14 days'
          )

          ORDER BY date_ajout DESC, id DESC

          LIMIT 8
        `)
      );

      res.json(result.rows);

    } catch (error) {

      console.error(
        '[GET NOUVEAUTES ERROR]',
        error
      );

      res.status(500).json({
        erreur:
          'Impossible de récupérer les nouveautés.'
      });
    }
  }
);


/* =========================================================
   CATÉGORIES
   ========================================================= */

app.get(
  '/api/categories',
  async (req, res) => {

    try {

      const result = await pool.query(`
        SELECT
          categorie,
          COUNT(*)::integer AS n

        FROM tissus

        WHERE actif = 1

        GROUP BY categorie

        ORDER BY categorie
      `);

      res.json(result.rows);

    } catch (error) {

      console.error(
        '[GET CATEGORIES ERROR]',
        error
      );

      res.status(500).json({
        erreur:
          'Impossible de récupérer les catégories.'
      });
    }
  }
);


/* =========================================================
   AJOUTER UN PRODUIT
   ========================================================= */

app.post(
  '/api/tissus',
  requireAdmin,
  async (req, res) => {

    try {

      const nom =
        clean(req.body.nom, 150);

      if (!nom) {

        return res.status(400).json({
          erreur:
            'Nom obligatoire'
        });
      }

      const prix =
        parseMoney(req.body.prix);

      const promo =
        req.body.promotion_prix
          ? parseMoney(
              req.body.promotion_prix
            )
          : null;

      if (
        promo !== null &&
        (
          promo <= 0 ||
          promo >= prix
        )
      ) {

        return res.status(400).json({
          erreur:
            'Le prix promotionnel doit être inférieur au prix normal.'
        });
      }

      const result = await pool.query(
        `
        INSERT INTO tissus
        (
          nom,
          description,
          prix,
          categorie,
          image,
          stock,
          date_ajout,
          couleur,
          reference,
          promotion_prix,
          est_nouveau,
          actif
        )

        VALUES
        (
          $1,
          $2,
          $3,
          $4,
          $5,
          $6,
          $7,
          $8,
          $9,
          $10,
          $11,
          $12
        )

        RETURNING id
        `,
        [
          nom,

          clean(
            req.body.description,
            1500
          ),

          prix,

          clean(
            req.body.categorie,
            80
          ) || 'Autre',

          clean(
            req.body.image,
            1500
          ),

          Math.max(
            0,
            parseInt(
              req.body.stock,
              10
            ) || 0
          ),

          new Date().toISOString(),

          clean(
            req.body.couleur,
            100
          ),

          clean(
            req.body.reference,
            100
          ),

          promo,

          req.body.est_nouveau
            ? 1
            : 0,

          req.body.actif === false
            ? 0
            : 1
        ]
      );

      res.json({
        succes: true,
        id: result.rows[0].id
      });

    } catch (error) {

      console.error(
        '[AJOUT PRODUIT ERROR]',
        error
      );

      res.status(500).json({
        erreur:
          'Impossible d’ajouter le produit.'
      });
    }
  }
);


/* =========================================================
   MODIFIER UN PRODUIT
   ========================================================= */

app.put(
  '/api/tissus/:id',
  requireAdmin,
  async (req, res) => {

    try {

      const prix =
        parseMoney(req.body.prix);

      const promo =
        req.body.promotion_prix
          ? parseMoney(
              req.body.promotion_prix
            )
          : null;

      if (
        promo !== null &&
        (
          promo <= 0 ||
          promo >= prix
        )
      ) {

        return res.status(400).json({
          erreur:
            'Le prix promotionnel doit être inférieur au prix normal.'
        });
      }

      const result = await pool.query(
        `
        UPDATE tissus

        SET
          nom = $1,
          description = $2,
          prix = $3,
          categorie = $4,
          image = $5,
          stock = $6,
          couleur = $7,
          reference = $8,
          promotion_prix = $9,
          est_nouveau = $10,
          actif = $11

        WHERE id = $12
        `,
        [
          clean(
            req.body.nom,
            150
          ),

          clean(
            req.body.description,
            1500
          ),

          prix,

          clean(
            req.body.categorie,
            80
          ) || 'Autre',

          clean(
            req.body.image,
            1500
          ),

          Math.max(
            0,
            parseInt(
              req.body.stock,
              10
            ) || 0
          ),

          clean(
            req.body.couleur,
            100
          ),

          clean(
            req.body.reference,
            100
          ),

          promo,

          req.body.est_nouveau
            ? 1
            : 0,

          req.body.actif === false
            ? 0
            : 1,

          req.params.id
        ]
      );

      if (result.rowCount === 0) {

        return res.status(404).json({
          erreur:
            'Produit introuvable'
        });
      }

      res.json({
        succes: true
      });

    } catch (error) {

      console.error(
        '[MODIFICATION PRODUIT ERROR]',
        error
      );

      res.status(500).json({
        erreur:
          'Impossible de modifier le produit.'
      });
    }
  }
);


/* =========================================================
   SUPPRIMER UN PRODUIT
   ========================================================= */

app.delete(
  '/api/tissus/:id',
  requireAdmin,
  async (req, res) => {

    try {

      const result = await pool.query(
        `
        DELETE FROM tissus
        WHERE id = $1
        `,
        [req.params.id]
      );

      if (result.rowCount === 0) {

        return res.status(404).json({
          erreur:
            'Produit introuvable'
        });
      }

      res.json({
        succes: true
      });

    } catch (error) {

      console.error(
        '[SUPPRESSION PRODUIT ERROR]',
        error
      );

      res.status(500).json({
        erreur:
          'Impossible de supprimer le produit.'
      });
    }
  }
);


/* =========================================================
   ADMIN — LISTE DES PRODUITS
   ========================================================= */

function adminProducts() {

  return pool.query(
    productSelect(`
      ORDER BY date_ajout DESC, id DESC
    `)
  );
}


app.get(
  '/api/admin/produits',
  requireAdmin,
  async (req, res) => {

    try {

      const result =
        await adminProducts();

      res.json(result.rows);

    } catch (error) {

      console.error(
        '[ADMIN PRODUITS ERROR]',
        error
      );

      res.status(500).json({
        erreur:
          'Impossible de récupérer les produits.'
      });
    }
  }
);

/* =========================================================
   INSCRIPTION CLIENT
   ========================================================= */

app.post(
  '/api/clients/register',
  async (req, res) => {

    try {

      const nom =
        clean(req.body.nom, 150);

      const telephone =
        clean(req.body.telephone, 50);

      const email =
        clean(req.body.email, 150)
          .toLowerCase() || null;

      const password =
        String(req.body.password || '');

      if (
        !nom ||
        !telephone ||
        password.length < 8
      ) {

        return res.status(400).json({
          erreur:
            'Nom, téléphone et mot de passe (8 caractères minimum) sont obligatoires.'
        });
      }


      /* Vérifier si le téléphone ou email existe */

      const existing =
        await pool.query(
          `
          SELECT id
          FROM utilisateurs

          WHERE telephone = $1

          OR (
            email IS NOT NULL
            AND email = $2
          )

          LIMIT 1
          `,
          [
            telephone,
            email || ''
          ]
        );


      if (existing.rows.length > 0) {

        return res.status(409).json({
          erreur:
            'Ce téléphone ou cet email est déjà utilisé.'
        });
      }


      /* Hasher le mot de passe */

      const hash =
        await hashPassword(password);

      const dateCreation =
        new Date().toISOString();


      /* Créer le client */

      const result =
        await pool.query(
          `
          INSERT INTO utilisateurs
          (
            nom,
            telephone,
            email,
            mot_de_passe,
            role,
            actif,
            date_creation
          )

          VALUES
          (
            $1,
            $2,
            $3,
            $4,
            $5,
            $6,
            $7
          )

          RETURNING id
          `,
          [
            nom,
            telephone,
            email,
            hash,
            'client',
            1,
            dateCreation
          ]
        );


      const userId =
        result.rows[0].id;


      /* Créer automatiquement la session */

      const sessionId =
        await createSession(
          'client',
          userId,
          'client',
          nom,
          CLIENT_SESSION_TTL_MS
        );


      setSessionCookie(
        res,
        'client_session',
        sessionId,
        CLIENT_SESSION_TTL_MS / 1000
      );


      res.json({
        succes: true,
        user: {
          id: userId,
          nom,
          telephone,
          email
        }
      });

    } catch (error) {

      console.error(
        '[REGISTER CLIENT ERROR]',
        error
      );

      res.status(500).json({
        erreur:
          'Impossible de créer le compte.'
      });
    }
  }
);


/* =========================================================
   CONNEXION CLIENT
   ========================================================= */

app.post(
  '/api/clients/login',
  async (req, res) => {

    try {

      const ip = req.ip;

      if (tooMany(ip)) {

        return res.status(429).json({
          erreur:
            'Trop de tentatives. Réessayez plus tard.'
        });
      }


      const ident =
        clean(
          req.body.identifiant,
          150
        );

      const password =
        String(req.body.password || '');


      /* Chercher le client */

      const result =
        await pool.query(
          `
          SELECT *
          FROM utilisateurs

          WHERE
            (
              telephone = $1
              OR email = $1
            )

            AND actif = 1

          LIMIT 1
          `,
          [ident]
        );


      const user =
        result.rows[0];


      if (
        !user ||
        !(await verifyPassword(
          password,
          user.mot_de_passe
        ))
      ) {

        return res.status(401).json({
          erreur:
            'Identifiants incorrects'
        });
      }


      /* Créer la session */

      const sessionId =
        await createSession(
          'client',
          user.id,
          user.role,
          user.nom,
          CLIENT_SESSION_TTL_MS
        );


      setSessionCookie(
        res,
        'client_session',
        sessionId,
        CLIENT_SESSION_TTL_MS / 1000
      );


      res.json({
        succes: true,

        user: {
          id: user.id,
          nom: user.nom,
          telephone: user.telephone,
          email: user.email
        }
      });

    } catch (error) {

      console.error(
        '[LOGIN CLIENT ERROR]',
        error
      );

      res.status(500).json({
        erreur:
          'Impossible de se connecter.'
      });
    }
  }
);


/* =========================================================
   DÉCONNEXION CLIENT
   ========================================================= */

app.post(
  '/api/clients/logout',
  requireClient,
  async (req, res) => {

    try {

      const sessionId =
        cookieSession(
          req,
          'client_session'
        );

      await destroySession(
        sessionId
      );

      setSessionCookie(
        res,
        'client_session',
        '',
        0
      );

      res.json({
        succes: true
      });

    } catch (error) {

      console.error(
        '[LOGOUT CLIENT ERROR]',
        error
      );

      res.status(500).json({
        erreur:
          'Impossible de se déconnecter.'
      });
    }
  }
);


/* =========================================================
   PROFIL CLIENT
   ========================================================= */

app.get(
  '/api/clients/me',
  requireClient,
  async (req, res) => {

    try {

      const result =
        await pool.query(
          `
          SELECT
            id,
            nom,
            telephone,
            email,
            role

          FROM utilisateurs

          WHERE
            id = $1
            AND actif = 1
          `,
          [req.auth.id]
        );


      if (result.rows.length === 0) {

        return res.status(401).json({
          erreur:
            'Compte introuvable'
        });
      }


      res.json(
        result.rows[0]
      );

    } catch (error) {

      console.error(
        '[GET CLIENT ERROR]',
        error
      );

      res.status(500).json({
        erreur:
          'Impossible de récupérer le profil.'
      });
    }
  }
);


/* =========================================================
   MODIFIER LE PROFIL CLIENT
   ========================================================= */

app.put(
  '/api/clients/me',
  requireClient,
  async (req, res) => {

    try {

      const nom =
        clean(req.body.nom, 150);

      const telephone =
        clean(req.body.telephone, 50);

      const email =
        clean(req.body.email, 150)
          .toLowerCase() || null;


      if (!nom || !telephone) {

        return res.status(400).json({
          erreur:
            'Nom et téléphone obligatoires'
        });
      }


      try {

        await pool.query(
          `
          UPDATE utilisateurs

          SET
            nom = $1,
            telephone = $2,
            email = $3

          WHERE id = $4
          `,
          [
            nom,
            telephone,
            email,
            req.auth.id
          ]
        );

      } catch (error) {

        /* Violation d'une contrainte UNIQUE */

        if (
          error.code === '23505'
        ) {

          return res.status(409).json({
            erreur:
              'Téléphone ou email déjà utilisé'
          });
        }

        throw error;
      }


      res.json({
        succes: true
      });

    } catch (error) {

      console.error(
        '[UPDATE CLIENT ERROR]',
        error
      );

      res.status(500).json({
        erreur:
          'Impossible de modifier le profil.'
      });
    }
  }
);


/* =========================================================
   CHANGER LE MOT DE PASSE CLIENT
   ========================================================= */

app.put(
  '/api/clients/password',
  requireClient,
  async (req, res) => {

    try {

      const ancien =
        String(
          req.body.ancien_mot_de_passe || ''
        );

      const nouveau =
        String(
          req.body.nouveau_mot_de_passe || ''
        );


      const result =
        await pool.query(
          `
          SELECT mot_de_passe
          FROM utilisateurs
          WHERE id = $1
          `,
          [req.auth.id]
        );


      const user =
        result.rows[0];


      if (
        !user ||
        !(await verifyPassword(
          ancien,
          user.mot_de_passe
        ))
      ) {

        return res.status(401).json({
          erreur:
            'Ancien mot de passe incorrect.'
        });
      }


      if (nouveau.length < 8) {

        return res.status(400).json({
          erreur:
            'Le nouveau mot de passe doit contenir au moins 8 caractères.'
        });
      }


      const hash =
        await hashPassword(
          nouveau
        );


      await pool.query(
        `
        UPDATE utilisateurs

        SET mot_de_passe = $1

        WHERE id = $2
        `,
        [
          hash,
          req.auth.id
        ]
      );


      res.json({
        succes: true
      });

    } catch (error) {

      console.error(
        '[CHANGE PASSWORD ERROR]',
        error
      );

      res.status(500).json({
        erreur:
          'Impossible de changer le mot de passe.'
      });
    }
  }
);


/* =========================================================
   NOTIFICATIONS CLIENT
   ========================================================= */

app.get(
  '/api/clients/notifications',
  requireClient,
  async (req, res) => {

    try {

      const result =
        await pool.query(
          `
          SELECT
            id,
            client_id,
            commande_id,
            message,
            lu,
            date_creation

          FROM notifications

          WHERE client_id = $1

          ORDER BY date_creation DESC

          LIMIT 50
          `,
          [req.auth.id]
        );


      res.json(
        result.rows
      );

    } catch (error) {

      console.error(
        '[GET NOTIFICATIONS ERROR]',
        error
      );

      res.status(500).json({
        erreur:
          'Impossible de récupérer les notifications.'
      });
    }
  }
);


/* =========================================================
   MARQUER UNE NOTIFICATION COMME LUE
   ========================================================= */

app.put(
  '/api/clients/notifications/:id/lue',
  requireClient,
  async (req, res) => {

    try {

      await pool.query(
        `
        UPDATE notifications

        SET lu = 1

        WHERE
          id = $1
          AND client_id = $2
        `,
        [
          req.params.id,
          req.auth.id
        ]
      );


      res.json({
        succes: true
      });

    } catch (error) {

      console.error(
        '[NOTIFICATION LUE ERROR]',
        error
      );

      res.status(500).json({
        erreur:
          'Impossible de modifier la notification.'
      });
    }
  }
);


/* =========================================================
   CRÉATION D'UNE COMMANDE
   ========================================================= */

app.post(
  '/api/commandes',
  requireClient,
  async (req, res) => {

    const client = await pool.connect();

    try {

      const clientId = req.auth.id;


      /* Vérifier que le compte existe et est actif */

      const userResult =
        await client.query(
          `
          SELECT id
          FROM utilisateurs

          WHERE
            id = $1
            AND actif = 1
          `,
          [clientId]
        );


      if (userResult.rows.length === 0) {

        return res.status(403).json({
          erreur:
            'Votre compte est désactivé.'
        });
      }


      /* Récupérer les informations de commande */

      const nom_client =
        clean(req.body.nom_client, 150);

      const telephone =
        clean(req.body.telephone, 50);

      const adresse =
        clean(req.body.adresse, 500);

      const ville =
        clean(req.body.ville, 100);

      const notes =
        clean(req.body.notes, 1000);

      const items =
        Array.isArray(req.body.articles)
          ? req.body.articles
          : [];


      if (
        !nom_client ||
        !telephone ||
        !adresse ||
        !items.length
      ) {

        return res.status(400).json({
          erreur:
            'Nom, téléphone, adresse et panier sont obligatoires.'
        });
      }


      /* =====================================================
         DÉBUT TRANSACTION POSTGRESQL
         ===================================================== */

      await client.query('BEGIN');


      const articles = [];

      let total = 0;


      /* =====================================================
         VÉRIFIER CHAQUE PRODUIT
         ===================================================== */

      for (const item of items) {

        const id =
          Number(item.id);

        const quantite =
          Math.max(
            1,
            parseInt(
              item.quantite,
              10
            ) || 1
          );


        /*
         * FOR UPDATE est important :
         * il verrouille le produit pendant
         * la transaction.
         */

        const productResult =
          await client.query(
            `
            SELECT
              id,
              nom,
              prix,
              image,
              stock,
              promotion_prix

            FROM tissus

            WHERE
              id = $1
              AND actif = 1

            FOR UPDATE
            `,
            [id]
          );


        const produit =
          productResult.rows[0];


        if (!produit) {

          throw new Error(
            `Le produit #${id} n'existe plus.`
          );
        }


        /* Vérification du stock */

        if (
          produit.stock > 0 &&
          quantite > produit.stock
        ) {

          throw new Error(
            `Stock insuffisant pour ${produit.nom}.`
          );
        }


        /* Calcul du prix réel */

        const prixFinal =
          (
            produit.promotion_prix &&
            produit.promotion_prix > 0 &&
            produit.promotion_prix < produit.prix
          )
            ? produit.promotion_prix
            : produit.prix;


        total +=
          prixFinal * quantite;


        articles.push({
          id: produit.id,
          nom: produit.nom,
          prix: prixFinal,
          image: produit.image,
          quantite
        });
      }


      /* =====================================================
         CRÉER LA COMMANDE
         ===================================================== */

      const dateCommande =
        new Date().toISOString();


      const orderResult =
        await client.query(
          `
          INSERT INTO commandes
          (
            client_id,
            nom_client,
            telephone,
            adresse,
            ville,
            notes,
            articles,
            total,
            statut,
            date_commande,
            date_modification
          )

          VALUES
          (
            $1,
            $2,
            $3,
            $4,
            $5,
            $6,
            $7,
            $8,
            $9,
            $10,
            $11
          )

          RETURNING id
          `,
          [
            clientId,
            nom_client,
            telephone,
            adresse,
            ville,
            notes,
            JSON.stringify(articles),
            total,
            'en_attente',
            dateCommande,
            dateCommande
          ]
        );


      const commandeId =
        orderResult.rows[0].id;


      /* =====================================================
         DIMINUER LE STOCK
         ===================================================== */

      for (const article of articles) {

        await client.query(
          `
          UPDATE tissus

          SET stock =
            CASE
              WHEN stock > 0
              THEN stock - $1
              ELSE stock
            END

          WHERE id = $2
          `,
          [
            article.quantite,
            article.id
          ]
        );
      }


      /* =====================================================
         NOTIFICATION CLIENT
         ===================================================== */

      await client.query(
        `
        INSERT INTO notifications
        (
          client_id,
          commande_id,
          message,
          date_creation
        )

        VALUES
        (
          $1,
          $2,
          $3,
          $4
        )
        `,
        [
          clientId,
          commandeId,
          `Votre commande #${commandeId} a été reçue.`,
          dateCommande
        ]
      );


      /* =====================================================
         VALIDER LA TRANSACTION
         ===================================================== */

      await client.query('COMMIT');


      res.json({
        succes: true,
        id: commandeId,
        livraison_estimee:
          calculerLivraison()
      });


    } catch (error) {

      /* Annuler toutes les opérations */

      try {
        await client.query('ROLLBACK');
      } catch (rollbackError) {
        console.error(
          '[ROLLBACK ERROR]',
          rollbackError
        );
      }


      console.error(
        '[CREATE ORDER ERROR]',
        error
      );


      res.status(400).json({
        erreur:
          error.message ||
          'Impossible de créer la commande.'
      });


    } finally {

      /* Toujours libérer la connexion */

      client.release();
    }
  }
);


/* =========================================================
   COMMANDES DU CLIENT
   ========================================================= */

app.get(
  '/api/clients/commandes',
  requireClient,
  async (req, res) => {

    try {

      const result =
        await pool.query(
          `
          SELECT
            id,
            total,
            statut,
            date_commande,
            date_modification,
            articles

          FROM commandes

          WHERE client_id = $1

          ORDER BY date_commande DESC
          `,
          [req.auth.id]
        );


      res.json(
        result.rows
      );

    } catch (error) {

      console.error(
        '[CLIENT ORDERS ERROR]',
        error
      );

      res.status(500).json({
        erreur:
          'Impossible de récupérer vos commandes.'
      });
    }
  }
);


/* =========================================================
   DÉTAIL D'UNE COMMANDE CLIENT
   ========================================================= */

app.get(
  '/api/clients/commandes/:id',
  requireClient,
  async (req, res) => {

    try {

      const result =
        await pool.query(
          `
          SELECT *
          FROM commandes

          WHERE
            id = $1
            AND client_id = $2
          `,
          [
            req.params.id,
            req.auth.id
          ]
        );


      if (result.rows.length === 0) {

        return res.status(404).json({
          erreur:
            'Commande introuvable'
        });
      }


      res.json(
        result.rows[0]
      );

    } catch (error) {

      console.error(
        '[CLIENT ORDER DETAIL ERROR]',
        error
      );

      res.status(500).json({
        erreur:
          'Impossible de récupérer la commande.'
      });
    }
  }
);

app.put(
  '/api/clients/commandes/:id/confirmation',
  requireClient,
  async (req, res) => {
    let client;

    try {
      client = await pool.connect();
      await client.query('BEGIN');

      const dateModification = new Date().toISOString();
      const result = await client.query(
        `
        UPDATE commandes
        SET statut = 'terminee', date_modification = $1
        WHERE id = $2 AND client_id = $3 AND statut = 'livree'
        RETURNING id
        `,
        [dateModification, req.params.id, req.auth.id]
      );

      if (result.rows.length === 0) {
        const existing = await client.query(
          `
          SELECT statut
          FROM commandes
          WHERE id = $1 AND client_id = $2
          `,
          [req.params.id, req.auth.id]
        );

        await client.query('ROLLBACK');

        if (existing.rows.length === 0) {
          return res.status(404).json({
            erreur: 'Commande introuvable.'
          });
        }

        return res.status(409).json({
          erreur: 'La confirmation est possible uniquement après la livraison.'
        });
      }

      await client.query(
        `
        INSERT INTO notifications
          (client_id, commande_id, message, date_creation)
        VALUES ($1, $2, $3, $4)
        `,
        [
          req.auth.id,
          result.rows[0].id,
          `Vous avez confirmé la réception de votre commande #${result.rows[0].id}.`,
          dateModification
        ]
      );

      await client.query('COMMIT');

      res.json({
        succes: true,
        statut: 'terminee'
      });
    } catch (error) {
      if (client) {
        try {
          await client.query('ROLLBACK');
        } catch (rollbackError) {
          console.error('[CLIENT DELIVERY CONFIRMATION ROLLBACK ERROR]', rollbackError);
        }
      }
      console.error('[CLIENT DELIVERY CONFIRMATION ERROR]', error);
      res.status(500).json({
        erreur: 'Impossible de confirmer la réception de la commande.'
      });
    } finally {
      if (client) client.release();
    }
  }
);


/* =========================================================
   ADMINISTRATION DES COMMANDES
   ========================================================= */

app.get(
  '/api/admin/commandes',
  requireAdmin,
  async (req, res) => {

    try {

      const statut =
        clean(req.query.statut, 50);

      let query = `
        SELECT
          id,
          client_id,
          nom_client,
          telephone,
          adresse,
          ville,
          notes,
          articles,
          total,
          statut,
          date_commande,
          date_modification

        FROM commandes
      `;

      const params = [];

      if (
        statut &&
        STATUTS.includes(statut)
      ) {

        query += `
          WHERE statut = $1
        `;

        params.push(statut);
      }

      query += `
        ORDER BY date_commande DESC, id DESC
      `;

      const result =
        await pool.query(
          query,
          params
        );

      res.json(
        result.rows
      );

    } catch (error) {

      console.error(
        '[ADMIN COMMANDES ERROR]',
        error
      );

      res.status(500).json({
        erreur:
          'Impossible de récupérer les commandes.'
      });
    }
  }
);
/* =========================================================
   STATISTIQUES DES COMMANDES
   ========================================================= */

app.get(
  '/api/admin/commandes/stats',
  requireAdmin,
  async (req, res) => {

    try {

      const result =
        await pool.query(
          `
          SELECT
            statut,
            COUNT(*)::integer AS total

          FROM commandes

          GROUP BY statut

          ORDER BY statut
          `
        );


      const statistiques = {
        total: 0,
        en_attente: 0,
        confirmee: 0,
        preparation: 0,
        livraison: 0,
        livree: 0,
        terminee: 0,
        annulee: 0
      };


      for (
        const ligne
        of result.rows
      ) {

        const nombre =
          Number(ligne.total);

        statistiques.total +=
          nombre;

        if (
          Object.prototype.hasOwnProperty.call(
            statistiques,
            ligne.statut
          )
        ) {

          statistiques[
            ligne.statut
          ] = nombre;
        }
      }


      res.json(
        statistiques
      );


    } catch (error) {

      console.error(
        '[ORDER STATS ERROR]',
        error
      );

      res.status(500).json({
        erreur:
          'Impossible de récupérer les statistiques.'
      });
    }
  }
);

/* =========================================================
   DÉTAIL D'UNE COMMANDE POUR L'ADMIN
   ========================================================= */

app.get(
  '/api/admin/commandes/:id',
  requireAdmin,
  async (req, res) => {

    try {

      const result =
        await pool.query(
          `
          SELECT *
          FROM commandes
          WHERE id = $1
          `,
          [req.params.id]
        );


      if (result.rows.length === 0) {

        return res.status(404).json({
          erreur:
            'Commande introuvable'
        });
      }


      res.json(
        result.rows[0]
      );

    } catch (error) {

      console.error(
        '[ADMIN ORDER DETAIL ERROR]',
        error
      );

      res.status(500).json({
        erreur:
          'Impossible de récupérer la commande.'
      });
    }
  }
);


/* =========================================================
   MODIFIER LE STATUT D'UNE COMMANDE
   ========================================================= */

app.put(
  '/api/admin/commandes/:id/statut',
  requireAdmin,
  async (req, res) => {

    try {

      const nouveauStatut =
        clean(req.body.statut, 50);


      if (
        !STATUTS.includes(
          nouveauStatut
        )
      ) {

        return res.status(400).json({
          erreur:
            'Statut de commande invalide.'
        });
      }


      /* Récupérer la commande */

      const commandeResult =
        await pool.query(
          `
          SELECT
            id,
            client_id,
            statut

          FROM commandes

          WHERE id = $1
          `,
          [req.params.id]
        );


      if (
        commandeResult.rows.length === 0
      ) {

        return res.status(404).json({
          erreur:
            'Commande introuvable.'
        });
      }


      const commande =
        commandeResult.rows[0];


      /* Éviter une notification inutile */

      if (
        commande.statut ===
        nouveauStatut
      ) {

        return res.json({
          succes: true,
          message:
            'La commande possède déjà ce statut.'
        });
      }


      const dateModification =
        new Date().toISOString();


      /* Modifier le statut */

      await pool.query(
        `
        UPDATE commandes

        SET
          statut = $1,
          date_modification = $2

        WHERE id = $3
        `,
        [
          nouveauStatut,
          dateModification,
          req.params.id
        ]
      );


      /* =====================================================
         NOTIFICATION CLIENT
         ===================================================== */

      if (commande.client_id) {

        const label =
          STATUT_LABELS[
            nouveauStatut
          ] || nouveauStatut;


        await pool.query(
          `
          INSERT INTO notifications
          (
            client_id,
            commande_id,
            message,
            date_creation
          )

          VALUES
          (
            $1,
            $2,
            $3,
            $4
          )
          `,
          [
            commande.client_id,
            commande.id,
            `Le statut de votre commande #${commande.id} est maintenant : ${label}.`,
            dateModification
          ]
        );
      }


      res.json({
        succes: true,
        statut:
          nouveauStatut
      });


    } catch (error) {

      console.error(
        '[UPDATE ORDER STATUS ERROR]',
        error
      );

      res.status(500).json({
        erreur:
          'Impossible de modifier le statut de la commande.'
      });
    }
  }
);


/* =========================================================
   SUPPRIMER UNE COMMANDE
   ========================================================= */

app.delete(
  '/api/admin/commandes/:id',
  requireAdmin,
  async (req, res) => {

    try {

      const result =
        await pool.query(
          `
          DELETE FROM commandes
          WHERE id = $1
          `,
          [req.params.id]
        );


      if (result.rowCount === 0) {

        return res.status(404).json({
          erreur:
            'Commande introuvable.'
        });
      }


      /*
       * Supprimer également les notifications
       * associées à cette commande.
       */

      await pool.query(
        `
        DELETE FROM notifications
        WHERE commande_id = $1
        `,
        [req.params.id]
      );


      res.json({
        succes: true
      });


    } catch (error) {

      console.error(
        '[DELETE ORDER ERROR]',
        error
      );

      res.status(500).json({
        erreur:
          'Impossible de supprimer la commande.'
      });
    }
  }
);
/* =========================================================
   CLIENTS — ADMIN
   ========================================================= */

app.get(
  '/api/admin/clients',
  requireAdmin,
  async (req, res, next) => {

    try {

      const result = await pool.query(`
        SELECT
          u.id,
          u.nom,
          u.telephone,
          u.email,
          u.actif,
          u.date_creation,

          COUNT(c.id)::integer AS commandes,

          COALESCE(
            SUM(
              CASE
                WHEN c.statut != 'annulee'
                THEN c.total
                ELSE 0
              END
            ),
            0
          )::integer AS depense

        FROM utilisateurs u

        LEFT JOIN commandes c
          ON c.client_id = u.id

        WHERE u.role = 'client'

        GROUP BY
          u.id,
          u.nom,
          u.telephone,
          u.email,
          u.actif,
          u.date_creation

        ORDER BY u.date_creation DESC
      `);

      res.json(result.rows);

    } catch (error) {

      console.error(
        '[ADMIN CLIENTS ERROR]',
        error
      );

      next(error);
    }
  }
);


app.put(
  '/api/admin/clients/:id',
  requireAdmin,
  async (req, res, next) => {

    try {

      const actif = req.body.actif ? 1 : 0;

      const result = await pool.query(
        `
        UPDATE utilisateurs

        SET actif = $1

        WHERE
          id = $2
          AND role = 'client'

        RETURNING id
        `,
        [actif, req.params.id]
      );

      if (result.rows.length === 0) {

        return res.status(404).json({
          erreur: 'Client introuvable.'
        });
      }

      res.json({
        succes: true
      });

    } catch (error) {

      console.error(
        '[ADMIN CLIENT UPDATE ERROR]',
        error
      );

      next(error);
    }
  }
);

/* =========================================================
   GESTION DES CATÉGORIES — ADMIN
   ========================================================= */

app.get(
  '/api/admin/categories',
  requireAdmin,
  async (req, res) => {

    try {

      const result =
        await pool.query(
          `
          SELECT
            categorie,
            COUNT(*)::integer AS produits

          FROM tissus

          WHERE actif = 1

          GROUP BY categorie

          ORDER BY categorie
          `
        );

      res.json(
        result.rows
      );

    } catch (error) {

      console.error(
        '[ADMIN CATEGORIES ERROR]',
        error
      );

      res.status(500).json({
        erreur:
          'Impossible de récupérer les catégories.'
      });
    }
  }
);


/* =========================================================
   AJOUTER UNE CATÉGORIE
   ========================================================= */

app.post(
  '/api/admin/categories',
  requireAdmin,
  async (req, res) => {

    try {

      const nom =
        clean(req.body.nom, 80);


      if (!nom) {

        return res.status(400).json({
          erreur:
            'Le nom de la catégorie est obligatoire.'
        });
      }


      const existing =
        await pool.query(
          `
          SELECT id
          FROM categories

          WHERE LOWER(nom) = LOWER($1)

          LIMIT 1
          `,
          [nom]
        );


      if (existing.rows.length > 0) {

        return res.status(409).json({
          erreur:
            'Cette catégorie existe déjà.'
        });
      }


      const result =
        await pool.query(
          `
          INSERT INTO categories
          (
            nom
          )

          VALUES
          (
            $1
          )

          RETURNING id, nom
          `,
          [nom]
        );


      res.json({
        succes: true,
        categorie:
          result.rows[0]
      });


    } catch (error) {

      console.error(
        '[ADD CATEGORY ERROR]',
        error
      );

      res.status(500).json({
        erreur:
          'Impossible d’ajouter la catégorie.'
      });
    }
  }
);


/* =========================================================
   MODIFIER UNE CATÉGORIE
   ========================================================= */

app.put(
  '/api/admin/categories/:id',
  requireAdmin,
  async (req, res) => {

    const nom = clean(req.body.nom, 80);

    if (!nom) {
      return res.status(400).json({
        erreur:
          'Le nom de la catégorie est obligatoire.'
      });
    }

    let client;

    try {

      client = await pool.connect();

      await client.query('BEGIN');

      const oldResult =
        await client.query(
          `
          SELECT nom
          FROM categories
          WHERE id = $1
          `,
          [req.params.id]
        );

      if (oldResult.rows.length === 0) {
        await client.query('ROLLBACK');

        return res.status(404).json({
          erreur: 'Catégorie introuvable.'
        });
      }

      const oldNom = oldResult.rows[0].nom;

      const existing =
        await client.query(
          `
          SELECT id
          FROM categories
          WHERE LOWER(nom) = LOWER($1)
            AND id <> $2
          LIMIT 1
          `,
          [nom, req.params.id]
        );

      if (existing.rows.length > 0) {
        await client.query('ROLLBACK');

        return res.status(409).json({
          erreur: 'Cette catégorie existe déjà.'
        });
      }

      await client.query(
        `
        UPDATE categories
        SET nom = $1
        WHERE id = $2
        `,
        [nom, req.params.id]
      );

      await client.query(
        `
        UPDATE tissus
        SET categorie = $1
        WHERE categorie = $2
        `,
        [nom, oldNom]
      );

      await client.query('COMMIT');

      res.json({ succes: true });

    } catch (error) {

      if (client) {
        try {
          await client.query('ROLLBACK');
        } catch (_) {}
      }

      console.error(
        '[UPDATE CATEGORY ERROR]',
        error
      );

      if (error.code === '23505') {
        return res.status(409).json({
          erreur: 'Cette catégorie existe déjà.'
        });
      }

      res.status(500).json({
        erreur:
          'Impossible de modifier la catégorie.'
      });

    } finally {

      if (client) {
        client.release();
      }
    }
  }
);


/* =========================================================
   SUPPRIMER UNE CATÉGORIE
   ========================================================= */

app.delete(
  '/api/admin/categories/:id',
  requireAdmin,
  async (req, res) => {

    try {

      const categoryResult =
        await pool.query(
          `
          SELECT nom
          FROM categories

          WHERE id = $1
          `,
          [req.params.id]
        );


      if (
        categoryResult.rows.length === 0
      ) {

        return res.status(404).json({
          erreur:
            'Catégorie introuvable.'
        });
      }


      const nom =
        categoryResult.rows[0].nom;


      /*
       * On ne supprime pas les produits.
       * On retire simplement leur catégorie.
       */

      await pool.query(
        `
        UPDATE tissus

        SET categorie = 'Autre'

        WHERE categorie = $1
        `,
        [nom]
      );


      await pool.query(
        `
        DELETE FROM categories

        WHERE id = $1
        `,
        [req.params.id]
      );


      res.json({
        succes: true
      });


    } catch (error) {

      console.error(
        '[DELETE CATEGORY ERROR]',
        error
      );

      res.status(500).json({
        erreur:
          'Impossible de supprimer la catégorie.'
      });
    }
  }
);


/* =========================================================
   ADMINISTRATEURS
   ========================================================= */

app.get(
  '/api/admin/admins',
  requireSuperAdmin,
  async (req, res) => {

    try {

      const result =
        await pool.query(
          `
          SELECT
            id,
            nom,
            identifiant,
            role,
            actif,
            date_creation

          FROM admin_users

          ORDER BY id ASC
          `
        );


      res.json(
        result.rows
      );


    } catch (error) {

      console.error(
        '[ADMIN USERS ERROR]',
        error
      );

      res.status(500).json({
        erreur:
          'Impossible de récupérer les administrateurs.'
      });
    }
  }
);


/* =========================================================
   AJOUTER UN ADMINISTRATEUR
   ========================================================= */

app.post(
  '/api/admin/admins',
  requireSuperAdmin,
  async (req, res) => {

    try {

      const nom =
        clean(req.body.nom, 150);

      const identifiant =
        clean(
          req.body.identifiant,
          100
        );

      const password =
        String(
          req.body.password || ''
        );

      const role =
        clean(
          req.body.role,
          50
        );


      if (
        !nom ||
        !identifiant ||
        password.length < 12
      ) {

        return res.status(400).json({
          erreur:
            'Nom, identifiant et mot de passe (12 caractères minimum) sont obligatoires.'
        });
      }


      if (
        ![
          'super_admin',
          'gestionnaire'
        ].includes(role)
      ) {

        return res.status(400).json({
          erreur:
            'Rôle administrateur invalide.'
        });
      }


      const existing =
        await pool.query(
          `
          SELECT id

          FROM admin_users

          WHERE identifiant = $1

          LIMIT 1
          `,
          [identifiant]
        );


      if (existing.rows.length > 0) {

        return res.status(409).json({
          erreur:
            'Cet identifiant est déjà utilisé.'
        });
      }


      const passwordHash =
        await hashPassword(password);


      const result =
        await pool.query(
          `
          INSERT INTO admin_users
          (
            nom,
            identifiant,
            mot_de_passe,
            role,
            actif,
            date_creation
          )

          VALUES
          (
            $1,
            $2,
            $3,
            $4,
            1,
            $5
          )

          RETURNING
            id,
            nom,
            identifiant,
            role,
            actif,
            date_creation
          `,
          [
            nom,
            identifiant,
            passwordHash,
            role,
            new Date().toISOString()
          ]
        );


      res.json({
        succes: true,
        admin:
          result.rows[0]
      });


    } catch (error) {

      console.error(
        '[ADD ADMIN ERROR]',
        error
      );

      res.status(500).json({
        erreur:
          'Impossible de créer l’administrateur.'
      });
    }
  }
);


/* =========================================================
   ACTIVER / DÉSACTIVER UN ADMIN
   ========================================================= */

app.put(
  '/api/admin/admins/:id',
  requireSuperAdmin,
  async (req, res) => {

    try {

      const actif =
        req.body.actif ? 1 : 0;


      /*
       * Empêcher un Super Admin
       * de se désactiver lui-même.
       */

      if (
        !req.body.actif &&
        Number(req.params.id) ===
        Number(req.auth.id)
      ) {

        return res.status(400).json({
          erreur:
            'Vous ne pouvez pas désactiver votre propre compte.'
        });
      }

      const targetResult =
        await pool.query(
          `
          SELECT id, role, actif
          FROM admin_users
          WHERE id = $1
          `,
          [req.params.id]
        );

      const target =
        targetResult.rows[0];

      if (!target) {
        return res.status(404).json({
          erreur: 'Administrateur introuvable.'
        });
      }

      if (
        !req.body.actif &&
        target.role === 'super_admin' &&
        (target.actif === true || Number(target.actif) === 1)
      ) {
        const activeAdmins =
          await pool.query(
            `
            SELECT COUNT(*)::integer AS total
            FROM admin_users
            WHERE role = 'super_admin' AND actif = 1
            `
          );

        if (Number(activeAdmins.rows[0].total) <= 1) {
          return res.status(400).json({
            erreur: 'Impossible de désactiver le dernier Super Admin actif.'
          });
        }
      }


      const result =
        await pool.query(
          `
          UPDATE admin_users

          SET actif = $1

          WHERE id = $2
          `,
          [
            actif,
            req.params.id
          ]
        );


      if (result.rowCount === 0) {

        return res.status(404).json({
          erreur:
            'Administrateur introuvable.'
        });
      }


      res.json({
        succes: true
      });


    } catch (error) {

      console.error(
        '[UPDATE ADMIN ERROR]',
        error
      );

      res.status(500).json({
        erreur:
          'Impossible de modifier l’administrateur.'
      });
    }
  }
);


/* =========================================================
   STATISTIQUES GÉNÉRALES
   ========================================================= */

app.get(
  '/api/admin/stats',
  requireAdmin,
  async (req, res) => {

    try {

      const [
        commandes,
        chiffreAffaires,
        produits,
        stockFaible,
        clients
      ] = await Promise.all([

        pool.query(
          `
          SELECT
            COUNT(*)::integer AS total,
            COUNT(*) FILTER (
              WHERE statut = 'en_attente'
            )::integer AS en_attente,
            COUNT(*) FILTER (
              WHERE statut = 'confirmee'
            )::integer AS confirmee,
            COUNT(*) FILTER (
              WHERE statut = 'preparation'
            )::integer AS preparation,
            COUNT(*) FILTER (
              WHERE statut = 'livraison'
            )::integer AS livraison,
            COUNT(*) FILTER (
              WHERE statut = 'livree'
            )::integer AS livree,
            COUNT(*) FILTER (
              WHERE statut = 'terminee'
            )::integer AS terminee,
            COUNT(*) FILTER (
              WHERE statut = 'annulee'
            )::integer AS annulee

          FROM commandes
          `
        ),

        pool.query(
          `
          SELECT
            COALESCE(
              SUM(total)
              FILTER (
                WHERE statut != 'annulee'
              ),
              0
            )::integer AS total

          FROM commandes
          `
        ),

        pool.query(
          `
          SELECT
            COUNT(*)::integer AS total

          FROM tissus

          WHERE actif = 1
          `
        ),

        pool.query(
          `
          SELECT
            COUNT(*)::integer AS total

          FROM tissus

          WHERE
            actif = 1
            AND stock > 0
            AND stock <= 5
          `
        ),

        pool.query(
          `
          SELECT
            COUNT(*)::integer AS total

          FROM utilisateurs

          WHERE actif = 1
          `
        )
      ]);
      const stockDisponible = await pool.query(`
        SELECT COALESCE(SUM(stock), 0)::integer AS total
        FROM tissus
        WHERE actif = 1
      `);

      res.json({

        produits:
          Number(
            produits.rows[0].total
          ),

        stock:
          Number(
            stockDisponible.rows[0].total
          ),

        commandes:
          Number(
            commandes.rows[0].total
          ),

        ventes:
          Number(
            chiffreAffaires.rows[0].total
          ),

        counts: {
          en_attente: Number(commandes.rows[0].en_attente),
          confirmee: Number(commandes.rows[0].confirmee),
          preparation: Number(commandes.rows[0].preparation),
          livraison: Number(commandes.rows[0].livraison),
          livree: Number(commandes.rows[0].livree),
          terminee: Number(commandes.rows[0].terminee),
          annulee: Number(commandes.rows[0].annulee)
        },

        clients:
          Number(
            clients.rows[0].total
          ),

        rupture:
          Number(
            stockFaible.rows[0].total
          )
      });

          } catch (error) {

            console.error(
              '[ADMIN STATS ERROR]',
              error
            );

            res.status(500).json({
              erreur:
                'Impossible de récupérer les statistiques.'
            });
          }
        }
      );

/* =========================================================
   CONNEXION ADMINISTRATEUR
   ========================================================= */

app.post(
  '/api/admin/login',
  async (req, res) => {

    try {

      const ip = req.ip;

      if (tooMany(ip)) {
        return res.status(429).json({
          erreur:
            'Trop de tentatives. Réessayez plus tard.'
        });
      }


      const identifiant =
        clean(
          req.body.identifiant,
          100
        );

      const password =
        String(
          req.body.password || ''
        );


      if (
        !identifiant ||
        !password
      ) {

        return res.status(400).json({
          erreur:
            'Identifiant et mot de passe obligatoires.'
        });
      }


      const result =
        await pool.query(
          `
          SELECT
            id,
            nom,
            identifiant,
            mot_de_passe,
            role,
            actif

          FROM admin_users

          WHERE
            identifiant = $1
            AND actif = 1

          LIMIT 1
          `,
          [identifiant]
        );


      const admin =
        result.rows[0];


      if (
        !admin ||
        !(await verifyPassword(
          password,
          admin.mot_de_passe
        ))
      ) {

        return res.status(401).json({
          erreur:
            'Identifiants incorrects.'
        });
      }


      const sessionId =
        await createSession(
          'admin',
          admin.id,
          admin.role,
          admin.nom,
          SESSION_TTL_MS
        );


      setSessionCookie(
        res,
        'admin_session',
        sessionId,
        SESSION_TTL_MS / 1000
      );


      res.json({
        succes: true,

        admin: {
          id: admin.id,
          nom: admin.nom,
          identifiant:
            admin.identifiant,
          role: admin.role
        }
      });


    } catch (error) {

      console.error(
        '[ADMIN LOGIN ERROR]',
        error
      );

      res.status(500).json({
        erreur:
          'Impossible de se connecter.'
      });
    }
  }
);


/* =========================================================
   DÉCONNEXION ADMIN
   ========================================================= */

app.post(
  '/api/admin/logout',
  requireAdmin,
  async (req, res) => {

    try {

      const sessionId =
        cookieSession(
          req,
          'admin_session'
        );


      await destroySession(
        sessionId
      );


      setSessionCookie(
        res,
        'admin_session',
        '',
        0
      );


      res.json({
        succes: true
      });


    } catch (error) {

      console.error(
        '[ADMIN LOGOUT ERROR]',
        error
      );

      res.status(500).json({
        erreur:
          'Impossible de se déconnecter.'
      });
    }
  }
);


/* =========================================================
   CHANGEMENT MOT DE PASSE ADMIN
   ========================================================= */

app.put('/api/admin/password', requireAdmin, async (req, res) => {
  try {
    const oldPassword = String(req.body.ancien_mot_de_passe || '');
    const nextPassword = String(req.body.nouveau_mot_de_passe || '');
    if (nextPassword.length < 12) return res.status(400).json({ erreur: 'Le nouveau mot de passe doit contenir au moins 12 caractères.' });
    const r = await pool.query('SELECT mot_de_passe FROM admin_users WHERE id=$1 AND actif=1', [req.auth.id]);
    const a = r.rows[0];
    if (!a || !(await verifyPassword(oldPassword, a.mot_de_passe))) return res.status(401).json({ erreur: 'Ancien mot de passe incorrect.' });
    const hash = await hashPassword(nextPassword);
    await pool.query('UPDATE admin_users SET mot_de_passe=$1 WHERE id=$2', [hash, req.auth.id]);
    const sid = cookieSession(req, 'admin_session');
    await destroySession(sid);
    setSessionCookie(res, 'admin_session', '', 0);
    res.json({ succes: true });
  } catch (error) {
    console.error('[ADMIN PASSWORD ERROR]', error);
    res.status(500).json({ erreur: 'Impossible de changer le mot de passe.' });
  }
});

/* =========================================================
   NOTIFICATIONS ADMIN (COMPTEUR)
   ========================================================= */
app.get('/api/admin/notifications', requireAdmin, async (req, res) => {
  try {
    const r = await pool.query('SELECT COUNT(*)::int AS n FROM notifications WHERE lu=0');
    res.json({ n: r.rows[0]?.n || 0 });
  } catch (error) {
    console.error('[ADMIN NOTIFICATIONS ERROR]', error);
    res.status(500).json({ erreur: 'Impossible de charger les notifications.' });
  }
});

/* =========================================================
   INFORMATIONS SUR L'ADMIN CONNECTÉ
   ========================================================= */

app.get(
  '/api/admin/me',
  requireAdmin,
  async (req, res) => {

    try {

      const result =
        await pool.query(
          `
          SELECT
            id,
            nom,
            identifiant,
            role,
            actif

          FROM admin_users

          WHERE
            id = $1
            AND actif = 1
          `,
          [req.auth.id]
        );


      if (
        result.rows.length === 0
      ) {

        return res.status(401).json({
          erreur:
            'Administrateur introuvable.'
        });
      }


      res.json(
        result.rows[0]
      );


    } catch (error) {

      console.error(
        '[ADMIN ME ERROR]',
        error
      );

      res.status(500).json({
        erreur:
          'Impossible de récupérer le compte administrateur.'
      });
    }
  }
);

/* =========================================================
   DÉMARRAGE DU SERVEUR
   ========================================================= */

app.get('/admin', (req, res) => res.sendFile(path.join(__dirname, 'public', 'admin.html')));
app.use('/api', (req, res) => res.status(404).json({ erreur: 'Route API introuvable' }));
app.use((err, req, res, next) => { console.error('[ERROR]', err); if (res.headersSent) return next(err); res.status(500).json({ erreur: 'Une erreur interne est survenue.' }); });

async function ensureSchema() {
  await pool.query(`
      CREATE TABLE IF NOT EXISTS tissus (
        id INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
        nom TEXT NOT NULL,
        description TEXT,
        prix INTEGER DEFAULT 0,
        categorie TEXT,
        image TEXT,
        stock INTEGER DEFAULT 0,
        date_ajout TEXT NOT NULL,
        couleur TEXT DEFAULT '',
        reference TEXT DEFAULT '',
        promotion_prix INTEGER,
        est_nouveau INTEGER DEFAULT 0,
        actif INTEGER DEFAULT 1
      );
      CREATE TABLE IF NOT EXISTS commandes (
        id INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
        client_id INTEGER,
        nom_client TEXT NOT NULL,
        telephone TEXT NOT NULL,
        adresse TEXT NOT NULL,
        ville TEXT,
        notes TEXT,
        articles TEXT NOT NULL,
        total INTEGER DEFAULT 0,
        statut TEXT DEFAULT 'en_attente',
        date_commande TEXT NOT NULL,
        date_modification TEXT
      );
      CREATE TABLE IF NOT EXISTS utilisateurs (
        id INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
        nom TEXT NOT NULL,
        telephone TEXT UNIQUE NOT NULL,
        email TEXT UNIQUE,
        mot_de_passe TEXT NOT NULL,
        role TEXT DEFAULT 'client',
        actif INTEGER DEFAULT 1,
        date_creation TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS notifications (
        id INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
        client_id INTEGER NOT NULL,
        commande_id INTEGER,
        message TEXT NOT NULL,
        lu INTEGER DEFAULT 0,
        date_creation TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS admin_users (
        id INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
        nom TEXT NOT NULL,
        identifiant TEXT UNIQUE NOT NULL,
        mot_de_passe TEXT NOT NULL,
        role TEXT DEFAULT 'gestionnaire',
        actif INTEGER DEFAULT 1,
        date_creation TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS categories (
        id INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
        nom TEXT UNIQUE NOT NULL,
        actif INTEGER DEFAULT 1
      );
      CREATE TABLE IF NOT EXISTS sessions (
        id INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
        token_hash TEXT UNIQUE NOT NULL,
        type TEXT NOT NULL,
        user_id INTEGER NOT NULL,
        role TEXT NOT NULL,
        nom TEXT NOT NULL,
        expires_at BIGINT NOT NULL,
        date_creation TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_tissus_categorie ON tissus(categorie);
      CREATE INDEX IF NOT EXISTS idx_tissus_actif ON tissus(actif);
      CREATE INDEX IF NOT EXISTS idx_commandes_client_id ON commandes(client_id);
      CREATE INDEX IF NOT EXISTS idx_commandes_statut ON commandes(statut);
      CREATE INDEX IF NOT EXISTS idx_notifications_client_id ON notifications(client_id);
      CREATE INDEX IF NOT EXISTS idx_sessions_token_hash ON sessions(token_hash);
  `);
}

async function startServer() {
  try {
    if (!process.env.DATABASE_URL) {
      throw new Error(
        'DATABASE_URL manquant. Reliez une base Render PostgreSQL au service ou définissez DATABASE_URL.'
      );
    }

    await pool.query('SELECT NOW()');
    console.log('Connexion PostgreSQL OK');
    await ensureSchema();
    console.log('Schéma PostgreSQL prêt');


    /* Vérifier l'existence d'un admin */

    const adminResult =
      await pool.query(
        `
        SELECT COUNT(*)::integer AS total
        FROM admin_users
        `
      );


    const nombreAdmins =
      Number(
        adminResult.rows[0].total
      );


    /*
     * Si aucun admin n'existe,
     * créer le Super Admin depuis .env
     */

    if (nombreAdmins === 0) {

      if (
        !ADMIN_IDENTIFIANT ||
        !ADMIN_PASSWORD
      ) {

        throw new Error(
          'Aucun administrateur configuré. Définissez ADMIN_IDENTIFIANT et ADMIN_PASSWORD dans .env.'
        );
      }


      if (
        ADMIN_PASSWORD.length < 12
      ) {

        throw new Error(
          'ADMIN_PASSWORD doit contenir au moins 12 caractères.'
        );
      }


      const passwordHash =
        await hashPassword(
          ADMIN_PASSWORD
        );


      await pool.query(
        `
        INSERT INTO admin_users
        (
          nom,
          identifiant,
          mot_de_passe,
          role,
          actif,
          date_creation
        )

        VALUES
        (
          $1,
          $2,
          $3,
          $4,
          1,
          $5
        )
        `,
        [
          ADMIN_NAME,
          ADMIN_IDENTIFIANT,
          passwordHash,
          'super_admin',
          new Date().toISOString()
        ]
      );


      console.log(
        '✅ Super Admin initial créé.'
      );

    } else {

      console.log(
        `✅ ${nombreAdmins} administrateur(s) déjà configuré(s).`
      );
    }


    /* Démarrer Express */

    app.listen(
      PORT,
      '0.0.0.0',
      () => {

        console.log('');
        console.log(
          '===================================='
        );
        console.log(
          '🚀 Élégance Tissus'
        );
        console.log(
          `🌐 http://localhost:${PORT}`
        );
        console.log(
          `🩺 http://localhost:${PORT}/health`
        );
        console.log(
          '🗄️ Base : PostgreSQL'
        );
        console.log(
          '===================================='
        );
        console.log('');
      }
    );


  } catch (error) {

    console.error(
      '❌ Impossible de démarrer le serveur :'
    );

    console.error(
      error.message
    );

    process.exit(1);
  }
}


startServer();