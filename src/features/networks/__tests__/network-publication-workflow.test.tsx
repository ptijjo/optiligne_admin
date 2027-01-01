import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { NetworkList } from '@/features/networks/network-list';
import type {
  PublicationBuild,
  PublicationEvent,
  PublicationPreflight,
  PublicationSource,
  PublicationSourceDetail,
  PublicationState,
} from '@/features/networks/publication-api';
import type { ImportJob, NetworkVersion } from '@/features/networks/types';
import { API, http, jsonOk } from '@/test/msw/http';
import { server } from '@/test/msw/server';

const networkId = 'network-rge';
const networksPath = `${API}/admin/networks`;
const networkPath = `${networksPath}/${networkId}`;
const publicationPath = `${networkPath}/publications`;
const timestamp = '2026-12-28T09:00:00Z';
const actor = 'admin-1';

function source(id: string): PublicationSource {
  return {
    networkId, versionId: id, checksum: `checksum-${id}`, feedVersion: '',
    publisher: 'Grand Est', startDate: '20261201', endDate: '20271231', createdAt: timestamp,
    reviewStatus: 'unverified', reviewedBy: null, reviewReason: null, reviewedAt: null,
  };
}

function approve(value: PublicationSource, reason = 'Origine vérifiée'): PublicationSource {
  return { ...value, reviewStatus: 'approved', reviewedBy: actor, reviewReason: reason, reviewedAt: timestamp };
}

function detail(value: PublicationSource): PublicationSourceDetail {
  return { ...value, kind: 'official', active: false };
}

const firstSource = source('source-1');
const secondSource = source('source-2');
const firstBuild: PublicationBuild = {
  networkId, sourceVersionId: firstSource.versionId, effectiveVersionId: 'effective-1',
  fingerprint: 'a'.repeat(64), requestedBy: actor, createdAt: timestamp,
  active: false, everPublished: false,
};
const secondBuild: PublicationBuild = {
  ...firstBuild, sourceVersionId: secondSource.versionId, effectiveVersionId: 'effective-2',
  fingerprint: 'b'.repeat(64),
};

function preflight(value: PublicationSource, fingerprint: string): PublicationPreflight {
  return {
    source: detail(value),
    stats: {
      totalRoutes: 1, assignments: 1, assignedRoutes: 1, assignedTrips: 1,
      missingAssignedRoutes: 0, assignedRoutesWithoutTrips: 0, invalidTripShapes: 0,
      tripsWithInsufficientStops: 0, missingStops: 0, invalidStopPositions: 0,
      invalidStopProjections: 0, extraStopProjections: 0, decreasingStopProjections: 0,
    },
    blockers: [], operationalChecksPassed: true,
    corrections: { total: 0, ready: 0, ignoredMissing: 0, pending: 0, invalid: 0, unsupported: 0 },
    correctionChecksPassed: true,
    schedule: {
      services: 1, tripsWithoutService: 0, missingServiceDefinitions: 0, invalidCalendars: 0,
      invalidCalendarExceptions: 0, servicesWithoutOperatingDays: 0, invalidStopTimes: 0,
      decreasingTripTimes: 0, projectionTimeMismatches: 0,
    },
    scheduleChecksPassed: true,
    distancePolicy: { warningAboveM: 50, blockingAboveM: 150 },
    distance: { checked: 2, unchecked: 0, warningCount: 0, blockingCount: 0, correctedOccurrences: 0, maxOffsetM: 0 },
    distanceEvaluated: true, distanceChecksPassed: true, warnings: [],
    readyForPreparation: true, preparationFingerprint: fingerprint,
  };
}

function version(id: string, active: boolean): NetworkVersion {
  return {
    id, network_id: networkId, feed_version: '', publisher: 'Grand Est',
    start_date: '20261201', end_date: '20271231', created_at: timestamp, active,
    route_count: 1, trip_count: 1, stop_count: 2, stop_time_count: 2, shape_count: 1,
  };
}

