'use client';

import { useQuery } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { useState, type ReactNode } from 'react';

import { ApiError } from '@/api/errors';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  getPublicationPreflight,
  type PublicationPreflight,
  type PublicationSource,
} from '@/features/networks/publication-api';
import {
  PublicationPreparationConfirmation,
  PublicationPreparationReceipt,
  usePublicationPreparation,
} from '@/features/networks/publication-preparation';

type Props = { source: PublicationSource; onClose: () => void };
type Metric = { label: string; value: number | string };
type CheckStatus = 'passed' | 'blocked' | 'deferred';

const issueLabels = new Map(Object.entries({
  source_active: 'Source déjà active',
  source_is_test: 'Source de test non publiable',
  source_unverified: 'Source officielle non vérifiée',
  no_assignments: 'Aucune ligne affectée',
  assigned_routes_missing: 'Lignes affectées absentes de la source',
  assigned_routes_without_trips: 'Lignes affectées sans course',
  invalid_trip_shapes: 'Tracés de course invalides',
  trips_with_insufficient_stops: 'Courses avec trop peu d’arrêts',
  missing_stops: 'Arrêts manquants',
  invalid_stop_positions: 'Positions d’arrêt invalides',
  invalid_stop_projections: 'Projections d’arrêt invalides',
  extra_stop_projections: 'Projections d’arrêt supplémentaires',
  decreasing_stop_projections: 'Projections d’arrêt dans le mauvais ordre',
  corrections_need_reconciliation: 'Corrections à réconcilier',
  invalid_manual_corrections: 'Corrections manuelles invalides',
  unsupported_manual_corrections: 'Corrections manuelles non prises en charge',
  trips_without_service: 'Courses sans service',
  missing_service_definitions: 'Définitions de service manquantes',
  invalid_calendars: 'Calendriers invalides',
  invalid_calendar_exceptions: 'Exceptions de calendrier invalides',
  services_without_operating_days: 'Services sans jour de circulation',
  invalid_stop_times: 'Horaires d’arrêt invalides',
  decreasing_trip_times: 'Horaires de course dans le mauvais ordre',
  projection_time_mismatches: 'Incohérences entre horaires et projections',
  distance_checks_deferred: 'Contrôle des distances reporté',
  no_stop_distances: 'Aucune distance arrêt-tracé mesurée',
  unchecked_stop_distances: 'Distances arrêt-tracé non contrôlées',
  stop_distances_exceeded: 'Distances arrêt-tracé au-delà du seuil bloquant',
  stop_distance_warning: 'Distances arrêt-tracé au-delà du seuil d’avertissement',
}));

const provenanceLabels = {
  approved: 'Officielle vérifiée',
  unverified: 'Non vérifiée',
  test: 'Archive de test',
} as const;

const checkLabels = {
  passed: { label: 'Conforme', variant: 'default' },
  blocked: { label: 'Non conforme', variant: 'destructive' },
  deferred: { label: 'Non évaluées', variant: 'outline' },
} as const;

const distanceFormatter = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 });
function metres(value: number) {
  return `${distanceFormatter.format(value)} m`;
}

function checkStatus(passed: boolean): CheckStatus {
  return passed ? 'passed' : 'blocked';
}

