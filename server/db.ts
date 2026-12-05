import defaults from './public-content.json' with {type: 'json'};

export type Row = Record<string, any>;
export interface Driver {
  query(sql: string, values?: (string | number)[]): Promise<Row[]>;
  close(): Promise<void>;
}

export class PortfolioStore {
  constructor(readonly driver: Driver, readonly postgres = false) {}
  private table(name: string) { return this.postgres ? `portfolio_${name}` : name; }

  async initialize() {
    const t = (name: string) => this.table(name);
    await this.driver.query(`CREATE TABLE IF NOT EXISTS ${t('content')} (id INTEGER PRIMARY KEY CHECK(id=1), profile TEXT NOT NULL, skills TEXT NOT NULL, projects TEXT NOT NULL)`);
    await this.driver.query(`CREATE TABLE IF NOT EXISTS ${t('owner')} (id INTEGER PRIMARY KEY CHECK(id=1), password TEXT NOT NULL, session_version INTEGER NOT NULL DEFAULT 1)`);
    if (this.postgres) {
      await this.driver.query(`ALTER TABLE ${t('owner')} ADD COLUMN IF NOT EXISTS session_version INTEGER NOT NULL DEFAULT 1`);
    } else if (!(await this.driver.query('PRAGMA table_info(owner)')).some(column => column.name === 'session_version')) {
      await this.driver.query('ALTER TABLE owner ADD COLUMN session_version INTEGER NOT NULL DEFAULT 1');
    }
    await this.driver.query(`CREATE TABLE IF NOT EXISTS ${t('messages')} (id ${this.postgres ? 'SERIAL PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT'}, name TEXT NOT NULL, email TEXT NOT NULL, message TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`);
    await this.driver.query(`CREATE TABLE IF NOT EXISTS ${t('sessions')} (sid TEXT PRIMARY KEY, data TEXT NOT NULL, expires_at BIGINT NOT NULL)`);
    await this.driver.query(`CREATE TABLE IF NOT EXISTS ${t('rate_limits')} (bucket TEXT PRIMARY KEY, hits INTEGER NOT NULL, expires_at BIGINT NOT NULL)`);
    await this.driver.query(`INSERT INTO ${t('content')} (id,profile,skills,projects) VALUES (1,$1,$2,$3) ON CONFLICT(id) DO NOTHING`, [JSON.stringify(defaults.profile), JSON.stringify(defaults.skills), JSON.stringify(defaults.projects)]);
  }

  async content() {
    const row = (await this.driver.query(`SELECT profile,skills,projects FROM ${this.table('content')} WHERE id=1`))[0];
    return {profile: JSON.parse(row.profile), skills: JSON.parse(row.skills), projects: JSON.parse(row.projects)};
  }
  async saveContent(content: {profile: unknown; skills: unknown; projects: unknown}) {
    await this.driver.query(`UPDATE ${this.table('content')} SET profile=$1,skills=$2,projects=$3 WHERE id=1`, [JSON.stringify(content.profile), JSON.stringify(content.skills), JSON.stringify(content.projects)]);
  }
  async owner() { return (await this.driver.query(`SELECT password,session_version FROM ${this.table('owner')} WHERE id=1`))[0]; }
  async createOwner(password: string) {
    return (await this.driver.query(`INSERT INTO ${this.table('owner')} (id,password) VALUES (1,$1) ON CONFLICT(id) DO NOTHING RETURNING id`, [password])).length > 0;
  }
  async changePassword(password: string, previous: string, version: number) {
    return (await this.driver.query(`UPDATE ${this.table('owner')} SET password=$1,session_version=session_version+1 WHERE id=1 AND password=$2 AND session_version=$3 RETURNING id`, [password, previous, version])).length > 0;
  }
  async messages() { return this.driver.query(`SELECT id,name,email,message,created_at FROM ${this.table('messages')} ORDER BY id DESC`); }
  async addMessage(message: {name: string; email: string; message: string}) {
    await this.driver.query(`INSERT INTO ${this.table('messages')} (name,email,message) VALUES ($1,$2,$3)`, [message.name, message.email, message.message]);
  }
  async getSession(sid: string) {
    const row = (await this.driver.query(`SELECT data FROM ${this.table('sessions')} WHERE sid=$1 AND expires_at>$2`, [sid, Date.now()]))[0];
    return row ? JSON.parse(row.data) : null;
  }
  async setSession(sid: string, data: unknown, expires: number) {
    await this.driver.query(`DELETE FROM ${this.table('sessions')} WHERE expires_at<=$1`, [Date.now()]);
    await this.driver.query(`INSERT INTO ${this.table('sessions')} (sid,data,expires_at) VALUES ($1,$2,$3) ON CONFLICT(sid) DO UPDATE SET data=excluded.data,expires_at=excluded.expires_at`, [sid, JSON.stringify(data), expires]);
  }
  async destroySession(sid: string) { await this.driver.query(`DELETE FROM ${this.table('sessions')} WHERE sid=$1`, [sid]); }
  async allowRequest(key: string, limit: number, duration: number) {
    const now = Date.now();
    const end = (Math.floor(now / duration) + 1) * duration;
    await this.driver.query(`DELETE FROM ${this.table('rate_limits')} WHERE expires_at<=$1`, [now]);
    const row = (await this.driver.query(`INSERT INTO ${this.table('rate_limits')} (bucket,hits,expires_at) VALUES ($1,1,$2) ON CONFLICT(bucket) DO UPDATE SET hits=${this.table('rate_limits')}.hits+1 RETURNING hits`, [`${key}:${end}`, end]))[0];
    return Number(row.hits) <= limit;
  }
  async close() { await this.driver.close(); }
}

