import type { QueryClient } from '@tanstack/react-query';
import { getPublicationState, listPublicationBuilds, type PublicationBuild, type PublicationState } from '@/features/networks/publication-api';

// A single lifecycle mutation at a time in this client, including global historic transitions.
export const PUBLICATION_LIFECYCLE_KEY = ['publication-lifecycle'] as const;

export function samePublicationState(a: PublicationState, b: PublicationState) {
  return a.networkId === b.networkId && a.enabled === b.enabled && a.timezone === b.timezone &&
    a.revision === b.revision && a.status === b.status && a.activeEffectiveVersionId === b.activeEffectiveVersionId &&
    a.globalActiveLegacyVersionId === b.globalActiveLegacyVersionId && a.globalActiveLegacyRetired === b.globalActiveLegacyRetired &&
    a.latestEvent?.id === b.latestEvent?.id;
}

export async function readFreshPublicationTarget(queryClient: QueryClient, build: PublicationBuild, offset: number, signal: AbortSignal) {
  const [state, page] = await Promise.all([
    queryClient.fetchQuery({ queryKey: ['networks', build.networkId, 'publications', 'state'], staleTime: 0, retry: false,
      queryFn: async ({ signal: stateSignal }) => {
        const fresh = await getPublicationState(build.networkId, stateSignal);
        if (fresh.networkId !== build.networkId) throw new Error('Réseau inattendu.');
        return fresh;
      } }),
    listPublicationBuilds(build.networkId, offset, signal),
  ]);
  if (page.offset !== offset || page.items.some((item) => item.networkId !== build.networkId)) throw new Error('Liste de versions incohérente.');
  const matches = page.items.filter((item) => item.effectiveVersionId === build.effectiveVersionId);
  const fresh = matches[0];
  if (matches.length !== 1 || !fresh || fresh.fingerprint !== build.fingerprint || fresh.sourceVersionId !== build.sourceVersionId) {
    throw new Error('La version a changé ou n’apparaît plus dans la page consultée. Actualisez la liste.');
  }
  return { state, fresh };
}

export function invalidatePublicationLifecycleReads(queryClient: QueryClient, networkId: string) {
  // An HTTP failure can follow a committed event. Update read models, not from the POST receipt.
  // Active flags are also shown by the network summary and version cards.
  // These exact keys do not invalidate permissions, imports or draft details.
  void queryClient.invalidateQueries({ queryKey: ['networks'], exact: true });
  void queryClient.invalidateQueries({ queryKey: ['networks', networkId, 'versions'], exact: true });
  // Historic transitions are global, including projections for other networks.
  void queryClient.invalidateQueries({ predicate: ({ queryKey }) => queryKey[0] === 'networks' && queryKey[2] === 'publications' &&
    (queryKey[3] === 'state' || queryKey[3] === 'builds' || queryKey[3] === 'history') });
  void queryClient.invalidateQueries({ predicate: ({ queryKey }) => queryKey[0] === 'networks' && queryKey[2] === 'publications' &&
    (queryKey[3] === 'activation-check' || queryKey[3] === 'recovery-check'), refetchType: 'none' });
}
