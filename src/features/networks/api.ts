import { api } from '@/api/client';

import {
  networksSchema,
  networkVersionsSchema,
  type Network,
  type NetworkVersion,
} from '@/features/networks/types';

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