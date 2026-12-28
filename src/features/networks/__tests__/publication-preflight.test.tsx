import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { api } from '@/api/client';
import { PublicationDashboard } from '@/features/networks/publication-dashboard';
import type { PublicationBuildReceipt, PublicationPreflight, PublicationSource } from '@/features/networks/publication-api';
import { API, http, jsonError, jsonOk } from '@/test/msw/http';
import { server } from '@/test/msw/server';

const networkId = 'network-rge';
const path = `${API}/admin/networks/${networkId}/publications`;
const timestamp = '2026-12-28T09:00:00Z';
const fingerprint = 'a'.repeat(64);
const source: PublicationSource = {
  networkId, versionId: 'source-1', checksum: 'source-checksum',
  feedVersion: '20261201', publisher: 'Grand Est', startDate: '20261201',
  endDate: '20271231', createdAt: timestamp, reviewStatus: 'approved',
  reviewedBy: 'admin-1', reviewReason: 'Source vérifiée', reviewedAt: timestamp,
};
const preflightPath = `${path}/sources/${source.versionId}/preflight`;
const buildPath = `${path}/sources/${source.versionId}/build`;
const receipt: PublicationBuildReceipt = {
  effectiveVersionId: 'effective-1', networkId, sourceVersionId: source.versionId,
  fingerprint, requestedBy: 'admin-1', createdAt: timestamp,
};
const prepareLabel = 'Préparer la version effective';
const confirmLabel = 'Confirmer la préparation';
const consentLabel = 'Je confirme la préparation de cette version.';
const report: PublicationPreflight = {
  source: { ...source, kind: 'official', active: false },
  stats: {
    totalRoutes: 423, assignments: 30, assignedRoutes: 30, assignedTrips: 50,
    missingAssignedRoutes: 0, assignedRoutesWithoutTrips: 0, invalidTripShapes: 0,
    tripsWithInsufficientStops: 0, missingStops: 0, invalidStopPositions: 0,
    invalidStopProjections: 0, extraStopProjections: 0, decreasingStopProjections: 0,
  },
  blockers: [], operationalChecksPassed: true,
  corrections: { total: 3, ready: 2, ignoredMissing: 1, pending: 0, invalid: 0, unsupported: 0 },
  correctionChecksPassed: true,
  schedule: {
    services: 2, tripsWithoutService: 0, missingServiceDefinitions: 0, invalidCalendars: 0,
    invalidCalendarExceptions: 0, servicesWithoutOperatingDays: 0, invalidStopTimes: 0,
    decreasingTripTimes: 0, projectionTimeMismatches: 0,
  },
  scheduleChecksPassed: true,
  distancePolicy: { warningAboveM: 50, blockingAboveM: 150 },
  distance: { checked: 200, unchecked: 0, warningCount: 1, blockingCount: 0, correctedOccurrences: 2, maxOffsetM: 61.5 },
  distanceEvaluated: true, distanceChecksPassed: true,
  warnings: [{ code: 'stop_distance_warning', count: 1 }],
  readyForPreparation: true, preparationFingerprint: fingerprint,
};

function installRoutes(sources: PublicationSource[] = [source]) {
  server.use(
    http.get(path, () => jsonOk({
      networkId, enabled: true, timezone: 'Europe/Paris', status: 'unpublished', revision: 0,
      activeEffectiveVersionId: null, globalActiveLegacyVersionId: null,
      globalActiveLegacyRetired: false, latestEvent: null,
    })),
    http.get(`${path}/sources`, () => jsonOk({ items: sources, offset: 0, hasMore: false })),
    http.get(`${path}/builds`, () => jsonOk({ items: [], offset: 0, hasMore: false })),
    http.get(`${path}/history`, () => jsonOk({ items: [], offset: 0, hasMore: false })),
  );
}

async function openDashboard() {
  const user = userEvent.setup();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}>
    <PublicationDashboard networkId={networkId} networkName="Grand Est" />
  </QueryClientProvider>);
  await user.click(screen.getByRole('button', { name: 'Consulter les publications' }));
  await screen.findByText('Source 20261201');
  return user;
}

async function openPreflight(user: Awaited<ReturnType<typeof openDashboard>>) {
  await user.click(screen.getByRole('button', { name: 'Contrôler la source' }));
  return screen.getByRole('region', { name: 'Contrôle opérationnel' });
}

