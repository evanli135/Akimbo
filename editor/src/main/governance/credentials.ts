// Where the node agents' Claude credentials come from.
//
// Never stored in the project or the repo: the key lives in the user's home
// directory (~/.config/akimbo/credentials.json, mode 600), or in the
// environment. Order (first match wins):
//
//   1. ANTHROPIC_API_KEY / ANTHROPIC_AUTH_TOKEN in the environment
//   2. ~/.config/akimbo/credentials.json  { "anthropicApiKey": "sk-ant-..." }
//      (written by the Ship panel's "Save key")
//   3. an `ant auth login` profile (~/.config/anthropic), which the SDK reads itself

import Anthropic from '@anthropic-ai/sdk';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { homedir } from 'os';
import { dirname, join } from 'path';

export type CredentialSource = 'env' | 'akimbo' | 'ant-profile' | 'none';

export const CREDENTIALS_FILE = join(homedir(), '.config', 'akimbo', 'credentials.json');

function savedKey(): string | null {
  try {
    const k = JSON.parse(readFileSync(CREDENTIALS_FILE, 'utf8')).anthropicApiKey;
    return typeof k === 'string' && k.trim() ? k.trim() : null;
  } catch {
    return null;
  }
}

export function credentialSource(): CredentialSource {
  if (process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN) return 'env';
  if (savedKey()) return 'akimbo';
  if (existsSync(join(homedir(), '.config', 'anthropic'))) return 'ant-profile';
  return 'none';
}

/** A client using the first credential found, or null when there is none. */
export function makeClient(): Anthropic | null {
  const source = credentialSource();
  if (source === 'none') return null;
  // The SDK resolves env vars and `ant` profiles itself; a saved key is passed explicitly.
  return source === 'akimbo' ? new Anthropic({ apiKey: savedKey() }) : new Anthropic();
}

/** Check a key against the API (a free models lookup), then save it with owner-only permissions. */
export async function saveKey(key: string, model: string): Promise<void> {
  const k = key.trim();
  if (!k.startsWith('sk-ant-')) throw new Error('That does not look like an Anthropic API key (they start with sk-ant-).');
  try {
    await new Anthropic({ apiKey: k }).models.retrieve(model);
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) throw new Error('Anthropic rejected that key.');
    if (e instanceof Anthropic.PermissionDeniedError) throw new Error(`That key can't use ${model}.`);
    if (e instanceof Anthropic.APIConnectionError) throw new Error('Could not reach the Anthropic API to check the key.');
    throw e;
  }
  mkdirSync(dirname(CREDENTIALS_FILE), { recursive: true, mode: 0o700 });
  writeFileSync(CREDENTIALS_FILE, `${JSON.stringify({ anthropicApiKey: k }, null, 2)}\n`, { mode: 0o600 });
  chmodSync(CREDENTIALS_FILE, 0o600);
}
