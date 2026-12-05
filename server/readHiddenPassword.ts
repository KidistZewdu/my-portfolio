import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { stdin, stdout } from 'node:process';

export async function readHiddenPassword(prompt: string): Promise<string> {
  if (!stdin.isTTY || !stdout.isTTY) {
    throw new Error('Please run setup directly in an interactive terminal.');
  }
  const quiet = new Writable({write(_chunk, _encoding, done) { done(); }});
  const reader = createInterface({input:stdin, output:quiet, terminal:true});
  const controller = new AbortController();
  reader.once('SIGINT', () => controller.abort());
  stdout.write(prompt);
  try {
    return await reader.question('', {signal:controller.signal});
  } finally {
    reader.close();
    quiet.end();
    stdout.write('\n');
  }
}