beforeAll(() => server.listen());
beforeEach(() => {
  // Existing publication scenarios run with explicitly granted global access.
  const permissions = { canPublish: true, canManageGrants: true, canManageLegacy: true };
  server.use(http.get(`${path}/permissions`, () => jsonOk(permissions)));
});
afterEach(() => {
  cleanup();
  server.resetHandlers();
  vi.restoreAllMocks();
});
afterAll(() => server.close());

describe('F2.7.4 — contrôle opérationnel avant publication', () => {
  it('ne lance le GET qu’à la demande, expose les quatre contrôles et ne publie rien', async () => {
    installRoutes();
    const read = vi.fn(() => jsonOk(report));
    const post = vi.spyOn(api, 'post');
    server.use(http.get(preflightPath, read));
    const user = await openDashboard();
    expect(read).not.toHaveBeenCalled();
    const panel = await openPreflight(user);
    expect(await within(panel).findByText('Prête pour la préparation')).toBeInTheDocument();
    expect(read).toHaveBeenCalledTimes(1);
    const operational = within(panel).getByRole('region', { name: 'Données et provenance' });
    const corrections = within(panel).getByRole('region', { name: 'Corrections manuelles' });
    const schedule = within(panel).getByRole('region', { name: 'Calendriers et horaires' });
    const distance = within(panel).getByRole('region', { name: 'Distances arrêts-tracés' });
    expect(within(operational).getByText('423')).toBeInTheDocument();
    expect(within(operational).getByText('50')).toBeInTheDocument();
    expect(within(corrections).getByText('3')).toBeInTheDocument();
    expect(within(schedule).getByText('2')).toBeInTheDocument();
    expect(within(distance).getByText('200')).toBeInTheDocument();
    expect(within(distance).getByText(/61[,.]5\s*m/)).toBeInTheDocument();
    expect(within(distance).getByText(/\b50\s*m/)).toBeInTheDocument();
    expect(within(distance).getByText(/\b150\s*m/)).toBeInTheDocument();
    expect(within(panel).getByText(fingerprint)).toBeInTheDocument();
    expect(within(panel).getByText('Avertissements')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Activer|Publier|Restaurer/ })).not.toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
  });

  it('affiche les blocages, distingue les distances non évaluées et ne montre aucune empreinte', async () => {
    installRoutes();
    const blocked: PublicationPreflight = {
      ...report, readyForPreparation: false, preparationFingerprint: undefined,
      corrections: { ...report.corrections, ready: 0, pending: 2 }, correctionChecksPassed: false,
      distance: { checked: 0, unchecked: 0, warningCount: 0, blockingCount: 0, correctedOccurrences: 0, maxOffsetM: 0 },
      distanceEvaluated: false, distanceChecksPassed: false, warnings: [],
      blockers: [{ code: 'corrections_need_reconciliation', count: 2 }, { code: 'distance_checks_deferred', count: 1 }],
    };
    server.use(http.get(preflightPath, () => jsonOk(blocked)));
    const panel = await openPreflight(await openDashboard());
    expect(await within(panel).findByText('Préparation bloquée')).toBeInTheDocument();
    expect(within(panel).getByText('Blocages')).toBeInTheDocument();
    expect(within(panel).getByText(/corrections.*réconcil/i)).toBeInTheDocument();
    const distances = within(panel).getByRole('region', { name: 'Distances arrêts-tracés' });
    expect(within(distances).getByText('Non évaluées')).toBeInTheDocument();
    expect(within(panel).queryByText(fingerprint)).not.toBeInTheDocument();
  });

  it('conserve les codes de diagnostic inconnus et leur nombre', async () => {
    installRoutes();
    server.use(http.get(preflightPath, () => jsonOk({
      ...report, warnings: [{ code: 'future_warning_code', count: 17 }],
    })));
    const panel = await openPreflight(await openDashboard());
    expect(await within(panel).findByText(/future_warning_code/)).toBeInTheDocument();
    expect(within(panel).getByText(/\b17\b/)).toBeInTheDocument();
    expect(within(panel).getByText('Prête pour la préparation')).toBeInTheDocument();
  });

  it('masque immédiatement le résultat et l’empreinte pendant le recalcul, puis après un échec', async () => {
    installRoutes();
    server.use(http.get(preflightPath, () => jsonOk(report)));
    const user = await openDashboard();
    const panel = await openPreflight(user);
    expect(await within(panel).findByText(fingerprint)).toBeInTheDocument();
    let complete!: (response: Response) => void;
    const pending = new Promise<Response>((resolve) => { complete = resolve; });
    const read = vi.fn(() => pending);
    server.use(http.get(preflightPath, read));
    try {
      await user.click(within(panel).getByRole('button', { name: 'Relancer le contrôle' }));
      await waitFor(() => expect(read).toHaveBeenCalledTimes(1));
      expect(within(panel).queryByText(fingerprint)).not.toBeInTheDocument();
      expect(within(panel).queryByText('Prête pour la préparation')).not.toBeInTheDocument();
    } finally {
      complete(jsonError(504, 'publication_timeout', 'Délai dépassé.'));
    }
    expect(await within(panel).findByText(/Impossible.*contrôle opérationnel/i)).toBeInTheDocument();
    expect(within(panel).queryByText(fingerprint)).not.toBeInTheDocument();
    expect(read).toHaveBeenCalledTimes(1);
    server.use(http.get(preflightPath, () => jsonOk({ ...report, preparationFingerprint: 'b'.repeat(64) })));
    await user.click(within(panel).getByRole('button', { name: 'Relancer le contrôle' }));
    expect(await within(panel).findByText('b'.repeat(64))).toBeInTheDocument();
    expect(within(panel).queryByText(fingerprint)).not.toBeInTheDocument();
  });

  it.each([
    ['réseau', { networkId: 'other-network' }],
    ['version', { versionId: 'other-source' }],
    ['checksum', { checksum: 'unexpected-checksum' }],
  ])('refuse un contrôle dont le %s ne correspond pas à la source sélectionnée', async (_label, fields) => {
    installRoutes();
    server.use(http.get(preflightPath, () => jsonOk({ ...report, source: { ...report.source, ...fields } })));
    const panel = await openPreflight(await openDashboard());
    expect(await within(panel).findByText(/Impossible.*contrôle opérationnel/i)).toBeInTheDocument();
    expect(within(panel).queryByText(fingerprint)).not.toBeInTheDocument();
    expect(within(panel).queryByText('Prête pour la préparation')).not.toBeInTheDocument();
  });

  it('rejette un rapport prêt sans empreinte valide', async () => {
    installRoutes();
    server.use(http.get(preflightPath, () => jsonOk({ ...report, preparationFingerprint: 'invalid' })));
    const panel = await openPreflight(await openDashboard());
    expect(await within(panel).findByText(/Impossible.*contrôle opérationnel/i)).toBeInTheDocument();
    expect(within(panel).queryByText('Prête pour la préparation')).not.toBeInTheDocument();
    expect(within(panel).queryByText('invalid')).not.toBeInTheDocument();
  });

  it('ne présente pas une source de test comme prête', async () => {
    const testSource: PublicationSource = { ...source, reviewStatus: 'test', reviewReason: 'Archive synthétique' };
    installRoutes([testSource]);
    const post = vi.spyOn(api, 'post');
    server.use(http.get(preflightPath, () => jsonOk({
      ...report, source: { ...report.source, reviewStatus: 'test', reviewReason: 'Archive synthétique' },
      blockers: [{ code: 'source_is_test', count: 1 }], operationalChecksPassed: false,
      readyForPreparation: false, preparationFingerprint: undefined,
    })));
    const panel = await openPreflight(await openDashboard());
    expect(await within(panel).findByText('Préparation bloquée')).toBeInTheDocument();
    expect(within(panel).getByText(/source.*test/i)).toBeInTheDocument();
    expect(within(panel).queryByText(fingerprint)).not.toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
  });
});


