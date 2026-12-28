'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient, type QueryClient, type QueryKey } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';

import { isApiError } from '@/api/errors';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  getNetworkPermissions,
  networkPermissionsKey,
  type NetworkPermissions,
} from '@/features/networks/network-permissions-api';

function isDraftRead(key: QueryKey, networkId: string) {
  return key[0] === 'networks' && key[1] === networkId && key[2] !== 'publications' &&
    (key[2] === 'versions' || key[2] === 'imports' ||
      key[2] === 'assignment-options' || key[2] === 'assignment-history' ||
      key[2] === 'reconciliations' || key[3] === 'reconciliations' ||
      key[3] === 'assignments' || key[3] === 'assignment-create-routes' ||
      key[3] === 'routes' || key[3] === 'trips' || key[3] === 'circuit');
}

function isDraftMutation(key: QueryKey | undefined, networkId: string) {
  return key?.[0] === 'networks' && key[1] === networkId && (key[2] === 'import-upload' || key[2] === 'assignment-write' || key[2] === 'reconciliation-write' || key[2] === 'circuit-write');
}

function purgeSettledDraftWrites(queryClient: QueryClient, networkId: string) {
  const cache = queryClient.getMutationCache();
  for (const mutation of cache.getAll()) {
    if (mutation.state.status !== 'pending' &&
        isDraftMutation(mutation.options.mutationKey, networkId)) {
      cache.remove(mutation);
    }
  }
}

function purgeDraftCache(queryClient: QueryClient, networkId: string) {
  const filter = { predicate: ({ queryKey }: { queryKey: QueryKey }) => isDraftRead(queryKey, networkId) };
  // Cancel the retryer as well as remove the cached value: even a server
  // response that ignores AbortSignal must not populate a removed query.
  void queryClient.cancelQueries(filter);
  queryClient.removeQueries(filter);
  purgeSettledDraftWrites(queryClient, networkId);
}

function permissionDenied(error: unknown) {
  return isApiError(error) && (error.status === 401 || error.status === 403);
}

type Props = {
  networkId: string;
  children: (permissions: NetworkPermissions) => ReactNode;
};

// Each selected network mounts its own gate. Never mount draft queries or
// upload controls using cached permissions, including during a recheck.
export function NetworkPermissionGate({ networkId, children }: Props) {
  const queryClient = useQueryClient();
  const blockedRef = useRef(false);
  const denialGeneration = useRef(0);
  const refreshGeneration = useRef(0);
  const [blocked, setBlocked] = useState(false);

  const permissions = useQuery({
    queryKey: networkPermissionsKey(networkId),
    queryFn: async ({ signal }) => {
      try {
        const result = await getNetworkPermissions(networkId, signal);
        if (!signal.aborted) {
          if (!result.canRead) purgeDraftCache(queryClient, networkId);
          else if (!result.canEdit) purgeSettledDraftWrites(queryClient, networkId);
        }
        return result;
      } catch (error) {
        if (!signal.aborted) purgeDraftCache(queryClient, networkId);
        throw error;
      }
    },
    retry: false,
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    networkMode: 'always',
  });

  // Even a still-valid JWT can lose its scoped grants. A backend refusal
  // immediately removes trust; recovering requires an explicit fresh check.
  useEffect(() => {
    function block() {
      // Every refusal matters, including one received while already blocked.
      // A manual check started before this refusal cannot restore trust.
      denialGeneration.current += 1;
      const wasBlocked = blockedRef.current;
      blockedRef.current = true;
      setBlocked(true);
      purgeDraftCache(queryClient, networkId);

      if (!wasBlocked) {
        void queryClient.invalidateQueries({
          queryKey: networkPermissionsKey(networkId),
          exact: true,
        });
      }
    }
    const unsubscribeQuery = queryClient.getQueryCache().subscribe((event) => {
      if (event.type === 'updated' && event.action.type === 'error' &&
          isDraftRead(event.query.queryKey, networkId) && permissionDenied(event.action.error)) {
        block();
      }
    });
    const unsubscribeMutation = queryClient.getMutationCache().subscribe((event) => {
      if (event.type !== 'updated' ||
          !isDraftMutation(event.mutation.options.mutationKey, networkId)) {
        return;
      }

      if (event.action.type === 'error' && permissionDenied(event.action.error)) {
        block();
        return;
      }

      // Keep tracking already-sent operations until they settle; removing
      // them does not cancel a server write. Discard terminal receipts
      // when the associated editing permission is no longer trusted.
      if (event.action.type === 'success' || event.action.type === 'error') {
        const key = networkPermissionsKey(networkId);
        const state = queryClient.getQueryState(key);
        const rights = queryClient.getQueryData<NetworkPermissions>(key);
        if (blockedRef.current || state?.status !== 'success' ||
            state.fetchStatus !== 'idle' || !rights?.canEdit) {
          queryClient.getMutationCache().remove(event.mutation);
        }
      }
    });
    return () => { unsubscribeQuery(); unsubscribeMutation(); };
  }, [networkId, queryClient]);

  async function refresh() {
    const denial = denialGeneration.current;
    const attempt = ++refreshGeneration.current;
    const result = await permissions.refetch();
    if (denial === denialGeneration.current &&
        attempt === refreshGeneration.current &&
        result.isSuccess && !result.isFetching && result.data.canRead) {
      blockedRef.current = false;
      setBlocked(false);
    }
  }

  const checking = permissions.isFetching || permissions.isPending || !permissions.isFetchedAfterMount;
  const denied = blocked || (permissions.isError && permissionDenied(permissions.error)) ||
    (permissions.isSuccess && !permissions.data.canRead);
  const allowed = !checking && !denied && permissions.isSuccess && permissions.data.canRead;

  // Also purge on a failed or negative permission check itself, even when
  // the gate was never opened (for example after returning to a network).
  useEffect(() => {
    if (!checking && (denied || permissions.isError)) {
      purgeDraftCache(queryClient, networkId);
    }
  }, [checking, denied, permissions.isError, queryClient, networkId]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground" role="status">
          {checking ? 'Vérification des droits du réseau…' :
            allowed && permissions.data?.canEdit ? 'Édition autorisée' :
            allowed ? 'Consultation uniquement' : 'Droits du réseau'}
        </p>
        <Button type="button" variant="outline" size="sm" disabled={checking}
          onClick={() => void refresh()}>
          <RefreshCw className="size-3" /> Actualiser les droits du réseau
        </Button>
      </div>
      {!checking && denied && (
        <Alert variant="destructive"><AlertDescription>Accès au réseau refusé.</AlertDescription></Alert>
      )}
      {!checking && !denied && permissions.isError && (
        <Alert variant="destructive"><AlertDescription>Impossible de vérifier les droits du réseau.</AlertDescription></Alert>
      )}
      {allowed && permissions.isSuccess && children(permissions.data)}
    </div>
  );
}
