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
import { isApiError } from '@/api/errors';
import { networkDraftMutationOptions, runNetworkDraftWrite } from '@/features/networks/network-draft-mutation';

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
    ...networkDraftMutationOptions,
    mutationKey: networkUploadKey(networkId),
    mutationFn: (file: File) =>
      runNetworkDraftWrite(() => uploadNetworkArchive(networkId, file)),

    onSuccess: async () => {
      // Do not seed the cache from a late write receipt. Refresh only
      // existing active readers; after revocation there are none.
      await queryClient.invalidateQueries({
        queryKey,
        exact: true,
      });
    },

    onError: (error) => {
      if (isApiError(error) &&
          (error.status === 401 || error.status === 403 || error.code === 'offline')) {
        return;
      }
      void queryClient.invalidateQueries({
        queryKey,
        exact: true,
      });
    },
  });
}
