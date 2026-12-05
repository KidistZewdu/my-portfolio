import type { Express, RequestHandler } from 'express';
import type { MemoryStore } from 'express-session';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { db, rows, save } from './db';

const passwordChange = z.object({
  currentPassword: z.string().min(1).max(200),
  newPassword: z.string().min(12).max(200),
});

export function registerPasswordRoute(app: Express, sessions: MemoryStore, auth: RequestHandler) {
  app.post('/api/password', auth, async (req, res) => {
    const parsed = passwordChange.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({error:'Enter your current password and a new password of 12 to 200 characters.'});
    try {
      const owner = rows('SELECT password FROM owner WHERE id=1')[0];
      if (!owner || !await bcrypt.compare(parsed.data.currentPassword, owner.password)) {
        return res.status(401).json({error:'The current password is incorrect.'});
      }
      if (await bcrypt.compare(parsed.data.newPassword, owner.password)) {
        return res.status(400).json({error:'Choose a different new password.'});
      }
      const passwordHash = await bcrypt.hash(parsed.data.newPassword, 12);
      db.run('UPDATE owner SET password=? WHERE id=1', [passwordHash]);
      save();
      req.session.destroy(error => {
        if (error) return res.status(500).json({error:'Password changed. Please restart the server before signing in again.'});
        sessions.clear(error => {
          if (error) return res.status(500).json({error:'Password changed. Please restart the server before signing in again.'});
          res.clearCookie('connect.sid');
          res.json({ok:true});
        });
      });
    } catch {
      res.status(500).json({error:'Could not change the password. Please try again.'});
    }
  });
}
