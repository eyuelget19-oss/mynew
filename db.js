const sqlite3 = require('sqlite3').verbose();
const path = require('path');

const db = new sqlite3.Database(path.join(__dirname, 'bingo.db'), (err) => {
  if (err) console.error('DB Error:', err.message);
  else console.log('📦 Connected to SQLite Database.');
});

db.serialize(() => {
  // የተጫዋቾች ሰንጠረዥ
  db.run(`CREATE TABLE IF NOT EXISTS users (
    telegram_id TEXT PRIMARY KEY,
    name TEXT,
    username TEXT,
    phone TEXT,
    play_wallet REAL DEFAULT 0,
    win_wallet REAL DEFAULT 0
  )`);

  // የገንዘብ ልውውጥ (Transaction) ሰንጠረዥ
  db.run(`CREATE TABLE IF NOT EXISTS transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    telegram_id TEXT,
    type TEXT, -- 'deposit' or 'withdraw'
    amount REAL,
    status TEXT DEFAULT 'pending', -- 'pending', 'approved', 'rejected'
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`);
});

module.exports = db;