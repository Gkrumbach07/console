import { useState } from 'react';
import {
  Alert,
  Button,
  Content,
  FileUpload,
  Flex,
  FlexItem,
  Form,
  FormGroup,
  FormHelperText,
  HelperText,
  HelperTextItem,
  Label,
  LabelGroup,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  Radio,
  TextArea,
  TextInput,
} from '@patternfly/react-core';
import { MinusCircleIcon, PlusCircleIcon } from '@patternfly/react-icons';

import { useCreateSecret, useUpdateSecret } from '../api/secrets';
import { useAlerts } from '../app/AlertContext';
import { useI18n } from '../i18n';
import type { Secret, UpdateSecretRequest } from '../types';
import { tokenEndpointProblem } from '../utils/workspaceSecrets';
import KeyValueEditor from './KeyValueEditor';

type SecretFormModalProps = {
  workspace: string;
  // The secret to edit. Without one the form creates a secret.
  secret?: Secret;
  isOpen: boolean;
  onClose: () => void;
};

type LabelRow = { key: string; value: string };

const DNS_LABEL = /^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/;
const MAX_NAME_LENGTH = 63;
const MAX_DESCRIPTION_LENGTH = 1024;

const rowsOf = (labels?: Record<string, string>): LabelRow[] =>
  Object.entries(labels ?? {}).map(([key, value]) => ({ key, value }));

// Rows as the request carries them. A row without a key is not a label.
const labelsOf = (rows: LabelRow[]): Record<string, string> =>
  Object.fromEntries(
    rows.filter((row) => row.key.trim()).map((row) => [row.key.trim(), row.value]),
  );

const sameLabels = (
  a: Record<string, string>,
  b: Record<string, string>,
): boolean =>
  Object.keys(a).length === Object.keys(b).length &&
  Object.entries(a).every(([key, value]) => b[key] === value);