function page(items: unknown[]) {
  return jsonOk({ items, offset: 0, hasMore: false });
}

// A single server-side model drives all GET projections. Only a successful
// simulated HTTP command changes it. Render the real NetworkList (including
// both permission gates) and never seed or invalidate TanStack Query in tests.
function installWorkflow(initialSources: PublicationSource[] = [], initialBuilds: PublicationBuild[] = []) {
  const model: {
    sources: PublicationSource[];
    builds: PublicationBuild[];
    jobs: ImportJob[];
    events: PublicationEvent[];
    state: PublicationState;
  } = {
    sources: [...initialSources], builds: [...initialBuilds], jobs: [], events: [],
    state: {
      networkId, enabled: true, timezone: 'Europe/Paris', status: 'unpublished', revision: 0,
      activeEffectiveVersionId: null, globalActiveLegacyVersionId: null,
      globalActiveLegacyRetired: false, latestEvent: null,
    },
  };
  const versions = () => [
    ...model.builds.map((build) => version(build.effectiveVersionId, build.active)),
    ...model.sources.map((item) => version(item.versionId, false)),
  ];
  server.use(
    http.get(networksPath, () => jsonOk([{
      id: networkId, code: 'rge', name: 'Grand Est', timezone: 'Europe/Paris', enabled: true,
      version_count: versions().length, active_version_id: model.state.activeEffectiveVersionId,
    }])),
    http.get(`${networkPath}/permissions`, () => jsonOk({
      canRead: true, canEdit: true, canPublish: true, canManageEditorGrants: true,
    })),
    http.get(`${networkPath}/versions`, () => jsonOk(versions())),
    http.get(`${networkPath}/imports`, () => jsonOk(model.jobs)),
    http.get(`${publicationPath}/permissions`, () => jsonOk({
      canPublish: true, canManageGrants: true, canManageLegacy: true,
    })),
    http.get(publicationPath, () => jsonOk(model.state)),
    http.get(`${publicationPath}/sources`, () => page(model.sources)),
    http.get(`${publicationPath}/builds`, () => page(model.builds)),
    http.get(`${publicationPath}/history`, () => page(model.events)),
  );
  return model;
}

async function openWorkflow() {
  const user = userEvent.setup();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><NetworkList /></QueryClientProvider>);
  await user.click(await screen.findByRole('button', { name: 'Consulter les publications' }));
  const dashboard = screen.getByRole('region', { name: 'Publications GTFS' });
  await within(dashboard).findByRole('region', { name: 'Sources officielles' });
  return { user, dashboard };
}

function networkCard() {
  return within(screen.getByRole('button', { name: /^Grand Est/ }));
}

function versionHeader(id: string) {
  // The card header groups the title block and its status badge.
  const header = screen.getByText(`Version ${id}`).parentElement?.parentElement;
  if (!header) throw new Error(`Version header missing: ${id}`);
  return within(header);
}

function buildRow(id: string) {
  const section = screen.getByRole('region', { name: 'Versions effectives préparées' });
  const row = within(section).getAllByRole('listitem').find((item) =>
    within(item).queryByText(id, { exact: true }));
  if (!row) throw new Error(`Build row missing: ${id}`);
  return within(row);
}

beforeAll(() => server.listen());
afterEach(() => {
  cleanup();
  server.resetHandlers();
  vi.restoreAllMocks();
});
afterAll(() => server.close());

