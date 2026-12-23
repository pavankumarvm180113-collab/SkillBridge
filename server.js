const express = require('express');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const path = require('path');
const db = require('./db');

const one = (sql, ...a) => db.prepare(sql).get(...a);
const all = (sql, ...a) => db.prepare(sql).all(...a);
const run = (sql, ...a) => db.prepare(sql).run(...a);

// "npm run admin -- you@example.com" turns an existing account into an admin
if (process.argv[2] === '--make-admin') {
  const r = run("UPDATE users SET role='admin' WHERE email=?", process.argv[3] || '');
  console.log(r.changes ? 'Done. That account is now an admin.' : 'No account with that email. Register first.');
  process.exit();
}

const app = express();
app.use(express.json({ limit: '50kb' }));
app.use(express.static(path.join(__dirname, 'public')));

class Fail extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const need = (ok, msg, status = 400) => { if (!ok) throw new Fail(status, msg); };
const text = (v, max = 200) => String(v ?? '').trim().slice(0, max);
const required = (v, label, max) => { const s = text(v, max); need(s, label + ' is required'); return s; };
const hashToken = t => crypto.createHash('sha256').update(t).digest('hex');
const PUBLIC = 'id,name,college,dept,year,bio,teach,learn';
const WEEK = 7 * 24 * 3600 * 1000;

function startSession(res, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  run('INSERT INTO sessions VALUES(?,?,?)', hashToken(token), userId, Date.now() + WEEK);
  res.setHeader('Set-Cookie', `sid=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${WEEK / 1000}`);
}
const tokenOf = req => /(?:^|;\s*)sid=([a-f0-9]{64})/.exec(req.headers.cookie || '')?.[1];

function auth(req, res, next) {
  const t = tokenOf(req);
  req.user = t && one(`SELECT u.id,u.role,u.pass FROM sessions s JOIN users u ON u.id=s.user_id
    WHERE s.token=? AND s.expires>? AND u.blocked=0`, hashToken(t), Date.now());
  if (!req.user) return res.status(401).json({ error: 'Please log in' });
  next();
}
const admin = (req, res, next) => req.user.role === 'admin' ? next() : res.status(403).json({ error: 'Admins only' });
const student = id => { const u = one(`SELECT ${PUBLIC} FROM users WHERE id=? AND blocked=0`, Number(id)); need(u, 'Student not found', 404); return u; };
const newPassword = p => { p = String(p ?? ''); need(p.length >= 8 && Buffer.byteLength(p) <= 72, 'Password must be 8 to 72 characters'); return bcrypt.hashSync(p, 10); };

// ---------- accounts ----------
app.post('/api/register', (req, res) => {
  const name = required(req.body.name, 'Name', 60);
  const email = required(req.body.email, 'Email', 100).toLowerCase();
  need(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), 'Enter a valid email');
  const pass = newPassword(req.body.password);
  need(!one('SELECT 1 FROM users WHERE email=?', email), 'That email is already registered', 409);
  startSession(res, Number(run('INSERT INTO users(name,email,pass) VALUES(?,?,?)', name, email, pass).lastInsertRowid));
  res.json({ ok: true });
});

const tries = new Map(); // failed logins per email, kept in memory
app.post('/api/login', (req, res) => {
  const email = text(req.body.email, 100).toLowerCase();
  let t = tries.get(email);
  if (!t || Date.now() > t.until) t = { n: 0, until: Date.now() + 15 * 60000 };
  need(t.n < 5, 'Too many attempts. Try again in 15 minutes', 429);
  const u = one('SELECT * FROM users WHERE email=?', email);
  if (!u || u.blocked || !bcrypt.compareSync(String(req.body.password ?? ''), u.pass)) {
    t.n++; tries.set(email, t);
    throw new Fail(401, 'Wrong email or password, or the account is blocked');
  }
  tries.delete(email);
  startSession(res, u.id);
  res.json({ ok: true });
});

app.use('/api', auth); // every route below needs a login

app.post('/api/logout', (req, res) => {
  run('DELETE FROM sessions WHERE token=?', hashToken(tokenOf(req)));
  res.setHeader('Set-Cookie', 'sid=; Path=/; Max-Age=0');
  res.json({ ok: true });
});
app.get('/api/me', (req, res) => res.json(one(`SELECT ${PUBLIC},email,role FROM users WHERE id=?`, req.user.id)));
app.post('/api/me', (req, res) => {
  const b = req.body;
  run('UPDATE users SET name=?,college=?,dept=?,year=?,bio=?,teach=?,learn=? WHERE id=?',
    required(b.name, 'Name', 60), text(b.college, 100), text(b.dept, 100), text(b.year, 20),
    text(b.bio, 500), text(b.teach, 300), text(b.learn, 300), req.user.id);
  res.json({ ok: true });
});
app.post('/api/password', (req, res) => {
  need(bcrypt.compareSync(String(req.body.current ?? ''), req.user.pass), 'Current password is wrong');
  run('UPDATE users SET pass=? WHERE id=?', newPassword(req.body.password), req.user.id);
  run('DELETE FROM sessions WHERE user_id=?', req.user.id);
  startSession(res, req.user.id);
  res.json({ ok: true });
});

