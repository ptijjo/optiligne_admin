'use client';

import { useState } from 'react';
import { Bus, Database } from 'lucide-react';
import { NetworkImports } from '@/features/networks/network-imports';
import { NetworkPermissionGate } from '@/features/networks/network-permissions';
import { PublicationDashboard } from '@/features/networks/publication-dashboard';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { VersionAssignments } from '@/features/networks/version-assignments';
import { Button } from '@/components/ui/button';
import { VersionCatalog } from '@/features/networks/version-catalog';
import { VersionReconciliations } from '@/features/networks/version-reconciliations';

import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';

import {
  useNetworks,
  useNetworkVersions,
} from '@/features/networks/hooks';

import type { Network, NetworkVersion } from '@/features/networks/types';
import { cn } from '@/lib/utils';

const numberFormatter = new Intl.NumberFormat('fr-FR');

function VersionCard({
  version,
  networkId,
  canEdit,
}: {
  version: NetworkVersion;
  networkId: string;
  canEdit: boolean;
}) {
  const [panel, setPanel] = useState<
  'catalog' | 'reconciliation' | 'assignments' | null
>(null);

  const stats = [
    { label: 'Lignes', value: version.route_count },
    { label: 'Courses', value: version.trip_count },
    { label: 'Arrêts', value: version.stop_count },
    { label: 'Horaires', value: version.stop_time_count },
    { label: 'Tracés', value: version.shape_count },
  ];


  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-3">
          <CardTitle>
            Version {version.feed_version || version.id}
          </CardTitle>

          <Badge variant={version.active ? 'default' : 'secondary'}>
            {version.active ? 'Active' : 'Inactive'}
          </Badge>
        </div>

        <p className="text-sm text-muted-foreground">
          Importée le{' '}
          {new Date(version.created_at).toLocaleString('fr-FR')}
        </p>
      </CardHeader>

      <div className="flex flex-wrap gap-2 px-4 sm:px-6">
  <Button
    type="button"
    variant="outline"
    aria-expanded={panel === 'catalog'}
    onClick={() =>
      setPanel(panel === 'catalog' ? null : 'catalog')
    }
  >
    {panel === 'catalog'
      ? 'Masquer le catalogue'
      : 'Consulter les lignes'}
  </Button>

  <Button
    type="button"
    variant="outline"
    aria-expanded={panel === 'reconciliation'}
    onClick={() =>
      setPanel(
        panel === 'reconciliation'
          ? null
          : 'reconciliation',
      )
    }
  >
    {panel === 'reconciliation'
      ? 'Masquer les rapports'
      : version.active
        ? 'Historique des réconciliations'
        : 'Réconcilier les corrections'}
  </Button>

  <Button
    type="button"
    variant="outline"
    aria-expanded={panel === 'assignments'}
    onClick={() =>
      setPanel(
        panel === 'assignments'
          ? null
          : 'assignments',
      )
    }
  >
    {panel === 'assignments'
      ? 'Masquer les affectations'
      : 'Affectations'}
  </Button>
</div>

{panel === 'catalog' && (
  <div className="px-4 sm:px-6">
    <VersionCatalog
      networkId={networkId}
      versionId={version.id}
    />
  </div>
)}

{panel === 'reconciliation' && (
  <div className="px-4 sm:px-6">
    <VersionReconciliations
      canEdit={canEdit}
      key={`${networkId}:${version.id}:${canEdit}`}
      networkId={networkId}
      versionId={version.id}
      active={version.active}
    />
  </div>
)}

{panel === 'assignments' && (
  <div className="px-4 sm:px-6">
    <VersionAssignments
      canEdit={canEdit}
      networkId={networkId}
      versionId={version.id}
      active={version.active}
    />
  </div>
)}
      <CardContent className="space-y-4">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          {stats.map((stat) => (
            <div
              key={stat.label}
              className="rounded-lg bg-muted/50 p-3"
            >
              <p className="text-xs text-muted-foreground">
                {stat.label}
              </p>

              <p className="mt-1 text-xl font-semibold tabular-nums">
                {numberFormatter.format(stat.value)}
              </p>
            </div>
          ))}
        </div>

        {version.shape_count === 0 && version.trip_count > 0 && (
          <Alert>
            <AlertDescription>
              Aucun tracé disponible pour cette version.
              Le guidage doit être vérifié avant publication.
            </AlertDescription>
          </Alert>
        )}
      </CardContent>
    </Card>
  );
}

