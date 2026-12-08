/**
 * Headers for the fake `helpers.httpRequest` of the live-server tests (test/system, test/e2e),
 * built the way n8n builds them from the request options the node and the credential produce:
 *
 * - `json: true` → `Accept: application/json`; a body is sent as JSON with
 *   `Content-Type: application/json`, unless the options name another Content-Type.
 * - `options.headers` (set by the node, e.g. `application/json-patch+json` on PATCH, and by the
 *   credential's `authenticate`, e.g. `X-Api-Key`) win over those defaults.
 * - `options.auth` (Basic auth from `authenticate`) → `Authorization: Basic …`.
 *
 * The fakes must not choose a header themselves: when they set the PATCH Content-Type on their
 * own, the node's real header was never tested, and #105 (415 on every update) went unnoticed.
 */
import type { IHttpRequestOptions } from 'n8n-workflow';

export function hasRequestBody(options: Pick<IHttpRequestOptions, 'body'>): boolean {
  const { body } = options;
  return (
    body !== undefined &&
    body !== null &&
    (typeof body !== 'object' || Object.keys(body).length > 0)
  );
}

export function buildRequestHeaders(
  options: Pick<IHttpRequestOptions, 'json' | 'body' | 'headers' | 'auth'>,
): Record<string, string> {
  const headers: Record<string, string> = {};
  if (options.json) {
    headers.Accept = 'application/json';
  }
  if (hasRequestBody(options)) {
    headers['Content-Type'] = 'application/json';
  }

  for (const [name, value] of Object.entries(options.headers ?? {})) {
    if (value === undefined || value === null) continue;
    // Header names are case-insensitive: the node's header replaces a default of any spelling
    for (const existing of Object.keys(headers)) {
      if (existing.toLowerCase() === name.toLowerCase()) delete headers[existing];
    }
    headers[name] = String(value);
  }

  if (options.auth) {
    const { username = '', password = '' } = options.auth;
    headers.Authorization = `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`;
  }
  return headers;
}
