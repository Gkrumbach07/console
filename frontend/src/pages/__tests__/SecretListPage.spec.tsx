import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';

import SecretListPage from '../SecretListPage';
import type { Secret } from '../../types';

type Query = {
  data?: Secret[];
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  isPlaceholderData: boolean;
  refetch: jest.Mock;
};

let mockQuery: Query;
const mockDelete = jest.fn();
let mockDeleteError: Error | null = null;

jest.mock('../../api/secrets', () => ({
  ...jest.requireActual('../../api/secrets'),
  useSecrets: jest.fn(() => mockQuery),
  useDeleteSecret: jest.fn(() => ({
    mutate: mockDelete,
    reset: jest.fn(),
    isPending: false,
    isError: mockDeleteError !== null,
    error: mockDeleteError,
  })),
  useCreateSecret: jest.fn(() => ({ mutate: jest.fn(), reset: jest.fn() })),
  useUpdateSecret: jest.fn(() => ({ mutate: jest.fn(), reset: jest.fn() })),
}));

let mockIsAdmin = true;
jest.mock('../../api/rbac', () => ({
  useWorkspaceRole: jest.fn(() => ({ isWorkspaceAdmin: mockIsAdmin })),
}));

const mockAddAlert = jest.fn();
jest.mock('../../app/AlertContext', () => ({
  useAlerts: jest.fn(() => ({
    addAlert: mockAddAlert,
    addSuccess: jest.fn(),
  })),
}));

const secret = (name: string, overrides: Partial<Secret> = {}): Secret => ({
  metadata: {
    id: name,
    name,
    workspace: 'team-a',
    createdAtMs: Date.now() - 86_400_000,
    resourceVersion: 1,
  },
  ...overrides,
});

const loaded = (data: Secret[]): Query => ({
  data,
  isLoading: false,
  isError: false,
  error: null,
  isPlaceholderData: false,
  refetch: jest.fn(),
});

const failed = (status: number, message: string): Query => ({
  ...loaded([]),
  data: undefined,
  isError: true,
  error: Object.assign(new Error(message), { status }),
});

const renderPage = () => render(<SecretListPage workspace="team-a" />);

describe('SecretListPage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockIsAdmin = true;
    mockDeleteError = null;
    mockQuery = loaded([
      secret('acme-oauth-client', {
        description: 'Shared client secret',
        refreshUse: {
          allowedEndpoints: ['https://login.acme.example/oauth2/token'],
        },
        valueUpdatedAtMs: Date.UTC(2030, 0, 1),
      }),
      secret('break-glass'),
    ]);
  });

  // What a secret is for is fixed when it is made, and decides whether a
  // refresh can use it, so the list says which each one is.
  it('shows what each secret can be used for, and never a value', () => {
    renderPage();
    const refresh = screen.getByTestId('secret-row-acme-oauth-client');
    expect(refresh).toHaveTextContent('Refresh material');
    expect(refresh).toHaveTextContent(
      'https://login.acme.example/oauth2/token',
    );
    expect(refresh).toHaveTextContent('Shared client secret');
    expect(screen.getByTestId('secret-row-break-glass')).toHaveTextContent(
      'Reveal only',
    );
    expect(screen.queryByText(/value:/i)).not.toBeInTheDocument();
  });

  it('gives a workspace user the list and no actions', () => {
    mockIsAdmin = false;
    renderPage();
    expect(screen.getByTestId('secret-table')).toBeInTheDocument();
    expect(screen.queryByTestId('create-secret')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /kebab toggle/i }),
    ).not.toBeInTheDocument();
  });

  it('offers to create the first secret to an admin only', () => {
    mockQuery = loaded([]);
    renderPage();
    expect(screen.getByTestId('secrets-empty')).toBeInTheDocument();
    expect(screen.getByTestId('create-secret-empty')).toBeInTheDocument();
  });

  // A gateway from before workspace secrets does not know the call. That is
  // how the gateway is, not a failure of the page.
  it('explains a gateway that does not serve secrets instead of failing', () => {
    mockQuery = failed(501, 'unknown method ListSecrets');
    renderPage();
    const notice = screen.getByTestId('secrets-unavailable');
    expect(notice).toHaveTextContent(
      'This gateway does not serve workspace secrets',
    );
    expect(notice).toHaveTextContent(
      'The gateway said: unknown method ListSecrets',
    );
    expect(
      screen.queryByText('Failed to load secrets'),
    ).not.toBeInTheDocument();
  });

  // Measured on gateway 0.1.6: the refusal comes with no message.
  it('says nothing of what the gateway said when it said nothing', () => {
    mockQuery = failed(501, '');
    renderPage();
    expect(screen.getByTestId('secrets-unavailable')).not.toHaveTextContent(
      'The gateway said',
    );
  });

  it('reports any other failure to load as one', () => {
    mockQuery = failed(500, 'internal error');
    renderPage();
    expect(screen.getByText('Failed to load secrets')).toBeInTheDocument();
    expect(screen.queryByTestId('secrets-unavailable')).not.toBeInTheDocument();
  });

  it('keeps the list when reading it again failed', () => {
    mockQuery = {
      ...loaded([secret('acme-oauth-client')]),
      isError: true,
      error: new Error('gateway is unreachable'),
    };
    renderPage();
    expect(screen.getByTestId('secrets-refresh-error')).toBeInTheDocument();
    expect(
      screen.getByTestId('secret-row-acme-oauth-client'),
    ).toBeInTheDocument();
  });

  const openDelete = (name: string) => {
    fireEvent.click(
      within(screen.getByTestId(`secret-row-${name}`)).getByRole('button'),
    );
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
  };

  it('deletes a secret and reports the outcome the gateway gave', () => {
    renderPage();
    openDelete('break-glass');
    // The dialog says why the gateway may refuse, before it does.
    expect(screen.getByRole('dialog')).toHaveTextContent(
      "The gateway refuses while a provider's credential refresh still references it",
    );
    fireEvent.click(screen.getByTestId('confirm-delete'));

    expect(mockDelete.mock.calls[0][0]).toBe('break-glass');
    mockDelete.mock.calls[0][1].onSuccess({
      deleted: true,
      outcome: 'completed',
    });
    expect(mockAddAlert).toHaveBeenCalledWith(
      'Secret "break-glass" deleted',
      'success',
    );
  });

  // The gateway names the providers that still reference the secret.
  it('shows the refusal when a refresh still references the secret', () => {
    mockDeleteError = new Error(
      "secret 'acme-oauth-client' is referenced by provider refresh configuration: acme-api/ACME_ACCESS_TOKEN",
    );
    renderPage();
    openDelete('acme-oauth-client');
    expect(screen.getByRole('dialog')).toHaveTextContent(
      'is referenced by provider refresh configuration: acme-api/ACME_ACCESS_TOKEN',
    );
  });

  it('marks a secret whose deletion has not finished', () => {
    mockQuery = loaded([
      secret('going', {
        metadata: { ...secret('going').metadata, deletionTimestampMs: 5 },
      }),
    ]);
    renderPage();
    expect(screen.getByTestId('secret-row-going')).toHaveTextContent(
      'Deleting',
    );
  });
});
