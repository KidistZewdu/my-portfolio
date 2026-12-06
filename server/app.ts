import express, {type RequestHandler} from 'express';
import session from 'express-session';
import bcrypt from 'bcryptjs';
import {createHmac} from 'node:crypto';
import {z} from 'zod';
import {openStorage, type PortfolioStore} from './db.js';
import {DatabaseSessions} from './sessionStore.js';
import {registerPasswordRoute} from './passwordRoutes.js';

declare module 'express-session' { interface SessionData { ownerVersion?: number; } }

export function createApplication(database: PortfolioStore, options: {secret: string; production?: boolean; appOrigin?: string}) {
  if (options.secret.length < 32 || options.secret.startsWith('replace-with')) throw new Error('Configure a unique SESSION_SECRET of at least 32 characters.');
  const app = express();
  const production = options.production ?? false;
  const asyncRoute = (handler: RequestHandler): RequestHandler => (req, res, next) => { Promise.resolve(handler(req, res, next)).catch(next); };
  app.disable('x-powered-by');
  if (production) app.set('trust proxy', 1);
  app.use((_req, res, next) => { res.set({'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'}); next(); });
  app.use((req, res, next) => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      const origin = req.get('origin');
      const allowed = production
        ? [options.appOrigin, `https://${req.get('host')}`]
        : ['http://localhost:5175', 'http://127.0.0.1:5175', 'http://localhost:3002', 'http://127.0.0.1:3002', options.appOrigin];
      if ((origin && !allowed.includes(origin)) || req.get('sec-fetch-site') === 'cross-site') return res.status(403).json({error: 'Invalid origin'});
      if (!req.is('application/json')) return res.status(415).json({error: 'Send a JSON request.'});
    }
    next();
  });
  app.use(express.json({limit: '100kb'}));
  app.use(session({secret: options.secret, store: new DatabaseSessions(database), resave: false, saveUninitialized: false,
    cookie: {httpOnly: true, sameSite: 'strict', secure: production, maxAge: 8 * 60 * 60 * 1000}}));
  const ownerForSession = async (req: express.Request) => {
    if (!req.session.ownerVersion) return false;
    const owner = await database.owner();
    return !!owner && owner.session_version === req.session.ownerVersion;
  };
  const auth = asyncRoute(async (req, res, next) => {
    if (!await ownerForSession(req)) return res.status(401).json({error: 'Please sign in'});
    next();
  });
  const limit = (category: string, count: number): RequestHandler => asyncRoute(async (req, res, next) => {
    const key = createHmac('sha256', options.secret).update(`${category}:${req.ip}`).digest('hex');
    if (!await database.allowRequest(key, count, 15 * 60 * 1000)) return res.status(429).json({error: 'Too many requests. Please try again in 15 minutes.'});
    next();
  });

  const text = z.string().trim().min(1).max(2000);
  const contentSchema = z.object({profile: z.object({headline: text, intro: text, about: text, direction: text}), skills: z.array(z.string().trim().min(1).max(60)).max(50), projects: z.array(z.object({name: z.string().trim().min(1).max(100), category: z.string().trim().min(1).max(100), description: text})).max(30)});
  app.get('/api/content', asyncRoute(async (_req, res) => { res.json(await database.content()); }));
  app.get('/api/session', asyncRoute(async (req, res) => { res.json({authenticated: await ownerForSession(req), setup: !!await database.owner()}); }));
  app.post('/api/login', limit('login', 10), asyncRoute(async (req, res) => {
    const owner = await database.owner();
    if (typeof req.body?.password !== 'string' || req.body.password.length > 200 || !owner || !await bcrypt.compare(req.body.password, owner.password)) return res.status(401).json({error: 'Invalid password'});
    await new Promise<void>((resolve, reject) => req.session.regenerate(error => error ? reject(error) : resolve()));
    req.session.ownerVersion = owner.session_version;
    await new Promise<void>((resolve, reject) => req.session.save(error => error ? reject(error) : resolve()));
    res.json({ok: true});
  }));
  app.post('/api/logout', auth, asyncRoute(async (req, res) => {
    await new Promise<void>((resolve, reject) => req.session.destroy(error => error ? reject(error) : resolve()));
    res.clearCookie('connect.sid', {path: '/', httpOnly: true, sameSite: 'strict', secure: production});
    res.json({ok: true});
  }));
  app.put('/api/content', auth, asyncRoute(async (req, res) => {
    const parsed = contentSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({error: 'Please complete every field and check its length.'});
    await database.saveContent(parsed.data);
    res.json({ok: true});
  }));
  app.post('/api/messages', limit('contact', 5), asyncRoute(async (req, res) => {
    const parsed = z.object({name: z.string().trim().min(1).max(100), email: z.string().trim().email().max(254), message: z.string().trim().min(1).max(5000)}).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({error: 'Please provide a name, valid email, and message.'});
    await database.addMessage(parsed.data);
    res.status(201).json({ok: true});
  }));
  app.get('/api/messages', auth, asyncRoute(async (_req, res) => { res.json(await database.messages()); }));
  registerPasswordRoute(app, database, auth, limit('password', 10), production);
  app.use((_req, res) => { res.status(404).json({error: 'Not found'}); });
  app.use((error: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (res.headersSent) return;
    const status = error?.type === 'entity.too.large' ? 413 : error?.type === 'entity.parse.failed' ? 400 : 503;
    res.status(status).json({error: status === 413 ? 'The request is too large.' : status === 400 ? 'Invalid JSON request.' : 'The service is temporarily unavailable. Please try again.'});
  });
  return app;
}

let application: Promise<express.Express> | undefined;
export function getApplication() {
  application ??= (async () => {
    const secret = process.env.SESSION_SECRET ?? '';
    if (secret.length < 32 || secret.startsWith('replace-with')) throw new Error('Configure SESSION_SECRET before starting the portfolio.');
    return createApplication(await openStorage(), {secret, production: process.env.VERCEL === '1' || process.env.NODE_ENV === 'production', appOrigin: process.env.APP_ORIGIN});
  })().catch(error => { application = undefined; throw error; });
  return application;
}
