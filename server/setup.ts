import 'dotenv/config';
import bcrypt from 'bcryptjs';
import {openStorage} from './db.js';
import {readHiddenPassword} from './readHiddenPassword.js';

let database: Awaited<ReturnType<typeof openStorage>> | undefined;
try {
  if (process.argv.includes('--hosted') && !process.env.DATABASE_URL) throw new Error('Set the private DATABASE_URL in .env before running hosted setup.');
  database = await openStorage();
  if (await database.owner()) throw new Error('An owner account already exists. Sign in and use the Password tab to change its password.');
  console.log(process.env.DATABASE_URL ? 'Creating the owner in the configured hosted database.' : 'Creating the owner in the local SQLite database.');
  const password = await readHiddenPassword('Choose an owner password (at least 12 characters; input is hidden): ');
  if (password.length < 12 || password.length > 200) throw new Error('Password must be 12 to 200 characters.');
  const confirmation = await readHiddenPassword('Confirm your owner password (input is hidden): ');
  if (password !== confirmation) throw new Error('Passwords do not match. Run setup again.');
  if (!await database.createOwner(await bcrypt.hash(password, 12))) throw new Error('An owner account already exists.');
  console.log('Owner account created. Sign in at /dashboard. Restart a running local server before signing in.');
} catch (error) {
  if (error instanceof Error && /owner|Password|password|cancelled|Set the private DATABASE_URL/i.test(error.message) && !/connection|authentication/i.test(error.message)) console.error(error.message);
  else console.error('Could not complete setup. Check your private database settings and connection, then try again.');
  process.exitCode = 1;
} finally { await database?.close(); }
