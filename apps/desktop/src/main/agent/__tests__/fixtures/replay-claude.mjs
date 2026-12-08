// A stand-in for `claude -p` that replays a recorded transcript (claude-*.jsonl beside it), started as
// `node replay-claude.mjs <transcript> <log> ...claudeArgs`. Each line of a transcript is one step, in order:
//
//   {"agent": event}                          printed on stdout, as Claude Code writes its stream-json
//   {"studio": message}                       waits for the Studio's next line on stdin
//   {"call": "studio" | "permission",         POSTs a JSON-RPC request to the Studio's MCP server or its permission
//    "request": rpc, "response": rpc}         path (the URLs from --mcp-config), as Claude Code's MCP client does
//   {"hang": true}                            waits until the process is ended
//   {"resume": {"stderr": words, "exit": n}}  when started with --resume: writes `words` on stderr and exits with n,
//                                             as Claude Code does for a session it does not have; else nothing
//
// Started as `claude auth status --json`, it says it is signed in.
// A line starting with `//` is a comment. What the Studio did is appended to <log>, one JSON line each, for the test to
// compare with the transcript: `{"studio": message}` for each stdin line, `{"call", "response"}` for each MCP answer
// (`response` is the expected one in the transcript, compared there) and `{"signal"}` when the process is ended (not
// on Windows, where a kill runs no handler).
import { appendFileSync, readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';

const [transcript, log, ...args] = process.argv.slice(2);
if (args[0] === 'auth') {
  process.stdout.write(`${JSON.stringify({ loggedIn: true })}\n`);
  process.exit(0);
}
const note = (entry) => appendFileSync(log, `${JSON.stringify(entry)}\n`);
const steps = readFileSync(transcript, 'utf8')
  .split('\n')
  .filter((line) => line.trim() && !line.trimStart().startsWith('//'))
  .map((line) => JSON.parse(line));
const servers = JSON.parse(args[args.indexOf('--mcp-config') + 1]).mcpServers;
const urls = { studio: servers.open_motion_studio.url, permission: servers.open_motion_studio_permission.url };

for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    note({ signal });
    process.exit(143);
  });
}

const lines = [];
let wake = null;
createInterface({ input: process.stdin }).on('line', (line) => {
  lines.push(line);
  wake?.();
});
const next = () =>
  lines.length
    ? Promise.resolve(lines.shift())
    : new Promise((done) => {
        wake = () => {
          wake = null;
          done(lines.shift());
        };
      });

// The body of an MCP answer, given as JSON or as an event stream (the permission path streams when the client takes one).
const body = (text) => JSON.parse(text.startsWith('{') ? text : text.split('\n').find((line) => line.startsWith('data: ')).slice(6));

for (const step of steps) {
  if (step.resume) {
    if (args.includes('--resume')) {
      process.stderr.write(`${step.resume.stderr}\n`);
      process.exit(step.resume.exit);
    }
  } else if (step.agent) process.stdout.write(`${JSON.stringify(step.agent)}\n`);
  else if (step.studio) note({ studio: JSON.parse(await next()) });
  else if (step.call) {
    const response = await fetch(urls[step.call], {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify(step.request),
    });
    note({ call: step.call, status: response.status, response: body(await response.text()) });
  } else if (step.hang) await new Promise(() => setInterval(() => undefined, 60_000));
}
