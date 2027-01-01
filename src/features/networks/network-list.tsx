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
    <Card className={cn('border border-border/70', version.active && 'border-primary/40 bg-primary/[0.025]')}>
      <CardHeader className="gap-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <CardTitle className="break-words text-lg font-semibold">
              Version {version.feed_version || version.id}
            </CardTitle>
            <p className="mt-1 text-sm text-muted-foreground">
              Éditeur : {version.publisher || 'Non renseigné'}
            </p>
          </div>
          <Badge variant={version.active ? 'default' : 'secondary'} className="min-h-6">
            {version.active ? 'Version active' : 'Historique'}
          </Badge>
        </div>

        <p className="text-xs text-muted-foreground">
          Importée le{' '}
          {new Date(version.created_at).toLocaleString('fr-FR')}
        </p>
      </CardHeader>

      <div className="grid gap-2 px-4 sm:flex sm:flex-wrap sm:px-6 [&_button]:min-h-10 [&_button]:w-full sm:[&_button]:w-auto">
  <Button
    type="button"
    variant="outline"
    size="sm"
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
    size="sm"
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
    size="sm"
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
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3 xl:grid-cols-5">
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
      <section aria-labelledby="network-selection-heading" className="space-y-3">
        <div>
          <h2 id="network-selection-heading" className="text-base font-semibold">Choisir un réseau</h2>
          <p className="mt-1 text-sm text-muted-foreground">Versions GTFS, imports et publication.</p>
        </div>
      <div role="group" aria-label="Réseaux disponibles" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
        {networks.data.map((network) => (
          <button
            key={network.id}
            type="button"
            aria-pressed={selected?.id === network.id}
            onClick={() => setSelectedId(network.id)}
            className={cn(
              'flex min-h-36 flex-col rounded-xl border bg-card p-4 text-left transition-colors',
              'hover:border-primary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              selected?.id === network.id
                ? 'border-primary bg-primary/[0.035] ring-1 ring-primary/60'
                : 'border-border/80',
            )}
          >
            <div className="mb-3 flex items-start gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <Bus aria-hidden="true" className="size-5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block break-words font-semibold text-foreground">
                {network.name}
                </span>
                {!network.enabled && (
                  <span className="mt-1 block text-xs text-muted-foreground">Réseau désactivé</span>
                )}
              </span>
            </div>

            <div className="mt-auto flex flex-wrap items-end justify-between gap-2 border-t border-border/70 pt-3">
              <p className="text-sm text-muted-foreground">
                <span className="font-semibold tabular-nums text-foreground">{numberFormatter.format(network.version_count)}</span>{' '}
                {network.version_count === 1 ? 'version' : 'versions'}
              </p>
              <Badge variant={network.active_version_id ? 'default' : 'outline'}>
                {network.active_version_id ? 'Version active' : 'Aucune version active'}
              </Badge>
            </div>
          </button>
        ))}
      </div>
      </section>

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