const SecretForm: React.FC<SecretFormModalProps> = ({
  workspace,
  secret,
  isOpen,
  onClose,
}) => {
  const { t } = useI18n('workspaces');
  const { addSuccess } = useAlerts();
  const createSecret = useCreateSecret(workspace);
  const updateSecret = useUpdateSecret(workspace);
  const isEdit = secret !== undefined;
  const mutation = isEdit ? updateSecret : createSecret;

  const [name, setName] = useState('');
  const [description, setDescription] = useState(secret?.description ?? '');
  const [value, setValue] = useState('');
  // A value read from a file, with the file's name. It is sent as it was
  // read: a private key keeps its line breaks, which a text field would drop.
  const [file, setFile] = useState<{ name: string; text: string } | null>(null);
  const [forRefresh, setForRefresh] = useState(true);
  const [endpoints, setEndpoints] = useState<string[]>(['']);
  const [labelRows, setLabelRows] = useState<LabelRow[]>(
    rowsOf(secret?.metadata.labels),
  );

  const secretValue = file ? file.text : value;
  const trimmedEndpoints = endpoints.map((endpoint) => endpoint.trim());
  const namedEndpoints = trimmedEndpoints.filter(Boolean);
  const nameProblem =
    name && (!DNS_LABEL.test(name) || name.length > MAX_NAME_LENGTH)
      ? t('secrets.form.nameInvalid')
      : undefined;
  const endpointProblems = trimmedEndpoints.map((endpoint) =>
    endpoint ? tokenEndpointProblem(endpoint) : undefined,
  );

  const labels = labelsOf(labelRows);
  // What the edit changes. The gateway merges an update, so only these are
  // sent: a value left blank keeps the stored one, and labels are sent, as
  // the whole set, only when they differ.
  const changes: UpdateSecretRequest = {};
  if (isEdit) {
    if (secretValue) {
      changes.value = secretValue;
    }
    if (description !== (secret.description ?? '')) {
      changes.description = description;
    }
    if (!sameLabels(labels, secret.metadata.labels ?? {})) {
      changes.labels = labels;
    }
  }

  const canSubmit = isEdit
    ? Object.keys(changes).length > 0
    : Boolean(name) &&
      !nameProblem &&
      Boolean(secretValue) &&
      (!forRefresh ||
        (namedEndpoints.length > 0 &&
          endpointProblems.every((problem) => !problem)));

  const submit = () => {
    if (!canSubmit || mutation.isPending) {
      return;
    }
    if (isEdit) {
      updateSecret.mutate(
        {
          name: secret.metadata.name,
          ...changes,
          // The update is refused if the secret changed since it was read
          // here, instead of overwriting what someone else just wrote.
          expectedResourceVersion: secret.metadata.resourceVersion,
        },
        {
          onSuccess: () => {
            addSuccess(
              t('secrets.form.updated', { name: secret.metadata.name }),
            );
            onClose();
          },
        },
      );
      return;
    }
    createSecret.mutate(
      {
        name,
        value: secretValue,
        ...(description ? { description } : {}),
        ...(forRefresh
          ? { refreshUse: { allowedEndpoints: namedEndpoints } }
          : {}),
        ...(Object.keys(labels).length > 0 ? { labels } : {}),
      },
      {
        onSuccess: () => {
          addSuccess(t('secrets.form.created', { name }));
          onClose();
        },
      },
    );
  };

  const title = isEdit
    ? t('secrets.form.editTitle', { name: secret.metadata.name })
    : t('secrets.form.createTitle');

  return (
    <Modal variant="medium" isOpen={isOpen} onClose={onClose} aria-label={title}>
      <ModalHeader
        title={title}
        description={t('secrets.form.description')}
      />
      <ModalBody>
        <Form
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          {!isEdit && (
            <FormGroup
              label={t('secrets.form.name')}
              isRequired
              fieldId="secret-name"
            >
              <TextInput
                id="secret-name"
                data-testid="secret-name-input"
                isRequired
                value={name}
                validated={nameProblem ? 'error' : 'default'}
                onChange={(_event, next) => setName(next)}
              />
              <FormHelperText>
                <HelperText>
                  <HelperTextItem variant={nameProblem ? 'error' : 'default'}>
                    {nameProblem ?? t('secrets.form.nameHelp')}
                  </HelperTextItem>
                </HelperText>
              </FormHelperText>
            </FormGroup>
          )}
          <FormGroup
            label={t('secrets.form.descriptionLabel')}
            fieldId="secret-description"
          >
            <TextArea
              id="secret-description"
              data-testid="secret-description-input"
              value={description}
              maxLength={MAX_DESCRIPTION_LENGTH}
              rows={2}
              resizeOrientation="vertical"
              onChange={(_event, next) => setDescription(next)}
            />
          </FormGroup>
          <FormGroup
            label={
              isEdit ? t('secrets.form.newValue') : t('secrets.form.value')
            }
            isRequired={!isEdit}
            fieldId="secret-value"
          >
            <TextInput
              id="secret-value"
              data-testid="secret-value-input"
              type="password"
              autoComplete="off"
              isRequired={!isEdit}
              isDisabled={file !== null}
              value={file ? '' : value}
              placeholder={
                file
                  ? t('secrets.form.valueFromFile', { name: file.name })
                  : undefined
              }
              onChange={(_event, next) => setValue(next)}
            />
            <FileUpload
              id="secret-value-file"
              data-testid="secret-value-file"
              className="pf-v6-u-mt-sm"
              type="text"
              hideDefaultPreview
              filename={file?.name ?? ''}
              filenamePlaceholder={t('secrets.form.filePlaceholder')}
              browseButtonText={t('secrets.form.fileBrowse')}
              onFileInputChange={(_event, chosen) =>
                setFile({ name: chosen.name, text: '' })
              }
              onDataChange={(_event, text) =>
                setFile((current) => (current ? { ...current, text } : current))
              }
              onClearClick={() => setFile(null)}
            />
            <FormHelperText>
              <HelperText>
                <HelperTextItem>
                  {isEdit
                    ? t('secrets.form.newValueHelp')
                    : t('secrets.form.valueHelp')}
                </HelperTextItem>
              </HelperText>
            </FormHelperText>
          </FormGroup>
          {isEdit ? (
            <FormGroup
              label={t('secrets.form.use')}
              fieldId="secret-use-fixed"
            >
              {secret.refreshUse ? (
                <LabelGroup numLabels={16}>
                  {secret.refreshUse.allowedEndpoints.map((endpoint) => (
                    <Label key={endpoint} isCompact color="blue">
                      {endpoint}
                    </Label>
                  ))}
                </LabelGroup>
              ) : (
                <Label isCompact color="grey">
                  {t('secrets.use.revealOnly')}
                </Label>
              )}
              <FormHelperText>
                <HelperText>
                  <HelperTextItem>{t('secrets.form.useFixed')}</HelperTextItem>
                </HelperText>
              </FormHelperText>
            </FormGroup>
          ) : (
            <FormGroup
              label={t('secrets.form.use')}
              isRequired
              role="radiogroup"
              fieldId="secret-use"
            >
              <Radio
                id="secret-use-refresh"
                name="secret-use"
                data-testid="secret-use-refresh"
                label={t('secrets.form.useRefresh')}
                description={t('secrets.form.useRefreshHelp')}
                isChecked={forRefresh}
                onChange={() => setForRefresh(true)}
                body={
                  forRefresh && (
                    <>
                      <Content component="small">
                        {t('secrets.form.endpoints')}
                      </Content>
                      {endpoints.map((endpoint, index) => (
                        <Flex
                          key={index}
                          gap={{ default: 'gapSm' }}
                          alignItems={{ default: 'alignItemsFlexStart' }}
                          flexWrap={{ default: 'nowrap' }}
                          className="pf-v6-u-mt-sm"
                        >
                          <FlexItem flex={{ default: 'flex_1' }}>
                            <TextInput
                              aria-label={t('secrets.form.endpointLabel', {
                                number: index + 1,
                              })}
                              data-testid={`secret-endpoint-${index}`}
                              placeholder="https://login.example.com/oauth2/token"
                              value={endpoint}
                              validated={
                                endpointProblems[index] ? 'error' : 'default'
                              }
                              onChange={(_event, next) =>
                                setEndpoints((current) =>
                                  current.map((item, i) =>
                                    i === index ? next : item,
                                  ),
                                )
                              }
                            />
                            {endpointProblems[index] && (
                              <FormHelperText>
                                <HelperText>
                                  <HelperTextItem variant="error">
                                    {t('secrets.form.endpointInvalid', {
                                      problem: endpointProblems[index],
                                    })}
                                  </HelperTextItem>
                                </HelperText>
                              </FormHelperText>
                            )}
                          </FlexItem>
                          <FlexItem>
                            <Button
                              variant="plain"
                              aria-label={t('secrets.form.endpointRemove', {
                                number: index + 1,
                              })}
                              isDisabled={endpoints.length === 1}
                              icon={<MinusCircleIcon />}
                              onClick={() =>
                                setEndpoints((current) =>
                                  current.filter((_, i) => i !== index),
                                )
                              }
                            />
                          </FlexItem>
                        </Flex>
                      ))}
                      <Button
                        variant="link"
                        icon={<PlusCircleIcon />}
                        data-testid="secret-endpoint-add"
                        onClick={() =>
                          setEndpoints((current) => [...current, ''])
                        }
                      >
                        {t('secrets.form.endpointAdd')}
                      </Button>
                    </>
                  )
                }
              />
              <Radio
                id="secret-use-reveal"
                name="secret-use"
                data-testid="secret-use-reveal"
                className="pf-v6-u-mt-md"
                label={t('secrets.form.useReveal')}
                description={t('secrets.form.useRevealHelp')}
                isChecked={!forRefresh}
                onChange={() => setForRefresh(false)}
              />
              <Alert
                variant="info"
                isInline
                isPlain
                className="pf-v6-u-mt-md"
                title={t('secrets.form.useImmutable')}
                data-testid="secret-use-immutable"
              />
            </FormGroup>
          )}
          <FormGroup label={t('secrets.form.labels')} fieldId="secret-labels">
            <KeyValueEditor
              rows={labelRows}
              onChange={setLabelRows}
              testIdPrefix="secret-label"
              addLabel={t('secrets.form.labelAdd')}
              itemLabel="Label"
            />
          </FormGroup>
          {mutation.isError && (
            <Alert
              variant="danger"
              isInline
              title={
                isEdit
                  ? t('secrets.form.updateFailed')
                  : t('secrets.form.createFailed')
              }
              data-testid="secret-form-error"
            >
              {(mutation.error as Error).message}
            </Alert>
          )}
        </Form>
      </ModalBody>
      <ModalFooter>
        <Button
          variant="primary"
          onClick={submit}
          isDisabled={!canSubmit || mutation.isPending}
          isLoading={mutation.isPending}
          data-testid="secret-form-submit"
        >
          {isEdit ? t('secrets.form.save') : t('secrets.form.create')}
        </Button>
        <Button variant="link" onClick={onClose}>
          {t('secrets.form.cancel')}
        </Button>
      </ModalFooter>
    </Modal>
  );
};

// The form is mounted when the dialog opens and unmounted when it closes, so
// that the value typed into it, and the request that carried it, do not
// outlive the dialog (see ConfigureRefreshModal).
const SecretFormModal: React.FC<SecretFormModalProps> = (props) =>
  props.isOpen ? <SecretForm {...props} /> : null;

export default SecretFormModal;