export function NetworkList() {
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const networks = useNetworks();

  const selected =
    networks.data?.find((network) => network.id === selectedId) ??
    networks.data?.[0];

  if (networks.isPending) {
    return (
      <div className="grid gap-3 sm:grid-cols-2">
        {[1, 2, 3, 4].map((id) => (
          <Skeleton key={id} className="h-28 rounded-xl" />
        ))}
      </div>
    );
  }

  if (networks.isError) {
    return (
      <Alert>
        <AlertDescription>
          Impossible de charger les réseaux.
        </AlertDescription>
      </Alert>
    );
  }

  if (!networks.data.length) {
    return (
      <p className="rounded-xl border border-dashed p-6 text-sm text-muted-foreground">
        Aucun réseau disponible.
      </p>
    );
  }

  return (
    <div className="space-y-8">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {networks.data.map((network) => (
          <button
            key={network.id}
            type="button"
            aria-pressed={selected?.id === network.id}
            onClick={() => setSelectedId(network.id)}
            className={cn(
              'rounded-xl border bg-card p-4 text-left transition-colors',
              'hover:border-primary/60 focus-visible:ring-2 focus-visible:ring-ring',
              selected?.id === network.id
                ? 'border-primary ring-1 ring-primary'
                : 'border-border',
            )}
          >
            <div className="mb-3 flex items-center gap-2">
              <Bus className="size-5 text-primary" />

              <span className="font-semibold">
                {network.name}
              </span>
            </div>

            <p className="mb-2 text-sm text-muted-foreground">
              {network.version_count} version(s)
            </p>

            <Badge variant="outline">
              {network.active_version_id
                ? 'Version active'
                : 'Aucune version active'}
            </Badge>

            {!network.enabled && (
              <p className="mt-2 text-xs text-muted-foreground">
                Réseau désactivé
              </p>
            )}
          </button>
        ))}
      </div>

      {selected && (
        <PublicationDashboard
          networkId={selected.id}
          networkName={selected.name}
          networkCode={selected.code}
        />
      )}

      {selected && (
        <NetworkPermissionGate key={selected.id} networkId={selected.id}>
          {(permissions) => (
            <NetworkDrafts network={selected} canEdit={permissions.canEdit} />
          )}
        </NetworkPermissionGate>
      )}
    </div>
  );
}

function NetworkDrafts({ network, canEdit }: { network: Network; canEdit: boolean }) {
  const versions = useNetworkVersions(network.id);

  return (
    <div className="space-y-8">
      <NetworkImports key={`${network.id}:${canEdit}`} network={network} canEdit={canEdit} />
      <section className="space-y-4">
        <div className="flex items-center gap-2">
          <Database className="size-5 text-muted-foreground" />

          <h2 className="text-lg font-semibold">
            {network.name} — Historique des versions
          </h2>
        </div>

        {versions.isPending && (
          <Skeleton className="h-40 rounded-xl" />
        )}

        {versions.isError && (
          <Alert>
            <AlertDescription>
              Impossible de charger les versions du réseau.
            </AlertDescription>
          </Alert>
        )}

        {versions.isSuccess && versions.data.length === 0 && (
          <p className="rounded-xl border border-dashed p-6 text-sm text-muted-foreground">
            Aucune version importée pour ce réseau.
          </p>
        )}

        {versions.data?.map((version) => (
          <VersionCard
            key={version.id}
            version={version}
            canEdit={canEdit}
            networkId={network.id}
          />
        ))}
      </section>
    </div>
  );
}
