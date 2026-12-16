require('dotenv').config();
const { Pool } = require('pg');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: {
    rejectUnauthorized: false
  }
});

async function test() {
  try {
    const result = await pool.query('SELECT NOW() AS maintenant');

    console.log('✅ PostgreSQL fonctionne !');
    console.log('Heure de PostgreSQL :', result.rows[0].maintenant);
  } catch (error) {
    console.error('❌ Connexion PostgreSQL échouée :');
    console.error(error.message);
  } finally {
    await pool.end();
  }
}

test();