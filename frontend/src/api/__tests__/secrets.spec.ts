import {
  createSecret,
  deleteSecret,
  isSecretsUnavailable,
  listSecrets,
  updateSecret,
} from '../secrets';
import { inlineProviderRefreshSecrets } from '../providers';

jest.mock('../client', () => ({
  apiFetch: jest.fn(),
  get: jest.fn(),
  post: jest.fn(),
  put: jest.fn(),
  patch: jest.fn(),
  del: jest.fn(),
}));

import { del, get, patch, post } from '../client';

const mockGet = get as jest.Mock;
const mockPost = post as jest.Mock;
const mockPatch = patch as jest.Mock;
const mockDel = del as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  mockGet.mockResolvedValue([]);
  mockPost.mockResolvedValue({});
  mockPatch.mockResolvedValue({});
  mockDel.mockResolvedValue({});
});

describe('workspace secret API paths', () => {
  it('lists the secrets of a workspace', async () => {
    await listSecrets('team a');
    expect(mockGet).toHaveBeenCalledWith('/api/v1/workspaces/team%20a/secrets');
  });

  it('creates a secret with the body as the gateway takes it', async () => {
    const body = {
      name: 'acme',
      value: 's3cret',
      refreshUse: { allowedEndpoints: ['https://login.acme.example/token'] },
    };
    await createSecret('default', body);
    expect(mockPost).toHaveBeenCalledWith(
      '/api/v1/workspaces/default/secrets',
      body,
    );
  });

  // The gateway merges an update, so the body holds what changes and nothing
  // else: no value means the stored one is kept.
  it('patches a secret with only what changes', async () => {
    await updateSecret('default', 'acme', {
      description: 'rotated',
      expectedResourceVersion: 3,
    });
    expect(mockPatch).toHaveBeenCalledWith(
      '/api/v1/workspaces/default/secrets/acme',
      { description: 'rotated', expectedResourceVersion: 3 },
    );
  });

  it('deletes a secret by name', async () => {
    await deleteSecret('default', 'acme');
    expect(mockDel).toHaveBeenCalledWith(
      '/api/v1/workspaces/default/secrets/acme',
    );
  });

  it('inlines the secrets of one credential, the key being a path segment', async () => {
    await inlineProviderRefreshSecrets('default', 'acme-api', 'ACME/TOKEN');
    expect(mockPost).toHaveBeenCalledWith(
      '/api/v1/workspaces/default/providers/acme-api/refresh/ACME%2FTOKEN/inline-secrets',
    );
  });
});

describe('isSecretsUnavailable', () => {
  const error = (status: number) =>
    Object.assign(new Error('refused'), { status });

  it('reads 501 and 409 from the list as a gateway without secrets', () => {
    expect(isSecretsUnavailable(error(501))).toBe(true);
    expect(isSecretsUnavailable(error(409))).toBe(true);
  });

  it('reads anything else as a failure', () => {
    expect(isSecretsUnavailable(error(500))).toBe(false);
    expect(isSecretsUnavailable(error(403))).toBe(false);
    expect(isSecretsUnavailable(null)).toBe(false);
  });
});
