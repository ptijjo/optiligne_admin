'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';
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
  return key[0] === 'networks' && key[1] === networkId &&
    (key[2] === 'versions' || key[2] === 'imports' ||
      key[2] === 'assignment-options' || key[2] === 'assignment-history' ||
      key[2] === 'reconciliations' || key[3] === 'reconciliations' ||
      key[3] === 'assignments' || key[3] === 'assignment-create-routes' ||
      key[3] === 'routes' || key[3] === 'trips' || key[3] === 'circuit');
}

function isDraftMutation(key: QueryKey | undefined, networkId: string) {
  return key?.[0] === 'networks' && key[1] === networkId && (key[2] === 'import-upload' || key[2] === 'assignment-write' || key[2] === 'reconciliation-write' || key[2] === 'circuit-write');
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
  const [blocked, setBlocked] = useState(false);

  const permissions = useQuery({
    queryKey: networkPermissionsKey(networkId),
    queryFn: ({ signal }) => getNetworkPermissions(networkId, signal),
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
      if (blockedRef.current) return;
      blockedRef.current = true;
      setBlocked(true);
      void queryClient.invalidateQueries({
        queryKey: networkPermissionsKey(networkId),
        exact: true,
      });
    }
    const unsubscribeQuery = queryClient.getQueryCache().subscribe((event) => {
      if (event.type === 'updated' && event.action.type === 'error' &&
          isDraftRead(event.query.queryKey, networkId) && permissionDenied(event.action.error)) {
        block();
      }
    });
    const unsubscribeMutation = queryClient.getMutationCache().subscribe((event) => {
      if (event.type === 'updated' && event.action.type === 'error' &&
          isDraftMutation(event.mutation.options.mutationKey, networkId) && permissionDenied(event.action.error)) {
        block();
      }
    });
    return () => { unsubscribeQuery(); unsubscribeMutation(); };
  }, [networkId, queryClient]);

  async function refresh() {
    const result = await permissions.refetch();
    if (result.isSuccess && !result.isFetching) {
      blockedRef.current = false;
      setBlocked(false);
    }
  }

  const checking = permissions.isFetching || permissions.isPending || !permissions.isFetchedAfterMount;
  const denied = blocked || (permissions.isError && permissionDenied(permissions.error)) ||
    (permissions.isSuccess && !permissions.data.canRead);
  const allowed = !checking && !denied && permissions.isSuccess && permissions.data.canRead;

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
