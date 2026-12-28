'use client';

import { Suspense, use } from 'react';
import { useSearchParams } from 'next/navigation';

import { VersionCircuit } from '@/features/networks/version-circuit';
import { NetworkPermissionGate } from '@/features/networks/network-permissions';

type Props = {
  params: Promise<{
    networkId: string;
    versionId: string;
  }>;
};

function CircuitPageInner({ params }: Props) {
  const { networkId, versionId } = use(params);
  const searchParams = useSearchParams();

  const routeId = searchParams.get('route_id') ?? '';
  const tripId = searchParams.get('trip_id') ?? '';

  if (!routeId || !tripId) {
    return <p className="p-4">Circuit non sélectionné.</p>;
  }

  return (
    <NetworkPermissionGate key={networkId} networkId={networkId}>
      {({ canEdit }) => (
        <VersionCircuit
          key={JSON.stringify([
            networkId,
            versionId,
            routeId,
            tripId,
            canEdit,
          ])}
          networkId={networkId}
          versionId={versionId}
          routeId={routeId}
          tripId={tripId}
          canEdit={canEdit}
        />
      )}
    </NetworkPermissionGate>
  );
}

export default function CircuitPage(props: Props) {
  return (
    <Suspense fallback={<p>Chargement...</p>}>
      <CircuitPageInner {...props} />
    </Suspense>
  );
}
