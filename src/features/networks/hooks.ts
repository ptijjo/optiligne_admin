'use client';

import { useQuery } from '@tanstack/react-query';

import {
  listNetworks,
  listNetworkVersions,
} from '@/features/networks/api';

export function useNetworks() {
  return useQuery({
    queryKey: ['networks'],
    queryFn: listNetworks,
  });
}

export function useNetworkVersions(networkId: string) {
  return useQuery({
    queryKey: ['networks', networkId, 'versions'],
    queryFn: () => listNetworkVersions(networkId),
    enabled: Boolean(networkId),
  });
}