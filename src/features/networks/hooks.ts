'use client';

import {
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';

import {
  listNetworks,
  listNetworkVersions,
  listNetworkImports,
  uploadNetworkArchive,
} from '@/features/networks/api';

import { networkUploadKey } from '@/features/networks/network-permissions-api';

import type { ImportJob } from '@/features/networks/types';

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
    retry: false,
    enabled: Boolean(networkId),
  });
}

export function useNetworkImports(networkId: string) {
  return useQuery({
    queryKey: ['networks', networkId, 'imports'],
    queryFn: () => listNetworkImports(networkId),
    retry: false,
    enabled: Boolean(networkId),

    refetchInterval: (query) => {
      const hasRunningJob = query.state.data?.some(
        (job) =>
          job.status === 'pending' ||
          job.status === 'running',
      );

      return hasRunningJob ? 2_000 : 10_000;
    },

    refetchIntervalInBackground: false,
  });
}

export function useUploadNetworkArchive(
  networkId: string,
) {
  const queryClient = useQueryClient();

  const queryKey = [
    'networks',
    networkId,
    'imports',
  ];

  return useMutation({
    mutationKey: networkUploadKey(networkId),
    mutationFn: (file: File) =>
      uploadNetworkArchive(networkId, file),

    retry: false,

    onSuccess: (job) => {
      queryClient.setQueryData<ImportJob[]>(
        queryKey,
        (previous) => [
          job,
          ...(previous ?? []).filter(
            (item) => item.id !== job.id,
          ),
        ].slice(0, 20),
      );

      void queryClient.invalidateQueries({
        queryKey,
        exact: true,
      });
    },

    onError: () => {
      void queryClient.invalidateQueries({
        queryKey,
        exact: true,
      });
    },
  });
}