import { useState } from 'react';
import {
  Alert,
  Bullseye,
  Button,
  Content,
  EmptyState,
  EmptyStateActions,
  EmptyStateBody,
  EmptyStateFooter,
  Flex,
  FlexItem,
  Label,
  LabelGroup,
  Spinner,
  Toolbar,
  ToolbarContent,
  ToolbarItem,
} from '@patternfly/react-core';
import { KeyIcon, LockIcon } from '@patternfly/react-icons';
import {
  ActionsColumn,
  Table,
  Tbody,
  Td,
  Th,
  Thead,
  Tr,
} from '@patternfly/react-table';

import { useWorkspaceRole } from '../api/rbac';
import {
  isSecretsUnavailable,
  useDeleteSecret,
  useSecrets,
} from '../api/secrets';
import { useAlerts } from '../app/AlertContext';
import ConfirmDeleteModal from '../components/ConfirmDeleteModal';
import LabelsList from '../components/LabelsList';
import RefreshErrorAlert, {
  isRefreshError,
} from '../components/RefreshErrorAlert';
import SecretFormModal from '../components/SecretFormModal';
import { useI18n } from '../i18n';
import type { Secret } from '../types';
import { deletionOutcome, describeDeletion } from '../utils/deletion';
import { formatAge, formatTimestamp } from '../utils/formatters';
import { isSecretDeleting } from '../utils/workspaceSecrets';

type SecretListPageProps = {
  workspace: string;
};