export async function openStorage(options: {databaseUrl?: string; dataDir?: string; vercel?: boolean} = {}) {
  const databaseUrl = options.databaseUrl ?? process.env.DATABASE_URL;
  if (databaseUrl) {
    const {Pool} = await import('pg');
    const pool = new Pool({connectionString: databaseUrl, max: 3, connectionTimeoutMillis: 10_000, idleTimeoutMillis: 20_000, allowExitOnIdle: true});
    pool.on('error', () => console.error('Database connection interrupted.'));
    const store = new PortfolioStore({query: async (sql, values) => (await pool.query(sql, values)).rows, close: () => pool.end()}, true);
    const client = await pool.connect();
    let migrationError: unknown;
    try {
      // Serialize the first schema creation across simultaneous cold starts.
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(94735281)');
      await new PortfolioStore({query: async (sql, values) => (await client.query(sql, values)).rows, close: async () => {}}, true).initialize();
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      migrationError = error;
    } finally { client.release(); }
    if (migrationError) { await pool.end(); throw migrationError; }
    return store;
  }
  if (options.vercel ?? process.env.VERCEL === '1') throw new Error('Configure DATABASE_URL before deploying the portfolio.');
  const [{default: initSqlJs}, {default: fs}, {default: path}] = await Promise.all([import('sql.js'), import('node:fs'), import('node:path')]);
  const dir = path.resolve(options.dataDir ?? process.env.DATA_DIR ?? 'data');
  fs.mkdirSync(dir, {recursive: true});
  const file = path.join(dir, 'portfolio.sqlite');
  const SQL = await initSqlJs();
  const db = fs.existsSync(file) ? new SQL.Database(fs.readFileSync(file)) : new SQL.Database();
  if (fs.existsSync(file) && !fs.existsSync(path.join(dir, 'portfolio-before-hosting-migration.sqlite'))) fs.copyFileSync(file, path.join(dir, 'portfolio-before-hosting-migration.sqlite'));
  const store = new PortfolioStore({
    query: async (sql, values = []) => {
      const statement = db.prepare(sql);
      const result: Row[] = [];
      try { statement.bind(values); while (statement.step()) result.push(statement.getAsObject()); }
      finally { statement.free(); }
      if (!/^\s*(SELECT|PRAGMA)\b/i.test(sql)) {
        fs.writeFileSync(file + '.tmp', Buffer.from(db.export()));
        fs.renameSync(file + '.tmp', file);
      }
      return result;
    },
    close: async () => { db.close(); },
  });
  await store.initialize();
  return store;
}
