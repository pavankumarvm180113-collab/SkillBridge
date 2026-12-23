const { DatabaseSync } = require('node:sqlite');
const path = require('path');
const db = new DatabaseSync(process.env.DB_FILE || path.join(__dirname, 'skillbridge.db'));
db.exec(`
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  pass TEXT NOT NULL, college TEXT DEFAULT '', dept TEXT DEFAULT '', year TEXT DEFAULT '',
  bio TEXT DEFAULT '', teach TEXT DEFAULT '', learn TEXT DEFAULT '',
  role TEXT DEFAULT 'student', blocked INTEGER DEFAULT 0, avatar BLOB, avtype TEXT);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user_id INTEGER REFERENCES users(id), expires INTEGER);
CREATE TABLE IF NOT EXISTS requests(
  id INTEGER PRIMARY KEY, from_id INTEGER REFERENCES users(id), to_id INTEGER REFERENCES users(id),
  skill TEXT NOT NULL COLLATE NOCASE, note TEXT, status TEXT DEFAULT 'pending');
CREATE UNIQUE INDEX IF NOT EXISTS one_open ON requests(from_id,to_id,skill) WHERE status<>'rejected';
CREATE TABLE IF NOT EXISTS materials(
  id INTEGER PRIMARY KEY, user_id INTEGER REFERENCES users(id), title TEXT, filename TEXT, data BLOB,
  created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS messages(
  id INTEGER PRIMARY KEY, from_id INTEGER, to_id INTEGER, body TEXT, created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS study_groups(id INTEGER PRIMARY KEY, owner INTEGER, name TEXT, subject TEXT, descr TEXT);
CREATE TABLE IF NOT EXISTS members(
  group_id INTEGER REFERENCES study_groups(id) ON DELETE CASCADE, user_id INTEGER, PRIMARY KEY(group_id,user_id));
CREATE TABLE IF NOT EXISTS progress(
  id INTEGER PRIMARY KEY, user_id INTEGER, title TEXT, hours REAL, done INTEGER DEFAULT 0,
  created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS reports(id INTEGER PRIMARY KEY, reporter INTEGER, target INTEGER, reason TEXT);
`);
module.exports = db;