describe('F2.7.5 — préparation explicite de la version effective', () => {
  async function readyPanel(user: Awaited<ReturnType<typeof openDashboard>>) {
    const panel = await openPreflight(user);
    expect(await within(panel).findByText('Prête pour la préparation')).toBeInTheDocument();
    return panel;
  }

  async function openConfirmation(user: Awaited<ReturnType<typeof openDashboard>>, panel: HTMLElement) {
    await user.click(within(panel).getByRole('button', { name: prepareLabel }));
    return within(panel).getByRole('form', { name: 'Confirmation de préparation' });
  }

  async function confirm(user: Awaited<ReturnType<typeof openDashboard>>, form: HTMLElement) {
    await user.click(within(form).getByRole('checkbox', { name: consentLabel }));
    await user.click(within(form).getByRole('button', { name: confirmLabel }));
  }

  it('requiert une confirmation explicite, transmet seulement l’empreinte et affiche un reçu sans prétendre activer la version', async () => {
    installRoutes();
    const build = vi.fn(async ({ request }: { request: Request }) => {
      expect(await request.json()).toEqual({ expectedFingerprint: fingerprint });
      return jsonOk(receipt);
    });
    const post = vi.spyOn(api, 'post');
    server.use(http.get(preflightPath, () => jsonOk(report)), http.post(buildPath, build));
    const user = await openDashboard();
    const panel = await readyPanel(user);
    expect(post).not.toHaveBeenCalled();
    const form = await openConfirmation(user, panel);
    expect(within(form).getByText(fingerprint)).toBeInTheDocument();
    expect(within(form).getByRole('button', { name: confirmLabel })).toBeDisabled();
    expect(post).not.toHaveBeenCalled();
    await confirm(user, form);
    expect(await within(panel).findByText('Version effective préparée')).toBeInTheDocument();
    expect(within(panel).getByText(receipt.effectiveVersionId)).toBeInTheDocument();
    expect(build).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: /Activer|Publier|Restaurer/ })).not.toBeInTheDocument();
    expect(screen.getByText('Non publié')).toBeInTheDocument();
  });

  it('annule une confirmation sans POST et ne conserve pas le consentement', async () => {
    installRoutes();
    server.use(http.get(preflightPath, () => jsonOk(report)));
    const post = vi.spyOn(api, 'post');
    const user = await openDashboard();
    const panel = await readyPanel(user);
    const form = await openConfirmation(user, panel);
    await user.click(within(form).getByRole('checkbox', { name: consentLabel }));
    await user.click(within(form).getByRole('button', { name: 'Annuler la préparation' }));
    expect(within(panel).queryByRole('form', { name: 'Confirmation de préparation' })).not.toBeInTheDocument();
    const reopened = await openConfirmation(user, panel);
    expect(within(reopened).getByRole('checkbox', { name: consentLabel })).not.toBeChecked();
    expect(within(reopened).getByRole('button', { name: confirmLabel })).toBeDisabled();
    expect(post).not.toHaveBeenCalled();
  });

  it('ne propose pas la préparation si le contrôle est bloqué', async () => {
    installRoutes();
    server.use(http.get(preflightPath, () => jsonOk({ ...report,
      stats: { ...report.stats, missingStops: 1 }, blockers: [{ code: 'missing_stops', count: 1 }],
      operationalChecksPassed: false, readyForPreparation: false, preparationFingerprint: undefined,
    })));
    const post = vi.spyOn(api, 'post');
    const panel = await openPreflight(await openDashboard());
    expect(await within(panel).findByText('Préparation bloquée')).toBeInTheDocument();
    expect(within(panel).queryByRole('button', { name: prepareLabel })).not.toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
  });

  it('invalide la confirmation dès qu’un nouveau contrôle est lancé', async () => {
    installRoutes();
    server.use(http.get(preflightPath, () => jsonOk(report)));
    const post = vi.spyOn(api, 'post');
    const user = await openDashboard();
    const panel = await readyPanel(user);
    const form = await openConfirmation(user, panel);
    await user.click(within(form).getByRole('checkbox', { name: consentLabel }));
    const nextFingerprint = 'b'.repeat(64);
    server.use(http.get(preflightPath, () => jsonOk({ ...report, preparationFingerprint: nextFingerprint })));
    await user.click(within(panel).getByRole('button', { name: 'Relancer le contrôle' }));
    expect(await within(panel).findByText(nextFingerprint)).toBeInTheDocument();
    expect(within(panel).queryByText(fingerprint)).not.toBeInTheDocument();
    expect(within(panel).queryByRole('form', { name: 'Confirmation de préparation' })).not.toBeInTheDocument();
    const newForm = await openConfirmation(user, panel);
    expect(within(newForm).getByText(nextFingerprint)).toBeInTheDocument();
    expect(within(newForm).getByRole('button', { name: confirmLabel })).toBeDisabled();
    expect(post).not.toHaveBeenCalled();
  });

  it('empêche une deuxième soumission pendant la préparation', async () => {
    installRoutes();
    let complete!: (response: Response) => void;
    const pending = new Promise<Response>((resolve) => { complete = resolve; });
    const build = vi.fn(() => pending);
    server.use(http.get(preflightPath, () => jsonOk(report)), http.post(buildPath, build));
    const user = await openDashboard();
    const panel = await readyPanel(user);
    const form = await openConfirmation(user, panel);
    try {
      await user.click(within(form).getByRole('checkbox', { name: consentLabel }));
      const button = within(form).getByRole('button', { name: confirmLabel });
      await user.dblClick(button);
      await waitFor(() => expect(build).toHaveBeenCalledTimes(1));
      expect(within(panel).getByRole('button', { name: 'Relancer le contrôle' })).toBeDisabled();
      expect(within(panel).getByRole('button', { name: 'Fermer le contrôle' })).toBeDisabled();
    } finally {
      complete(jsonOk(receipt));
    }
    expect(await within(panel).findByText('Version effective préparée')).toBeInTheDocument();
    expect(build).toHaveBeenCalledTimes(1);
  });

  it.each([
    [409, 'preparation_stale'],
    [409, 'preparation_blocked'],
    [504, 'publication_timeout'],
  ] as const)('impose un contrôle manuel après l’erreur %i %s, sans réessayer automatiquement', async (status, code) => {
    installRoutes();
    const read = vi.fn(() => jsonOk(report));
    const build = vi.fn(() => jsonError(status, code, 'La préparation doit être vérifiée.'));
    server.use(http.get(preflightPath, read), http.post(buildPath, build));
    const user = await openDashboard();
    const panel = await readyPanel(user);
    await confirm(user, await openConfirmation(user, panel));
    expect(await within(panel).findByText(/Impossible de confirmer la préparation/i)).toBeInTheDocument();
    expect(within(panel).queryByText(fingerprint)).not.toBeInTheDocument();
    expect(within(panel).queryByRole('button', { name: prepareLabel })).not.toBeInTheDocument();
    expect(build).toHaveBeenCalledTimes(1);
    expect(read).toHaveBeenCalledTimes(1);
    const nextFingerprint = 'b'.repeat(64);
    server.use(http.get(preflightPath, () => jsonOk({ ...report, preparationFingerprint: nextFingerprint })));
    await user.click(within(panel).getByRole('button', { name: 'Relancer le contrôle' }));
    expect(await within(panel).findByText(nextFingerprint)).toBeInTheDocument();
    expect(within(panel).getByRole('button', { name: prepareLabel })).toBeEnabled();
    expect(build).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['réseau', { networkId: 'unexpected-network' }],
    ['source', { sourceVersionId: 'unexpected-source' }],
    ['empreinte', { fingerprint: 'b'.repeat(64) }],
    ['version', { effectiveVersionId: source.versionId }],
  ])('refuse un reçu dont la référence %s est incohérente', async (_label, fields) => {
    installRoutes();
    server.use(http.get(preflightPath, () => jsonOk(report)),
      http.post(buildPath, () => jsonOk({ ...receipt, ...fields })));
    const user = await openDashboard();
    const panel = await readyPanel(user);
    await confirm(user, await openConfirmation(user, panel));
    expect(await within(panel).findByText(/Impossible de confirmer la préparation/i)).toBeInTheDocument();
    expect(within(panel).queryByText('Version effective préparée')).not.toBeInTheDocument();
    expect(within(panel).queryByText(fingerprint)).not.toBeInTheDocument();
    expect(within(panel).queryByRole('button', { name: prepareLabel })).not.toBeInTheDocument();
  });

  it('retrouve la version préparée dans la liste et affiche son véritable statut, même si le reçu correspond à une version déjà publiée', async () => {
    installRoutes();
    let built = false;
    server.use(http.get(preflightPath, () => jsonOk(report)),
      http.post(buildPath, () => { built = true; return jsonOk(receipt); }),
      http.get(`${path}/builds`, () => jsonOk({ items: built ? [{ ...receipt, active: false, everPublished: true }] : [], offset: 0, hasMore: false })));
    const user = await openDashboard();
    await user.click(await screen.findByRole('button', { name: 'Versions effectives' }));
    expect(await screen.findByText('Aucune version effective préparée pour ce réseau.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Sources GTFS' }));
    await screen.findByText('Source 20261201');
    const panel = await readyPanel(user);
    await confirm(user, await openConfirmation(user, panel));
    expect(await within(panel).findByText('Version effective préparée')).toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: 'Versions effectives' }));
    expect(await screen.findByText(receipt.effectiveVersionId)).toBeInTheDocument();
    expect(screen.getByText('Déjà publiée')).toBeInTheDocument();
    expect(screen.queryByText('Jamais publiée')).not.toBeInTheDocument();
  });
});
