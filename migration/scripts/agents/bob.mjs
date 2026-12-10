/**
 * IBM Bob as the agent under test (`bob run --format stream-json`).
 * Unattended runs only (--unattended): resuming a Bob session turn by turn is
 * not wired up, and Bob has no structured-output mode for the simulated user.
 * For an attended run, a later change can pass --user-agent claude.
 *
 * Runs isolated from your own Bob setup: a private HOME per run with a seeded
 * ~/.bob (licence consent, the app trusted, no MCP servers), as Carbon
 * Monitor's container does, and the skill in <repo>/.bob/skills, where Bob
 * finds skills (it resolves them from the working directory). The npm cache
 * stays your own, so installs aren't cold.
 *
 * Needs BOB_API_KEY: an Inference-scope key from the Bob web portal (browser
 * sign-in can't run unattended). Set BOB_TEAM_ID only for a general-type key;
 * with an Inference key it breaks the run. BOB_MAX_COST and BOB_MAX_TURNS cap
 * a run (Bobcoins, turns).
 *
 * Cost: Bobcoins, from the result record's stats.session_costs.
 *
 * Event format from Carbon Monitor's src/agents/bob.js (Bob 2.0–2.1):
 * `message` (role, content, isReasoning), `tool_use` (tool_id, tool_name,
 * parameters), `tool_result`, `error`, `result` (status, stats, last_message).
 * Bob's tool names for shell and file edits aren't confirmed yet, so commands
 * are any tool_use with a `command` parameter and edits any write-like tool
 * with a path. Check against <work>/events/bob-1.ndjson after a first run.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { events, saveEvents, spawnCollect, workDir } from './_shared.mjs';

export const name = 'bob';
export const costUnit = 'bobcoins';

export const skillDir = (repo) => `${repo}/.bob/skills/carbon-v12-migration`;

export function check(options = {}, env = process.env) {
  if (!env.BOB_API_KEY)
    throw new Error(
      'Set BOB_API_KEY (an Inference-scope key from the Bob web portal).'
    );
}

// Bob prints this as its own piece when a long answer continues; it isn't model output.
const CONTINUATION =
  /\n*_\[Continuing response due to length limit\.\.\.\]_\n*/g;
const EDIT_TOOL = /write|edit|replace|diff|insert|create|delete|patch/i;

function seedHome(env, cwd) {
  const home = path.join(workDir(env), 'bob-home');
  const bob = path.join(home, '.bob');
  fs.mkdirSync(path.join(bob, 'settings'), { recursive: true });
  const write = (rel, data) =>
    fs.writeFileSync(path.join(bob, rel), `${JSON.stringify(data)}\n`);
  write('settings.json', {
    ibm: { licenseConsent: true, isNotFirstTime: true },
  });
  write('settings/settings.json', { tasks: { retentionDays: 1 } });
  write('settings/mcp.json', { mcpServers: {} });
  const trusted = { [cwd]: true, [path.dirname(cwd)]: true };
  trusted[fs.realpathSync(cwd)] = true;
  write('trustedFolders.json', trusted);
  return home;
}

function args(message, options, env) {
  const a = ['run', '--format', 'stream-json', '--trust', '--accept-license'];
  if (env.BOB_TEAM_ID) a.push('--team-id', env.BOB_TEAM_ID);
  const maxCost = Number(options.maxCost ?? env.BOB_MAX_COST ?? 0);
  const maxTurns = Number(options.maxTurns ?? env.BOB_MAX_TURNS ?? 0);
  if (maxCost > 0) a.push('--max-cost', String(maxCost));
  if (maxTurns > 0) a.push('--max-turns', String(maxTurns));
  a.push(message);
  return a;
}

const textOf = (content) =>
  typeof content === 'string'
    ? content
    : Array.isArray(content)
      ? content
          .map((c) => (typeof c === 'string' ? c : (c?.text ?? '')))
          .join('')
      : (content?.text ?? '');

function read(out) {
  let text = '';
  let result = null;
  let completion = null;
  const errors = [];
  const commands = [];
  const edits = [];
  for (const event of events(out)) {
    if (
      event.type === 'message' &&
      event.role === 'assistant' &&
      event.isReasoning !== true
    )
      // Bob streams token-sized pieces with no message id: join them.
      text += textOf(event.content);
    if (event.type === 'tool_use') {
      const p = event.parameters ?? {};
      if (text && !text.endsWith('\n\n')) text += '\n\n';
      if (event.tool_name === 'attempt_completion' && p.result != null)
        completion = String(p.result);
      if (typeof p.command === 'string') commands.push(p.command);
      const file = p.path ?? p.file_path ?? p.absolute_path ?? p.target_file;
      if (EDIT_TOOL.test(event.tool_name ?? '') && typeof file === 'string')
        edits.push(file);
    }
    if (event.type === 'error' && (event.severity ?? 'error') === 'error')
      errors.push(event.message);
    if (event.type === 'result') result = event;
  }
  text = text.replace(CONTINUATION, '\n').trim();
  if (completion) text += `${text ? '\n\n' : ''}${completion}`;
  return { text, result, errors, commands, edits };
}

export async function turn({ cwd, env, message, session, options = {} }) {
  if (session)
    throw new Error(
      'The bob adapter runs unattended only (one turn). Pass --unattended.'
    );
  const home = seedHome(env, cwd);
  const childEnv = {
    ...env,
    HOME: home,
    npm_config_cache: env.npm_config_cache ?? path.join(os.homedir(), '.npm'),
  };
  const { code, out, err } = await spawnCollect(
    'bob',
    args(message, options, env),
    { cwd, env: childEnv }
  );
  saveEvents(env, name, out, err);
  const r = read(out);
  const status = r.result?.status;
  if (status === 'error' && !r.text)
    throw new Error(`agent failed: ${r.errors.join('; ') || 'error result'}`);
  if (code !== 0 && !r.text)
    throw new Error(
      `bob exited ${code}: ${r.errors.join('; ') || err.slice(-1000)}`
    );
  return {
    text: r.text,
    session: r.result?.stats?.task_id ?? `bob-${Date.now()}`,
    commands: r.commands,
    edits: r.edits,
    cost: Number(r.result?.stats?.session_costs ?? 0),
  };
}

export async function userTurn() {
  throw new Error('The bob adapter has no simulated user. Pass --unattended.');
}
