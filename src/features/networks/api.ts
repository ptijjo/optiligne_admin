import { api } from '@/api/client';

import {
  networksSchema,
  networkVersionsSchema,
  importJobSchema,
  importJobsSchema,
  type Network,
  type NetworkVersion,
  type ImportJob,
} from '@/features/networks/types';

export const MAX_ARCHIVE_BYTES = 512 * 1024 * 1024;

export function listNetworks(): Promise<Network[]> {
  return api.get('/admin/networks', networksSchema);
}

export function listNetworkVersions(
  networkId: string,
): Promise<NetworkVersion[]> {
  return api.get(
    `/admin/networks/${encodeURIComponent(networkId)}/versions`,
    networkVersionsSchema,
  );
}

export function listNetworkImports(
  networkId: string,
): Promise<ImportJob[]> {
  return api.get(
    `/admin/networks/${encodeURIComponent(networkId)}/imports`,
    importJobsSchema,
  );
}

export function uploadNetworkArchive(
  networkId: string,
  file: File,
): Promise<ImportJob> {
  const formData = new FormData();

  formData.append('file', file);

  return api.post(
    `/admin/networks/${encodeURIComponent(networkId)}/imports`,
    formData,
    importJobSchema,
    {
      timeoutMs: 180_000,
    },
  );
}