// The workspace's secrets (OpenShell RFC 0024): named values that a provider's
// refresh configuration can draw on, so that one client secret is stored once
// and rotated for every provider that uses it. The gateway never returns a
// value and never injects one into a sandbox, so the list shows what a secret
// is for and when its value was last written, and nothing of the value.
const SecretListPage: React.FC<SecretListPageProps> = ({ workspace }) => {
  const { t } = useI18n('workspaces');
  const { isWorkspaceAdmin } = useWorkspaceRole(workspace);
  const { addAlert } = useAlerts();
  const secrets = useSecrets(workspace);
  const deleteSecret = useDeleteSecret(workspace);
  const [isCreateOpen, setCreateOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<Secret | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);

  if (secrets.isLoading) {
    return (
      <Bullseye>
        <Spinner aria-label={t('secrets.loading')} />
      </Bullseye>
    );
  }

  // The gateway has workspace secrets switched off, or is from before them.
  // That is how this gateway is set up and not a failure of the page, so it
  // is explained and not reported as an error.
  if (secrets.isError && isSecretsUnavailable(secrets.error)) {
    return (
      <EmptyState
        titleText={t('secrets.unavailable.title')}
        icon={LockIcon}
        variant="lg"
        data-testid="secrets-unavailable"
      >
        <EmptyStateBody>
          {t('secrets.unavailable.body')}
          {/* A gateway that does not have the call says nothing more. */}
          {(secrets.error as Error).message && (
            <Content component="small" className="pf-v6-u-mt-md">
              {t('secrets.unavailable.gatewaySaid', {
                message: (secrets.error as Error).message,
              })}
            </Content>
          )}
        </EmptyStateBody>
      </EmptyState>
    );
  }

  // The secrets are re-read while the page is open. A refresh that fails
  // leaves the list, and a dialog open over it, as they were, with a note
  // above; only a list that never loaded is replaced by the error.
  const refreshFailed = isRefreshError(secrets);
  if (secrets.isError && !refreshFailed) {
    return (
      <Alert
        variant="danger"
        title={t('secrets.loadFailed')}
        actionLinks={
          <Button variant="link" onClick={() => secrets.refetch()}>
            {t('secrets.retry')}
          </Button>
        }
      >
        {(secrets.error as Error).message}
      </Alert>
    );
  }

  const rows = secrets.data ?? [];

  return (
    <>
      {refreshFailed && (
        <RefreshErrorAlert
          title={t('secrets.refreshFailed')}
          error={secrets.error}
          onRetry={() => secrets.refetch()}
          className="pf-v6-u-mb-md"
          data-testid="secrets-refresh-error"
        />
      )}
      {rows.length === 0 ? (
        <EmptyState
          titleText={t('secrets.empty.title')}
          icon={KeyIcon}
          variant="lg"
          data-testid="secrets-empty"
        >
          <EmptyStateBody>{t('secrets.empty.body')}</EmptyStateBody>
          {isWorkspaceAdmin && (
            <EmptyStateFooter>
              <EmptyStateActions>
                <Button
                  onClick={() => setCreateOpen(true)}
                  data-testid="create-secret-empty"
                >
                  {t('secrets.create')}
                </Button>
              </EmptyStateActions>
            </EmptyStateFooter>
          )}
        </EmptyState>
      ) : (
        <>
          <Content component="p" className="pf-v6-u-mb-md">
            {t('secrets.description')}
          </Content>
          {isWorkspaceAdmin && (
            <Toolbar aria-label={t('secrets.actionsToolbar')}>
              <ToolbarContent>
                <ToolbarItem>
                  <Button
                    onClick={() => setCreateOpen(true)}
                    data-testid="create-secret"
                  >
                    {t('secrets.create')}
                  </Button>
                </ToolbarItem>
              </ToolbarContent>
            </Toolbar>
          )}
          <Table aria-label={t('secrets.table')} data-testid="secret-table">
            <Thead>
              <Tr>
                <Th>{t('secrets.columns.name')}</Th>
                <Th>{t('secrets.columns.use')}</Th>
                <Th modifier="nowrap">{t('secrets.columns.valueUpdated')}</Th>
                <Th>{t('secrets.columns.labels')}</Th>
                <Th modifier="nowrap">{t('secrets.columns.created')}</Th>
                {isWorkspaceAdmin && (
                  <Th screenReaderText={t('secrets.columns.actions')} />
                )}
              </Tr>
            </Thead>
            <Tbody>
              {rows.map((secret) => {
                const name = secret.metadata.name;
                const deleting = isSecretDeleting(secret);
                return (
                  <Tr key={name} data-testid={`secret-row-${name}`}>
                    <Td dataLabel={t('secrets.columns.name')}>
                      {name}{' '}
                      {deleting && (
                        <Label isCompact status="warning">
                          {t('secrets.deleting')}
                        </Label>
                      )}
                      {secret.description && (
                        <Content component="small">
                          {secret.description}
                        </Content>
                      )}
                    </Td>
                    <Td dataLabel={t('secrets.columns.use')}>
                      {secret.refreshUse ? (
                        <Flex
                          direction={{ default: 'column' }}
                          gap={{ default: 'gapXs' }}
                        >
                          <FlexItem>
                            <Label isCompact color="blue">
                              {t('secrets.use.refresh')}
                            </Label>
                          </FlexItem>
                          <FlexItem>
                            <LabelGroup
                              numLabels={2}
                              aria-label={t('secrets.use.endpoints', { name })}
                            >
                              {secret.refreshUse.allowedEndpoints.map(
                                (endpoint) => (
                                  <Label
                                    key={endpoint}
                                    isCompact
                                    variant="outline"
                                  >
                                    {endpoint}
                                  </Label>
                                ),
                              )}
                            </LabelGroup>
                          </FlexItem>
                        </Flex>
                      ) : (
                        <Label isCompact color="grey">
                          {t('secrets.use.revealOnly')}
                        </Label>
                      )}
                    </Td>
                    <Td dataLabel={t('secrets.columns.valueUpdated')}>
                      {secret.valueUpdatedAtMs
                        ? formatTimestamp(secret.valueUpdatedAtMs)
                        : '-'}
                    </Td>
                    <Td dataLabel={t('secrets.columns.labels')}>
                      <LabelsList labels={secret.metadata.labels} />
                    </Td>
                    <Td dataLabel={t('secrets.columns.created')}>
                      {formatAge(secret.metadata.createdAtMs)}
                    </Td>
                    {isWorkspaceAdmin && (
                      <Td isActionCell>
                        <ActionsColumn
                          items={[
                            {
                              title: t('secrets.edit'),
                              isDisabled: deleting,
                              onClick: () => setEditTarget(secret),
                            },
                            {
                              // A secret whose deletion did not finish is
                              // deleted again to finish it.
                              title: t('secrets.delete.action'),
                              onClick: () => setDeleteTarget(name),
                            },
                          ]}
                        />
                      </Td>
                    )}
                  </Tr>
                );
              })}
            </Tbody>
          </Table>
        </>
      )}
      <SecretFormModal
        workspace={workspace}
        isOpen={isCreateOpen}
        onClose={() => setCreateOpen(false)}
      />
      <SecretFormModal
        workspace={workspace}
        secret={editTarget ?? undefined}
        isOpen={editTarget !== null}
        onClose={() => setEditTarget(null)}
      />
      <ConfirmDeleteModal
        title={t('secrets.delete.title')}
        body={t('secrets.delete.body', { name: deleteTarget ?? '' })}
        isOpen={deleteTarget !== null}
        isDeleting={deleteSecret.isPending}
        error={
          deleteSecret.isError
            ? (deleteSecret.error as Error).message
            : undefined
        }
        onConfirm={() => {
          if (deleteTarget) {
            deleteSecret.mutate(deleteTarget, {
              onSuccess: (result) => {
                const notice = describeDeletion(
                  { singular: 'secret', plural: 'secrets' },
                  deleteTarget,
                  deletionOutcome(result),
                );
                addAlert(notice.title, notice.variant);
                setDeleteTarget(null);
                deleteSecret.reset();
              },
            });
          }
        }}
        onCancel={() => {
          deleteSecret.reset();
          setDeleteTarget(null);
        }}
      />
    </>
  );
};

export default SecretListPage;