// ---------- profile pictures ----------
app.post('/api/avatar', express.raw({ type: ['image/png', 'image/jpeg'], limit: '1mb' }), (req, res) => {
  const b = req.body;
  const type = Buffer.isBuffer(b) && (b.subarray(0, 4).toString('hex') === '89504e47' ? 'image/png'
    : b.subarray(0, 3).toString('hex') === 'ffd8ff' ? 'image/jpeg' : null);
  need(type, 'Choose a PNG or JPG under 1 MB');
  run('UPDATE users SET avatar=?,avtype=? WHERE id=?', b, type, req.user.id);
  res.json({ ok: true });
});
app.get('/api/avatar/:id', (req, res) => {
  const u = one('SELECT avatar,avtype FROM users WHERE id=?', Number(req.params.id));
  need(u?.avatar, 'No picture', 404);
  res.setHeader('Content-Type', u.avtype);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.send(Buffer.from(u.avatar));
});

// ---------- find students ----------
app.get('/api/students', (req, res) => {
  const q = text(req.query.q).toLowerCase();
  const col = { teach: 'teach', learn: 'learn' }[req.query.in] || "teach||','||learn";
  res.json(all(`SELECT ${PUBLIC} FROM users WHERE blocked=0 AND id<>? AND instr(lower(${col}),?)>0
    AND instr(lower(dept),?)>0 ORDER BY name`, req.user.id, q, text(req.query.dept).toLowerCase()));
});
app.post('/api/report', (req, res) => {
  const target = student(req.body.id).id;
  run('INSERT INTO reports(reporter,target,reason) VALUES(?,?,?)', req.user.id, target, required(req.body.reason, 'Reason', 300));
  res.json({ ok: true });
});

// ---------- learning requests ----------
app.get('/api/requests', (req, res) => res.json(all(`SELECT r.*, a.name AS from_name, b.name AS to_name
  FROM requests r JOIN users a ON a.id=r.from_id JOIN users b ON b.id=r.to_id
  WHERE r.from_id=? OR r.to_id=? ORDER BY r.id DESC`, req.user.id, req.user.id)));
app.post('/api/requests', (req, res) => {
  const mentor = student(req.body.to);
  need(mentor.id !== req.user.id, 'You cannot send a request to yourself');
  const skill = required(req.body.skill, 'Skill', 60);
  need(mentor.teach.toLowerCase().split(',').map(s => s.trim()).includes(skill.toLowerCase()), 'Pick a skill this student teaches');
  need(!one("SELECT 1 FROM requests WHERE from_id=? AND to_id=? AND skill=? AND status<>'rejected'", req.user.id, mentor.id, skill),
    'You already have this request', 409);
  run('INSERT INTO requests(from_id,to_id,skill,note) VALUES(?,?,?,?)', req.user.id, mentor.id, skill, text(req.body.note, 300));
  res.json({ ok: true });
});
app.post('/api/requests/:id', (req, res) => {
  const status = req.body.status;
  need(['accepted', 'rejected'].includes(status), 'Invalid status');
  const r = run("UPDATE requests SET status=? WHERE id=? AND to_id=? AND status='pending'", status, Number(req.params.id), req.user.id);
  need(r.changes, 'You cannot change this request', 403);
  res.json({ ok: true });
});

// ---------- study materials ----------
app.get('/api/materials', (req, res) => res.json(all(`SELECT m.id,m.title,m.filename,m.created,m.user_id,u.name
  FROM materials m JOIN users u ON u.id=m.user_id ORDER BY m.id DESC`)));
app.post('/api/materials', express.raw({ type: 'application/pdf', limit: '5mb' }), (req, res) => {
  const filename = required(req.query.filename, 'File name', 120).replace(/[^\w. ()-]/g, '_');
  need(Buffer.isBuffer(req.body) && /\.pdf$/i.test(filename) && req.body.subarray(0, 5).toString() === '%PDF-',
    'Only real PDF files are allowed');
  run('INSERT INTO materials(user_id,title,filename,data) VALUES(?,?,?,?)',
    req.user.id, required(req.query.title, 'Title', 100), filename, req.body);
  res.json({ ok: true });
});
app.get('/api/materials/:id/download', (req, res) => {
  const m = one('SELECT filename,data FROM materials WHERE id=?', Number(req.params.id));
  need(m, 'File not found', 404);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${m.filename}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.send(Buffer.from(m.data));
});
app.post('/api/materials/:id/delete', (req, res) => {
  const r = run("DELETE FROM materials WHERE id=? AND (user_id=? OR ?='admin')", Number(req.params.id), req.user.id, req.user.role);
  need(r.changes, 'You cannot delete this file', 403);
  res.json({ ok: true });
});

