import { useState } from 'react';
import {
  Alert,
  Button,
  Checkbox,
  Flex,
  FlexItem,
  FormGroup,
  FormHelperText,
  FormSelect,
  FormSelectOption,
  HelperText,
  HelperTextItem,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  TextInput,
} from '@patternfly/react-core';
import { MinusCircleIcon, PlusCircleIcon } from '@patternfly/react-icons';

import { useMaterialEntries } from '../../hooks/useMaterialEntries';
import { useI18n } from '../../i18n';
import type {
  ConfigureProviderRefreshRequest,
  ProviderProfile,
  RefreshStrategy,
  Secret,
} from '../../types';
import { credentialForKey } from '../../utils/providerProfiles';
import {
  effectiveTokenEndpoint,
  materialKeyTakesWorkspaceSecret,
  secretsForEndpoint,
} from '../../utils/workspaceSecrets';

type ConfigureRefreshModalProps = {
  isOpen: boolean;
  // The credential keys refresh can be configured for (see
  // refreshCredentialKeys).
  credentialNames: string[];
  // The profile the provider resolves to. When it declares a refresh for the
  // chosen credential, the strategy and the material that refresh needs are
  // filled in from it.
  profile?: ProviderProfile;
  // The workspace's secrets, which secret material can be taken from instead
  // of being typed in. Undefined when the gateway does not serve workspace
  // secrets or they could not be read: every value is then typed in, as it
  // was before there were any.
  secrets?: Secret[];
  isSubmitting: boolean;
  error?: string;
  onSubmit: (body: ConfigureProviderRefreshRequest) => void;
  onClose: () => void;
};

// The strategies the gateway performs itself, which are the ones refresh can
// be configured with: `openshell provider refresh configure --strategy` takes
// these four, and the gateway refuses a static or external strategy here as
// "not gateway-mintable".
const STRATEGIES: { value: RefreshStrategy; label: string }[] = [
  { value: 'oauth2-refresh-token', label: 'OAuth2 Refresh Token' },
  { value: 'oauth2-client-credentials', label: 'OAuth2 Client Credentials' },
  { value: 'google-service-account-jwt', label: 'Google Service Account JWT' },
  { value: 'aws-sts-assume-role', label: 'AWS STS Assume Role' },
];

// The strategy a profile declares, as this form's request spells it.
const declaredStrategy = (strategy: string): RefreshStrategy | undefined =>
  STRATEGIES.find(
    (option) => option.value === strategy.toLowerCase().replace(/_/g, '-'),
  )?.value;

