import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, mkdir, rm, writeFile, readFile} from 'node:fs/promises';
import path from 'node:path';
import {once} from 'node:events';
import bcrypt from 'bcryptjs';
import initSqlJs from 'sql.js';
import {PGlite} from '@electric-sql/pglite';
import {createApplication} from '../server/app';
import {openStorage, PortfolioStore} from '../server/db';

const secret = 'test-only-session-secret-with-more-than-32-characters';
const password = 'test-only-owner-password';
const cache = path.resolve('node_modules/.cache/hosting-tests');
async function temporary() { await mkdir(cache, {recursive: true}); return mkdtemp(path.join(cache, 'run-')); }
async function cleanup(dir: string) { assert.ok(path.resolve(dir).startsWith(cache + path.sep)); await rm(dir, {recursive: true, force: true}); }
async function serve(database: PortfolioStore, production = false) {
  const server = createApplication(database, {secret, production}).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address(); assert.ok(address && typeof address !== 'string');
  return {
    request: async (route: string, method = 'GET', body?: unknown, cookie = '', extra: Record<string, string> = {}) => {
      const response = await fetch(`http://127.0.0.1:${address.port}/api${route}`, {method, headers: {'Content-Type': 'application/json', Origin: production ? `https://127.0.0.1:${address.port}` : 'http://localhost:5175', ...(production ? {'X-Forwarded-Proto': 'https'} : {}), ...(cookie ? {Cookie: cookie} : {}), ...extra}, ...(body === undefined ? {} : {body: JSON.stringify(body)})});
      return {status: response.status, data: await response.json(), cookie: response.headers.get('set-cookie') ?? ''};
    },
    close: () => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())),
  };
}

test('existing SQLite content, messages and owner survive migration and restart', async () => {
  const dir = await temporary();
  let database: PortfolioStore | undefined;
  try {
    const SQL = await initSqlJs(); const old = new SQL.Database();
    old.run('CREATE TABLE content (id INTEGER PRIMARY KEY,profile TEXT,skills TEXT,projects TEXT); CREATE TABLE owner (id INTEGER PRIMARY KEY,password TEXT); CREATE TABLE messages (id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT,email TEXT,message TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP)');
    old.run('INSERT INTO content VALUES (1,?,?,?)', [JSON.stringify({headline: 'Existing profile'}), '["Existing skill"]', '[]']);
    const hash = await bcrypt.hash(password, 4);
    old.run('INSERT INTO owner VALUES (1,?)', [hash]);
    old.run('INSERT INTO messages (name,email,message) VALUES (?,?,?)', ['Existing visitor', 'visitor@example.test', 'Existing message']);
    const original = Buffer.from(old.export()); old.close();
    await writeFile(path.join(dir, 'portfolio.sqlite'), original);
    database = await openStorage({databaseUrl: '', dataDir: dir});
    assert.equal((await database.content()).profile.headline, 'Existing profile');
    assert.equal((await database.owner()).password, hash);
    assert.equal((await database.owner()).session_version, 1);
    assert.equal((await database.messages())[0].message, 'Existing message');
    assert.deepEqual(await readFile(path.join(dir, 'portfolio-before-hosting-migration.sqlite')), original);
    await database.setSession('test-session', {ownerVersion: 1}, Date.now() + 60_000);
    await database.close(); database = undefined;
    database = await openStorage({databaseUrl: '', dataDir: dir});
    assert.equal((await database.getSession('test-session')).ownerVersion, 1);
    assert.equal((await database.messages()).length, 1);
  } finally { await database?.close(); await cleanup(dir); }
});