function CheckSection({ title, status, metrics, children }: {
  title: string; status: CheckStatus; metrics: Metric[]; children?: ReactNode;
}) {
  const badge = checkLabels[status];
  return (
    <section aria-label={title} className="min-w-0 space-y-3 rounded-lg border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h5 className="text-sm font-semibold">{title}</h5>
        <Badge variant={badge.variant}>{badge.label}</Badge>
      </div>
      <dl className="space-y-2">
        {metrics.map(({ label, value }) => (
          <div key={label} className="flex items-baseline justify-between gap-3 text-xs">
            <dt className="min-w-0 text-muted-foreground">{label}</dt>
            <dd className="shrink-0 text-right font-medium tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {children}
    </section>
  );
}

function IssueList({ title, issues, blocking }: {
  title: string; issues: PublicationPreflight['blockers']; blocking: boolean;
}) {
  return (
    <section aria-label={title} className="space-y-2 rounded-lg border p-3">
      <h5 className="text-sm font-semibold">{title}</h5>
      {issues.length === 0 ? (
        <p className="text-xs text-muted-foreground">{blocking ? 'Aucun blocage signalé.' : 'Aucun avertissement signalé.'}</p>
      ) : (
        <ul className="space-y-2">
          {issues.map((issue, index) => (
            <li key={`${issue.code}:${index}`} className="flex items-center justify-between gap-3 text-sm">
              <span className="min-w-0 break-words">{issueLabels.get(issue.code) ?? issue.code}</span>
              <Badge variant={blocking ? 'destructive' : 'outline'}>{issue.count}</Badge>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function PreflightResult({ report }: { report: PublicationPreflight }) {
  const { source, stats, corrections, schedule, distance, distancePolicy } = report;
  return (
    <div className="space-y-3">
      <div role="status" className="space-y-2 rounded-lg border p-3">
        <Badge variant={report.readyForPreparation ? 'default' : 'destructive'}>
          {report.readyForPreparation ? 'Prête pour la préparation' : 'Préparation bloquée'}
        </Badge>
        <p className="text-xs text-muted-foreground">
          {report.readyForPreparation
            ? 'Les contrôles requis sont satisfaits. Cette source n’est pas publiée par ce contrôle.'
            : 'Corrigez les blocages puis relancez le contrôle.'}
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <IssueList title="Blocages" issues={report.blockers} blocking />
        <IssueList title="Avertissements" issues={report.warnings} blocking={false} />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <CheckSection title="Données et provenance" status={checkStatus(report.operationalChecksPassed)} metrics={[
          { label: 'Classification', value: provenanceLabels[source.reviewStatus] },
          { label: 'Source active', value: source.active ? 'Oui' : 'Non' },
          { label: 'Lignes de la source', value: stats.totalRoutes },
          { label: 'Affectations', value: stats.assignments },
          { label: 'Lignes affectées', value: stats.assignedRoutes },
          { label: 'Courses affectées', value: stats.assignedTrips },
          { label: 'Lignes affectées absentes', value: stats.missingAssignedRoutes },
          { label: 'Lignes affectées sans course', value: stats.assignedRoutesWithoutTrips },
          { label: 'Tracés invalides', value: stats.invalidTripShapes },
          { label: 'Courses avec trop peu d’arrêts', value: stats.tripsWithInsufficientStops },
          { label: 'Arrêts manquants', value: stats.missingStops },
          { label: 'Positions d’arrêt invalides', value: stats.invalidStopPositions },
          { label: 'Projections invalides', value: stats.invalidStopProjections },
          { label: 'Projections supplémentaires', value: stats.extraStopProjections },
          { label: 'Projections désordonnées', value: stats.decreasingStopProjections },
        ]} />
        <CheckSection title="Corrections manuelles" status={checkStatus(report.correctionChecksPassed)} metrics={[
          { label: 'Total', value: corrections.total },
          { label: 'Prêtes', value: corrections.ready },
          { label: 'Ignorées (élément absent)', value: corrections.ignoredMissing },
          { label: 'En attente', value: corrections.pending },
          { label: 'Invalides', value: corrections.invalid },
          { label: 'Non prises en charge', value: corrections.unsupported },
        ]} />
        <CheckSection title="Calendriers et horaires" status={checkStatus(report.scheduleChecksPassed)} metrics={[
          { label: 'Services', value: schedule.services },
          { label: 'Courses sans service', value: schedule.tripsWithoutService },
          { label: 'Définitions de service manquantes', value: schedule.missingServiceDefinitions },
          { label: 'Calendriers invalides', value: schedule.invalidCalendars },
          { label: 'Exceptions invalides', value: schedule.invalidCalendarExceptions },
          { label: 'Services sans jour de circulation', value: schedule.servicesWithoutOperatingDays },
          { label: 'Horaires d’arrêt invalides', value: schedule.invalidStopTimes },
          { label: 'Horaires de course désordonnés', value: schedule.decreasingTripTimes },
          { label: 'Incohérences horaires/projections', value: schedule.projectionTimeMismatches },
        ]} />
        <CheckSection title="Distances arrêts-tracés"
          status={report.distanceEvaluated ? checkStatus(report.distanceChecksPassed) : 'deferred'} metrics={[
            { label: 'Avertissement au-delà de', value: metres(distancePolicy.warningAboveM) },
            { label: 'Blocage au-delà de', value: metres(distancePolicy.blockingAboveM) },
            ...(report.distanceEvaluated ? [
              { label: 'Occurrences contrôlées', value: distance.checked },
              { label: 'Occurrences non contrôlées', value: distance.unchecked },
              { label: 'Occurrences en avertissement', value: distance.warningCount },
              { label: 'Dépassements bloquants', value: distance.blockingCount },
              { label: 'Occurrences corrigées', value: distance.correctedOccurrences },
              { label: 'Écart maximal', value: metres(distance.maxOffsetM) },
            ] : []),
          ]}>
          {!report.distanceEvaluated && (
            <p className="text-xs text-muted-foreground">Le calcul des distances n’a pas été effectué.</p>
          )}
        </CheckSection>
      </div>
      {report.readyForPreparation && report.preparationFingerprint && (
        <dl className="rounded-lg bg-muted/50 p-3">
          <dt className="text-xs text-muted-foreground">Empreinte de préparation</dt>
          <dd className="mt-1 break-all font-mono text-xs">{report.preparationFingerprint}</dd>
        </dl>
      )}
    </div>
  );
}

export function PublicationPreflightPanel({ source, onClose }: Props) {
  const [confirmation, setConfirmation] = useState<{ fingerprint: string; updatedAt: number } | null>(null);
  const preparation = usePublicationPreparation(source);
  const control = useQuery({
    queryKey: ['networks', source.networkId, 'publications', 'preflight', source.versionId, source.checksum, source.reviewStatus],
    queryFn: async ({ signal }) => {
      const report = await getPublicationPreflight(source.networkId, source.versionId, signal);
      if (report.source.networkId !== source.networkId || report.source.versionId !== source.versionId ||
        report.source.checksum !== source.checksum || report.source.reviewStatus !== source.reviewStatus) {
        throw new Error('La source ne correspond plus à la liste. Actualisez la liste des sources.');
      }
      return report;
    },
    retry: false,
    gcTime: 0,
    // The operator explicitly refreshes this snapshot; invalidation still marks it stale.
    staleTime: Infinity,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    networkMode: 'always',
  });
  // Previously cached data and fingerprints must never be shown during a new check or after failure.
  const busy = control.isPending || control.fetchStatus !== 'idle';
  const result = !busy && control.isSuccess && !control.isStale && !preparation.mutation.isError && !preparation.mutation.isSuccess
    ? control.data : undefined;
  const fingerprint = result?.readyForPreparation ? result.preparationFingerprint : undefined;
  const canPrepare = fingerprint !== undefined && !preparation.busy;
  // Confirmation is valid only for the specific, successful inspection the operator saw.
  const showConfirmation = fingerprint !== undefined && confirmation !== null && confirmation.fingerprint === fingerprint &&
    confirmation.updatedAt === control.dataUpdatedAt;

  function reload() {
    if (preparation.busy) return;
    setConfirmation(null);
    preparation.mutation.reset();
    void control.refetch();
  }

  function confirm() {
    if (!canPrepare || !showConfirmation || fingerprint === undefined) return;
    preparation.prepare(fingerprint);
  }

  return (
    <section aria-label="Contrôle opérationnel" className="min-w-0 space-y-4 rounded-lg border bg-background p-3" aria-busy={busy || preparation.busy}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h4 className="font-semibold">Contrôle opérationnel</h4>
          <p className="mt-1 break-all text-xs text-muted-foreground">{source.versionId} · Contrôle et préparation</p>
        </div>
        <Button type="button" size="sm" variant="outline" disabled={preparation.busy} onClick={onClose}>Fermer le contrôle</Button>
      </div>
      <p className="text-xs text-muted-foreground">Le contrôle n’effectue aucune construction ni activation de version GTFS.</p>
      {busy && <p role="status" className="text-sm text-muted-foreground">Contrôle opérationnel en cours…</p>}
      {!busy && control.isError && (
        <Alert variant="destructive">
          <AlertDescription>
            Impossible de terminer le contrôle opérationnel.
            {control.error instanceof ApiError ? ` ${control.error.message}` : ' Actualisez la liste des sources avant de relancer.'}
          </AlertDescription>
        </Alert>
      )}
      {!busy && control.isSuccess && control.isStale && !preparation.mutation.isError && !preparation.mutation.isSuccess && (
        <p role="status" className="text-sm text-muted-foreground">Ce contrôle doit être relancé avant une nouvelle préparation.</p>
      )}
      {result && <PreflightResult report={result} />}
      {preparation.busy && <p role="status" className="text-sm text-muted-foreground">Préparation en cours sur ce réseau…</p>}
      {preparation.mutation.isError && (
        <Alert variant="destructive">
          <AlertDescription>
            Impossible de confirmer la préparation.
            {preparation.mutation.error instanceof ApiError ? ` ${preparation.mutation.error.message}` : ' Le reçu ne correspond pas à la demande.'}
            {' '}Vérifiez les versions effectives puis relancez le contrôle avant toute nouvelle préparation.
          </AlertDescription>
        </Alert>
      )}
      {preparation.mutation.isSuccess && <PublicationPreparationReceipt receipt={preparation.mutation.data} />}
      {showConfirmation && result && fingerprint !== undefined && (
        <PublicationPreparationConfirmation
          key={`${fingerprint}:${control.dataUpdatedAt}`}
          source={source}
          fingerprint={fingerprint}
          warningCount={result.warnings.length}
          busy={preparation.busy}
          onCancel={() => setConfirmation(null)}
          onConfirm={confirm}
        />
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" size="sm" variant="outline" disabled={busy || preparation.busy} onClick={reload}>
          <RefreshCw className="size-3" /> Relancer le contrôle
        </Button>
        {fingerprint !== undefined && !showConfirmation && (
          <Button type="button" size="sm" disabled={!canPrepare}
            onClick={() => setConfirmation({ fingerprint, updatedAt: control.dataUpdatedAt })}>
            Préparer la version effective
          </Button>
        )}
      </div>
    </section>
  );
}
