// Google sign-in (OAuth 2.0 for installed apps, PKCE) and Drive's app folder.
// The app only asks for drive.appdata: a folder of its own in the user's Drive,
// hidden from them and from other apps; it cannot see any other file.
// Sign-in opens the system browser; Google sends it back to a one-shot server
// on 127.0.0.1 run by the native shell (src-tauri/src/oauth.rs).

import { getMeta, setMeta } from '../db/db';
import type { RemoteFile, RemoteStore } from './engine';
import { clientToUse, ownClient, type GoogleClient } from './client';
import { tx } from '../i18n';

export const SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';

interface Tokens {
  refresh: string;
  access: string;
  /** ms */
  expiresAt: number;
  email?: string;
}

/** Whether this build can sign in without the user making a client. */
export const hasBuiltIn = () => !!__GOOGLE_CLIENT__;
const stored = () => getMeta<GoogleClient | null>('gdrive.client', null);
const getClient = async () => clientToUse(await stored(), __GOOGLE_CLIENT__);
/** The client the user made themselves, if they use one. */
export const getOwnClient = async () => ownClient(await stored(), __GOOGLE_CLIENT__);
export const setOwnClient = (c: GoogleClient | null) => setMeta('gdrive.client', c);
const getTokens = () => getMeta<Tokens | null>('gdrive.tokens', null);
const setTokens = (t: Tokens | null) => setMeta('gdrive.tokens', t);

export async function signedInAs(): Promise<string | null> {
  const t = await getTokens();
  return t ? t.email || tx('Google 帳號') : null;
}

export async function signOut(): Promise<void> {
  await setTokens(null);
}

const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const random = (n: number) => b64url(crypto.getRandomValues(new Uint8Array(n)));

async function tokenRequest(form: Record<string, string>): Promise<Record<string, unknown>> {
  const { invoke } = await import('@tauri-apps/api/core');
  const body = await invoke<string>('google_token', { form: Object.entries(form) });
  const json = JSON.parse(body) as Record<string, unknown>;
  if (json.error) throw new Error(tx('Google：{0}', String(json.error_description || json.error)));
  return json;
}

/** Sign in in the browser, with the user's own client or the built-in one; resolves once Google has sent the browser back. */
export async function signIn(own: GoogleClient | null): Promise<string> {
  const client = own ?? __GOOGLE_CLIENT__;
  if (!client?.clientId) throw new Error(tx('請先填入用戶端 ID。'));
  const { invoke } = await import('@tauri-apps/api/core');
  const { listen } = await import('@tauri-apps/api/event');
  const { openUrl } = await import('@tauri-apps/plugin-opener');
  const verifier = random(48);
  const challenge = b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
  const state = random(16);
  const port = await invoke<number>('oauth_listen');
  const redirect = `http://127.0.0.1:${port}`;
  const query = new Promise<string>((resolve, reject) => {
    let un: (() => void) | undefined;
    const timer = setTimeout(() => {
      un?.();
      reject(new Error(tx('登入逾時，請再試一次。')));
    }, 10 * 60_000);
    void listen<string>('oauth-redirect', (e) => {
      clearTimeout(timer);
      un?.();
      resolve(e.payload);
    }).then((u) => (un = u));
  });
  const url = new URL(AUTH_URL);
  url.search = new URLSearchParams({
    client_id: client.clientId,
    redirect_uri: redirect,
    response_type: 'code',
    scope: `${SCOPE} openid email`,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state,
    access_type: 'offline',
    prompt: 'consent',
  }).toString();
  await openUrl(url.toString());
  const params = new URLSearchParams(await query);
  if (params.get('error')) throw new Error(params.get('error') === 'access_denied' ? tx('已取消登入。') : tx('Google：{0}', params.get('error')));
  if (params.get('state') !== state) throw new Error(tx('登入回應不符，請再試一次。'));
  const json = await tokenRequest({
    code: params.get('code') ?? '',
    client_id: client.clientId,
    client_secret: client.clientSecret,
    redirect_uri: redirect,
    grant_type: 'authorization_code',
    code_verifier: verifier,
  });
  // Google lets the user untick each permission: without the Drive one, sync cannot work.
  if (typeof json.scope === 'string' && !json.scope.split(' ').includes(SCOPE)) throw new Error(MISSING_SCOPE);
  const email = emailOf(String(json.id_token ?? ''));
  // Later requests need the client these tokens were given to.
  await setOwnClient(own);
  await setTokens({
    refresh: String(json.refresh_token ?? ''),
    access: String(json.access_token),
    expiresAt: Date.now() + Number(json.expires_in ?? 3600) * 1000,
    email,
  });
  return email || tx('Google 帳號');
}

