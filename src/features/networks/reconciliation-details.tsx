'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { MapPin } from 'lucide-react';
import {
    ReconciliationDecision,
  } from '@/features/networks/reconciliation-decision';

import {
  getReconciliationDetails,
  RECONCILIATION_ITEMS_PAGE_SIZE,
  type Position,
  type ReconciliationItem,
  type ReconciliationStatus,
  type ReconciliationChoice,
} from '@/features/networks/reconciliation-api';

import {
  Alert,
  AlertDescription,
} from '@/components/ui/alert';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';

type Props = {
    networkId: string;
    runId: string;
    active: boolean;
    canEdit?: boolean;
  };

const statusLabels: Record<
  ReconciliationStatus,
  string
> = {
  preserved: 'Conservée',
  integrated: 'Intégrée',
  conflict: 'Conflit',
  orphaned: 'Arrêt disparu',
  no_correction: 'Sans correction',
};

const decisionLabels: Record<
  ReconciliationChoice,
  string
> = {
  keep_manual: 'Conserver ma correction',
  use_official: 'Accepter la position officielle',
  custom_position: 'Utiliser une position personnalisée',
  ignore_missing: 'Ignorer l’arrêt absent',
};

function StatusBadge({
  status,
}: {
  status: ReconciliationStatus;
}) {
  if (
    status === 'preserved' ||
    status === 'integrated'
  ) {
    return (
      <Badge
        variant="outline"
        className="border-emerald-500/30 text-emerald-600 dark:text-emerald-400"
      >
        {statusLabels[status]}
      </Badge>
    );
  }

  if (status === 'conflict') {
    return (
      <Badge
        variant="outline"
        className="border-amber-500/30 text-amber-600 dark:text-amber-400"
      >
        {statusLabels[status]}
      </Badge>
    );
  }

  if (status === 'orphaned') {
    return (
      <Badge variant="destructive">
        {statusLabels[status]}
      </Badge>
    );
  }

  return (
    <Badge variant="secondary">
      {statusLabels[status]}
    </Badge>
  );
}

function PositionCard({
  label,
  position,
  emptyLabel = 'Non définie',
  highlighted = false,
}: {
  label: string;
  position?: Position | null;
  emptyLabel?: string;
  highlighted?: boolean;
}) {
  return (
    <div
      className={
        highlighted
          ? 'rounded-lg border-l-4 border-primary bg-primary/5 p-3 shadow-sm'
          : 'rounded-lg border-l-4 border-slate-300 bg-muted/50 p-3 dark:border-slate-600'
      }
    >
      <p className="mb-2 text-xs font-medium text-muted-foreground">
        {label}
      </p>

      {position ? (
        <dl className="space-y-1 text-xs tabular-nums">
          <div className="flex flex-wrap justify-between gap-1">
            <dt>Latitude</dt>

            <dd className="font-mono">
              {position.lat.toFixed(7)}
            </dd>
          </div>

          <div className="flex flex-wrap justify-between gap-1">
            <dt>Longitude</dt>

            <dd className="font-mono">
              {position.lon.toFixed(7)}
            </dd>
          </div>
        </dl>
      ) : (
        <p className="text-sm text-muted-foreground">
          {emptyLabel}
        </p>
      )}
    </div>
  );
}

