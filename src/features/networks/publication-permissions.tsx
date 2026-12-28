'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';

import { ApiError } from '@/api/errors';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { getPublicationPermissions, type PublicationPermissions } from '@/features/networks/publication-api';
import { PUBLICATION_LIFECYCLE_KEY } from '@/features/networks/publication-lifecycle';

export function publicationPermissionsKey(networkId: string) {
  return ['networks', networkId, 'publications', 'permissions'] as const;
}

function isPublicationQuery(key: QueryKey, networkId: string) {
  return key[0] === 'networks' && key[1] === networkId && key[2] === 'publications' && key[3] !== 'permissions';
}

function isPublicationMutation(key: QueryKey | undefined, networkId: string) {
  if (!key) return false;
  return isPublicationQuery(key, networkId) ||
    (key[0] === PUBLICATION_LIFECYCLE_KEY[0] && key[1] === networkId);
}

function permissionDenied(error: unknown) {
  return error instanceof ApiError && (error.status === 403 || error.status === 401);
}

type Props = {
  networkId: string;
  children: (permissions: PublicationPermissions) => ReactNode;
};

// A dedicated gate keeps every publication read and command unmounted until
// the permission check completes. Cached permissions never authorize a new mount.
export function PublicationPermissionGate({ networkId, children }: Props) {
  const queryClient = useQueryClient();
  const blockedRef = useRef(false);
  const [blocked, setBlocked] = useState(false);
  const permissions = useQuery({
    queryKey: publicationPermissionsKey(networkId),
    queryFn: ({ signal }) => getPublicationPermissions(networkId, signal),
    retry: false,
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    networkMode: 'always',
  });

  // Errors on scoped reads or writes revoke local trust immediately. The
  // backend remains authoritative; never retry the rejected mutation.
  useEffect(() => {
    function block() {
      if (blockedRef.current) return;
      blockedRef.current = true;
      setBlocked(true);
      void queryClient.invalidateQueries({ queryKey: publicationPermissionsKey(networkId), exact: true });
    }
    const unsubscribeQuery = queryClient.getQueryCache().subscribe((event) => {
      if (event.type === 'updated' && event.action.type === 'error' &&
          isPublicationQuery(event.query.queryKey, networkId) && permissionDenied(event.action.error)) {
        block();
      }
    });
    const unsubscribeMutation = queryClient.getMutationCache().subscribe((event) => {
      if (event.type === 'updated' && event.action.type === 'error' &&
          isPublicationMutation(event.mutation.options.mutationKey, networkId) && permissionDenied(event.action.error)) {
        block();
      }
    });
    return () => { unsubscribeQuery(); unsubscribeMutation(); };
  }, [networkId, queryClient]);

  async function refresh() {
    // Stay closed until a new explicit check has actually succeeded.
    const result = await permissions.refetch();
    if (result.isSuccess && !result.isFetching) {
      blockedRef.current = false;
      setBlocked(false);
    }
  }

  const checking = permissions.isFetching || permissions.isPending || !permissions.isFetchedAfterMount;
  const denied = blocked || (permissions.isError && permissionDenied(permissions.error)) ||
    (permissions.isSuccess && !permissions.data.canPublish);
  const allowed = !checking && !denied && permissions.isSuccess &&
    permissions.data.canPublish;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground" role="status">
          {checking ? 'Vérification des habilitations…' :
            allowed ? 'Habilitations vérifiées' : 'Habilitations de publication'}
        </p>
        <Button type="button" variant="outline" size="sm" disabled={checking}
          onClick={() => void refresh()}>
          <RefreshCw className="size-3" /> Actualiser les habilitations
        </Button>
      </div>
      {!checking && denied && (
        <Alert variant="destructive"><AlertDescription>Accès aux publications refusé.</AlertDescription></Alert>
      )}
      {!checking && !denied && permissions.isError && (
        <Alert variant="destructive"><AlertDescription>Impossible de vérifier les habilitations.</AlertDescription></Alert>
      )}
      {allowed && permissions.isSuccess && children(permissions.data)}
    </div>
  );
}