/** The account's email, from the id token (no request needed). */
function emailOf(idToken: string): string | undefined {
  try {
    const part = idToken.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const json = JSON.parse(decodeURIComponent(escape(atob(part)))) as { email?: string };
    return json.email;
  } catch {
    return undefined;
  }
}

async function accessToken(force = false): Promise<string> {
  const t = await getTokens();
  if (!t) throw new Error(tx('尚未登入 Google。'));
  if (!force && t.access && t.expiresAt - 60_000 > Date.now()) return t.access;
  const client = await getClient();
  if (!client || !t.refresh) throw new Error(tx('Google 登入已過期，請重新登入。'));
  let json: Record<string, unknown>;
  try {
    json = await tokenRequest({ client_id: client.clientId, client_secret: client.clientSecret, refresh_token: t.refresh, grant_type: 'refresh_token' });
  } catch (e) {
    if (/invalid_grant|expired|revoked/i.test(String(e))) {
      await setTokens(null);
      throw new Error(tx('Google 登入已過期，請重新登入。'));
    }
    throw e;
  }
  const next = { ...t, access: String(json.access_token), expiresAt: Date.now() + Number(json.expires_in ?? 3600) * 1000 };
  await setTokens(next);
  return next.access;
}

const MISSING_SCOPE =
  tx('登入時沒有允許 EYES 使用雲端硬碟。請「登出」後重新登入，在 Google 的權限畫面勾選「查看、建立及刪除自己在 Google 雲端硬碟中的設定資料」再按「繼續」。');

async function api(url: string, init: RequestInit = {}): Promise<Response> {
  for (const force of [false, true]) {
    const res = await fetch(url, { ...init, headers: { ...(init.headers ?? {}), Authorization: `Bearer ${await accessToken(force)}` } });
    if (res.status === 401 && !force) continue;
    if (res.status === 403 && /insufficient.*scope|ACCESS_TOKEN_SCOPE_INSUFFICIENT/i.test(await res.clone().text())) throw new Error(MISSING_SCOPE);
    if (!res.ok) throw new Error(tx('Google Drive {0}：{1}', res.status, (await res.text()).slice(0, 200)));
    return res;
  }
  throw new Error(tx('Google Drive：無法授權'));
}

/** Drive's app folder as the sync folder. */
export const driveStore: RemoteStore = {
  async list(prefix) {
    const out: RemoteFile[] = [];
    let page = '';
    do {
      const q = new URLSearchParams({
        spaces: 'appDataFolder',
        q: `name contains '${prefix}' and trashed = false`,
        fields: 'nextPageToken,files(id,name)',
        pageSize: '1000',
        ...(page ? { pageToken: page } : {}),
      });
      const json = (await (await api(`${API}/files?${q}`)).json()) as { files: RemoteFile[]; nextPageToken?: string };
      out.push(...json.files.filter((f) => f.name.startsWith(prefix)));
      page = json.nextPageToken ?? '';
    } while (page);
    return out;
  },
  async read(id) {
    return (await api(`${API}/files/${encodeURIComponent(id)}?alt=media`)).arrayBuffer();
  },
  async write(name, data, mime) {
    const boundary = `eyes${random(12)}`;
    const meta = JSON.stringify({ name, parents: ['appDataFolder'] });
    const head = new TextEncoder().encode(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: ${mime}\r\n\r\n`);
    const tail = new TextEncoder().encode(`\r\n--${boundary}--`);
    const body = new Uint8Array(head.length + data.length + tail.length);
    body.set(head, 0);
    body.set(data, head.length);
    body.set(tail, head.length + data.length);
    const res = await api(`${UPLOAD}?uploadType=multipart&fields=id,name`, {
      method: 'POST',
      headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
      body,
    });
    return (await res.json()) as RemoteFile;
  },
};
