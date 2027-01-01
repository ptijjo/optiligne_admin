'use client';

import { useId, useState, type ReactNode } from 'react';
import { useIsMutating, useQuery } from '@tanstack/react-query';
import { Database, FileCheck, History, RefreshCw, ShieldAlert } from 'lucide-react';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { canActivatePublication, PublicationActivationPanel } from '@/features/networks/publication-activation';
import { PUBLICATION_LIFECYCLE_KEY } from '@/features/networks/publication-lifecycle';
import { canRecoverPublication, PublicationRecoveryPanel, type RecoveryOperation } from '@/features/networks/publication-recovery';
import { PublicationPreflightPanel } from '@/features/networks/publication-preflight';
import { PublicationGrantPanel, PUBLICATION_GRANT_MUTATION_KEY } from '@/features/networks/publication-grants';
import { PublicationPermissionGate } from '@/features/networks/publication-permissions';
import type { PublicationPermissions } from '@/features/networks/publication-api';
import { PublicationSourceReview } from '@/features/networks/publication-source-review';

import {
  getPublicationState,
  listPublicationBuilds,
  listPublicationHistory,
  listPublicationSources,
  PUBLICATION_MAX_OFFSET,
  PUBLICATION_PAGE_SIZE,
  type PublicationBuild,
  type PublicationEvent,
  type PublicationSource,
  type PublicationState,
} from '@/features/networks/publication-api';

type DashboardProps = { networkId: string; networkName: string; networkCode?: string };
type Section = 'sources' | 'builds' | 'history' | 'grants';

const dateFormatter = new Intl.DateTimeFormat('fr-FR', {
  dateStyle: 'short',
  timeStyle: 'short',
});

function formatDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : dateFormatter.format(date);
}

function formatServiceDate(value: string) {
  return /^\d{8}$/.test(value)
    ? `${value.slice(6, 8)}/${value.slice(4, 6)}/${value.slice(0, 4)}`
    : value || 'Non renseignée';
}

function Identifier({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-1 break-all font-mono text-xs">{value}</dd>
    </div>
  );
}

function PublicationStateDetails({ state }: { state: PublicationState }) {
  const recovering = state.status === 'legacy_recovery';
  const published = state.status === 'active';

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={recovering ? 'destructive' : published ? 'default' : 'secondary'}>
          {recovering ? 'Récupération historique' : published ? 'Version effective en exploitation' : 'Non publié'}
        </Badge>
        {!state.enabled && <Badge variant="outline">Réseau désactivé</Badge>}
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-lg bg-muted/50 p-3">
          <p className="text-xs text-muted-foreground">Révision de publication</p>
          <p className="mt-1 text-xl font-semibold tabular-nums">{state.revision}</p>
        </div>
        <div className="rounded-lg bg-muted/50 p-3">
          <p className="text-xs text-muted-foreground">Version effective active</p>
          <p className="mt-1 break-all text-sm font-medium">
            {state.activeEffectiveVersionId ?? 'Aucune'}
          </p>
        </div>
        <div className="rounded-lg bg-muted/50 p-3">
          <p className="text-xs text-muted-foreground">Fuseau horaire opérationnel</p>
          <p className="mt-1 break-words text-sm font-medium">{state.timezone}</p>
        </div>
      </div>

      {state.latestEvent && (
        <p className="text-xs text-muted-foreground">
          Dernière opération : {formatDate(state.latestEvent.createdAt)}
        </p>
      )}

      {recovering && (
        <Alert variant="destructive">
          <ShieldAlert className="size-4" />
          <AlertDescription className="space-y-2">
            <p className="font-medium">La version historique a été rétablie en lecture seule.</p>
            <dl className="grid gap-2 sm:grid-cols-2">
              <Identifier label="Version historique rétablie" value={state.globalActiveLegacyVersionId ?? '—'} />
              <Identifier label="Version effective remplacée" value={state.latestEvent?.effectiveVersionId ?? '—'} />
            </dl>
          </AlertDescription>
        </Alert>
      )}

      {!recovering && state.globalActiveLegacyVersionId && (
        <div className="rounded-lg border p-3">
          <dl>
            <Identifier label="Version historique globale active" value={state.globalActiveLegacyVersionId} />
          </dl>
          <p className="mt-2 text-xs text-muted-foreground">
            {state.globalActiveLegacyRetired
              ? 'Le mode historique de récupération est actif au niveau global.'
              : state.status === 'active'
                ? 'La publication effective de ce réseau est prioritaire. Le GTFS historique reste utilisé pour les réseaux non publiés.'
                : 'L’exploitation historique est encore active au niveau global.'}{' '}
            {state.status !== 'active' && 'Cela ne signifie pas que ce réseau dispose d’une publication active.'}
          </p>
        </div>
      )}
    </div>
  );
}

