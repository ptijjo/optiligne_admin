import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { api } from '@/api/client';
import { PublicationDashboard } from '@/features/networks/publication-dashboard';
import type { PublicationPreflight, PublicationSource } from '@/features/networks/publication-api';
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
    expect(screen.queryByRole('button', { name: /Construire|Activer|Publier|Restaurer|Préparer la/ })).not.toBeInTheDocument();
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
