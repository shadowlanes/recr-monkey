import { createHash, randomBytes } from 'node:crypto';
import type { APIRequestContext, Page } from '@playwright/test';
import { API_URL, CALLBACK_ORIGIN } from './env';

// Helpers that play the part of an AI assistant doing OAuth 2.1 + PKCE
// against the backend's authorization server (better-auth's OAuth provider,
// set up for MCP). Redirect URIs point at CALLBACK_ORIGIN
// (e2e/callback-server.mjs).

/** The protected resource tokens are requested for: the MCP endpoint. */
const MCP_RESOURCE = `${API_URL}/mcp`;

export interface Client {
  clientId: string;
  name: string;
  redirectUris: string[];
}

/** Dynamic client registration, like an assistant's first connect. Named e2e-… so cleanup finds it. */
export async function registerClient(
  request: APIRequestContext,
  redirectUris = [`${CALLBACK_ORIGIN}/callback`],
): Promise<Client> {
  const name = `e2e-assistant-${randomBytes(3).toString('hex')}`;
  const response = await request.post(`${API_URL}/api/auth/oauth2/register`, {
    // A desktop assistant (as Claude Code is): loopback http redirect URIs
    // are only allowed for native clients; web clients must use https.
    data: {
      application_type: 'native',
      client_name: name,
      redirect_uris: redirectUris,
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
    },
  });
  if (!response.ok()) {
    throw new Error(`client registration failed (${response.status()}): ${await response.text()}`);
  }
  const body = await response.json();
  return { clientId: body.client_id, name, redirectUris };
}

export function pkce() {
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
}

/** The authorize link an assistant sends the user to. */
export function authorizeUrl(
  client: Client,
  options: { redirectUri?: string; state?: string; challenge?: string; resource?: string | null } = {},
): string {
  const query = new URLSearchParams({
    response_type: 'code',
    client_id: client.clientId,
    redirect_uri: options.redirectUri ?? client.redirectUris[0],
    scope: 'openid profile email offline_access',
    state: options.state ?? 'e2e-state',
    code_challenge: options.challenge ?? pkce().challenge,
    code_challenge_method: 'S256',
  });
  const resource = options.resource === undefined ? MCP_RESOURCE : options.resource;
  if (resource) query.set('resource', resource);
  return `${API_URL}/api/auth/oauth2/authorize?${query}`;
}

/** Waits for the browser to land on the assistant's callback; returns that URL. */
export async function waitForCallback(page: Page): Promise<URL> {
  await page.waitForURL(`${CALLBACK_ORIGIN}/**`);
  return new URL(page.url());
}

/** Exchanges an authorization code for tokens at the token endpoint. */
export async function exchangeCode(
  request: APIRequestContext,
  client: Client,
  code: string,
  verifier: string,
  resource: string | null = MCP_RESOURCE,
): Promise<{ access_token: string; refresh_token?: string }> {
  const form: Record<string, string> = {
    grant_type: 'authorization_code',
    code,
    redirect_uri: client.redirectUris[0],
    client_id: client.clientId,
    code_verifier: verifier,
  };
  if (resource) form.resource = resource;
  const response = await request.post(`${API_URL}/api/auth/oauth2/token`, { form });
  if (!response.ok()) {
    throw new Error(`token exchange failed (${response.status()}): ${await response.text()}`);
  }
  return response.json();
}

/** Calls the MCP endpoint with a bearer token: tools/list, or another method. */
export async function callMcp(request: APIRequestContext, token: string, method = 'tools/list', params?: object) {
  return request.post(MCP_RESOURCE, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json, text/event-stream',
    },
    data: { jsonrpc: '2.0', id: 1, method, params },
  });
}
