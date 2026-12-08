// A stand-in for `codex app-server`: answers every request with the arguments it was started with.
import { createInterface } from 'node:readline';

for await (const line of createInterface({ input: process.stdin })) {
  const message = JSON.parse(line);
  if (message.id !== undefined) process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id: message.id, result: { argv: process.argv.slice(2) } })}\n`);
}