function usePublicationState(networkId: string) {
  return useQuery({
    queryKey: ['networks', networkId, 'publications', 'state'],
    queryFn: async ({ signal }) => {
      const result = await getPublicationState(networkId, signal);
      if (result.networkId !== networkId) throw new Error('Réseau inattendu.');
      return result;
    },
    retry: false,
  });
}

function StatePanel({ state }: { state: ReturnType<typeof usePublicationState> }) {
  return (
    <section aria-label="État de publication" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">État de publication</h3>
        <Button type="button" variant="outline" size="sm" disabled={state.isFetching}
          onClick={() => void state.refetch()}>
          <RefreshCw className="size-3" />
          Actualiser l’état
        </Button>
      </div>
      {state.isPending && (
        <p role="status" className="text-sm text-muted-foreground">Chargement de l’état de publication…</p>
      )}
      {state.isError && (
        <Alert variant="destructive">
          <AlertDescription>Impossible de charger l’état de publication.</AlertDescription>
        </Alert>
      )}
      {state.isSuccess && <PublicationStateDetails state={state.data} />}
    </section>
  );
}

const sourceStatus = {
  unverified: { label: 'Non vérifiée', variant: 'secondary' },
  approved: { label: 'Vérifiée', variant: 'default' },
  test: { label: 'Test — non publiable', variant: 'destructive' },
} as const;

