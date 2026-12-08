/**
 * The fake httpRequest of the live-server tests must send the node's own headers (#105):
 * buildRequestHeaders, and the system-test context end to end against a local server.
 */
import { createServer, type IncomingHttpHeaders, type Server } from 'http';
import type { AddressInfo } from 'net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { apiRequest } from '../../nodes/shared/transport/requestApi';
import { createSystemTestContext, type SystemTestConfig } from '../system/setup';
import { buildRequestHeaders, hasRequestBody } from './requestHeaders';

describe('buildRequestHeaders', () => {
  it('sends a JSON body as application/json by default', () => {
    expect(buildRequestHeaders({ json: true, body: { a: 1 } })).toEqual({
      Accept: 'application/json',
      'Content-Type': 'application/json',
    });
  });

  it("lets the node's Content-Type replace the default, whatever its spelling", () => {
    const headers = buildRequestHeaders({
      json: true,
      body: [{ op: 'replace', path: '/value', value: 'x' }],
      headers: { 'content-type': 'application/json-patch+json' },
    });
    expect(headers).toEqual({
      Accept: 'application/json',
      'content-type': 'application/json-patch+json',
    });
  });

  it('sets no Content-Type without a body', () => {
    expect(buildRequestHeaders({ json: true })).toEqual({ Accept: 'application/json' });
    expect(buildRequestHeaders({ json: true, body: {} })).toEqual({ Accept: 'application/json' });
  });

  it("adds Basic auth and keeps the credential's headers", () => {
    expect(buildRequestHeaders({ auth: { username: 'u', password: 'p' } }).Authorization).toBe(
      `Basic ${Buffer.from('u:p').toString('base64')}`,
    );
    expect(buildRequestHeaders({ headers: { 'X-Api-Key': 'k' } })).toEqual({ 'X-Api-Key': 'k' });
  });

  it('treats only non-empty bodies as a body', () => {
    expect(hasRequestBody({})).toBe(false);
    expect(hasRequestBody({ body: {} })).toBe(false);
    expect(hasRequestBody({ body: [] })).toBe(false);
    expect(hasRequestBody({ body: [{ op: 'remove', path: '/x' }] })).toBe(true);
  });
});

describe("system-test context sends the node's headers (#105)", () => {
  let server: Server;
  let baseUrl: string;
  const seen: Array<{ method?: string; headers: IncomingHttpHeaders; body: string }> = [];

  beforeAll(async () => {
    server = createServer((req, res) => {
      let body = '';
      req.on('data', (chunk) => (body += chunk));
      req.on('end', () => {
        seen.push({ method: req.method, headers: req.headers, body });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end('{}');
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/bconnect`;
  });

  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));
  beforeEach(() => {
    seen.length = 0;
  });

  const config = (overrides: Partial<SystemTestConfig> = {}): SystemTestConfig => ({
    baseUrl,
    authMethod: 'basicAuth',
    username: 'user',
    password: 'secret',
    apiKey: '',
    ignoreSslIssues: false,
    ...overrides,
  });

  it('PATCH goes out as application/json-patch+json with Basic auth', async () => {
    const ctx = createSystemTestContext({}, config());
    const patch = [{ op: 'replace', path: '/value', value: 'x' }];
    await apiRequest.call(ctx, 'PATCH', '/variables/v2.0/VariableInstances/abc', patch);

    expect(seen).toHaveLength(1);
    expect(seen[0].method).toBe('PATCH');
    expect(seen[0].headers['content-type']).toBe('application/json-patch+json');
    expect(seen[0].headers.authorization).toBe(
      `Basic ${Buffer.from('user:secret').toString('base64')}`,
    );
    expect(JSON.parse(seen[0].body)).toEqual(patch);
  });

  it('POST stays application/json; GET sends no Content-Type', async () => {
    const ctx = createSystemTestContext({}, config());
    await apiRequest.call(ctx, 'POST', '/jobs/v2.0/Jobs', { name: 'n' });
    await apiRequest.call(ctx, 'GET', '/endpoints/v2.0/Endpoints', {}, { PageSize: 1 });

    expect(seen[0].headers['content-type']).toMatch(/^application\/json(;|$)/);
    expect(seen[1].headers['content-type']).toBeUndefined();
    expect(seen[1].headers.accept).toBe('application/json');
  });

  it('API key: X-Api-Key next to the JSON Patch type, no Basic header', async () => {
    const ctx = createSystemTestContext(
      {},
      config({ authMethod: 'apiKey', apiKey: 'key-1', username: '', password: '' }),
    );
    await apiRequest.call(ctx, 'PATCH', '/endpoints/v2.0/LogicalGroups/abc', [
      { op: 'remove', path: '/comment' },
    ]);

    expect(seen[0].headers['content-type']).toBe('application/json-patch+json');
    expect(seen[0].headers['x-api-key']).toBe('key-1');
    expect(seen[0].headers.authorization).toBeUndefined();
  });
});
