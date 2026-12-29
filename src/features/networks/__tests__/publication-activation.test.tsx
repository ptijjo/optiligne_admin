import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { api } from '@/api/client';
import { canActivatePublication } from '@/features/networks/publication-activation';
import { PublicationDashboard } from '@/features/networks/publication-dashboard';
import type { PublicationActivateRequest, PublicationBuild, PublicationEvent, PublicationPreflight, PublicationState } from '@/features/networks/publication-api';
import { API, http, jsonError, jsonOk } from '@/test/msw/http';
import { server } from '@/test/msw/server';

const networkId = 'network-rge';
const path = `${API}/admin/networks/${networkId}/publications`;
const timestamp = '2026-12-28T09:00:00Z';
const fingerprint = 'a'.repeat(64);
const target: PublicationBuild = {
  networkId, effectiveVersionId: 'effective-new', sourceVersionId: 'source-1', fingerprint,
  requestedBy: 'admin-1', createdAt: timestamp, active: false, everPublished: false,
};
const activatePath = `${path}/builds/${target.effectiveVersionId}/activate`;
const preflightPath = `${path}/sources/${target.sourceVersionId}/preflight`;
const activateLabel = 'Activer la version';
const confirmLabel = 'Confirmer l’activation';
const consentLabel = 'Je confirme l’activation en exploitation.';
const reasonLabel = 'Motif d’activation';
const legacyLabel = 'Je confirme le retrait de la version historique globale.';
const resumeLabel = 'Je confirme la sortie de récupération historique.';
const reason = 'Bascule contrôlée après vérification';

const report: PublicationPreflight = {
  source: { networkId, versionId: target.sourceVersionId, checksum: 'source-checksum',
    reviewStatus: 'approved', reviewedBy: 'admin-1', reviewReason: 'Authenticité vérifiée', reviewedAt: timestamp,
    kind: 'official', active: false },
  stats: { totalRoutes: 3, assignments: 3, assignedRoutes: 3, assignedTrips: 8,
    missingAssignedRoutes: 0, assignedRoutesWithoutTrips: 0, invalidTripShapes: 0,
    tripsWithInsufficientStops: 0, missingStops: 0, invalidStopPositions: 0,
    invalidStopProjections: 0, extraStopProjections: 0, decreasingStopProjections: 0 },
  blockers: [], operationalChecksPassed: true,
  corrections: { total: 0, ready: 0, ignoredMissing: 0, pending: 0, invalid: 0, unsupported: 0 }, correctionChecksPassed: true,
  schedule: { services: 2, tripsWithoutService: 0, missingServiceDefinitions: 0, invalidCalendars: 0,
    invalidCalendarExceptions: 0, servicesWithoutOperatingDays: 0, invalidStopTimes: 0, decreasingTripTimes: 0,
    projectionTimeMismatches: 0 }, scheduleChecksPassed: true,
  distancePolicy: { warningAboveM: 50, blockingAboveM: 150 },
  distance: { checked: 20, unchecked: 0, warningCount: 1, blockingCount: 0, correctedOccurrences: 0, maxOffsetM: 60 },
  distanceEvaluated: true, distanceChecksPassed: true, warnings: [{ code: 'stop_distance_warning', count: 1 }],
  readyForPreparation: true, preparationFingerprint: fingerprint,
};
const unpublished: PublicationState = {
  networkId, enabled: true, timezone: 'Europe/Paris', status: 'unpublished', revision: 0,
  activeEffectiveVersionId: null, globalActiveLegacyVersionId: null, globalActiveLegacyRetired: false, latestEvent: null,
};
const oldEvent: PublicationEvent = {
  id: 'event-old', networkId, revision: 1, action: 'activated', previousVersionId: null,
  effectiveVersionId: 'effective-old', fingerprint: 'b'.repeat(64), retiredLegacyVersionId: null,
  restoredLegacyVersionId: null, resumedLegacyVersionId: null,
  requestedBy: 'admin-1', reason: 'Publication précédente', createdAt: timestamp,
};
const active: PublicationState = { ...unpublished, status: 'active', revision: 1, activeEffectiveVersionId: 'effective-old', latestEvent: oldEvent };
const legacy: PublicationState = { ...unpublished, globalActiveLegacyVersionId: 'legacy-1' };
const recoveryEvent: PublicationEvent = { ...oldEvent, id: 'event-recovery', action: 'legacy_restored', revision: 2,
  previousVersionId: 'effective-old', restoredLegacyVersionId: 'legacy-1', reason: 'Récupération historique' };