function SourceRow({ source }: { source: PublicationSource }) {
  const status = sourceStatus[source.reviewStatus];
  const [reviewOpen, setReviewOpen] = useState(false);
  const [reviewed, setReviewed] = useState(false);
  const [preflightOpen, setPreflightOpen] = useState(false);

  return (
    <li className={`min-w-0 space-y-3 rounded-lg border p-4${preflightOpen ? ' lg:col-span-2' : ''}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="break-all font-semibold">Source {source.feedVersion || source.versionId}</p>
          <p className="text-xs text-muted-foreground">{source.publisher || 'Éditeur non renseigné'}</p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Badge variant="outline" className="border-primary/25 text-primary">Source officielle</Badge>
          <Badge variant={status.variant}>{status.label}</Badge>
        </div>
      </div>
      <p className="text-xs text-muted-foreground">Importée le {formatDate(source.createdAt)}</p>
      <div className="grid grid-cols-2 gap-3 rounded-lg bg-muted/50 p-3 text-xs">
        <div><p className="text-muted-foreground">Début de validité</p><p className="mt-1 font-medium">{formatServiceDate(source.startDate)}</p></div>
        <div><p className="text-muted-foreground">Fin de validité</p><p className="mt-1 font-medium">{formatServiceDate(source.endDate)}</p></div>
      </div>
      <dl className="space-y-2">
        <Identifier label="Identifiant de source" value={source.versionId} />
        <Identifier label="Somme de contrôle" value={source.checksum} />
      </dl>
      {source.reviewStatus !== 'unverified' && (
        <div className="space-y-1 border-t pt-3">
          <p className="break-all text-xs text-muted-foreground">
            Vérifiée par : {source.reviewedBy} · {source.reviewedAt && formatDate(source.reviewedAt)}
          </p>
          <p className="whitespace-pre-wrap break-words text-sm">{source.reviewReason}</p>
        </div>
      )}
      {reviewed && <p role="status" className="text-sm font-medium text-primary">Classification enregistrée.</p>}
      {!reviewOpen && !preflightOpen && (
        <div className="flex flex-wrap justify-end gap-2 border-t pt-3">
          {source.reviewStatus === 'unverified' && !reviewed && (
            <Button type="button" size="sm" variant="outline" onClick={() => setReviewOpen(true)}>
              Classifier la source
            </Button>
          )}
          <Button type="button" size="sm" variant="outline" onClick={() => setPreflightOpen(true)}>
            Contrôler la source
          </Button>
        </div>
      )}
      {preflightOpen && (
        <PublicationPreflightPanel
          key={`${source.networkId}:${source.versionId}:${source.checksum}:${source.reviewStatus}`}
          source={source}
          onClose={() => setPreflightOpen(false)}
        />
      )}
      {reviewOpen && (
        <PublicationSourceReview
          key={`${source.networkId}:${source.versionId}`}
          source={source}
          onCancel={() => setReviewOpen(false)}
          onReviewed={() => {
            setReviewed(true);
            setReviewOpen(false);
          }}
        />
      )}
    </li>
  );
}

function BuildRow({ build, onActivate, onRollback, onRestore }: { build: PublicationBuild; onActivate?: () => void; onRollback?: () => void; onRestore?: () => void }) {
  const label = build.active ? 'Active' : build.everPublished ? 'Déjà publiée' : 'Jamais publiée';
  return (
    <li className="min-w-0 space-y-3 rounded-lg border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold">Version effective</p>
        <Badge variant={build.active ? 'default' : 'secondary'}>{label}</Badge>
      </div>
      <dl className="space-y-2">
        <Identifier label="Identifiant effectif" value={build.effectiveVersionId} />
        <Identifier label="Source d’origine" value={build.sourceVersionId} />
        <Identifier label="Empreinte de préparation" value={build.fingerprint} />
      </dl>
      <p className="text-xs text-muted-foreground">Construite le {formatDate(build.createdAt)}</p>
      <p className="break-all text-xs text-muted-foreground">Auteur : {build.requestedBy}</p>
      {(onActivate || onRollback || onRestore) && <div className="flex flex-wrap justify-end gap-2 border-t pt-3">
        {onActivate && <Button type="button" size="sm" variant="outline" onClick={onActivate}>Activer la version</Button>}
        {onRollback && <Button type="button" size="sm" variant="outline" onClick={onRollback}>Revenir à cette version</Button>}
        {onRestore && <Button type="button" size="sm" variant="outline" onClick={onRestore}>Restaurer la version historique</Button>}
      </div>}
    </li>
  );
}

const eventLabels = {
  activated: 'Activation',
  rolled_back: 'Retour à une publication précédente',
  legacy_restored: 'Récupération historique',
} as const;

function PublicationHistoryRow({ event }: { event: PublicationEvent }) {
  const recovering = event.action === 'legacy_restored';
  const label = event.resumedLegacyVersionId ? 'Reprise après récupération historique' : eventLabels[event.action];

  return (
    <li className="flex gap-3 border-l pl-4">
      <History className="mt-1 size-4 shrink-0 text-muted-foreground" />
      <div className="min-w-0 flex-1 space-y-3 pb-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="font-semibold">{label}</p>
          <Badge variant="outline">Révision {event.revision}</Badge>
        </div>
        <p className="text-xs text-muted-foreground">{formatDate(event.createdAt)}</p>
        <dl className="grid gap-2 sm:grid-cols-2">
          <Identifier label={recovering ? 'Version effective remplacée' : 'Version effective cible'} value={event.effectiveVersionId} />
          {!recovering && event.previousVersionId && <Identifier label="Version effective précédente" value={event.previousVersionId} />}
          {event.retiredLegacyVersionId && <Identifier label="Version historique retirée" value={event.retiredLegacyVersionId} />}
          {event.restoredLegacyVersionId && <Identifier label="Version historique rétablie" value={event.restoredLegacyVersionId} />}
          {event.resumedLegacyVersionId && <Identifier label="Version historique quittée" value={event.resumedLegacyVersionId} />}
        </dl>
        <p className="break-all text-xs text-muted-foreground">Auteur : {event.requestedBy}</p>
        <p className="whitespace-pre-wrap break-words rounded-md bg-muted/50 p-3 text-sm">{event.reason}</p>
      </div>
    </li>
  );
}

type PublicationPage<T> = { items: T[]; offset: number; hasMore: boolean };
type CollectionProps<T> = {
  networkId: string;
  section: Exclude<Section, 'grants'>;
  title: string;
  empty: string;
  error: string;
  load: (networkId: string, offset: number, signal?: AbortSignal) => Promise<PublicationPage<T>>;
  renderItem: (item: T, offset: number) => ReactNode;
  grid?: boolean;
};

function Collection<T extends { networkId: string }>({
  networkId, section, title, empty, error, load, renderItem, grid,
}: CollectionProps<T>) {
  const [offset, setOffset] = useState(0);
  const page = useQuery({
    queryKey: ['networks', networkId, 'publications', section, offset],
    queryFn: async ({ signal }) => {
      const result = await load(networkId, offset, signal);
      if (result.offset !== offset || result.items.some((item) => item.networkId !== networkId)) {
        throw new Error('Page de publication incohérente.');
      }
      return result;
    },
    retry: false,
  });
  const canGoNext = page.isSuccess && page.data.hasMore &&
    offset + PUBLICATION_PAGE_SIZE <= PUBLICATION_MAX_OFFSET && !page.isFetching;

  return (
    <section aria-label={title} className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">{title}</h3>
        <Button type="button" variant="outline" size="sm" disabled={page.isFetching}
          onClick={() => void page.refetch()}>
          <RefreshCw className="size-3" /> Actualiser la liste
        </Button>
      </div>

      {page.isPending && (
        <div role="status" className="space-y-2">
          <p className="text-sm text-muted-foreground">Chargement…</p>
          <Skeleton className="h-24 rounded-lg" />
        </div>
      )}
      {page.isError && (
        <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>
      )}
      {page.isSuccess && (
        page.data.items.length === 0
          ? <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">{empty}</p>
          : <ul className={grid ? 'grid gap-3 lg:grid-cols-2' : 'space-y-2'}>{page.data.items.map((item) => renderItem(item, offset))}</ul>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button type="button" variant="outline" size="sm" disabled={offset === 0 || page.isFetching}
          onClick={() => setOffset((current) => Math.max(0, current - PUBLICATION_PAGE_SIZE))}>
          Précédent
        </Button>
        <p className="text-xs text-muted-foreground">Page {Math.floor(offset / PUBLICATION_PAGE_SIZE) + 1}</p>
        <Button type="button" variant="outline" size="sm" disabled={!canGoNext}
          onClick={() => setOffset((current) => current + PUBLICATION_PAGE_SIZE)}>
          Suivant
        </Button>
      </div>
      {page.isSuccess && page.data.hasMore && offset + PUBLICATION_PAGE_SIZE > PUBLICATION_MAX_OFFSET && (
        <p className="text-xs text-muted-foreground">Limite de consultation atteinte.</p>
      )}
    </section>
  );
}

const sections = [
  { id: 'sources', label: 'Sources GTFS', icon: FileCheck },
  { id: 'builds', label: 'Versions effectives', icon: Database },
  { id: 'history', label: 'Historique', icon: History },
] as const;

function DashboardContent({ networkId, networkCode, permissions }: { networkId: string; networkCode?: string; permissions: PublicationPermissions }) {
  const [section, setSection] = useState<Section>('sources');
  const [selection, setSelection] = useState<{ operation: 'activate' | RecoveryOperation; build: PublicationBuild; offset: number } | null>(null);
  const state = usePublicationState(networkId);
  const lifecycleBusy = useIsMutating({ mutationKey: PUBLICATION_LIFECYCLE_KEY }) > 0;
  const grantBusy = useIsMutating({ mutationKey: PUBLICATION_GRANT_MUTATION_KEY(networkId) }) > 0;
  const currentState = state.isSuccess && !state.isFetching ? state.data : undefined;

  return (
    <div className="space-y-5">
      <StatePanel state={state} />
      <div role="group" aria-label="Consultation des publications" className="grid grid-cols-2 gap-2 border-t pt-4 sm:flex sm:flex-wrap">
        {sections.map((entry) => (
          <Button key={entry.id} type="button" size="sm"
            className="min-h-10 w-full justify-start whitespace-normal text-left sm:w-auto"
            variant={section === entry.id ? 'default' : 'outline'}
            aria-pressed={section === entry.id}
            disabled={lifecycleBusy || grantBusy}
            onClick={() => { setSelection(null); setSection(entry.id); }}>
            <entry.icon className="size-4" /> {entry.label}
          </Button>
        ))}
        {permissions.canManageGrants && (
          <Button type="button" size="sm" variant={section === 'grants' ? 'default' : 'outline'}
            className="min-h-10 w-full justify-start whitespace-normal text-left sm:w-auto"
            aria-pressed={section === 'grants'} disabled={lifecycleBusy || grantBusy}
            onClick={() => { setSelection(null); setSection('grants'); }}>
            Gérer les habilitations
          </Button>
        )}
      </div>
      {section === 'grants' && permissions.canManageGrants && (
        <PublicationGrantPanel networkId={networkId} />
      )}
      {section === 'sources' && (
        <Collection<PublicationSource> key="sources" networkId={networkId} section="sources"
          title="Sources officielles" empty="Aucune source GTFS pour ce réseau."
          error="Impossible de charger les sources GTFS." load={listPublicationSources} grid
          renderItem={(source) => <SourceRow key={source.versionId} source={source} />} />
      )}
      {section === 'builds' && selection?.operation === 'activate' && (
        <PublicationActivationPanel key={`activate:${selection.build.effectiveVersionId}`}
          build={selection.build} offset={selection.offset} networkCode={networkCode} canManageLegacy={permissions.canManageLegacy} currentState={currentState}
          stateFetching={state.isFetching} onClose={() => setSelection(null)} />
      )}
      {section === 'builds' && selection && selection.operation !== 'activate' && (selection.operation !== 'restore' || permissions.canManageLegacy) && (
        <PublicationRecoveryPanel key={`${selection.operation}:${selection.build.effectiveVersionId}`}
          operation={selection.operation} build={selection.build} offset={selection.offset} networkCode={networkCode}
          currentState={currentState} stateFetching={state.isFetching} onClose={() => setSelection(null)} />
      )}
      {section === 'builds' && (
        <Collection<PublicationBuild> key="builds" networkId={networkId} section="builds"
          title="Versions effectives préparées" empty="Aucune version effective préparée pour ce réseau."
          error="Impossible de charger les versions effectives." load={listPublicationBuilds} grid
          renderItem={(build, offset) => <BuildRow key={build.effectiveVersionId} build={build}
            onActivate={!selection && !lifecycleBusy && canActivatePublication(build, currentState, networkCode, permissions.canManageLegacy)
              ? () => setSelection({ operation: 'activate', build, offset }) : undefined}
            onRollback={!selection && !lifecycleBusy && canRecoverPublication('rollback', build, currentState, networkCode)
              ? () => setSelection({ operation: 'rollback', build, offset }) : undefined}
            onRestore={permissions.canManageLegacy && !selection && !lifecycleBusy && canRecoverPublication('restore', build, currentState, networkCode)
              ? () => setSelection({ operation: 'restore', build, offset }) : undefined} />} />
      )}
      {section === 'history' && (
        <Collection<PublicationEvent> key="history" networkId={networkId} section="history"
          title="Historique des publications" empty="Aucune opération de publication enregistrée."
          error="Impossible de charger l’historique des publications." load={listPublicationHistory}
          renderItem={(event) => <PublicationHistoryRow key={event.id} event={event} />} />
      )}
    </div>
  );
}

export function PublicationDashboard({ networkId, networkName, networkCode }: DashboardProps) {
  const [expanded, setExpanded] = useState(false);
  const contentId = useId();
  const lifecycleBusy = useIsMutating({ mutationKey: PUBLICATION_LIFECYCLE_KEY }) > 0;
  const grantBusy = useIsMutating({ mutationKey: PUBLICATION_GRANT_MUTATION_KEY(networkId) }) > 0;

  return (
    <section aria-label="Publications GTFS">
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 className="flex items-center gap-2 text-base font-semibold">
                <Database className="size-5 shrink-0 text-primary" /> Publications GTFS
              </h2>
              <p className="mt-1 text-xs text-muted-foreground">{networkName} · Gestion des publications</p>
            </div>
            <Button type="button" variant="outline" size="sm" aria-expanded={expanded}
              aria-controls={contentId} disabled={lifecycleBusy || grantBusy} onClick={() => setExpanded((current) => !current)}>
              {expanded ? 'Masquer les publications' : 'Consulter les publications'}
            </Button>
          </div>
        </CardHeader>
        {expanded && (
          <CardContent id={contentId}>
            <PublicationPermissionGate key={networkId} networkId={networkId}>
              {(permissions) => (
                <DashboardContent
                  key={`${networkId}:${permissions.canManageGrants}:${permissions.canManageLegacy}`}
                  networkId={networkId} networkCode={networkCode} permissions={permissions} />
              )}
            </PublicationPermissionGate>
          </CardContent>
        )}
      </Card>
    </section>
  );
}
