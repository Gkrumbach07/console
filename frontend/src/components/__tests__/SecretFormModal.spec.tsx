import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';

import SecretFormModal from '../SecretFormModal';
import type { Secret } from '../../types';

const mockCreate = jest.fn();
const mockUpdate = jest.fn();
let mockError: Error | null = null;

const mutation = (mutate: jest.Mock) => ({
  mutate,
  reset: jest.fn(),
  isPending: false,
  isError: mockError !== null,
  error: mockError,
});

jest.mock('../../api/secrets', () => ({
  useCreateSecret: jest.fn(() => mutation(mockCreate)),
  useUpdateSecret: jest.fn(() => mutation(mockUpdate)),
}));

const mockAddSuccess = jest.fn();
jest.mock('../../app/AlertContext', () => ({
  useAlerts: jest.fn(() => ({ addSuccess: mockAddSuccess })),
}));

const ENDPOINT = 'https://login.acme.example/oauth2/token';

const stored: Secret = {
  metadata: {
    id: 'sec-1',
    name: 'acme-oauth-client',
    workspace: 'team-a',
    labels: { team: 'platform' },
    createdAtMs: 1,
    resourceVersion: 7,
  },
  description: 'Shared client secret',
  refreshUse: { allowedEndpoints: [ENDPOINT] },
  valueUpdatedAtMs: 2,
};

const type = (testId: string, value: string) =>
  fireEvent.change(screen.getByTestId(testId), { target: { value } });

const submit = () => fireEvent.click(screen.getByTestId('secret-form-submit'));