const recovery: PublicationState = { ...legacy, status: 'legacy_recovery', revision: 2, globalActiveLegacyRetired: true, latestEvent: recoveryEvent };

function activationEvent(request: PublicationActivateRequest): PublicationEvent {
  return { id: 'event-new', networkId, revision: request.expectedRevision + 1, action: 'activated',
    previousVersionId: request.expectedPreviousVersionId, effectiveVersionId: target.effectiveVersionId,
    fingerprint, retiredLegacyVersionId: request.retireLegacyVersionId ?? null,
    restoredLegacyVersionId: null, resumedLegacyVersionId: request.resumeLegacyVersionId ?? null,
    requestedBy: 'admin-1', reason: request.reason, createdAt: timestamp };
}
function expected(state: PublicationState, special: Partial<PublicationActivateRequest> = {}): PublicationActivateRequest {
  return { expectedRevision: state.revision, expectedPreviousVersionId: state.latestEvent?.effectiveVersionId ?? null,
    expectedFingerprint: fingerprint, reason, confirmed: true, ...special };
}
function installRoutes(state: PublicationState = unpublished, builds: PublicationBuild[] = [target]) {
  server.use(http.get(path, () => jsonOk(state)),
    http.get(`${path}/sources`, () => jsonOk({ items: [], offset: 0, hasMore: false })),
    http.get(`${path}/builds`, () => jsonOk({ items: builds, offset: 0, hasMore: false })),
    http.get(`${path}/history`, () => jsonOk({ items: [], offset: 0, hasMore: false })),
    http.get(preflightPath, () => jsonOk(report)));
}
async function openBuilds() {
  const user = userEvent.setup();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}>
    <PublicationDashboard networkId={networkId} networkName="Grand Est" networkCode="rge" />
  </QueryClientProvider>);
  await user.click(screen.getByRole('button', { name: 'Consulter les publications' }));
  await user.click(await screen.findByRole('button', { name: 'Versions effectives' }));
  await screen.findByText(target.effectiveVersionId);
  return user;
}
async function openActivation(user: Awaited<ReturnType<typeof openBuilds>>) {
  await user.click(await screen.findByRole('button', { name: activateLabel }));
  return screen.getByRole('region', { name: 'Activation de la version effective' });
}
async function formFor(panel: HTMLElement) {
  return within(panel).findByRole('form', { name: 'Confirmation d’activation' });
}
async function fill(user: Awaited<ReturnType<typeof openBuilds>>, form: HTMLElement) {
  await user.type(within(form).getByRole('textbox', { name: reasonLabel }), reason);
  await user.click(within(form).getByRole('checkbox', { name: consentLabel }));
}

beforeAll(() => server.listen());
beforeEach(() => {
  // Existing publication scenarios run with explicitly granted global access.
  const permissions = { canPublish: true, canManageGrants: true, canManageLegacy: true };
  server.use(http.get(`${path}/permissions`, () => jsonOk(permissions)));
});
afterEach(() => { cleanup(); server.resetHandlers(); vi.restoreAllMocks(); });
afterAll(() => server.close());