test('PostgreSQL API preserves private access, content, inbox and sessions across instances and restarts', async () => {
  const dir = await temporary();
  let pg: PGlite | undefined;
  let first: Awaited<ReturnType<typeof serve>> | undefined;
  let second: Awaited<ReturnType<typeof serve>> | undefined;
  const database = () => new PortfolioStore({query: async (sql, values) => (await pg!.query(sql, values)).rows as any[], close: async () => {}}, true);
  try {
    pg = new PGlite(path.join(dir, 'postgres'));
    let store = database(); await store.initialize();
    assert.equal(await store.createOwner(await bcrypt.hash(password, 4)), true);
    assert.equal(await store.createOwner('should-not-replace-owner'), false);
    first = await serve(store, true); second = await serve(database(), true);
    assert.equal((await first.request('/content')).status, 200);
    assert.equal((await first.request('/session')).data.authenticated, false);
    assert.equal((await first.request('/messages')).status, 401);
    assert.equal((await first.request('/content', 'PUT', {})).status, 401);
    assert.equal((await first.request('/password', 'POST', {})).status, 401);
    assert.equal((await first.request('/login', 'POST', {password}, '', {Origin: 'https://unrelated.example'})).status, 403);
    assert.equal((await first.request('/messages', 'POST', {name: '', email: 'bad', message: ''})).status, 400);
    assert.equal((await first.request('/messages', 'POST', {name: 'Demo visitor', email: 'visitor@example.test', message: 'Synthetic hosting check'})).status, 201);
    const login = await first.request('/login', 'POST', {password});
    assert.equal(login.status, 200);
    assert.match(login.cookie, /HttpOnly/i); assert.match(login.cookie, /Secure/i); assert.match(login.cookie, /SameSite=Strict/i);
    const cookie = login.cookie.split(';')[0];
    assert.equal((await second.request('/messages', 'GET', undefined, cookie)).data[0].message, 'Synthetic hosting check');
    const content = (await first.request('/content')).data;
    content.profile.intro = 'Saved across server restarts';
    assert.equal((await second.request('/content', 'PUT', content, cookie)).status, 200);
    assert.equal((await first.request('/content', 'PUT', {...content, skills: ['']}, cookie)).status, 400);
    await first.close(); first = undefined; await second.close(); second = undefined;
    await pg.close(); pg = new PGlite(path.join(dir, 'postgres'));
    store = database(); await store.initialize();
    first = await serve(store, true); second = await serve(database(), true);
    assert.equal((await second.request('/session', 'GET', undefined, cookie)).data.authenticated, true);
    assert.equal((await first.request('/content')).data.profile.intro, 'Saved across server restarts');
    assert.equal((await first.request('/messages', 'GET', undefined, cookie)).data.length, 1);
    const otherLogin = await second.request('/login', 'POST', {password});
    const otherCookie = otherLogin.cookie.split(';')[0];
    assert.equal((await first.request('/password', 'POST', {currentPassword: password, newPassword: 'another-test-only-password'}, cookie)).status, 200);
    assert.equal((await second.request('/messages', 'GET', undefined, otherCookie)).status, 401);
    assert.equal((await second.request('/session', 'GET', undefined, cookie)).data.authenticated, false);
    assert.equal((await second.request('/login', 'POST', {password})).status, 401);
    const newLogin = await second.request('/login', 'POST', {password: 'another-test-only-password'});
    assert.equal(newLogin.status, 200);
    assert.equal((await first.request('/messages', 'GET', undefined, newLogin.cookie.split(';')[0])).data.length, 1);
    assert.equal((await first.request('/content')).data.profile.intro, 'Saved across server restarts');
    await first.request('/messages', 'POST', {name: 'Demo', email: 'demo@example.test', message: 'Rate limit check'});
    await first.request('/messages', 'POST', {name: 'Demo', email: 'demo@example.test', message: 'Rate limit check'});
    await second.request('/messages', 'POST', {name: 'Demo', email: 'demo@example.test', message: 'Rate limit check'});
    assert.equal((await second.request('/messages', 'POST', {name: 'Demo', email: 'demo@example.test', message: 'Rate limit check'})).status, 429);
    assert.equal((await first.request('/unknown')).status, 404);
  } finally { await first?.close(); await second?.close(); await pg?.close(); await cleanup(dir); }
});

test('Vercel refuses ephemeral SQLite when the hosted database is missing', async () => {
  await assert.rejects(openStorage({databaseUrl: '', vercel: true}), /DATABASE_URL/);
});