describe('SecretFormModal', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockError = null;
  });

  describe('creating', () => {
    const renderCreate = (onClose = jest.fn()) =>
      render(<SecretFormModal workspace="team-a" isOpen onClose={onClose} />);

    it('creates a secret a refresh can use, with the endpoints it allows', () => {
      renderCreate();
      type('secret-name-input', 'acme-oauth-client');
      type('secret-value-input', 's3cret');
      type('secret-endpoint-0', ENDPOINT);
      submit();

      expect(mockCreate.mock.calls[0][0]).toEqual({
        name: 'acme-oauth-client',
        value: 's3cret',
        refreshUse: { allowedEndpoints: [ENDPOINT] },
      });
    });

    // Without refresh use the gateway makes a secret no refresh can use. That
    // is a choice, so nothing of refreshUse is sent, not an empty list.
    it('creates a reveal-only secret without refreshUse', () => {
      renderCreate();
      type('secret-name-input', 'break-glass');
      type('secret-value-input', 's3cret');
      fireEvent.click(screen.getByTestId('secret-use-reveal'));
      submit();

      expect(mockCreate.mock.calls[0][0]).toEqual({
        name: 'break-glass',
        value: 's3cret',
      });
    });

    it('says the use cannot be changed later', () => {
      renderCreate();
      expect(screen.getByTestId('secret-use-immutable')).toHaveTextContent(
        'fixed when the secret is created',
      );
    });

    it('does not submit a refresh secret without an endpoint, or with one the gateway refuses', () => {
      renderCreate();
      type('secret-name-input', 'acme');
      type('secret-value-input', 's3cret');
      expect(screen.getByTestId('secret-form-submit')).toBeDisabled();

      type('secret-endpoint-0', 'http://login.acme.example/token');
      expect(screen.getByTestId('secret-form-submit')).toBeDisabled();
      expect(
        screen.getByText(
          'The endpoint must use https, or http for a loopback host.',
        ),
      ).toBeInTheDocument();

      type('secret-endpoint-0', ENDPOINT);
      expect(screen.getByTestId('secret-form-submit')).toBeEnabled();
    });

    it('refuses a name that is not a DNS label', () => {
      renderCreate();
      type('secret-name-input', 'Acme_Client');
      type('secret-value-input', 's3cret');
      type('secret-endpoint-0', ENDPOINT);
      expect(screen.getByTestId('secret-form-submit')).toBeDisabled();
    });

    it('sends the labels and description that were given', () => {
      renderCreate();
      type('secret-name-input', 'acme');
      type('secret-description-input', 'Shared');
      type('secret-value-input', 's3cret');
      type('secret-endpoint-0', ENDPOINT);
      fireEvent.click(screen.getByText('Add label'));
      type('secret-label-key-0', 'team');
      type('secret-label-value-0', 'platform');
      submit();

      expect(mockCreate.mock.calls[0][0]).toMatchObject({
        description: 'Shared',
        labels: { team: 'platform' },
      });
    });

    it('shows what the gateway said when it refuses', () => {
      mockError = new Error(
        'workspace secrets are not enabled; set enable_workspace_secrets after every gateway supports them',
      );
      renderCreate();
      expect(screen.getByTestId('secret-form-error')).toHaveTextContent(
        'workspace secrets are not enabled',
      );
    });

    it('closes and says so once the secret is created', () => {
      const onClose = jest.fn();
      renderCreate(onClose);
      type('secret-name-input', 'acme');
      type('secret-value-input', 's3cret');
      type('secret-endpoint-0', ENDPOINT);
      submit();
      mockCreate.mock.calls[0][1].onSuccess();

      expect(mockAddSuccess).toHaveBeenCalledWith('Secret "acme" created');
      expect(onClose).toHaveBeenCalled();
    });
  });

  describe('editing', () => {
    const renderEdit = () =>
      render(
        <SecretFormModal
          workspace="team-a"
          secret={stored}
          isOpen
          onClose={jest.fn()}
        />,
      );

    // The gateway merges an update. A value that is not typed is not sent, so
    // the stored one stays; nor are a description and labels left as they are.
    it('sends a new value and nothing that was left as it is', () => {
      renderEdit();
      type('secret-value-input', 'rotated');
      submit();

      expect(mockUpdate.mock.calls[0][0]).toEqual({
        name: 'acme-oauth-client',
        value: 'rotated',
        expectedResourceVersion: 7,
      });
    });

    it('sends a changed description without a value', () => {
      renderEdit();
      type('secret-description-input', 'Rotated in May');
      submit();

      expect(mockUpdate.mock.calls[0][0]).toEqual({
        name: 'acme-oauth-client',
        description: 'Rotated in May',
        expectedResourceVersion: 7,
      });
    });

    // Labels replace the whole set, so removing the last one sends an empty
    // object, which is not the same as sending none.
    it('sends the whole label set when it changes, empty when all are removed', () => {
      renderEdit();
      fireEvent.click(screen.getByTestId('secret-label-remove-0'));
      submit();

      expect(mockUpdate.mock.calls[0][0]).toEqual({
        name: 'acme-oauth-client',
        labels: {},
        expectedResourceVersion: 7,
      });
    });

    it('has nothing to save until something changes', () => {
      renderEdit();
      expect(screen.getByTestId('secret-form-submit')).toBeDisabled();
    });

    it('shows the use as fixed, and no name to change', () => {
      renderEdit();
      expect(screen.queryByTestId('secret-name-input')).not.toBeInTheDocument();
      expect(
        screen.queryByTestId('secret-use-refresh'),
      ).not.toBeInTheDocument();
      expect(screen.getByText(ENDPOINT)).toBeInTheDocument();
      expect(
        screen.getByText('Fixed when the secret was created.'),
      ).toBeInTheDocument();
    });
  });

  it('holds nothing of what was typed once it has closed', () => {
    const modal = (isOpen: boolean) => (
      <SecretFormModal workspace="team-a" isOpen={isOpen} onClose={jest.fn()} />
    );
    const { rerender } = render(modal(true));
    type('secret-value-input', 's3cret');
    rerender(modal(false));
    rerender(modal(true));
    expect(screen.getByTestId('secret-value-input')).toHaveValue('');
  });
});
