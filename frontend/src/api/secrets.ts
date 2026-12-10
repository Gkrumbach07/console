import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { RESOURCE_POLL_MS } from '../constants';
import { del, get, patch, post } from './client';
import type { ApiError } from './client';
import { secretKeys } from './queryKeys';
import type {
  CreateSecretRequest,
  DeleteResult,
  Secret,
  UpdateSecretRequest,
} from '../types';

// Workspace secrets (OpenShell RFC 0024): named values a provider's refresh
// configuration can draw on. The gateway returns their metadata and never a
// value, so nothing read here is secret; what is written is.

const secretsPath = (workspace: string): string =>
  `/api/v1/workspaces/${encodeURIComponent(workspace)}/secrets`;

const secretPath = (workspace: string, name: string): string =>
  `${secretsPath(workspace)}/${encodeURIComponent(name)}`;

export const listSecrets = (workspace: string): Promise<Secret[]> =>
  get<Secret[]>(secretsPath(workspace));

export const createSecret = (
  workspace: string,
  body: CreateSecretRequest,
): Promise<Secret> => post<Secret>(secretsPath(workspace), body);

export const updateSecret = (
  workspace: string,
  name: string,
  body: UpdateSecretRequest,
): Promise<Secret> => patch<Secret>(secretPath(workspace, name), body);

export const deleteSecret = (
  workspace: string,
  name: string,
): Promise<DeleteResult> => del<DeleteResult>(secretPath(workspace, name));

// Whether an error from the list says the gateway does not serve workspace
// secrets, and not that reading them failed.
//
// A gateway from before workspace secrets does not know the call at all,
// which the BFF relays as 501. A gateway that has them answers the list even
// while its operator has them switched off (enable_workspace_secrets gates
// creating a secret and referencing one, not reading), so "off" shows as an
// empty list and as the gateway's refusal in the Create dialog. A failed
// precondition on the list, relayed as 409, is the gateway saying its
// deployment cannot serve secrets: listing reads nothing a write could
// conflict with, so it is nothing else.
export const isSecretsUnavailable = (error: unknown): boolean => {
  const status = (error as ApiError | null)?.status;
  return status === 409 || status === 501;
};

// The same as the pace of the other resource lists: nothing else brings in a
// secret that was created or rotated from the CLI.
const SECRET_POLL_MS = RESOURCE_POLL_MS;

export const useSecrets = (
  workspace: string,
  options?: { enabled?: boolean },
) =>
  useQuery({
    queryKey: secretKeys.all(workspace),
    queryFn: () => listSecrets(workspace),
    // A gateway that does not serve secrets will not start to between two
    // tries, and the answer is shown as it is.
    retry: false,
    // Nor is it asked again every few seconds for the rest of the visit.
    refetchInterval: (query) =>
      isSecretsUnavailable(query.state.error) ? false : SECRET_POLL_MS,
    enabled: options?.enabled ?? true,
  });

// A request that carries a secret's value is not kept once nothing reads it
// (see SECRET_REQUEST_GC_MS in providers.ts).
const SECRET_REQUEST_GC_MS = 0;

export const useCreateSecret = (workspace: string) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateSecretRequest) => createSecret(workspace, body),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: secretKeys.all(workspace) }),
    gcTime: SECRET_REQUEST_GC_MS,
  });
};

export const useUpdateSecret = (workspace: string) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ name, ...body }: UpdateSecretRequest & { name: string }) =>
      updateSecret(workspace, name, body),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: secretKeys.all(workspace) }),
    gcTime: SECRET_REQUEST_GC_MS,
  });
};

export const useDeleteSecret = (workspace: string) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (name: string) => deleteSecret(workspace, name),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: secretKeys.all(workspace) }),
  });
};
