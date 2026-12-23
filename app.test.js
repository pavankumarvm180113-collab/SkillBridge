const test = require('node:test');
const assert = require('node:assert');
const { spawn, execFileSync } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');

const DB_FILE = path.join(os.tmpdir(), `skillbridge-test-${process.pid}.db`);
const env = { ...process.env, DB_FILE, PORT: '3999' };
const server = path.join(__dirname, 'server.js');

function client() {
  let cookie = '';
  return async (url, body, type = 'application/json') => {
    const r = await fetch('http://127.0.0.1:3999/api/' + url, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { cookie, 'Content-Type': type },
      body: body === undefined ? undefined : type === 'application/json' ? JSON.stringify(body) : body
    });
    cookie = r.headers.get('set-cookie')?.split(';')[0] ?? cookie;
    const isJson = r.headers.get('content-type')?.includes('json');
    return { status: r.status, data: isJson ? await r.json() : await r.text() };
  };
}

test('SkillBridge main features', async t => {
  const proc = spawn(process.execPath, [server], { env, stdio: ['ignore', 'pipe', 'inherit'] });
  t.after(async () => { const gone = new Promise(r => proc.on('exit', r)); proc.kill(); await gone; fs.rmSync(DB_FILE, { force: true }); });
  await new Promise((ok, bad) => { proc.stdout.once('data', ok); proc.once('exit', () => bad(new Error('server did not start'))); });
  const asha = client(), ravi = client(), eve = client();
  const is = async (promise, status) => { const r = await promise; assert.strictEqual(r.status, status, JSON.stringify(r.data)); return r.data; };
  const user = n => ({ name: n, email: n + '@test.com', password: 'password123' });

  await is(asha('students'), 401);
  for (const [c, n] of [[asha, 'asha'], [ravi, 'ravi'], [eve, 'eve']]) await is(c('register', user(n)), 200);
  await is(client()('register', user('ASHA')), 409);
  await is(client()('login', { email: 'asha@test.com', password: 'wrongpass' }), 401);
  await is(client()('login', user('asha')), 200);

  await is(asha('me', { name: 'Asha', teach: 'C programming, Video editing' }), 200);
  const found = await is(ravi('students?q=c%20prog&in=teach'), 200);
  assert.strictEqual(found[0].name, 'Asha');
  assert.ok(!('pass' in found[0]) && !('email' in found[0]));

  const req = { to: found[0].id, skill: 'C programming' };
  await is(ravi('requests', req), 200);
  await is(ravi('requests', req), 409);
  const id = (await is(asha('requests'), 200))[0].id;
  await is(eve('requests/' + id, { status: 'accepted' }), 403);
  await is(asha('requests/' + id, { status: 'accepted' }), 200);

  await is(asha('materials?title=Notes&filename=fake.pdf', 'hello', 'application/pdf'), 400);
  await is(asha('materials?title=Notes&filename=c.pdf', '%PDF-1.4 demo', 'application/pdf'), 200);
  assert.strictEqual(await is(ravi('materials/1/download'), 200), '%PDF-1.4 demo');
  await is(client()('materials/1/download'), 401);
  await is(eve('materials/1/delete', {}), 403);

  await is(ravi('messages/' + found[0].id, { body: 'hi' }), 200);
  assert.strictEqual((await is(asha('messages/2'), 200)).length, 1);
  assert.strictEqual((await is(eve('messages/2'), 200)).length, 0);

  await is(asha('groups', { name: 'C club', subject: 'C' }), 200);
  await is(ravi('groups/1/toggle', {}), 200);
  assert.strictEqual((await is(ravi('groups'), 200))[0].size, 2);

  await is(ravi('progress', { title: 'Pointers', hours: 2 }), 200);
  await is(eve('progress/1/toggle', {}), 404);
  await is(ravi('progress/1/toggle', {}), 200);

  await is(eve('admin'), 403);
  await is(ravi('report', { id: 3, reason: 'spam' }), 200);
  execFileSync(process.execPath, [server, '--make-admin', 'asha@test.com'], { env });
  assert.strictEqual((await is(asha('admin'), 200)).reports.length, 1);
  await is(asha('admin/users/3/block', {}), 200);
  await is(eve('me'), 401);
  const { password } = await is(asha('admin/users/2/reset', {}), 200);
  await is(client()('login', { email: 'ravi@test.com', password }), 200);
  await is(asha('logout', {}), 200);
  await is(asha('me'), 401);
});
