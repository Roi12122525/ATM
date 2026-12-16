require('dotenv').config();

const { DatabaseSync } = require('node:sqlite');
const { Pool } = require('pg');
const path = require('path');

const DB_PATH = path.join(__dirname, 'tissus.db');

const sqlite = new DatabaseSync(DB_PATH);

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: {
    rejectUnauthorized: false
  }
});

const TABLES = [
  'tissus',
  'commandes',
  'utilisateurs',
  'notifications',
  'admin_users',
  'categories',
  'sessions'
];

async function countPostgres(client, table) {
  const result = await client.query(
    `SELECT COUNT(*)::int AS count FROM ${table}`
  );

  return result.rows[0].count;
}

function getSQLiteRows(table) {
  return sqlite
    .prepare(`SELECT * FROM ${table}`)
    .all();
}

async function migrateTable(client, table) {
  const rows = getSQLiteRows(table);

  console.log(`\n📦 ${table}`);
  console.log(`   SQLite : ${rows.length} ligne(s)`);

  if (rows.length === 0) {
    console.log('   ↳ Rien à migrer.');
    return 0;
  }

  const columns = Object.keys(rows[0]);

  const columnNames = columns
    .map(column => `"${column}"`)
    .join(', ');

  const placeholders = columns
    .map((_, index) => `$${index + 1}`)
    .join(', ');

  const query = `
    INSERT INTO "${table}" (${columnNames})
    VALUES (${placeholders})
  `;

  for (const row of rows) {
    const values = columns.map(column => row[column]);
    await client.query(query, values);
  }

  console.log(`   ✅ ${rows.length} ligne(s) migrée(s)`);

  return rows.length;
}

async function resetSequences(client) {
  for (const table of TABLES) {
    const columnsResult = await client.query(`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_name = $1
        AND column_name = 'id'
    `, [table]);

    if (columnsResult.rows.length === 0) {
      continue;
    }

    const sequenceResult = await client.query(`
      SELECT pg_get_serial_sequence($1, 'id') AS sequence
    `, [table]);

    const sequence = sequenceResult.rows[0].sequence;

    if (sequence) {
      await client.query(`
        SELECT setval(
          $1::regclass,
          COALESCE((SELECT MAX(id) FROM "${table}"), 1),
          true
        )
      `, [sequence]);
    }
  }
}

async function verifyMigration(client) {
  console.log('\n🔎 Vérification de la migration');

  let allOk = true;

  for (const table of TABLES) {
    const sqliteCount = getSQLiteRows(table).length;
    const postgresCount = await countPostgres(client, table);

    const ok = sqliteCount === postgresCount;

    console.log(
      `${ok ? '✅' : '❌'} ${table}: SQLite=${sqliteCount} | PostgreSQL=${postgresCount}`
    );

    if (!ok) {
      allOk = false;
    }
  }

  return allOk;
}

async function migrate() {
  let client;

  try {
    console.log('🔌 Connexion à PostgreSQL...');

    client = await pool.connect();

    // Vérification de sécurité :
    // on refuse de migrer si PostgreSQL contient déjà des données.
    console.log('\n🛡️ Vérification de sécurité...');

    for (const table of TABLES) {
      const count = await countPostgres(client, table);

      if (count > 0) {
        throw new Error(
          `La table "${table}" contient déjà ${count} ligne(s). Migration annulée pour éviter un doublon.`
        );
      }
    }

    console.log('✅ PostgreSQL est vide. Migration autorisée.');

    await client.query('BEGIN');

    console.log('\n🚚 Début de la migration...');

    for (const table of TABLES) {
      await migrateTable(client, table);
    }

    console.log('\n🔢 Réinitialisation des séquences...');
    await resetSequences(client);

    console.log('✅ Séquences réinitialisées.');

    await client.query('COMMIT');

    console.log('\n🎉 Migration terminée !');

    const verified = await verifyMigration(client);

    if (verified) {
      console.log('\n✅ VÉRIFICATION RÉUSSIE :');
      console.log('   Toutes les données SQLite correspondent à PostgreSQL.');
    } else {
      console.log('\n⚠️ ATTENTION : certains nombres de lignes ne correspondent pas.');
    }

  } catch (error) {
    if (client) {
      try {
        await client.query('ROLLBACK');
      } catch {}
    }

    console.error('\n❌ Migration annulée :');
    console.error(error.message);

    process.exitCode = 1;

  } finally {
    if (client) {
      client.release();
    }

    await pool.end();
    sqlite.close();
  }
}

migrate();