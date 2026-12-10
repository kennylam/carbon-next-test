/**
 * Helpers the agent adapters share. Not an adapter: run-agent.mjs skips files
 * that start with an underscore.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** Runs a CLI to completion and collects its output. */
export function spawnCollect(cmd, args, { cwd, env, input }) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd, env });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) =>
      reject(e.code === 'ENOENT' ? new Error(`${cmd} is not on PATH`) : e)
    );
    child.on('close', (code) => resolve({ code, out, err }));
    child.stdin.end(input ?? undefined);
  });
}

/** Each line of NDJSON that parses; other lines are skipped. */
export function* events(out) {
  for (const line of out.split('\n')) {
    if (!line.trim()) continue;
    try {
      yield JSON.parse(line);
    } catch {}
  }
}

/** The run's work directory: run-agent.mjs points TMPDIR at <work>/tmp. */
export const workDir = (env) => path.dirname(env.TMPDIR ?? os.tmpdir());

/**
 * Keeps each turn's raw event stream in <work>/events/, so a failed or --keep
 * run can be checked against what the CLI really printed. Event formats of
 * these CLIs aren't documented as stable.
 */
export function saveEvents(env, name, out, err) {
  const dir = path.join(workDir(env), 'events');
  fs.mkdirSync(dir, { recursive: true });
  const n = fs.readdirSync(dir).filter((f) => f.startsWith(`${name}-`)).length;
  const base = path.join(dir, `${name}-${n + 1}`);
  fs.writeFileSync(`${base}.ndjson`, out);
  if (err) fs.writeFileSync(`${base}.stderr.txt`, err);
}

export const configDir = (options, envVar, fallback, env = process.env) =>
  path.resolve(
    options.configDir ?? env[envVar] ?? path.join(os.homedir(), fallback)
  );

/** The simulated user's reply, from a model that was asked for JSON only. */
export function parseUserReply(text) {
  const match = String(text ?? '').match(/\{[\s\S]*\}/);
  if (!match) throw new Error(`simulated user gave no JSON: ${text}`);
  const reply = JSON.parse(match[0]);
  if (typeof reply.message !== 'string' || typeof reply.done !== 'boolean')
    throw new Error(`simulated user gave the wrong shape: ${match[0]}`);
  return { message: reply.message, done: reply.done };
}

export const USER_REPLY_SCHEMA = {
  type: 'object',
  properties: { message: { type: 'string' }, done: { type: 'boolean' } },
  required: ['message', 'done'],
  additionalProperties: false,
};

export const USER_REPLY_INSTRUCTION =
  '\n\nReply with only a JSON object, no prose and no code fence: {"message": string, "done": boolean}.';