// ---------- private messages (only the two people involved can read them) ----------
app.get('/api/chats', (req, res) => res.json(all(`SELECT DISTINCT u.id,u.name FROM messages m
  JOIN users u ON u.id = CASE WHEN m.from_id=? THEN m.to_id ELSE m.from_id END
  WHERE m.from_id=? OR m.to_id=?`, req.user.id, req.user.id, req.user.id)));
app.get('/api/messages/:id', (req, res) => {
  const other = Number(req.params.id);
  res.json(all(`SELECT * FROM messages WHERE (from_id=? AND to_id=?) OR (from_id=? AND to_id=?) ORDER BY id`,
    req.user.id, other, other, req.user.id));
});
app.post('/api/messages/:id', (req, res) => {
  const other = student(req.params.id).id;
  need(other !== req.user.id, 'You cannot message yourself');
  run('INSERT INTO messages(from_id,to_id,body) VALUES(?,?,?)', req.user.id, other, required(req.body.body, 'Message', 1000));
  res.json({ ok: true });
});

// ---------- study groups ----------
app.get('/api/groups', (req, res) => res.json(all(`SELECT g.*,
  (SELECT COUNT(*) FROM members WHERE group_id=g.id) AS size,
  (SELECT group_concat(u.name, ', ') FROM members m JOIN users u ON u.id=m.user_id WHERE m.group_id=g.id) AS names,
  EXISTS(SELECT 1 FROM members WHERE group_id=g.id AND user_id=?) AS joined
  FROM study_groups g ORDER BY g.id DESC`, req.user.id)));
app.post('/api/groups', (req, res) => {
  const b = req.body;
  const id = Number(run('INSERT INTO study_groups(owner,name,subject,descr) VALUES(?,?,?,?)', req.user.id,
    required(b.name, 'Group name', 80), required(b.subject, 'Subject', 80), text(b.descr, 300)).lastInsertRowid);
  run('INSERT INTO members VALUES(?,?)', id, req.user.id);
  res.json({ ok: true });
});
app.post('/api/groups/:id/toggle', (req, res) => {
  const id = Number(req.params.id);
  need(one('SELECT 1 FROM study_groups WHERE id=?', id), 'Group not found', 404);
  if (!run('DELETE FROM members WHERE group_id=? AND user_id=?', id, req.user.id).changes)
    run('INSERT INTO members VALUES(?,?)', id, req.user.id);
  res.json({ ok: true });
});

// ---------- progress ----------
app.get('/api/progress', (req, res) => res.json(all('SELECT * FROM progress WHERE user_id=? ORDER BY id DESC', req.user.id)));
app.post('/api/progress', (req, res) => {
  const hours = Number(req.body.hours);
  need(hours > 0 && hours <= 24, 'Hours must be between 0 and 24');
  run('INSERT INTO progress(user_id,title,hours) VALUES(?,?,?)', req.user.id, required(req.body.title, 'Activity', 100), hours);
  res.json({ ok: true });
});
app.post('/api/progress/:id/toggle', (req, res) => {
  need(run('UPDATE progress SET done=1-done WHERE id=? AND user_id=?', Number(req.params.id), req.user.id).changes, 'Not found', 404);
  res.json({ ok: true });
});

// ---------- admin ----------
app.get('/api/admin', admin, (req, res) => res.json({
  users: all('SELECT id,name,email,role,blocked FROM users ORDER BY name'),
  reports: all(`SELECT r.id,r.reason,a.name AS reporter,b.name AS target FROM reports r
    JOIN users a ON a.id=r.reporter JOIN users b ON b.id=r.target`)
}));
app.post('/api/admin/users/:id/block', admin, (req, res) => {
  const id = Number(req.params.id);
  need(run("UPDATE users SET blocked=1-blocked WHERE id=? AND role<>'admin'", id).changes, 'Cannot block this account');
  run('DELETE FROM sessions WHERE user_id=?', id);
  res.json({ ok: true });
});
app.post('/api/admin/users/:id/reset', admin, (req, res) => {
  const id = Number(req.params.id), password = crypto.randomBytes(6).toString('hex');
  need(run("UPDATE users SET pass=? WHERE id=? AND role<>'admin'", bcrypt.hashSync(password, 10), id).changes, 'Cannot reset this account');
  run('DELETE FROM sessions WHERE user_id=?', id);
  res.json({ password });
});
app.post('/api/admin/reports/:id/dismiss', admin, (req, res) => { run('DELETE FROM reports WHERE id=?', Number(req.params.id)); res.json({ ok: true }); });
app.post('/api/admin/groups/:id/delete', admin, (req, res) => { run('DELETE FROM study_groups WHERE id=?', Number(req.params.id)); res.json({ ok: true }); });

app.use((err, req, res, next) => {
  const status = err.status || 500;
  if (status === 500) console.error(err);
  res.status(status).json({ error: status === 500 ? 'Something went wrong' : status === 413 ? 'That file is too large' : err.message });
});

const port = process.env.PORT || 3000;
app.listen(port, '127.0.0.1', () => console.log(`SkillBridge is running at http://localhost:${port}`));