describe('F2.7.6A — activation sécurisée', () => {
  it('actualise l’état et le contrôle, exige un motif et un consentement, puis envoie exactement la première activation', async () => {
    installRoutes();
    let state: PublicationState = unpublished;
    let builds = [target];
    let events: PublicationEvent[] = [];
    const readState = vi.fn(() => jsonOk(state));
    const readPreflight = vi.fn(() => jsonOk(report));
    const post = vi.spyOn(api, 'post');
    const request = expected(unpublished);
    const send = vi.fn(async ({ request: req }: { request: Request }) => {
      expect(await req.json()).toEqual(request);
      const event = activationEvent(request);
      state = { ...unpublished, status: 'active', revision: 1, activeEffectiveVersionId: target.effectiveVersionId, latestEvent: event };
      builds = [{ ...target, active: true, everPublished: true }]; events = [event];
      return jsonOk(event, 201);
    });
    server.use(http.get(path, readState), http.get(preflightPath, readPreflight), http.post(activatePath, send),
      http.get(`${path}/builds`, () => jsonOk({ items: builds, offset: 0, hasMore: false })),
      http.get(`${path}/history`, () => jsonOk({ items: events, offset: 0, hasMore: false })));
    const user = await openBuilds();
    expect(readPreflight).not.toHaveBeenCalled();
    const panel = await openActivation(user);
    const form = await formFor(panel);
    expect(readState.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(readPreflight).toHaveBeenCalledTimes(1);
    expect(within(form).getByText(fingerprint)).toBeInTheDocument();
    expect(within(form).getByRole('button', { name: confirmLabel })).toBeDisabled();
    expect(post).not.toHaveBeenCalled();
    await fill(user, form);
    await user.click(within(form).getByRole('button', { name: confirmLabel }));
    expect(await within(panel).findByText('Activation enregistrée')).toBeInTheDocument();
    expect(await screen.findByText('Version effective en exploitation')).toBeInTheDocument();
    expect(send).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: 'Historique' }));
    expect(await screen.findByText(reason)).toBeInTheDocument();
  });

  it('refuse un motif vide ou supérieur à 500 caractères', async () => {
    installRoutes();
    const post = vi.spyOn(api, 'post');
    const user = await openBuilds();
    const form = await formFor(await openActivation(user));
    const button = within(form).getByRole('button', { name: confirmLabel });
    await user.click(within(form).getByRole('checkbox', { name: consentLabel }));
    expect(button).toBeDisabled();
    await user.type(within(form).getByRole('textbox', { name: reasonLabel }), ' '.repeat(3));
    expect(button).toBeDisabled();
    await user.click(within(form).getByRole('textbox', { name: reasonLabel }));
    await user.paste('x'.repeat(501));
    expect(button).toBeDisabled();
    expect(post).not.toHaveBeenCalled();
  });

  it('utilise la révision et la version précédente de l’état fraîchement relu, pas du tableau de bord initial', async () => {
    installRoutes();
    let reads = 0;
    server.use(http.get(path, () => jsonOk(++reads === 1 ? unpublished : active)));
    const request = expected(active);
    const send = vi.fn(async ({ request: req }: { request: Request }) => {
      expect(await req.json()).toEqual(request);
      return jsonOk(activationEvent(request), 201);
    });
    server.use(http.post(activatePath, send));
    const user = await openBuilds();
    const panel = await openActivation(user);
    const form = await formFor(panel);
    expect(within(form).getByText('effective-old')).toBeInTheDocument();
    await fill(user, form);
    await user.click(within(form).getByRole('button', { name: confirmLabel }));
    expect(await within(panel).findByText('Activation enregistrée')).toBeInTheDocument();
    expect(send).toHaveBeenCalledTimes(1);
    // The returned event is not the actual current active-feed projection.
    const statePanel = screen.getByRole('region', { name: 'État de publication' });
    expect(await within(statePanel).findByText('effective-old')).toBeInTheDocument();
  });

  it.each([legacy, { ...active, globalActiveLegacyVersionId: 'legacy-1' }])(
    'publie uniquement ce réseau sans retirer le GTFS historique (révision $revision)', async (state) => {
      installRoutes(state);
      const request = expected(state);
      const send = vi.fn(async ({ request: req }: { request: Request }) => {
        expect(await req.json()).toEqual(request);
        return jsonOk(activationEvent(request), 201);
      });
      server.use(http.post(activatePath, send));
      const user = await openBuilds();
      const panel = await openActivation(user);
      const form = await formFor(panel);
      expect(within(form).getByText(/Publication progressive/)).toBeInTheDocument();
      expect(within(form).queryByRole('checkbox', { name: legacyLabel })).not.toBeInTheDocument();
      await fill(user, form);
      await user.click(within(form).getByRole('button', { name: confirmLabel }));
      expect(await within(panel).findByText('Activation enregistrée')).toBeInTheDocument();
      expect(send).toHaveBeenCalledTimes(1);
    }
  );

  it.each([
    ['reprise', recovery, resumeLabel, { resumeLegacyVersionId: 'legacy-1' }],
  ] as const)('exige une confirmation supplémentaire pour la %s historique globale', async (_label, state, extraLabel, special) => {
    installRoutes(state);
    const request = expected(state, special);
    const send = vi.fn(async ({ request: req }: { request: Request }) => {
      expect(await req.json()).toEqual(request);
      return jsonOk(activationEvent(request), 201);
    });
    server.use(http.post(activatePath, send));
    const user = await openBuilds();
    const panel = await openActivation(user);
    const form = await formFor(panel);
    expect(within(form).getByText('legacy-1')).toBeInTheDocument();
    if (state.status === 'legacy_recovery') expect(within(form).getByText('effective-old')).toBeInTheDocument();
    await fill(user, form);
    expect(within(form).getByRole('button', { name: confirmLabel })).toBeDisabled();
    await user.click(within(form).getByRole('checkbox', { name: extraLabel }));
    await user.click(within(form).getByRole('button', { name: confirmLabel }));
    expect(await within(panel).findByText('Activation enregistrée')).toBeInTheDocument();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['déjà publiée', unpublished, { ...target, everPublished: true }],
    ['active', active, { ...target, everPublished: true, active: true }],
    ['réseau désactivé', { ...unpublished, enabled: false }, target],
    ['récupération globale d’un autre réseau', { ...legacy, globalActiveLegacyRetired: true }, target],
  ] as const)('ne propose pas d’activation : %s', async (_label, state, build) => {
    installRoutes(state, [build]);
    const post = vi.spyOn(api, 'post');
    await openBuilds();
    expect(screen.queryByRole('button', { name: activateLabel })).not.toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
  });

  it.each([
    ['empreinte changée', { ...report, preparationFingerprint: 'c'.repeat(64) }],
    ['contrôle bloqué', { ...report, operationalChecksPassed: false, blockers: [{ code: 'missing_stops', count: 1 }],
      stats: { ...report.stats, missingStops: 1 }, readyForPreparation: false, preparationFingerprint: undefined }],
    ['source incohérente', { ...report, source: { ...report.source, versionId: 'unexpected-source' } }],
  ] as const)('bloque la confirmation si le nouveau contrôle est invalide : %s', async (_label, response) => {
    installRoutes();
    server.use(http.get(preflightPath, () => jsonOk(response)));
    const post = vi.spyOn(api, 'post');
    const panel = await openActivation(await openBuilds());
    expect(await within(panel).findByText(/Activation indisponible/i)).toBeInTheDocument();
    expect(within(panel).queryByRole('button', { name: confirmLabel })).not.toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
  });

  it.each([[409, 'publication_revision_conflict'], [504, 'publication_timeout']] as const)
    ('actualise les lectures après %i %s sans répéter la mutation', async (status, code) => {
      installRoutes();
      const readState = vi.fn(() => jsonOk(unpublished));
      const readBuilds = vi.fn(() => jsonOk({ items: [target], offset: 0, hasMore: false }));
      const send = vi.fn(() => jsonError(status, code, 'Actualisez l’état et l’historique.'));
      server.use(http.get(path, readState), http.get(`${path}/builds`, readBuilds), http.post(activatePath, send));
      const user = await openBuilds();
      const panel = await openActivation(user);
      const form = await formFor(panel);
      await fill(user, form);
      await user.click(within(form).getByRole('button', { name: confirmLabel }));
      expect(await within(panel).findByText(/Impossible de confirmer l’activation/i)).toBeInTheDocument();
      await waitFor(() => expect(readState.mock.calls.length).toBeGreaterThanOrEqual(3));
      await waitFor(() => expect(readBuilds.mock.calls.length).toBeGreaterThanOrEqual(2));
      expect(within(panel).queryByRole('button', { name: confirmLabel })).not.toBeInTheDocument();
      expect(send).toHaveBeenCalledTimes(1);
    });

  it('rejette un reçu d’activation incohérent au lieu d’annoncer un succès', async () => {
    installRoutes();
    server.use(http.post(activatePath, () => jsonOk({ ...activationEvent(expected(unpublished)), revision: 2 }, 201)));
    const user = await openBuilds();
    const panel = await openActivation(user);
    const form = await formFor(panel);
    await fill(user, form);
    await user.click(within(form).getByRole('button', { name: confirmLabel }));
    expect(await within(panel).findByText(/Impossible de confirmer l’activation/i)).toBeInTheDocument();
    expect(within(panel).queryByText('Activation enregistrée')).not.toBeInTheDocument();
  });

  it('n’autorise aucune activation si la lecture fraîche de l’état échoue', async () => {
    installRoutes();
    let reads = 0;
    server.use(http.get(path, () => ++reads === 1 ? jsonOk(unpublished) : jsonError(500, 'internal', 'Erreur')));
    const post = vi.spyOn(api, 'post');
    const panel = await openActivation(await openBuilds());
    expect(await within(panel).findByText(/Activation indisponible/i)).toBeInTheDocument();
    expect(within(panel).queryByRole('button', { name: confirmLabel })).not.toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
  });

  it('annule une confirmation sans mutation et exige un nouveau consentement à la réouverture', async () => {
    installRoutes();
    const post = vi.spyOn(api, 'post');
    const user = await openBuilds();
    const form = await formFor(await openActivation(user));
    await fill(user, form);
    await user.click(within(form).getByRole('button', { name: 'Annuler l’activation' }));
    expect(screen.queryByRole('form', { name: 'Confirmation d’activation' })).not.toBeInTheDocument();
    const reopened = await formFor(await openActivation(user));
    expect(within(reopened).getByRole('checkbox', { name: consentLabel })).not.toBeChecked();
    expect(within(reopened).getByRole('button', { name: confirmLabel })).toBeDisabled();
    expect(post).not.toHaveBeenCalled();
  });

  it('empêche la double activation pendant la requête', async () => {
    installRoutes();
    let complete!: (response: Response) => void;
    const pending = new Promise<Response>((resolve) => { complete = resolve; });
    const send = vi.fn(() => pending);
    server.use(http.post(activatePath, send));
    const user = await openBuilds();
    const panel = await openActivation(user);
    const form = await formFor(panel);
    try {
      await fill(user, form);
      await user.dblClick(within(form).getByRole('button', { name: confirmLabel }));
      await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
      expect(within(form).getByRole('button', { name: confirmLabel })).toBeDisabled();
    } finally { complete(jsonOk(activationEvent(expected(unpublished)), 201)); }
    expect(await within(panel).findByText('Activation enregistrée')).toBeInTheDocument();
    expect(send).toHaveBeenCalledTimes(1);
  });
});

// A normal scoped publisher must not need global legacy management rights.
it('autorise CASAS indépendamment du GTFS historique actif', () => {
  expect(canActivatePublication(target, legacy, 'casas', false)).toBe(true);
  expect(canActivatePublication(target, { ...legacy, globalActiveLegacyRetired: true }, 'casas', false)).toBe(false);
});
