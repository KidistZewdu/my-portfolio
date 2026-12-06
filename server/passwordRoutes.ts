import type {Express, RequestHandler} from 'express';
import bcrypt from 'bcryptjs';
import {z} from 'zod';
import type {PortfolioStore} from './db.js';

const passwordChange = z.object({currentPassword: z.string().min(1).max(200), newPassword: z.string().min(12).max(200)});

export function registerPasswordRoute(app: Express, database: PortfolioStore, auth: RequestHandler, limit: RequestHandler, production: boolean) {
  app.post('/api/password', auth, limit, async (req, res, next) => {
    const parsed = passwordChange.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({error: 'Enter your current password and a new password of 12 to 200 characters.'});
    try {
      const owner = await database.owner();
      if (!owner || !await bcrypt.compare(parsed.data.currentPassword, owner.password)) return res.status(401).json({error: 'The current password is incorrect.'});
      if (await bcrypt.compare(parsed.data.newPassword, owner.password)) return res.status(400).json({error: 'Choose a different new password.'});
      const password = await bcrypt.hash(parsed.data.newPassword, 12);
      if (!await database.changePassword(password, owner.password, owner.session_version)) return res.status(409).json({error: 'Your password was already changed. Please sign in again.'});
      // The database version invalidates every session, including other instances.
      await new Promise<void>((resolve, reject) => req.session.destroy(error => error ? reject(error) : resolve()));
      res.clearCookie('connect.sid', {path: '/', httpOnly: true, sameSite: 'strict', secure: production});
      res.json({ok: true});
    } catch (error) { next(error); }
  });
}
