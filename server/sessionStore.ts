import session from 'express-session';
import type {PortfolioStore} from './db.js';

export class DatabaseSessions extends session.Store {
  constructor(private database: PortfolioStore) { super(); }
  get(sid: string, callback: (error: any, session?: session.SessionData | null) => void) {
    this.database.getSession(sid).then(data => callback(null, data), callback);
  }
  set(sid: string, data: session.SessionData, callback?: (error?: any) => void) {
    const expiry = data.cookie.expires ? new Date(data.cookie.expires).getTime() : Date.now() + 8 * 60 * 60 * 1000;
    this.database.setSession(sid, data, expiry).then(() => callback?.(), error => callback?.(error));
  }
  destroy(sid: string, callback?: (error?: any) => void) {
    this.database.destroySession(sid).then(() => callback?.(), error => callback?.(error));
  }
}
