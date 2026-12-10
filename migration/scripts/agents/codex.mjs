/**
 * OpenAI Codex as the agent under test (`codex exec --json`, resumed turn by
 * turn with `codex exec resume`).
 *
 * Runs isolated from your own Codex setup: its own CODEX_HOME (so none of
 * your config.toml, AGENTS.md, skills or session history), and the skill in
 * <repo>/.agents/skills, where Codex finds repository skills. Set the home up
 * once and log in there, or set CODEX_API_KEY (CI):
 *
 *   CODEX_HOME=~/.codex-migration-test codex login
 *
 * Another directory: --agent-config <dir> or CARBON_AGENT_CODEX_HOME.
 *
 * Sandbox: workspace-write by default, with the run directory writable (the
 * worktree goes beside the app) and network on (npm install). If the sandbox
 * refuses git's own writes (worktree add), pass --permission-mode
 * danger-full-access; the run directory is throwaway either way.
 * --permission-mode takes a Codex sandbox mode.
 *
 * Cost: Codex reports tokens, not money, so `cost` is total tokens.
 * Checked against codex-cli 0.175.0 (flags from --help, event names from the
 * binary); no live run yet.
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  USER_REPLY_SCHEMA,
  configDir as dirFor,
  events,
  saveEvents,
  spawnCollect,
  workDir,
} from './_shared.mjs';

export const name = 'codex';
export const costUnit = 'tokens';

export const skillDir = (repo) => `${repo}/.agents/skills/carbon-v12-migration`;

export const configDir = (options = {}, env = process.env) =>
  dirFor(options, 'CARBON_AGENT_CODEX_HOME', '.codex-migration-test', env);

export function check(options = {}, env = process.env) {
  const dir = configDir(options, env);
  if (!env.CODEX_API_KEY && !fs.existsSync(path.join(dir, 'auth.json')))
    throw new Error(
      `Codex isn't logged in at ${dir}. Log in there once, or set CODEX_API_KEY:\n  CODEX_HOME=${dir} codex login`
    );
}

const childEnv = (env, options) => ({
  ...env,
  CODEX_HOME: configDir(options, env),
});

function sandboxArgs({ resume, mode, work }) {
  // `exec resume` has no --sandbox or --add-dir, so a resumed turn sets them as config.
  const args = resume ? ['-c', `sandbox_mode="${mode}"`] : ['--sandbox', mode];
  if (mode === 'workspace-write') {
    args.push('-c', 'sandbox_workspace_write.network_access=true');
    if (resume)
      args.push(
        '-c',
        `sandbox_workspace_write.writable_roots=${JSON.stringify([work])}`
      );
    else args.push('--add-dir', work);
  }
  return args;
}

function read(out) {
  let session;
  let text = '';
  let tokens = 0;
  let failure = null;
  const commands = [];
  const edits = [];
  for (const event of events(out)) {
    if (event.type === 'thread.started') session = event.thread_id;
    if (event.type === 'item.completed') {
      const item = event.item ?? {};
      if (item.type === 'agent_message') text = item.text ?? text;
      if (item.type === 'command_execution') commands.push(item.command);
      if (item.type === 'file_change')
        for (const c of item.changes ?? []) edits.push(c.path);
    }
    if (event.type === 'turn.completed') {
      const u = event.usage ?? {};
      tokens += (u.input_tokens ?? 0) + (u.output_tokens ?? 0);
    }
    if (event.type === 'turn.failed')
      failure = event.error?.message ?? 'turn failed';
    if (event.type === 'error') failure = event.message ?? 'error';
  }
  return { session, text, tokens, failure, commands, edits };
}

export async function turn({ cwd, env, message, session, options = {} }) {
  const mode = options.permissionMode ?? 'workspace-write';
  const args = [
    'exec',
    ...(session ? ['resume', session] : []),
    '--json',
    ...(session ? [] : ['-C', cwd]),
    ...sandboxArgs({ resume: !!session, mode, work: workDir(env) }),
    ...(options.model ? ['--model', options.model] : []),
    message,
  ];
  const { code, out, err } = await spawnCollect('codex', args, {
    cwd,
    env: childEnv(env, options),
  });
  saveEvents(env, name, out, err);
  const r = read(out);
  if (r.failure && !r.text) throw new Error(`agent failed: ${r.failure}`);
  if (code !== 0 && !r.text)
    throw new Error(`codex exited ${code}: ${err.slice(-1000)}`);
  return {
    text: r.text,
    session: r.session ?? session,
    commands: r.commands,
    edits: r.edits,
    cost: r.tokens,
  };
}

/** The simulated user: read-only sandbox, a JSON schema for the reply. */
export async function userTurn({ cwd, env, prompt, options = {} }) {
  const schema = path.join(workDir(env), 'user-reply.schema.json');
  fs.writeFileSync(schema, JSON.stringify(USER_REPLY_SCHEMA));
  const { code, out, err } = await spawnCollect(
    'codex',
    [
      'exec',
      '--json',
      '--ephemeral',
      '--skip-git-repo-check',
      '--sandbox',
      'read-only',
      '-C',
      cwd,
      '--output-schema',
      schema,
      ...(options.userModel ? ['--model', options.userModel] : []),
      '-',
    ],
    { cwd, env: childEnv(env, options), input: prompt }
  );
  const r = read(out);
  if (!r.text)
    throw new Error(
      `simulated user failed: ${r.failure ?? (err || out).slice(-1000)} (exit ${code})`
    );
  return { ...JSON.parse(r.text), cost: r.tokens };
}
