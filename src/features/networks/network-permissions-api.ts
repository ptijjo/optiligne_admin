import { z } from 'zod';
import { api } from '@/api/client';

export const networkPermissionsSchema = z.object({
  canRead: z.boolean(),
  canEdit: z.boolean(),
  canPublish: z.boolean(),
  canManageEditorGrants: z.boolean(),
}).refine(
  (p) => (!p.canEdit || p.canRead) &&
    (!p.canPublish || p.canRead) &&
    (!p.canManageEditorGrants || (p.canRead && p.canEdit && p.canPublish)),
  { message: 'Habilitations réseau incohérentes.' },
);

export type NetworkPermissions = z.infer<typeof networkPermissionsSchema>;

export function getNetworkPermissions(
  networkId: string,
  signal?: AbortSignal,
): Promise<NetworkPermissions> {
  return api.get(
    `/admin/networks/${encodeURIComponent(networkId)}/permissions`,
    networkPermissionsSchema,
    { signal },
  );
}

export function networkPermissionsKey(networkId: string) {
  return ['networks', networkId, 'permissions'] as const;
}

export function networkUploadKey(networkId: string) {
  return ['networks', networkId, 'import-upload'] as const;
}

export function networkCircuitWriteKey(networkId: string) {
  return ['networks', networkId, 'circuit-write'] as const;
}
