const {DatabaseSync}=require('node:sqlite');
const db=new DatabaseSync('tissus.db');
const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all();
console.log('TABLES:', tables.map(t=>t.name).join(', '));
console.log();
for (const tab of ['utilisateurs','users','clients','admins','commandes','tissus','produits']) {
  try {
    const cols = db.prepare('PRAGMA table_info(' + tab + ')').all();
    if (cols.length) console.log(tab, '→', cols.map(c=>c.name).join(', '));
  } catch(e) {}
}
db.close();
