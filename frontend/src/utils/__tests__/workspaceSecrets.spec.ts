import type { Secret } from '../../types';
import {
  effectiveTokenEndpoint,
  materialKeyTakesWorkspaceSecret,
  normalizeTokenEndpoint,
  secretsForEndpoint,
  tokenEndpointProblem,
} from '../workspaceSecrets';

const secret = (
  name: string,
  allowedEndpoints?: string[],
  deletionTimestampMs?: number,
): Secret => ({
  metadata: {
    id: name,
    name,
    createdAtMs: 1,
    resourceVersion: 1,
    deletionTimestampMs,
  },
  refreshUse: allowedEndpoints ? { allowedEndpoints } : undefined,
});

describe('normalizeTokenEndpoint', () => {
  // The cases of the gateway's own tests (endpoint.rs at v0.1.10-pre.3).
  it('normalizes case, the default port and an empty path as the gateway does', () => {
    expect(normalizeTokenEndpoint('HTTPS://Login.Example.COM:443')).toBe(
      'https://login.example.com/',
    );
    expect(
      normalizeTokenEndpoint(' https://login.example.com:8443/oauth/token '),
    ).toBe('https://login.example.com:8443/oauth/token');
  });

  it('takes http for a loopback host only', () => {
    expect(normalizeTokenEndpoint('http://127.0.0.1:9000/token')).toBe(
      'http://127.0.0.1:9000/token',
    );
    expect(normalizeTokenEndpoint('http://localhost/token')).toBeDefined();
    expect(normalizeTokenEndpoint('http://[::1]:9000/token')).toBeDefined();
    expect(
      normalizeTokenEndpoint('http://login.example.com/token'),
    ).toBeUndefined();
  });

  it.each([
    ['', 'must be an absolute URL'],
    ['/oauth/token', 'must be an absolute URL'],
    [
      'ftp://login.example.com/token',
      'must use https, or http for a loopback host',
    ],
    [
      'https://user:pass@login.example.com/token',
      'must not include user information',
    ],
    [
      'https://login.example.com/token?tenant=a',
      'must not include a query or fragment',
    ],
    [
      'https://login.example.com/token#frag',
      'must not include a query or fragment',
    ],
  ])('refuses %p: %s', (raw, problem) => {
    expect(normalizeTokenEndpoint(raw)).toBeUndefined();
    expect(tokenEndpointProblem(raw)).toBe(problem);
  });

  it('finds nothing wrong with an endpoint the gateway takes', () => {
    expect(
      tokenEndpointProblem('https://login.example.com/token'),
    ).toBeUndefined();
  });
});

describe('effectiveTokenEndpoint', () => {
  it('is the token URL the profile declares', () => {
    expect(
      effectiveTokenEndpoint(
        'oauth2-client-credentials',
        { client_id: 'abc' },
        'https://Login.Example.com/token',
      ),
    ).toBe('https://login.example.com/token');
  });

  it('is the material token URL when one is given', () => {
    expect(
      effectiveTokenEndpoint(
        'oauth2-refresh-token',
        { token_url: 'https://other.example.com/t' },
        'https://login.example.com/token',
      ),
    ).toBe('https://other.example.com/t');
  });

  // The gateway's own test: a tenant_id wins over the token URL.
  it('is the Microsoft endpoint of the tenant for the OAuth2 strategies', () => {
    expect(
      effectiveTokenEndpoint(
        'oauth2-client-credentials',
        { tenant_id: 'tenant' },
        'https://ignored.example.com/token',
      ),
    ).toBe('https://login.microsoftonline.com/tenant/oauth2/v2.0/token');
  });

  it('falls back to the Google endpoint for a service account', () => {
    expect(effectiveTokenEndpoint('google-service-account-jwt', {})).toBe(
      'https://oauth2.googleapis.com/token',
    );
  });

  it('is unknown when nothing names a token URL, and for AWS STS', () => {
    expect(effectiveTokenEndpoint('oauth2-client-credentials', {})).toBe(
      undefined,
    );
    expect(
      effectiveTokenEndpoint(
        'aws-sts-assume-role',
        {},
        'https://sts.amazonaws.com/',
      ),
    ).toBe(undefined);
  });
});

describe('materialKeyTakesWorkspaceSecret', () => {
  it('lets a client secret and a private key come from a workspace secret', () => {
    expect(
      materialKeyTakesWorkspaceSecret(
        'oauth2-client-credentials',
        'client_secret',
      ),
    ).toBe(true);
    expect(
      materialKeyTakesWorkspaceSecret(
        'google-service-account-jwt',
        'private_key',
      ),
    ).toBe(true);
  });

  // The gateway rotates a refresh token per provider, reads the configuration
  // keys when refresh is configured, and has no token endpoint for AWS STS.
  it('does not let a refresh token, a configuration key or AWS STS material', () => {
    expect(
      materialKeyTakesWorkspaceSecret('oauth2-refresh-token', 'refresh_token'),
    ).toBe(false);
    expect(
      materialKeyTakesWorkspaceSecret('oauth2-refresh-token', 'client_secret'),
    ).toBe(true);
    expect(
      materialKeyTakesWorkspaceSecret('oauth2-client-credentials', 'token_url'),
    ).toBe(false);
    expect(
      materialKeyTakesWorkspaceSecret(
        'aws-sts-assume-role',
        'secret_access_key',
      ),
    ).toBe(false);
  });
});

describe('secretsForEndpoint', () => {
  const secrets = [
    secret('acme', ['https://login.acme.example/token']),
    secret('other', ['https://login.other.example/token']),
    secret('reveal-only'),
    secret('going', ['https://login.acme.example/token'], 5),
  ];

  it('offers the secrets that allow the endpoint', () => {
    expect(
      secretsForEndpoint(secrets, 'https://login.acme.example/token').map(
        (item) => item.metadata.name,
      ),
    ).toEqual(['acme']);
  });

  it('offers every refresh secret when the endpoint is not known', () => {
    expect(
      secretsForEndpoint(secrets, undefined).map((item) => item.metadata.name),
    ).toEqual(['acme', 'other']);
  });
});
