export default {
  title: 'Workspaces',
  description:
    'Workspaces are hard isolation boundaries for sandboxes, providers, and members.',
  loading: 'Loading workspaces',
  loadFailed: 'Failed to load workspaces',
  empty: {
    title: 'No workspaces',
    // The sentence that was here is now the page description, which the empty
    // state is shown under. This one says what to do instead of repeating it.
    body: 'Create one to give a team sandboxes, providers and members of its own.',
    // Only a platform admin can create a workspace; anyone else is added to
    // one.
    bodyMember: 'Ask a platform admin to add you to a workspace.',
  },
  create: 'Create workspace',
  actionsToolbar: 'Workspace actions',
  pagination: {
    loadFailed: 'Could not load this page',
    startAtFirst: 'Start at first page',
  },
  filter: {
    label: 'Filter workspaces by label selector',
    placeholder: 'Filter by label, e.g. env=staging',
    apply: 'Apply label filter',
    clear: 'Clear label filter',
    noMatch: 'No workspaces match this label selector.',
    failed: 'The label selector could not be applied',
  },
  table: {
    ariaLabel: 'Workspaces',
    name: 'Name',
    phase: 'Phase',
    labels: 'Labels',
    age: 'Age',
    actions: 'Actions',
  },
  delete: {
    action: 'Delete',
    title: 'Delete workspace?',
    body: 'Workspace "{{name}}" and everything in it (sandboxes, providers, members) will be deleted. A workspace that still holds secrets is not deleted: delete its secrets first.',
    toast: 'Workspace "{{name}}" deleted',
  },
  // Deleting the workspaces that are selected. {{total}} is two or more.
  bulkDelete: {
    menu: 'Actions',
    action: 'Delete selected',
    actionCount: 'Delete selected ({{total}})',
    selectAll: 'Select all workspaces',
    title: 'Delete {{total}} workspaces?',
    body: 'These workspaces and everything in them (sandboxes, providers, members) will be deleted: {{names}}. A workspace that still holds secrets is not deleted: delete its secrets first.',
    // What has to be typed to confirm. It is shown in the dialog.
    confirmPhrase: 'delete {{total}} workspaces',
    toast: '{{total}} workspaces deleted',
    // Some of the selected workspaces were deleted and some were not.
    toastSome: 'Workspaces deleted: {{names}}',
  },
  members: {
    add: {
      // Under the subject field of the Add member dialog. {{action}} is the
      // user menu's item that copies the signed-in user's subject.
      subjectHelp:
        'The OIDC subject (the "sub" claim) of the user, usually not their email address or username. Once they can sign in, they get it from "{{action}}" in the user menu.',
    },
  },
  // Workspace secrets: the Secrets tab of a workspace, its dialogs, and the
  // part of Configure refresh that draws on a secret.
  secrets: {
    tab: 'Secrets',
    description:
      'Secrets hold values that provider credential refresh draws on, such as an OAuth client secret shared by several providers. OpenShell never injects a secret into a sandbox and never shows its value again.',
    loading: 'Loading secrets',
    loadFailed: 'Failed to load secrets',
    refreshFailed: 'The secrets could not be refreshed',
    retry: 'Retry',
    create: 'Create secret',
    edit: 'Edit',
    actionsToolbar: 'Secret actions',
    table: 'Workspace secrets',
    // Beside the name of a secret whose deletion has started and not finished.
    deleting: 'Deleting',
    columns: {
      name: 'Name',
      use: 'Use',
      valueUpdated: 'Value updated',
      labels: 'Labels',
      created: 'Created',
      actions: 'Actions',
    },
    use: {
      refresh: 'Refresh material',
      revealOnly: 'Reveal only',
      // {{name}} is the secret's name. Names the list of its endpoints.
      endpoints: 'Token endpoints {{name}} may be sent to',
    },
    empty: {
      title: 'No secrets',
      body: 'Store a value once, such as an OAuth client secret, and reference it from the credential refresh of every provider that needs it. Rotating the secret then reaches all of them.',
    },
    // The gateway does not serve workspace secrets.
    unavailable: {
      title: 'This gateway does not serve workspace secrets',
      body: 'Workspace secrets need an OpenShell gateway release that has them, with enable_workspace_secrets set by its operator. Until then each provider holds its own refresh material.',
      // {{message}} is the gateway's own message.
      gatewaySaid: 'The gateway said: {{message}}',
    },
    delete: {
      action: 'Delete',
      title: 'Delete secret?',
      body: 'Secret "{{name}}" and its value will be deleted. The gateway refuses while a provider\'s credential refresh still references it: use "Inline secrets" on that provider first, which gives the provider its own copy, or configure its refresh again.',
    },
    form: {
      createTitle: 'Create secret',
      // {{name}} is the secret's name.
      editTitle: 'Edit secret {{name}}',
      description:
        'The value is stored by the gateway and is not shown again here.',
      name: 'Name',
      nameHelp:
        'Lowercase letters, digits and hyphens, up to 63 characters. It cannot be changed.',
      nameInvalid:
        'Use lowercase letters, digits and hyphens, starting and ending with a letter or digit, up to 63 characters.',
      descriptionLabel: 'Description',
      value: 'Value',
      newValue: 'New value',
      valueHelp:
        'Type or paste the value, or read it from a file. A file is stored exactly as read, line breaks included, which a private key needs.',
      newValueHelp:
        'Leave empty to keep the stored value. A new value reaches each provider that references this secret at its next refresh; "Rotate now" on the provider applies it at once.',
      // In the value field while a file supplies it. {{name}} is the file's.
      valueFromFile: 'Read from {{name}}',
      filePlaceholder: 'Or read the value from a file',
      fileBrowse: 'Choose file',
      use: 'Use',
      useRefresh: 'Provider refresh material',
      useRefreshHelp:
        "A provider's credential refresh can reference this secret, and the gateway sends its value only to the token endpoints listed here.",
      useReveal: 'Reveal only',
      useRevealHelp:
        'No refresh can use it. Only a gateway operator can read the value, and only where the gateway allows that.',
      useImmutable:
        'The use and the token endpoints are fixed when the secret is created. To change them, create another secret.',
      // Under the use of a secret that is being edited.
      useFixed: 'Fixed when the secret was created.',
      endpoints:
        'Allowed token endpoints: absolute https URLs (http for a loopback host), matched exactly.',
      // {{number}} counts the endpoint fields from 1.
      endpointLabel: 'Allowed token endpoint {{number}}',
      endpointRemove: 'Remove token endpoint {{number}}',
      endpointAdd: 'Add token endpoint',
      // {{problem}} is one of: "must be an absolute URL", "must use https, or
      // http for a loopback host", and so on.
      endpointInvalid: 'The endpoint {{problem}}.',
      labels: 'Labels',
      labelAdd: 'Add label',
      create: 'Create',
      save: 'Save',
      cancel: 'Cancel',
      created: 'Secret "{{name}}" created',
      updated: 'Secret "{{name}}" updated',
      createFailed: 'Create secret failed',
      updateFailed: 'Update secret failed',
    },
    // Configure credential refresh: where one secret input comes from.
    refresh: {
      // {{key}} is the material key, such as client_secret.
      sourceLabel: 'Where {{key}} comes from',
      sourceValue: 'Enter a value',
      sourceSecret: 'Use workspace secret',
      secretLabel: 'Workspace secret for {{key}}',
      choose: 'Select a secret',
      none: 'No secret allows this token endpoint',
      // An option: a secret chosen earlier that the endpoint no longer fits.
      notAllowed: '{{name}} (does not allow this token endpoint)',
      help: 'A workspace secret is read at every refresh, so rotating it reaches every provider that references it. Only secrets created as refresh material are offered, and the gateway checks that each allows the token endpoint.',
      // {{endpoint}} is the token endpoint the refresh will call.
      helpEndpoint:
        'A workspace secret is read at every refresh, so rotating it reaches every provider that references it. Only secrets that allow {{endpoint}} are offered.',
      // In the refresh status table, before the secrets a refresh draws on.
      column: 'Workspace secrets:',
      inline: 'Inline secrets',
      inlineTitle: 'Inline workspace secrets?',
      // {{credential}} is the credential key, {{secrets}} the secret names.
      inlineBody:
        'The refresh of "{{credential}}" gets its own copy of what it now takes from {{secrets}}, and stops referencing them. Its current grant is kept. After this, rotating the workspace secret no longer reaches this provider. A secret that no refresh references any more can be deleted.',
      inlineConfirm: 'Inline',
      inlineFailed: 'Inline secrets failed',
      inlined: 'Inlined the workspace secrets of "{{credential}}"',
    },
  },
  // The list is refreshed in the background, and a refresh failed.
  refreshFailed: {
    title: 'The workspace list could not be refreshed',
    stale: 'The workspaces shown were loaded earlier and may be out of date.',
  },
} as const;
