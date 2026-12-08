// A stand-in for `codex app-server`. Started with a transcript (`codex-*.jsonl`) as its first argument, it replays it;
// started without one, it answers every request with the arguments it was started with.
//
// A transcript is one message a line, as Codex and the Studio write them, each under who wrote it:
// - `{"codex": …}` is written to the Studio as it stands;
// - `{"studio": …}` waits for the Studio's next message, which must equal it, else the stand-in exits saying both
//   (the Studio's notice then reads "Codex stopped. Step n of …: the Studio sent …");
// - `{"pause": ms}` waits, so what follows arrives on its own, after the Studio has dealt with what came before;
// - a line starting `//` is a comment.
// The test's own request `fixture/received` is answered, once the transcript is spent or waits on the Studio, with
// every message the Studio sent and how many transcript lines are left.
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { createInterface } from 'node:readline';

const out = (message) => process.stdout.write(`${JSON.stringify(message)}\n`);
const [transcript] = process.argv.slice(2);

if (!transcript?.endsWith('.jsonl')) {
  for await (const line of createInterface({ input: process.stdin })) {
    const message = JSON.parse(line);
    if (message.id !== undefined) out({ id: message.id, result: { argv: process.argv.slice(2) } });
  }
} else {
  const steps = readFileSync(transcript, 'utf8')
    .split('\n')
    .filter((line) => line.trim() && !line.trimStart().startsWith('//'))
    .map((line) => JSON.parse(line));
  const received = [];
  const inbox = [];
  let waiting = null;
  let asked = null;
  let at = 0;
  const report = () => {
    if (asked === null) return;
    out({ id: asked, result: { received, left: steps.length - at } });
    asked = null;
  };
  createInterface({ input: process.stdin }).on('line', (line) => {
    const message = JSON.parse(line);
    if (message.method === 'fixture/received') {
      asked = message.id;
      if (waiting || at >= steps.length) report();
      return;
    }
    received.push(message);
    if (waiting) {
      const take = waiting;
      waiting = null;
      take(message);
    } else inbox.push(message);
  });
  const next = () => (inbox.length ? Promise.resolve(inbox.shift()) : new Promise((take) => ((waiting = take), report())));
  for (; at < steps.length; at++) {
    const step = steps[at];
    if (step.codex) out(step.codex);
    else if (step.pause) await new Promise((done) => setTimeout(done, step.pause));
    else if (step.studio) {
      const got = await next();
      if (!isDeepStrictEqual(got, step.studio)) {
        const said = `Step ${at + 1} of ${basename(transcript)}: the Studio sent ${JSON.stringify(got)}, not ${JSON.stringify(step.studio)}`;
        process.stderr.write(`${said}\n`, () => process.exit(1));
        await new Promise(() => undefined);
      }
    }
  }
  report();
}