function ReconciliationItemCard({
    item,
    networkId,
    runId,
    targetVersionId,
    readOnly,
    disabled,
  }: {
    item: ReconciliationItem;
    networkId: string;
    runId: string;
    targetVersionId: string;
    readOnly: boolean;
    disabled: boolean;
  }) {
  const requiresDecision =
    item.status === 'conflict' ||
    item.status === 'orphaned';

  const unresolved =
    requiresDecision && !item.decision;

  // Une décision manuelle est prioritaire sur
  // le résultat automatique du rapport.
  const effective = item.decision
    ? item.decision.selectedValue
    : item.effective;

  return (
    <article className="space-y-4 rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-2">
          <MapPin className="mt-0.5 size-5 shrink-0 text-primary" />

          <div className="min-w-0">
            <h4 className="font-medium">
              {item.stopName || item.stopId}
            </h4>

            <p className="mt-1 break-all text-xs text-muted-foreground">
              {item.stopId}
            </p>

            <p className="mt-1 text-xs text-muted-foreground">
              Révision {item.overrideRevision}
            </p>
          </div>
        </div>

        <StatusBadge status={item.status} />
      </div>

      <div aria-label="Comparaison des positions" className="grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <PositionCard
          label="Ancienne position officielle"
          position={item.base}
        />

        <PositionCard
          label="Ma correction"
          position={item.desired}
        />

        <PositionCard
          label="Nouvelle position officielle"
          position={item.incoming}
          emptyLabel="Absent du nouveau GTFS"
        />

        <PositionCard
          label="Position retenue"
          position={effective}
          highlighted
          emptyLabel={
            unresolved
              ? 'Décision nécessaire'
              : 'Aucune position retenue'
          }
        />
      </div>

      {item.status === 'preserved' && (
        <p className="text-sm text-emerald-600 dark:text-emerald-400">
          Votre correction manuelle sera conservée si
          ce rapport est appliqué.
        </p>
      )}

      {item.status === 'integrated' && (
        <p className="text-sm text-emerald-600 dark:text-emerald-400">
          Le fournisseur a intégré une position identique
          à votre correction.
        </p>
      )}

      {item.status === 'conflict' && unresolved && (
        <Alert>
          <AlertDescription>
            Le fournisseur a également modifié cet arrêt.
            Votre choix est nécessaire avant application.
          </AlertDescription>
        </Alert>
      )}

      {item.status === 'orphaned' && unresolved && (
        <Alert>
          <AlertDescription>
            Cet identifiant d’arrêt n’existe plus dans
            la nouvelle version du GTFS.
          </AlertDescription>
        </Alert>
      )}

      {item.decision && (
        <div className="space-y-1 rounded-lg border p-3">
          <p className="text-xs text-muted-foreground">
            Décision enregistrée
          </p>

          <p className="text-sm font-medium">
            {decisionLabels[item.decision.action]}
          </p>

          <p className="text-xs text-muted-foreground">
            Révision de la décision : {item.decision.revision}
          </p>
        </div>
          )}

          {!readOnly && <ReconciliationDecision
  key={`${item.id}:${item.decision?.revision ?? 0}`}
  item={item}
  networkId={networkId}
  runId={runId}
  targetVersionId={targetVersionId}
  readOnly={readOnly}
  disabled={disabled}
/>}
    </article>
  );
}

export function ReconciliationDetails({
  networkId,
    runId,
    active,
    canEdit = false,
}: Props) {
  const [offset, setOffset] = useState(0);

  const details = useQuery({
    queryKey: [
      'networks',
      networkId,
      'reconciliations',
      runId,
      'details',
      offset,
    ],

    queryFn: () =>
      getReconciliationDetails(
        networkId,
        runId,
        offset,
      ),

    enabled: Boolean(networkId && runId),
    retry: false,
  });

  const report = details.data?.run;

  return (
    <section className="space-y-3 border-t pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="font-semibold">
          Détail des corrections
        </h4>

        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={details.isFetching}
          onClick={() => void details.refetch()}
        >
          Actualiser
        </Button>
      </div>

      {details.isPending && (
        <Skeleton className="h-40 rounded-xl" />
      )}

      {details.isError && (
        <Alert variant="destructive">
          <AlertDescription>
            Impossible de charger le détail du rapport.
          </AlertDescription>
        </Alert>
      )}

      {details.isSuccess &&
        details.data.items.length === 0 && (
          <p className="text-sm text-muted-foreground">
            Aucune correction dans ce rapport.
          </p>
        )}

{report && details.data?.items.map((item) => (
  <ReconciliationItemCard
    key={item.id}
    item={item}
    networkId={networkId}
    runId={runId}
    targetVersionId={report.targetVersionId}
    readOnly={
      !canEdit || active ||
      Boolean(report.appliedAt) ||
      details.isError
    }
    disabled={details.isFetching}
  />
))}

      {(offset > 0 || details.data?.hasMore) && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={
              offset === 0 || details.isFetching
            }
            onClick={() =>
              setOffset((previous) =>
                Math.max(
                  0,
                  previous - RECONCILIATION_ITEMS_PAGE_SIZE,
                ),
              )
            }
          >
            Corrections précédentes
          </Button>

          <span className="text-xs text-muted-foreground">
            Page {offset / RECONCILIATION_ITEMS_PAGE_SIZE + 1}
          </span>

          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={
              !details.data?.hasMore ||
              details.isFetching
            }
            onClick={() =>
              setOffset(
                (previous) =>
                  previous + RECONCILIATION_ITEMS_PAGE_SIZE,
              )
            }
          >
            Corrections suivantes
          </Button>
        </div>
      )}
    </section>
  );
}