const ConfigureRefreshForm: React.FC<ConfigureRefreshModalProps> = ({
  isOpen,
  credentialNames,
  profile,
  secrets,
  isSubmitting,
  error,
  onSubmit,
  onClose,
}) => {
  const { t } = useI18n('workspaces');
  const [credentialKey, setCredentialKey] = useState('');
  const [strategy, setStrategy] = useState<RefreshStrategy>(
    'oauth2-refresh-token',
  );
  const [expiresAt, setExpiresAt] = useState('');
  const entries = useMaterialEntries();

  const declared = credentialForKey(profile, credentialKey)?.refresh;
  const describe = (key: string): string | undefined =>
    declared?.material?.find((material) => material.name === key)?.description;

  // Choosing a credential the profile declares a refresh for starts the form
  // from that declaration: its strategy, and a row for each input it needs,
  // marked secret where the profile says so. The gateway checks the request
  // against the same declaration.
  const chooseCredential = (key: string) => {
    setCredentialKey(key);
    const refresh = credentialForKey(profile, key)?.refresh;
    const profileStrategy = refresh && declaredStrategy(refresh.strategy);
    if (!refresh || !profileStrategy) {
      return;
    }
    setStrategy(profileStrategy);
    const material = refresh.material ?? [];
    entries.replace(
      material.map((item) => item.name),
      material.filter((item) => item.secret).map((item) => item.name),
    );
  };

  // The token endpoint this refresh will call, when the form says enough to
  // tell. A workspace secret can supply material only for an endpoint it
  // allows, so the secrets offered are the ones that allow this one.
  const tokenEndpoint = effectiveTokenEndpoint(
    strategy,
    entries.toMaterialMap(),
    declared?.tokenUrl,
  );
  const offeredSecrets = secretsForEndpoint(secrets ?? [], tokenEndpoint);
  // Whether an entry may take its value from a workspace secret: only secret
  // material may, and not every key (see materialKeyTakesWorkspaceSecret).
  const takesSecret = (entry: { key: string; secret: boolean }): boolean =>
    secrets !== undefined &&
    entry.secret &&
    materialKeyTakesWorkspaceSecret(strategy, entry.key);
  const anyTakesSecret = entries.materialEntries.some(takesSecret);
  // An entry set to a workspace secret with none chosen yet.
  const awaitsSecret = entries.materialEntries.some(
    (entry) => entry.key && entry.secretName === '',
  );

  // A change of strategy or of an entry's key can leave an entry that no
  // longer may come from a workspace secret. It goes back to a typed value,
  // so that the request never names a reference the form no longer shows.
  const chooseStrategy = (next: RefreshStrategy) => {
    setStrategy(next);
    entries.materialEntries.forEach((entry, index) => {
      if (
        entry.secretName !== undefined &&
        !materialKeyTakesWorkspaceSecret(next, entry.key)
      ) {
        entries.setSecretName(index, undefined);
      }
    });
  };
  const changeKey = (index: number, key: string) => {
    entries.updateKey(index, key);
    if (
      entries.materialEntries[index]?.secretName !== undefined &&
      !materialKeyTakesWorkspaceSecret(strategy, key)
    ) {
      entries.setSecretName(index, undefined);
    }
  };

  const handleSubmit = () => {
    const material = entries.toMaterialMap();
    const body: ConfigureProviderRefreshRequest = {
      credentialKey,
      strategy,
    };
    if (Object.keys(material).length > 0) {
      body.material = material;
    }
    const materialSecrets = entries.toMaterialSecrets();
    if (Object.keys(materialSecrets).length > 0) {
      body.materialSecrets = materialSecrets;
    }
    const secretMaterialKeys = entries.getSecretMaterialKeys();
    if (secretMaterialKeys.length > 0) {
      body.secretMaterialKeys = secretMaterialKeys;
    }
    if (expiresAt) {
      body.expiresAtMs = new Date(expiresAt).getTime();
    }
    onSubmit(body);
  };

  return (
    <Modal
      variant="large"
      isOpen={isOpen}
      onClose={onClose}
      aria-label="Configure credential refresh"
    >
      <ModalHeader title="Configure credential refresh" />
      <ModalBody>
        <FormGroup
          label="Credential key"
          isRequired
          fieldId="refresh-credential-key"
        >
          <FormSelect
            id="refresh-credential-key"
            data-testid="refresh-credential-key"
            value={credentialKey}
            onChange={(_event, value) => chooseCredential(value)}
          >
            <FormSelectOption value="" label="Select a credential" isDisabled />
            {credentialNames.map((name) => (
              <FormSelectOption key={name} value={name} label={name} />
            ))}
          </FormSelect>
        </FormGroup>
        <FormGroup label="Strategy" isRequired fieldId="refresh-strategy">
          <FormSelect
            id="refresh-strategy"
            data-testid="refresh-strategy"
            value={strategy}
            onChange={(_event, value) =>
              chooseStrategy(value as RefreshStrategy)
            }
          >
            {STRATEGIES.map((s) => (
              <FormSelectOption key={s.value} value={s.value} label={s.label} />
            ))}
          </FormSelect>
          {declared && (
            <FormHelperText>
              <HelperText>
                <HelperTextItem>
                  The provider profile declares{' '}
                  {declared.strategy.toLowerCase()} for this credential
                  {declared.tokenUrl ? `, at ${declared.tokenUrl}` : ''}.
                </HelperTextItem>
              </HelperText>
            </FormHelperText>
          )}
        </FormGroup>
        <FormGroup
          label="Material (key/value pairs)"
          fieldId="refresh-material"
        >
          {entries.materialEntries.map((entry, index) => (
            <Flex
              key={index}
              gap={{ default: 'gapSm' }}
              alignItems={{ default: 'alignItemsCenter' }}
              flexWrap={{ default: 'nowrap' }}
              className="pf-v6-u-mb-sm"
            >
              <FlexItem flex={{ default: 'flex_1' }}>
                <TextInput
                  aria-label={`Material key ${index}`}
                  placeholder="Key"
                  value={entry.key}
                  onChange={(_event, value) => changeKey(index, value)}
                />
              </FlexItem>
              {takesSecret(entry) && (
                <FlexItem>
                  <FormSelect
                    aria-label={t('secrets.refresh.sourceLabel', {
                      key: entry.key,
                    })}
                    data-testid={`material-source-${index}`}
                    value={entry.secretName === undefined ? 'value' : 'secret'}
                    onChange={(_event, value) =>
                      entries.setSecretName(
                        index,
                        value === 'secret' ? '' : undefined,
                      )
                    }
                  >
                    <FormSelectOption
                      value="value"
                      label={t('secrets.refresh.sourceValue')}
                    />
                    <FormSelectOption
                      value="secret"
                      label={t('secrets.refresh.sourceSecret')}
                    />
                  </FormSelect>
                </FlexItem>
              )}
              <FlexItem flex={{ default: 'flex_1' }}>
                {entry.secretName !== undefined ? (
                  <FormSelect
                    aria-label={t('secrets.refresh.secretLabel', {
                      key: entry.key,
                    })}
                    data-testid={`material-secret-${index}`}
                    value={entry.secretName}
                    onChange={(_event, value) =>
                      entries.setSecretName(index, value)
                    }
                  >
                    <FormSelectOption
                      value=""
                      isDisabled
                      label={
                        offeredSecrets.length > 0
                          ? t('secrets.refresh.choose')
                          : t('secrets.refresh.none')
                      }
                    />
                    {/* A secret chosen before the endpoint changed is still
                        the form's choice, and is shown as one the endpoint
                        no longer fits. */}
                    {entry.secretName &&
                      !offeredSecrets.some(
                        (secret) => secret.metadata.name === entry.secretName,
                      ) && (
                        <FormSelectOption
                          value={entry.secretName}
                          label={t('secrets.refresh.notAllowed', {
                            name: entry.secretName,
                          })}
                        />
                      )}
                    {offeredSecrets.map((secret) => (
                      <FormSelectOption
                        key={secret.metadata.name}
                        value={secret.metadata.name}
                        label={secret.metadata.name}
                      />
                    ))}
                  </FormSelect>
                ) : (
                  <TextInput
                    aria-label={`Material value ${index}`}
                    placeholder={describe(entry.key) ?? 'Value'}
                    type={entry.secret ? 'password' : 'text'}
                    value={entry.value}
                    onChange={(_event, value) =>
                      entries.updateValue(index, value)
                    }
                  />
                )}
              </FlexItem>
              <FlexItem>
                <Checkbox
                  id={`secret-${index}`}
                  label="Secret"
                  isChecked={entry.secret}
                  onChange={(_event, checked) =>
                    entries.toggleSecret(index, checked)
                  }
                />
              </FlexItem>
              <FlexItem>
                <Button
                  variant="plain"
                  aria-label="Remove material entry"
                  onClick={() => entries.removeEntry(index)}
                  icon={<MinusCircleIcon />}
                />
              </FlexItem>
            </Flex>
          ))}
          <Button
            variant="link"
            icon={<PlusCircleIcon />}
            onClick={entries.addEntry}
            data-testid="add-material-entry"
          >
            Add material entry
          </Button>
          {anyTakesSecret && (
            <FormHelperText>
              <HelperText>
                <HelperTextItem data-testid="material-secret-help">
                  {tokenEndpoint
                    ? t('secrets.refresh.helpEndpoint', {
                        endpoint: tokenEndpoint,
                      })
                    : t('secrets.refresh.help')}
                </HelperTextItem>
              </HelperText>
            </FormHelperText>
          )}
        </FormGroup>
        <FormGroup label="Expires at (optional)" fieldId="refresh-expires">
          <TextInput
            id="refresh-expires"
            data-testid="refresh-expires"
            type="datetime-local"
            value={expiresAt}
            onChange={(_event, value) => setExpiresAt(value)}
          />
        </FormGroup>
        {error && (
          <Alert
            variant="danger"
            isInline
            title="Failed to configure refresh"
            className="pf-v6-u-mt-md"
          >
            {error}
          </Alert>
        )}
      </ModalBody>
      <ModalFooter>
        <Button
          variant="primary"
          onClick={handleSubmit}
          isLoading={isSubmitting}
          isDisabled={
            isSubmitting || !credentialKey || !strategy || awaitsSecret
          }
          data-testid="configure-refresh-submit"
        >
          Configure
        </Button>
        <Button variant="link" onClick={onClose} isDisabled={isSubmitting}>
          Cancel
        </Button>
      </ModalFooter>
    </Modal>
  );
};

// The form is mounted when the dialog opens and unmounted when it closes, so
// nothing typed into it outlives the dialog. What is typed here is refresh
// material: client secrets, private keys, refresh tokens. The dialog is
// closed by its owner when the gateway has accepted the refresh as well as
// by Cancel, and kept mounted it still held all of it the next time it
// opened, the secret values a click on "Secret" away from being shown.
const ConfigureRefreshModal: React.FC<ConfigureRefreshModalProps> = (props) =>
  props.isOpen ? <ConfigureRefreshForm {...props} /> : null;

export default ConfigureRefreshModal;
