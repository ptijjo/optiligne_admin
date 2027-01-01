'use client';

import { useState } from 'react';
import {
    ReconciliationDetails,
  } from '@/features/networks/reconciliation-details';
import {
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import {
    ReconciliationApplication,
  } from '@/features/networks/reconciliation-application';
import {
  CheckCircle2,
  GitCompare,
  Loader2,
} from 'lucide-react';

import {
  createReconciliation,
  listReconciliations,
  RECONCILIATION_PAGE_SIZE,
  type ReconciliationRun,
} from '@/features/networks/reconciliation-api';

import {
  Alert,
  AlertDescription,
} from '@/components/ui/alert';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { networkDraftMutationOptions, runNetworkDraftWrite } from '@/features/networks/network-draft-mutation';

type Props = {
  networkId: string;
  versionId: string;
  active: boolean;
  canEdit?: boolean;
};

const numberFormatter = new Intl.NumberFormat('fr-FR');

function ReportCard({
    report,
    active,
    canEdit,
  }: {
    report: ReconciliationRun;
    active: boolean;
    canEdit: boolean;
  }) {
    const [expanded, setExpanded] = useState(false);

    const stats = [
    {
      label: 'Corrections conservées',
      value: report.preserved,
      color: 'text-emerald-600 dark:text-emerald-400',
    },
    {
      label: 'Corrections intégrées',
      value: report.integrated,
      color: 'text-emerald-600 dark:text-emerald-400',
    },
    {
      label: 'Conflits',
      value: report.conflicts,
      color: 'text-amber-600 dark:text-amber-400',
    },
    {
      label: 'Arrêts disparus',
      value: report.orphaned,
      color: 'text-destructive',
    },
    {
      label: 'Sans correction',
      value: report.noCorrection,
      color: 'text-muted-foreground',
    },
  ];

  return (
    <article className="space-y-4 rounded-xl border bg-background p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-medium">
            Rapport du{' '}
            {new Date(report.createdAt).toLocaleString('fr-FR')}
          </p>

          <p className="mt-1 text-xs text-muted-foreground">
            {numberFormatter.format(report.total)} correction(s)
            analysée(s)
          </p>
        </div>

        {report.appliedAt ? (
          <Badge className="gap-1">
            <CheckCircle2 className="size-3" />
            Appliqué
          </Badge>
        ) : report.unresolved > 0 ? (
          <Badge variant="outline">
            {report.unresolved} décisions restantes
          </Badge>
        ) : (
          <Badge variant="secondary">
            Prêt à appliquer
          </Badge>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-5">
        {stats.map((stat) => (
          <div
            key={stat.label}
            className="min-w-0 rounded-lg border bg-muted/30 p-3"
          >
            <p className="text-xs leading-snug text-muted-foreground">
              {stat.label}
            </p>

            <p
              className={
                `mt-1 text-xl font-semibold tabular-nums ${stat.color}`
              }
            >
              {numberFormatter.format(stat.value)}
            </p>
          </div>
        ))}
      </div>

      {report.appliedAt && (
        <p className="text-xs text-muted-foreground">
          Appliqué le{' '}
          {new Date(report.appliedAt).toLocaleString('fr-FR')}
        </p>
      )}

      {!report.appliedAt && report.unresolved > 0 && (
        <p className="text-sm text-amber-600 dark:text-amber-400">
          Ce rapport nécessite des décisions manuelles avant
          son application.
        </p>
          )}

          <Button
  type="button"
  variant="outline"
  size="sm"
  className="w-full sm:w-auto"
  aria-expanded={expanded}
  onClick={() => setExpanded(!expanded)}
>
  {expanded
    ? 'Masquer les corrections'
    : 'Consulter les corrections'}
</Button>

{expanded && (
  <ReconciliationDetails
    key={report.id}
    networkId={report.networkId}
    runId={report.id}
    active={active}
    canEdit={canEdit}
  />
          )}

          {canEdit && <ReconciliationApplication
  report={report}
  active={active}
/>}
    </article>
  );
}

export function VersionReconciliations({
  networkId,
  versionId,
  active,
  canEdit = false,
}: Props) {
  const [offset, setOffset] = useState(0);

  const queryClient = useQueryClient();

  const queryKey = [
    'networks',
    networkId,
    versionId,
    'reconciliations',
  ];

  const reports = useQuery({
    queryKey: [...queryKey, offset],

    queryFn: () =>
      listReconciliations(
        networkId,
        versionId,
        offset,
      ),

    enabled: Boolean(networkId && versionId),
    retry: false,
  });

  const create = useMutation({
    ...networkDraftMutationOptions,
    mutationKey: ['networks', networkId, 'reconciliation-write', versionId, 'create'],
    mutationFn: () =>
      runNetworkDraftWrite(() => createReconciliation(
        networkId,
        versionId,
      )),

    onSuccess: async () => {
      setOffset(0);

      await queryClient.invalidateQueries({
        queryKey,
      });
    },
  });

  return (
    <section className="space-y-4 border-t pt-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <GitCompare className="size-5 text-primary" />

            <h3 className="font-semibold">
              Réconciliation des corrections
            </h3>
          </div>

          <p className="mt-1 text-sm text-muted-foreground">
            Comparez les corrections manuelles avec les
            données de cette version GTFS.
          </p>
        </div>

        {canEdit && !active && (
          <Button
            type="button"
            disabled={create.isPending}
            onClick={() => create.mutate()}
          >
            {create.isPending ? (
              <>
                <Loader2 className="mr-2 size-4 animate-spin" />
                Analyse en cours...
              </>
            ) : (
              <>
                <GitCompare className="mr-2 size-4" />
                Générer un rapport
              </>
            )}
          </Button>
        )}
      </div>

      {active && (
        <Alert>
          <AlertDescription>
            Cette version est active. Seuls les rapports
            existants peuvent être consultés.
          </AlertDescription>
        </Alert>
      )}

      {create.isSuccess && (
        <p
          role="status"
          className="flex items-center gap-2 text-sm text-emerald-600 dark:text-emerald-400"
        >
          <CheckCircle2 className="size-4" />
          Rapport généré.
        </p>
      )}

      {create.isError && (
        <Alert variant="destructive">
          <AlertDescription>
            {create.error instanceof Error
              ? create.error.message
              : 'Impossible de générer le rapport.'}
          </AlertDescription>
        </Alert>
      )}

      {reports.isPending && (
        <Skeleton className="h-32 rounded-xl" />
      )}

      {reports.isError && (
        <Alert variant="destructive">
          <AlertDescription>
            Impossible de charger les rapports de réconciliation.
          </AlertDescription>
        </Alert>
      )}

      {reports.isSuccess &&
        reports.data.items.length === 0 && (
          <p className="rounded-xl border border-dashed p-6 text-sm text-muted-foreground">
            Aucun rapport de réconciliation.
          </p>
        )}

      {reports.data?.items.map((report) => (
        <ReportCard
          key={report.id}
          report={report}
          active={active}
          canEdit={canEdit}
        />
      ))}

      {(offset > 0 || reports.data?.hasMore) && (
        <div className="flex flex-col items-stretch justify-between gap-2 sm:flex-row sm:items-center">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={
              offset === 0 || reports.isFetching
            }
            onClick={() =>
              setOffset((previous) =>
                Math.max(
                  0,
                  previous - RECONCILIATION_PAGE_SIZE,
                ),
              )
            }
          >
            Précédent
          </Button>

          <span className="text-sm text-muted-foreground">
            Page {offset / RECONCILIATION_PAGE_SIZE + 1}
          </span>

          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={
              !reports.data?.hasMore ||
              reports.isFetching
            }
            onClick={() =>
              setOffset(
                (previous) =>
                  previous + RECONCILIATION_PAGE_SIZE,
              )
            }
          >
            Suivant
          </Button>
        </div>
      )}

      <p className="text-xs text-muted-foreground">
        La génération d’un rapport ne modifie aucune donnée
        officielle et ne publie pas la version.
      </p>
    </section>
  );
}
