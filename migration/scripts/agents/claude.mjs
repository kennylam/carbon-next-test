/**
 * Claude Code as the agent under test (`claude -p`, resumed turn by turn).
 *
 * Runs isolated from the machine's own Claude setup, as a consumer's agent
 * would be: its own config directory (CLAUDE_CONFIG_DIR, so none of your
 * CLAUDE.md, memory, hooks or plugins), project settings only (so the skill in
 * <repo>/.claude/skills is found), no MCP servers. Tools are limited to
 * --allowed-tools unless permissionMode is bypassPermissions.
 *
 * Not --bare: it ignores the login and needs an API key. Instead, set the
 * config directory up once and log in there (the harness never touches your
 * credentials):
 *
 *   CLAUDE_CONFIG_DIR=~/.claude-migration-test claude   # then /login, then exit
 *
 * Another directory: --agent-config <dir> or CARBON_AGENT_CLAUDE_CONFIG.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const name = 'claude';
export const costUnit = 'usd';

/** Installs the skill where Claude Code finds project skills. */
export const skillDir = (repo) => `${repo}/.claude/skills/carbon-v12-migration`;

const DEFAULT_TOOLS = [
  'Read',
  'Edit',
  'Write',
  'Glob',
  'Grep',
  'Skill',
  'Bash(node:*)',
  'Bash(npm:*)',
  'Bash(npx:*)',
  'Bash(git:*)',
  'Bash(ls:*)',
  'Bash(cat:*)',
  'Bash(head:*)',
  'Bash(find:*)',
];

export function configDir(options = {}, env = process.env) {
  return path.resolve(
    options.configDir ??
      env.CARBON_AGENT_CLAUDE_CONFIG ??
      path.join(os.homedir(), '.claude-migration-test')
  );
}

/** Fails early, with the setup command, when the config dir isn't set up. */
export function check(options = {}, env = process.env) {
  const dir = configDir(options, env);
  if (!fs.existsSync(dir))
    throw new Error(
      `No Claude config directory for the agent at ${dir}. Set it up once and log in there:\n  CLAUDE_CONFIG_DIR=${dir} claude   # then /login, then exit`
    );
}

/** A result event that is an error (e.g. "Not logged in") → its message. */
const resultError = (event) =>
  event?.is_error
    ? `${event.result ?? ''}${event.api_error ? ` (${event.api_error})` : ''}`
    : null;

export function run(args, { cwd, env, input, options }) {
  return new Promise((resolve, reject) => {
    const child = spawn('claude', args, {
      cwd,
      env: { ...env, CLAUDE_CONFIG_DIR: configDir(options, env) },
    });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, out, err }));
    if (input) child.stdin.end(input);
    else child.stdin.end();
  });
}

/**
 * One user message → the agent's reply.
 * @returns {{ text, session, commands: string[], edits: string[], cost }}
 */
export async function turn({ cwd, env, message, session, options = {} }) {
  const args = [
    '-p',
    message,
    '--setting-sources',
    'project',
    '--strict-mcp-config',
    '--output-format',
    'stream-json',
    '--verbose',
    '--permission-mode',
    options.permissionMode ?? 'acceptEdits',
    ...(options.permissionMode === 'bypassPermissions'
      ? []
      : ['--allowed-tools', (options.allowedTools ?? DEFAULT_TOOLS).join(' ')]),
    ...(options.model ? ['--model', options.model] : []),
    ...(session ? ['--resume', session] : []),
  ];
  const { code, out, err } = await run(args, { cwd, env, options });
  const commands = [];
  const edits = [];
  let text = '';
  let cost = 0;
  for (const line of out.split('\n')) {
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      continue;
    }
    if (event.session_id) session = event.session_id;
    if (event.type === 'assistant')
      for (const block of event.message?.content ?? []) {
        if (block.type !== 'tool_use') continue;
        if (block.name === 'Bash') commands.push(block.input.command);
        if (['Edit', 'Write', 'MultiEdit'].includes(block.name))
          edits.push(block.input.file_path);
      }
    if (event.type === 'result') {
      const error = resultError(event);
      if (error) throw new Error(`agent failed: ${error}`);
      text = event.result ?? '';
      cost = event.total_cost_usd ?? 0;
    }
  }
  if (code !== 0 && !text)
    throw new Error(`claude exited ${code}: ${err.slice(-1000)}`);
  return { text, session, commands, edits, cost };
}

/**
 * The simulated user: a model with no tools, given the persona and the
 * conversation so far, writes the user's next message (or ends it).
 */
export async function userTurn({ cwd, env, prompt, options = {} }) {
  const schema = {
    type: 'object',
    properties: {
      message: { type: 'string' },
      done: { type: 'boolean' },
    },
    required: ['message', 'done'],
  };
  const { code, out, err } = await run(
    [
      '-p',
      '--setting-sources',
      '',
      '--strict-mcp-config',
      '--tools',
      '',
      '--output-format',
      'json',
      '--json-schema',
      JSON.stringify(schema),
      ...(options.userModel ? ['--model', options.userModel] : []),
    ],
    { cwd, env, input: prompt, options }
  );
  let result = null;
  try {
    result = JSON.parse(out);
  } catch {}
  const error =
    resultError(result) ??
    (code !== 0 ? err.slice(-1000) || out.slice(-1000) : null);
  if (error) throw new Error(`simulated user failed: ${error}`);
  const reply = result.structured_output ?? JSON.parse(result.result);
  return { ...reply, cost: result.total_cost_usd ?? 0 };
}
