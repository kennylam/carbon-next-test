/**
 * Cursor's agent CLI as the agent under test (`cursor-agent -p`, resumed turn
 * by turn with --resume).
 *
 * Runs isolated from your own Cursor setup: its own CURSOR_CONFIG_DIR and
 * CURSOR_DATA_DIR (so none of your CLI config, rules or chat history), and
 * the skill in <repo>/.cursor/skills. Set CURSOR_API_KEY (CI), or log in once
 * in the isolated config directory:
 *
 *   CURSOR_CONFIG_DIR=~/.cursor-migration-test cursor-agent login
 *
 * Another directory: --agent-config <dir> or CARBON_AGENT_CURSOR_CONFIG.
 * Not isolated: user-level skills Cursor also reads outside its own
 * directory (it knows .claude/skills and .agents/skills), unverified.
 *
 * Commands run with --force and --trust. --permission-mode takes a Cursor
 * sandbox mode (enabled or disabled); unset leaves Cursor's own default,
 * which must allow network for npm install.
 *
 * Cost: Cursor reports tokens (when it reports usage), so `cost` is total
 * tokens. Checked against cursor-agent 2026.05.16 (flags from --help, event
 * shapes from its bundle); no live run yet.
 */
import fs from 'node:fs';
import {
  USER_REPLY_INSTRUCTION,
  configDir as dirFor,
  events,
  parseUserReply,
  saveEvents,
  spawnCollect,
} from './_shared.mjs';

export const name = 'cursor';
export const costUnit = 'tokens';

export const skillDir = (repo) => `${repo}/.cursor/skills/carbon-v12-migration`;

export const configDir = (options = {}, env = process.env) =>
  dirFor(options, 'CARBON_AGENT_CURSOR_CONFIG', '.cursor-migration-test', env);

export function check(options = {}, env = process.env) {
  const dir = configDir(options, env);
  if (!env.CURSOR_API_KEY && !fs.existsSync(dir))
    throw new Error(
      `No Cursor config directory at ${dir}. Set CURSOR_API_KEY, or log in there once:\n  CURSOR_CONFIG_DIR=${dir} cursor-agent login`
    );
}

const childEnv = (env, options) => {
  const dir = configDir(options, env);
  return { ...env, CURSOR_CONFIG_DIR: dir, CURSOR_DATA_DIR: dir };
};

const binary = (env) => env.CARBON_AGENT_CURSOR_BIN ?? 'cursor-agent';

const tokensOf = (usage = {}) =>
  (usage.inputTokens ?? usage.input_tokens ?? 0) +
  (usage.outputTokens ?? usage.output_tokens ?? 0);

function read(out) {
  let session;
  let result = null;
  const texts = [];
  const commands = [];
  const edits = [];
  for (const event of events(out)) {
    if (event.session_id) session = event.session_id;
    if (event.type === 'assistant')
      for (const block of event.message?.content ?? [])
        if (block.type === 'text') texts.push(block.text);
    // Each call is reported started and completed; count it once.
    if (event.type === 'tool_call' && event.subtype === 'started')
      for (const [kind, call] of Object.entries(event.tool_call ?? {})) {
        const args = call?.args ?? {};
        if (kind === 'shellToolCall' && args.command)
          commands.push(args.command);
        if (/^(edit|write|delete)ToolCall$/.test(kind)) {
          const file = args.path ?? args.filePath ?? args.file_path;
          if (file) edits.push(file);
        }
      }
    if (event.type === 'result') result = event;
  }
  return {
    session,
    result,
    text: result?.result ?? texts.join('\n\n'),
    commands,
    edits,
  };
}

export async function turn({ cwd, env, message, session, options = {} }) {
  const args = [
    '-p',
    '--output-format',
    'stream-json',
    '--force',
    '--trust',
    '--workspace',
    cwd,
    ...(options.permissionMode ? ['--sandbox', options.permissionMode] : []),
    ...(options.model ? ['--model', options.model] : []),
    ...(session ? ['--resume', session] : []),
    message,
  ];
  const { code, out, err } = await spawnCollect(binary(env), args, {
    cwd,
    env: childEnv(env, options),
  });
  saveEvents(env, name, out, err);
  const r = read(out);
  if (r.result?.is_error)
    throw new Error(`agent failed: ${r.result.result ?? 'error result'}`);
  if (code !== 0 && !r.result)
    throw new Error(`cursor-agent exited ${code}: ${err.slice(-1000)}`);
  return {
    text: r.text,
    session: r.session ?? session,
    commands: r.commands,
    edits: r.edits,
    cost: tokensOf(r.result?.usage),
  };
}

/** The simulated user: ask mode (read-only), asked for JSON only. */
export async function userTurn({ cwd, env, prompt, options = {} }) {
  const { code, out, err } = await spawnCollect(
    binary(env),
    [
      '-p',
      '--output-format',
      'json',
      '--mode',
      'ask',
      '--trust',
      '--workspace',
      cwd,
      ...(options.userModel ? ['--model', options.userModel] : []),
      prompt + USER_REPLY_INSTRUCTION,
    ],
    { cwd, env: childEnv(env, options) }
  );
  let result = null;
  try {
    result = JSON.parse(out);
  } catch {}
  if (!result || result.is_error)
    throw new Error(
      `simulated user failed: ${result?.result ?? (err || out).slice(-1000)} (exit ${code})`
    );
  return { ...parseUserReply(result.result), cost: tokensOf(result.usage) };
}
