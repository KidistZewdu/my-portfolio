import type {IncomingMessage, ServerResponse} from 'node:http';
import {getApplication} from '../server/app.js';

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  try { (await getApplication())(req, res); }
  catch {
    res.statusCode = 503;
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify({error: 'The portfolio service is not configured yet. Please try again later.'}));
  }
}
