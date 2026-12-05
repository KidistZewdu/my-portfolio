import bcrypt from 'bcryptjs';
import { db, rows, save } from './db';
import { readHiddenPassword } from './readHiddenPassword';

if (rows('SELECT id FROM owner').length) {
  console.error('An owner account already exists. Sign in and use the Password tab to change its password.');
  process.exit(1);
}
try {
  const password = await readHiddenPassword('Choose an owner password (at least 12 characters; input is hidden): ');
  if (password.length < 12 || password.length > 200) throw new Error('Password must be 12 to 200 characters.');
  const confirmation = await readHiddenPassword('Confirm your owner password (input is hidden): ');
  if (password !== confirmation) throw new Error('Passwords do not match. Run setup again.');
  db.run('INSERT INTO owner VALUES (1,?)', [await bcrypt.hash(password,12)]);
  save();
  console.log('Owner account created. If the development server is already running, restart it before signing in.');
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Setup was cancelled.');
  process.exitCode = 1;
}
