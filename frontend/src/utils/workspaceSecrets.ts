import type { RefreshStrategy, Secret } from '../types';

// What the gateway decides about a workspace secret that supplies refresh
// material, restated so that the forms offer only what it will take. Read from
// the gateway source at v0.1.10-pre.3 (grpc/provider.rs, refresh/minter.rs,
// endpoint.rs). The gateway still decides: a request these let through can be
// refused, and its message is shown.

// A token endpoint in the form the gateway compares: scheme and host in lower
// case, no default port, a path that is never empty. The gateway takes an
// absolute https URL, or http for a loopback host, with no user information,
// query or fragment; anything else has no normal form.
export const normalizeTokenEndpoint = (raw: string): string | undefined => {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return undefined;
  }
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) {
    return undefined;
  }
  if (url.username || url.password || url.search || url.hash) {
    return undefined;
  }
  return url.href;
};

// Why a token endpoint typed into the create form would be refused, or
// undefined when the gateway would take it.
export const tokenEndpointProblem = (raw: string): string | undefined => {
  if (normalizeTokenEndpoint(raw) !== undefined) {
    return undefined;
  }
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return 'must be an absolute URL';
  }
  if (url.username || url.password) {
    return 'must not include user information';
  }
  if (url.search || url.hash) {
    return 'must not include a query or fragment';
  }
  return 'must use https, or http for a loopback host';
};

// The strategies whose refresh goes to one OAuth token endpoint, which are the
// ones a workspace secret can supply material for. The gateway refuses a
// reference under aws-sts-assume-role.
const SECRET_STRATEGIES: readonly RefreshStrategy[] = [
  'oauth2-refresh-token',
  'oauth2-client-credentials',
  'google-service-account-jwt',
];

export const strategyTakesWorkspaceSecrets = (
  strategy: RefreshStrategy,
): boolean => SECRET_STRATEGIES.includes(strategy);

// Material the gateway reads when refresh is configured and not when it
// mints, which a reference would leave unread.
const CONFIGURATION_MATERIAL_KEYS: readonly string[] = [
  'token_url',
  'token_uri',
  'sts_endpoint_url',
  'tenant_id',
  'scope',
  'scopes',
  'refresh_before_seconds',
  'max_lifetime_seconds',
];

// Whether a material key may be supplied by a workspace secret under a
// strategy. A refresh token is rotated per provider, so it is never shared.
// The gateway also wants the key to be secret material, which the form shows
// with the entry's Secret mark.
export const materialKeyTakesWorkspaceSecret = (
  strategy: RefreshStrategy,
  key: string,
): boolean =>
  strategyTakesWorkspaceSecrets(strategy) &&
  !CONFIGURATION_MATERIAL_KEYS.includes(key) &&
  !(strategy === 'oauth2-refresh-token' && key === 'refresh_token');

const firstValue = (
  material: Record<string, string>,
  keys: string[],
): string | undefined =>
  keys.map((key) => material[key]?.trim()).find((value) => value);

// The token endpoint a refresh will call, normalized, or undefined when it
// cannot be told from what the form holds. It is the endpoint each referenced
// secret has to allow.
//
// The token URL is the material's own (token_url, token_uri) and otherwise the
// one the provider profile declares. For the two OAuth2 strategies a
// tenant_id names a Microsoft endpoint and wins over both; the Google strategy
// falls back to Google's endpoint.
export const effectiveTokenEndpoint = (
  strategy: RefreshStrategy,
  material: Record<string, string>,
  declaredTokenUrl?: string,
): string | undefined => {
  if (!strategyTakesWorkspaceSecrets(strategy)) {
    return undefined;
  }
  const tokenUrl =
    firstValue(material, ['token_url', 'token_uri']) ??
    (declaredTokenUrl?.trim() || undefined);
  if (strategy === 'google-service-account-jwt') {
    return normalizeTokenEndpoint(
      tokenUrl ?? 'https://oauth2.googleapis.com/token',
    );
  }
  const tenant = firstValue(material, ['tenant_id']);
  if (tenant) {
    return normalizeTokenEndpoint(
      `https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`,
    );
  }
  return tokenUrl ? normalizeTokenEndpoint(tokenUrl) : undefined;
};

// A secret being deleted: the gateway keeps it listed until the cleanup is
// done, and nothing can use it meanwhile.
export const isSecretDeleting = (secret: Secret): boolean =>
  Boolean(secret.metadata.deletionTimestampMs);

// The secrets a refresh that calls `endpoint` can draw on: the ones made for
// refresh whose allowed endpoints include it. With no endpoint known, every
// secret made for refresh is offered and the gateway checks the endpoint.
export const secretsForEndpoint = (
  secrets: Secret[],
  endpoint: string | undefined,
): Secret[] =>
  secrets.filter(
    (secret) =>
      !isSecretDeleting(secret) &&
      secret.refreshUse !== undefined &&
      (endpoint === undefined ||
        secret.refreshUse.allowedEndpoints.includes(endpoint)),
  );