describe('F2.7.10c — cohérence du parcours de publication dans Réseaux', () => {
  it('actualise les sources ouvertes dès que l’import se termine, sans recharger la page', async () => {
    const model = installWorkflow();
    const queued: ImportJob = {
      id: 'job-1', network_id: networkId, requested_by: actor,
      archive_name: 'workflow.zip', archive_bytes: 7, status: 'pending',
      version_id: null, created_new: null, error_code: '', attempts: 0,
      created_at: timestamp, started_at: null, finished_at: null,
    };
    const upload = vi.fn(() => {
      // The simulated worker finishes before the next import-list GET.
      model.jobs = [{ ...queued, status: 'succeeded', version_id: firstSource.versionId,
        created_new: true, attempts: 1, started_at: timestamp, finished_at: timestamp }];
      model.sources = [firstSource];
      return jsonOk(queued, 202);
    });
    server.use(http.post(`${networkPath}/imports`, upload));

    const { user, dashboard } = await openWorkflow();
    expect(await within(dashboard).findByText('Aucune source GTFS pour ce réseau.')).toBeInTheDocument();
    await screen.findByText('Aucun import enregistré pour ce réseau.');
    await screen.findByText('Aucune version importée pour ce réseau.');
    await user.upload(screen.getByLabelText('Archive GTFS (.zip)'), new File(['archive'], 'workflow.zip', { type: 'application/zip' }));
    await user.click(screen.getByRole('button', { name: "Lancer l'import" }));
    expect(await screen.findByText('Nouvelle version importée.')).toBeInTheDocument();
    expect(upload).toHaveBeenCalledTimes(1);
    expect(await screen.findByText('Version source-1')).toBeInTheDocument();
    expect(await screen.getByRole('button', { name: /^Grand Est/ })).toHaveTextContent('1 version');

    // The publication dashboard is still mounted: no tab change, focus
    // change, manual refresh or direct client cache manipulation.
    expect(await within(dashboard).findByText('Source source-1')).toBeInTheDocument();
    expect(within(dashboard).getByText('Non vérifiée')).toBeInTheDocument();
    expect(within(dashboard).getByText('Non publié')).toBeInTheDocument();
  });

  it('répercute la classification puis la préparation sur les versions et le compteur du réseau', async () => {
    const model = installWorkflow([firstSource]);
    const sourcePath = `${publicationPath}/sources/${firstSource.versionId}`;
    let currentSource = firstSource;
    const review = vi.fn(async ({ request }: { request: Request }) => {
      expect(await request.json()).toEqual({
        expectedChecksum: firstSource.checksum, status: 'approved', reason: 'Origine vérifiée',
      });
      currentSource = approve(firstSource);
      model.sources = [currentSource];
      return jsonOk(detail(currentSource), 201);
    });
    const prepare = vi.fn(async ({ request }: { request: Request }) => {
      expect(await request.json()).toEqual({ expectedFingerprint: firstBuild.fingerprint });
      model.builds = [firstBuild];
      return jsonOk(firstBuild);
    });
    server.use(
      http.get(sourcePath, () => jsonOk(detail(currentSource))),
      http.post(`${sourcePath}/review`, review),
      http.get(`${sourcePath}/preflight`, () => jsonOk(preflight(currentSource, firstBuild.fingerprint))),
      http.post(`${sourcePath}/build`, prepare),
    );

    const { user, dashboard } = await openWorkflow();
    await screen.findByText('Version source-1');
    expect(screen.getByRole('button', { name: /^Grand Est/ })).toHaveTextContent('1 version');
    await user.click(await within(dashboard).findByRole('button', { name: 'Classifier la source' }));
    await within(dashboard).findByText('Somme de contrôle consultée');
    await user.click(within(dashboard).getByRole('radio', { name: /Source officielle vérifiée/ }));
    await user.type(within(dashboard).getByLabelText('Motif de classification'), 'Origine vérifiée');
    await user.click(within(dashboard).getByRole('checkbox', { name: 'Je confirme cette classification définitive.' }));
    await user.click(within(dashboard).getByRole('button', { name: 'Enregistrer la classification' }));
    expect(await within(dashboard).findByText('Vérifiée', { exact: true })).toBeInTheDocument();
    expect(review).toHaveBeenCalledTimes(1);

    await user.click(await within(dashboard).findByRole('button', { name: 'Contrôler la source' }));
    const panel = within(dashboard).getByRole('region', { name: 'Contrôle opérationnel' });
    expect(await within(panel).findByText('Prête pour la préparation')).toBeInTheDocument();
    await user.click(within(panel).getByRole('button', { name: 'Préparer la version effective' }));
    const form = within(panel).getByRole('form', { name: 'Confirmation de préparation' });
    await user.click(within(form).getByRole('checkbox', { name: 'Je confirme la préparation de cette version.' }));
    await user.click(within(form).getByRole('button', { name: 'Confirmer la préparation' }));
    expect(await within(panel).findByText('Version effective préparée')).toBeInTheDocument();
    expect(prepare).toHaveBeenCalledTimes(1);
    await user.click(within(dashboard).getByRole('button', { name: 'Versions effectives' }));
    expect(await within(dashboard).findByText('Jamais publiée')).toBeInTheDocument();
    expect(within(dashboard).getByText('Non publié')).toBeInTheDocument();

    expect(await screen.findByText('Version effective-1')).toBeInTheDocument();
    expect(versionHeader('effective-1').getByText('Historique')).toBeInTheDocument();
    expect(await screen.getByRole('button', { name: /^Grand Est/ })).toHaveTextContent('2 versions');
    expect(networkCard().getByText('Aucune version active')).toBeInTheDocument();
  }, 15_000);

  it('synchronise le tableau de bord, les fiches des versions et le réseau après V1, V2 et un retour arrière', async () => {
    const model = installWorkflow([approve(firstSource), approve(secondSource)], [firstBuild, secondBuild]);
    function eventFor(build: PublicationBuild, action: PublicationEvent['action'], reason: string) {
      const event: PublicationEvent = {
        id: `event-${model.state.revision + 1}`, networkId, revision: model.state.revision + 1,
        action, previousVersionId: model.state.activeEffectiveVersionId,
        effectiveVersionId: build.effectiveVersionId, fingerprint: build.fingerprint,
        retiredLegacyVersionId: null, restoredLegacyVersionId: null, resumedLegacyVersionId: null,
        requestedBy: actor, reason, createdAt: timestamp,
      };
      model.state = { ...model.state, status: 'active', revision: event.revision,
        activeEffectiveVersionId: build.effectiveVersionId, latestEvent: event };
      model.events = [event, ...model.events];
      model.builds = model.builds.map((item) => ({
        ...item, active: item.effectiveVersionId === build.effectiveVersionId,
        everPublished: item.everPublished || item.effectiveVersionId === build.effectiveVersionId,
      }));
      return jsonOk(event, 201);
    }
    const activateFirst = vi.fn(async ({ request }: { request: Request }) => {
      expect(await request.json()).toEqual({
        expectedRevision: 0, expectedPreviousVersionId: null, expectedFingerprint: firstBuild.fingerprint,
        reason: 'Publication V1', confirmed: true,
      });
      return eventFor(firstBuild, 'activated', 'Publication V1');
    });
    const activateSecond = vi.fn(async ({ request }: { request: Request }) => {
      expect(await request.json()).toEqual({
        expectedRevision: 1, expectedPreviousVersionId: firstBuild.effectiveVersionId, expectedFingerprint: secondBuild.fingerprint,
        reason: 'Publication V2', confirmed: true,
      });
      return eventFor(secondBuild, 'activated', 'Publication V2');
    });
    const rollback = vi.fn(async ({ request }: { request: Request }) => {
      expect(await request.json()).toEqual({
        expectedRevision: 2, expectedCurrentVersionId: secondBuild.effectiveVersionId, expectedFingerprint: firstBuild.fingerprint,
        reason: 'Retour V1', confirmed: true,
      });
      return eventFor(firstBuild, 'rolled_back', 'Retour V1');
    });
    server.use(
      http.get(`${publicationPath}/sources/${firstSource.versionId}/preflight`, () => jsonOk(preflight(approve(firstSource), firstBuild.fingerprint))),
      http.get(`${publicationPath}/sources/${secondSource.versionId}/preflight`, () => jsonOk(preflight(approve(secondSource), secondBuild.fingerprint))),
      http.post(`${publicationPath}/builds/${firstBuild.effectiveVersionId}/activate`, activateFirst),
      http.post(`${publicationPath}/builds/${secondBuild.effectiveVersionId}/activate`, activateSecond),
      http.post(`${publicationPath}/builds/${firstBuild.effectiveVersionId}/rollback`, rollback),
    );

    const { user, dashboard } = await openWorkflow();
    await screen.findByText('Version effective-1');
    await screen.findByText('Version effective-2');
    expect(networkCard().getByText('Aucune version active')).toBeInTheDocument();
    await user.click(within(dashboard).getByRole('button', { name: 'Versions effectives' }));
    expect(await within(dashboard).findAllByText('Jamais publiée')).toHaveLength(2);

    async function activate(build: PublicationBuild, reason: string) {
      await user.click(await buildRow(build.effectiveVersionId).findByRole('button', { name: 'Activer la version' }));
      const panel = within(dashboard).getByRole('region', { name: 'Activation de la version effective' });
      const form = await within(panel).findByRole('form', { name: 'Confirmation d’activation' });
      await user.type(within(form).getByRole('textbox', { name: 'Motif d’activation' }), reason);
      await user.click(within(form).getByRole('checkbox', { name: 'Je confirme l’activation en exploitation.' }));
      await user.click(within(form).getByRole('button', { name: 'Confirmer l’activation' }));
      expect(await within(panel).findByText('Activation enregistrée')).toBeInTheDocument();
      await user.click(within(panel).getByRole('button', { name: 'Fermer l’activation' }));
    }

    async function assertActive(active: PublicationBuild, inactive: PublicationBuild) {
      const state = within(dashboard).getByRole('region', { name: 'État de publication' });
      expect(await within(state).findByText(active.effectiveVersionId)).toBeInTheDocument();
      await waitFor(() => {
        expect(buildRow(active.effectiveVersionId).getByText('Active')).toBeInTheDocument();
        expect(buildRow(inactive.effectiveVersionId).queryByText('Active')).not.toBeInTheDocument();
      });
      expect(await versionHeader(active.effectiveVersionId).findByText('Version active')).toBeInTheDocument();
      expect(versionHeader(inactive.effectiveVersionId).getByText('Historique')).toBeInTheDocument();
      expect(await networkCard().findByText('Version active', { exact: true })).toBeInTheDocument();
    }

    await activate(firstBuild, 'Publication V1');
    await assertActive(firstBuild, secondBuild);
    await activate(secondBuild, 'Publication V2');
    await assertActive(secondBuild, firstBuild);

    await user.click(await buildRow(firstBuild.effectiveVersionId).findByRole('button', { name: 'Revenir à cette version' }));
    const panel = within(dashboard).getByRole('region', { name: 'Retour arrière de publication' });
    const form = await within(panel).findByRole('form', { name: 'Confirmation du retour arrière' });
    await user.type(within(form).getByRole('textbox', { name: 'Motif de l’opération' }), 'Retour V1');
    await user.click(within(form).getByRole('checkbox', { name: 'Je confirme le retour arrière en exploitation.' }));
    await user.click(within(form).getByRole('button', { name: 'Confirmer le retour arrière' }));
    expect(await within(panel).findByText('Retour arrière enregistré')).toBeInTheDocument();
    await user.click(within(panel).getByRole('button', { name: 'Fermer l’opération' }));
    await assertActive(firstBuild, secondBuild);
    await user.click(within(dashboard).getByRole('button', { name: 'Historique' }));
    expect(await within(dashboard).findByText('Retour V1')).toBeInTheDocument();
    expect(within(dashboard).getByText('Révision 3')).toBeInTheDocument();
    expect(within(dashboard).getByText('Publication V2')).toBeInTheDocument();
    expect(within(dashboard).getByText('Publication V1')).toBeInTheDocument();
    expect(activateFirst).toHaveBeenCalledTimes(1);
    expect(activateSecond).toHaveBeenCalledTimes(1);
    expect(rollback).toHaveBeenCalledTimes(1);
  }, 20_000);
});
