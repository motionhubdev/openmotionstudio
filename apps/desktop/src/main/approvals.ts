// What "for this session" allows on each kind of card an agent puts to the person (ADR 0062): one scope a kind, kept by
// the Studio's asker in workspace.ts, and the words its arrow's item says. Every card that asks leave for the agent to
// act offers once, its scope for the session, or deny; only a click that may send, pay or delete and a site on this
// computer or its network are asked each time.

import { isIP } from 'node:net';
import type { Approval, ApprovalAnswer } from '../shared/api';

/** Every command beyond a sandbox, or with none, of whichever agent. */
export const COMMANDS = 'commands';
export const COMMANDS_LABEL = 'Allow all commands for this session';

/** Every change to files outside the project. */
export const OUTSIDE_EDITS = 'outside-edits';
export const OUTSIDE_EDITS_LABEL = 'Allow changes outside the project for this session';

/** One tool: an agent's own (`tool:WebFetch`) or one of the person's MCP servers' (`mcp:<server>/<tool>`). */
export const toolScope = (name: string) => `tool:${name}`;
export const mcpScope = (server: string, tool: string) => `mcp:${server}/${tool}`;
export const TOOL_LABEL = 'Allow this tool for this session';

/** Files fetched from one site into media/. */
export const downloadScope = (site: string) => `download:${site}`;
export const DOWNLOAD_LABEL = 'Allow downloads from this site for this session';

/** Pages of one site in the built-in browser. */
export const browseScope = (site: string) => `browse:${site}`;
export const BROWSE_LABEL = 'Allow this site for this session';

/** Repositories cloned for the agent to read. */
export const CLONE = 'clone';
export const CLONE_LABEL = 'Allow cloning repositories for this session';

type Ask = (asked: Omit<Approval, 'id'>) => Promise<ApprovalAnswer>;

/**
 * `ask` through what the person allowed for the session: a card whose scope is in `allowed` is answered `once` without
 * being put; one answered `session` keeps its scope there. A card without a scope is always put.
 */
export function keeping(allowed: Set<string>, ask: Ask): Ask {
  return async (asked) => {
    if (asked.scope && allowed.has(asked.scope)) return 'once';
    const answer = await ask(asked);
    if (answer === 'session' && asked.scope) allowed.add(asked.scope);
    return answer;
  };
}

/** A card's scope and what its arrow's item says. */
export const forSession = (scope: string, label: string): Pick<Approval, 'scope' | 'labels'> => ({ scope, labels: { session: label } });

/** Second-level labels under a country's domain that are not a site of their own (co.uk, com.cn). */
const SHARED = new Set(['co', 'com', 'net', 'org', 'gov', 'edu', 'ac', 'or', 'ne', 'go', 'gob', 'nic', 'mil']);

/** The site a host belongs to, as the person is asked about it: its registered domain, or the address itself. */
export function siteOf(host: string): string {
  const bare = host.replace(/^\[|\]$/g, '').toLowerCase().replace(/\.$/, '');
  if (isIP(bare) || !bare.includes('.')) return bare;
  const labels = bare.split('.');
  const [second = '', top = ''] = labels.slice(-2);
  return labels.slice(top.length === 2 && SHARED.has(second) ? -3 : -2).join('.');
}
