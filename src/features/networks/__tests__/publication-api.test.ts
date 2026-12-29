import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/api/client';
import { ApiError } from '@/api/errors';
import {
  PUBLICATION_TIMEOUT_MS,
  publicationStateSchema,
  publicationEventSchema,
  publicationBuildReceiptSchema,
  publicationBuildSchema,
  publicationSourceSchema,
  publicationSourceDetailSchema,
  publicationPreflightSchema,
  publicationSourcePageSchema,
  publicationBuildPageSchema,
  publicationHistoryPageSchema,
  getPublicationState,
  listPublicationSources,
  listPublicationBuilds,
  listPublicationHistory,
  getPublicationSource,
  reviewPublicationSource,
  getPublicationPreflight,
  buildPublication,
  activatePublication,
  rollbackPublication,
  restoreLegacyPublication,
  type PublicationActivateRequest,
  type PublicationRollbackRequest,
  type PublicationRestoreLegacyRequest,
} from '../publication-api';

vi.mock('@/api/client', () => ({
  api: { get: vi.fn(), post: vi.fn() },
}));

const networkId = 'network-rge';
const versionId = 'source-1';
const effectiveId = 'effective-1';
const fingerprint = 'a'.repeat(64);
const timestamp = '2026-12-28T09:00:00.123456789Z';
const path = `/admin/networks/${networkId}/publications`;
const sourcePath = `${path}/sources/${versionId}`;
const buildPath = `${path}/builds/${effectiveId}`;
const timeout = { timeoutMs: PUBLICATION_TIMEOUT_MS };

const sourceDetail = {
  networkId, versionId, checksum: 'source-checksum',
  kind: 'official', active: false, reviewStatus: 'approved',
  reviewedBy: 'admin-1', reviewReason: 'Source vérifiée', reviewedAt: timestamp,
};
const source = {
  ...sourceDetail, feedVersion: '20261201', publisher: 'Grand Est',
  startDate: '20261201', endDate: '20271231', createdAt: timestamp,
};
const receipt = {
  effectiveVersionId: effectiveId, networkId, sourceVersionId: versionId,
  fingerprint, requestedBy: 'admin-1', createdAt: timestamp,
};
const event = {
  id: 'event-1', networkId, revision: 1, action: 'activated',
  previousVersionId: null, effectiveVersionId: effectiveId,
  fingerprint, retiredLegacyVersionId: 'legacy',
  restoredLegacyVersionId: null, resumedLegacyVersionId: null,
  requestedBy: 'admin-1', reason: 'Publication vérifiée', createdAt: timestamp,
};
const unpublished = {
  networkId, enabled: true, timezone: 'Europe/Paris', status: 'unpublished',
  revision: 0, activeEffectiveVersionId: null, globalActiveLegacyVersionId: 'legacy',
  globalActiveLegacyRetired: false, latestEvent: null,
};
const active = {
  ...unpublished, status: 'active', revision: 1,
  activeEffectiveVersionId: effectiveId, globalActiveLegacyVersionId: null,
  latestEvent: event,
};
const recoveryEvent = {
  ...event, id: 'event-2', revision: 2, action: 'legacy_restored',
  previousVersionId: effectiveId, retiredLegacyVersionId: null, restoredLegacyVersionId: 'legacy',
};
const recovering = {
  ...unpublished, status: 'legacy_recovery', revision: 2,
  globalActiveLegacyRetired: true, latestEvent: recoveryEvent,
};

const report = {
  source: sourceDetail,
  stats: {
    totalRoutes: 423, assignments: 30, assignedRoutes: 30, assignedTrips: 50,
    missingAssignedRoutes: 0, assignedRoutesWithoutTrips: 0, invalidTripShapes: 0,
    tripsWithInsufficientStops: 0, missingStops: 0, invalidStopPositions: 0,
    invalidStopProjections: 0, extraStopProjections: 0, decreasingStopProjections: 0,
  },
  blockers: [], operationalChecksPassed: true,
  corrections: { total: 1, ready: 1, ignoredMissing: 0, pending: 0, invalid: 0, unsupported: 0 },
  correctionChecksPassed: true,
  schedule: {
    services: 2, tripsWithoutService: 0, missingServiceDefinitions: 0,
    invalidCalendars: 0, invalidCalendarExceptions: 0, servicesWithoutOperatingDays: 0,
    invalidStopTimes: 0, decreasingTripTimes: 0, projectionTimeMismatches: 0,
  },
  scheduleChecksPassed: true,
  distancePolicy: { warningAboveM: 50, blockingAboveM: 150 },
  distance: { checked: 200, unchecked: 0, warningCount: 1, blockingCount: 0, correctedOccurrences: 2, maxOffsetM: 61.5 },
  distanceEvaluated: true, distanceChecksPassed: true,
  warnings: [{ code: 'future_warning_code', count: 1 }],
  readyForPreparation: true, preparationFingerprint: fingerprint,
};

const activation: PublicationActivateRequest = {
  expectedFingerprint: fingerprint, expectedRevision: 0,
  expectedPreviousVersionId: null, retireLegacyVersionId: 'legacy',
  confirmed: true, reason: 'Bascule contrôlée',
};
const rollback: PublicationRollbackRequest = {
  expectedFingerprint: fingerprint, expectedRevision: 3,
  expectedCurrentVersionId: 'effective-2', confirmed: true, reason: 'Retour contrôlé',
};
const recovery: PublicationRestoreLegacyRequest = {
  expectedFingerprint: fingerprint, expectedRevision: 1, legacyVersionId: 'legacy',
  confirmed: true, reason: 'Récupération historique',
};

describe('publication-api', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('charge l’état réel avec un signal d’annulation', async () => {
    const signal = new AbortController().signal;
    await getPublicationState(networkId, signal);
    expect(api.get).toHaveBeenCalledWith(path, publicationStateSchema, { signal });
  });

  it('charge les trois collections paginées', async () => {
    const signal = new AbortController().signal;
    await listPublicationSources(networkId, 50, signal);
    await listPublicationBuilds(networkId);
    await listPublicationHistory(networkId, 100);
    expect(api.get).toHaveBeenNthCalledWith(1, `${path}/sources`, publicationSourcePageSchema,
      { query: { offset: '50' }, signal });
    expect(api.get).toHaveBeenNthCalledWith(2, `${path}/builds`, publicationBuildPageSchema,
      { query: { offset: '0' }, signal: undefined });
    expect(api.get).toHaveBeenNthCalledWith(3, `${path}/history`, publicationHistoryPageSchema,
      { query: { offset: '100' }, signal: undefined });
  });

  it('refuse les offsets hors contrat', async () => {
    for (const offset of [-1, 0.5, 10_001, Number.NaN]) {
      await expect(listPublicationSources(networkId, offset)).rejects.toThrow();
    }
    expect(api.get).not.toHaveBeenCalled();
  });

  it('encode les identifiants dans les URL', async () => {
    await getPublicationSource('network/a', 'source/b');
    expect(api.get).toHaveBeenCalledWith('/admin/networks/network%2Fa/publications/sources/source%2Fb',
      publicationSourceDetailSchema, { signal: undefined });
    await activatePublication('network/a', 'effective/b', activation);
    expect(api.post).toHaveBeenCalledWith('/admin/networks/network%2Fa/publications/builds/effective%2Fb/activate',
      activation, publicationEventSchema, timeout);
  });

  it('vérifie une source sans fournir son auteur', async () => {
    const request = { expectedChecksum: 'source-checksum', status: 'approved' as const, reason: '  Source vérifiée  ', requestedBy: 'forged' };
    await reviewPublicationSource(networkId, versionId, request);
    expect(api.post).toHaveBeenCalledWith(`${sourcePath}/review`,
      { expectedChecksum: request.expectedChecksum, status: 'approved', reason: 'Source vérifiée' },
      publicationSourceDetailSchema, timeout);
  });

  it('permet de classer une source comme test', async () => {
    const request = { expectedChecksum: 'source-checksum', status: 'test' as const, reason: 'Archive synthétique' };
    await reviewPublicationSource(networkId, versionId, request);
    expect(api.post).toHaveBeenCalledWith(`${sourcePath}/review`, request, publicationSourceDetailSchema, timeout);
  });

  it('refuse une vérification sans motif', async () => {
    await expect(reviewPublicationSource(networkId, versionId, {
      expectedChecksum: 'source-checksum', status: 'approved', reason: '  ',
    })).rejects.toThrow();
    expect(api.post).not.toHaveBeenCalled();
  });

  it('charge le contrôle sans politique fournie par le client', async () => {
    const signal = new AbortController().signal;
    await getPublicationPreflight(networkId, versionId, signal);
    expect(api.get).toHaveBeenCalledWith(`${sourcePath}/preflight`, publicationPreflightSchema,
      { ...timeout, signal });
    expect(PUBLICATION_TIMEOUT_MS).toBeGreaterThan(30_000);
  });

  it('construit uniquement avec l’empreinte consultée', async () => {
    const input = { expectedFingerprint: fingerprint, requestedBy: 'forged', distancePolicy: { blockingAboveM: 9999 } };
    await buildPublication(networkId, versionId, input);
    expect(api.post).toHaveBeenCalledWith(`${sourcePath}/build`, { expectedFingerprint: fingerprint },
      publicationBuildReceiptSchema, timeout);
    await expect(buildPublication(networkId, versionId, { expectedFingerprint: 'bad' })).rejects.toThrow();
    expect(api.post).toHaveBeenCalledTimes(1);
  });

  it('active exactement la version et la révision confirmées', async () => {
    await activatePublication(networkId, effectiveId, { ...activation });
    expect(api.post).toHaveBeenCalledWith(`${buildPath}/activate`, activation, publicationEventSchema, timeout);
  });

  it('reprend explicitement après récupération historique', async () => {
    const request: PublicationActivateRequest = {
      expectedFingerprint: fingerprint, expectedRevision: 2, expectedPreviousVersionId: 'effective-0',
      resumeLegacyVersionId: 'legacy', confirmed: true, reason: 'Reprise contrôlée',
    };
    await activatePublication(networkId, effectiveId, request);
    expect(api.post).toHaveBeenCalledWith(`${buildPath}/activate`, request, publicationEventSchema, timeout);
  });

  it('conserve les identifiants distincts des retours de version', async () => {
    await rollbackPublication(networkId, effectiveId, rollback);
    await restoreLegacyPublication(networkId, effectiveId, recovery);
    expect(api.post).toHaveBeenNthCalledWith(1, `${buildPath}/rollback`, rollback, publicationEventSchema, timeout);
    expect(api.post).toHaveBeenNthCalledWith(2, `${buildPath}/restore-legacy`, recovery, publicationEventSchema, timeout);
  });

  it('rejette une opération sans confirmation même à l’exécution', async () => {
    const invalid = { ...activation, confirmed: false } as unknown as PublicationActivateRequest;
    await expect(activatePublication(networkId, effectiveId, invalid)).rejects.toThrow();
    expect(api.post).not.toHaveBeenCalled();
  });

  it('rejette des références incohérentes et des révisions invalides', async () => {
    await expect(activatePublication(networkId, effectiveId, { ...activation, expectedRevision: 1 })).rejects.toThrow();
    await expect(activatePublication(networkId, effectiveId, { ...activation, resumeLegacyVersionId: 'legacy' })).rejects.toThrow();
    await expect(activatePublication(networkId, effectiveId, { ...activation, retireLegacyVersionId: effectiveId })).rejects.toThrow();
    await expect(rollbackPublication(networkId, effectiveId, { ...rollback, expectedCurrentVersionId: effectiveId })).rejects.toThrow();
    await expect(rollbackPublication(networkId, effectiveId, { ...rollback, expectedRevision: 0 })).rejects.toThrow();
    const wrongRecovery = { ...recovery, expectedRevision: 2 } as unknown as PublicationRestoreLegacyRequest;
    await expect(restoreLegacyPublication(networkId, effectiveId, wrongRecovery)).rejects.toThrow();
    await expect(restoreLegacyPublication(networkId, effectiveId, { ...recovery, reason: 'x'.repeat(501) })).rejects.toThrow();
    expect(api.post).not.toHaveBeenCalled();
  });

  it('propage les conflits sans relancer la mutation', async () => {
    const error = new ApiError(409, 'publication_revision_conflict', 'Actualisez l’état');
    vi.mocked(api.post).mockRejectedValueOnce(error);
    await expect(activatePublication(networkId, effectiveId, activation)).rejects.toBe(error);
    expect(api.post).toHaveBeenCalledTimes(1);
  });

  it('propage une expiration sans relancer la mutation', async () => {
    const error = new ApiError(504, 'publication_timeout', 'Actualisez l’état');
    vi.mocked(api.post).mockRejectedValueOnce(error);
    await expect(rollbackPublication(networkId, effectiveId, rollback)).rejects.toBe(error);
    expect(api.post).toHaveBeenCalledTimes(1);
  });

  it('valide les états non publié, actif et récupération', () => {
    expect(publicationStateSchema.parse(unpublished).latestEvent).toBeNull();
    expect(publicationStateSchema.parse(active).activeEffectiveVersionId).toBe(effectiveId);
    const out = publicationStateSchema.parse(recovering);
    expect(out.activeEffectiveVersionId).toBeNull();
    expect(out.globalActiveLegacyVersionId).toBe('legacy');
    expect(out.latestEvent?.effectiveVersionId).toBe(effectiveId);
  });

  it('accepte un réseau non publié pendant la récupération globale', () => {
    expect(publicationStateSchema.safeParse({
      ...unpublished, networkId: 'network-casas', globalActiveLegacyRetired: true,
    }).success).toBe(true);
  });

  it('accepte la coexistence effective / historique non retiré', () => {
    const mixed = { ...active, globalActiveLegacyVersionId: 'legacy',
      latestEvent: { ...active.latestEvent!, retiredLegacyVersionId: null } };
    expect(publicationStateSchema.safeParse(mixed).success).toBe(true);
    expect(publicationStateSchema.safeParse({ ...mixed, globalActiveLegacyRetired: true }).success).toBe(false);
  });

  it('refuse un état actif incompatible avec son historique', () => {
    expect(publicationStateSchema.safeParse({ ...active, revision: 2 }).success).toBe(false);
    expect(publicationStateSchema.safeParse({ ...active, activeEffectiveVersionId: 'wrong' }).success).toBe(false);
    expect(publicationStateSchema.safeParse({ ...recovering, activeEffectiveVersionId: effectiveId }).success).toBe(false);
    expect(publicationStateSchema.safeParse({ ...recovering, globalActiveLegacyRetired: false }).success).toBe(false);
  });

  it('refuse des actions et empreintes inconnues', () => {
    expect(publicationEventSchema.safeParse({ ...event, action: 'deleted' }).success).toBe(false);
    expect(publicationEventSchema.safeParse({ ...event, fingerprint: 'A'.repeat(64) }).success).toBe(false);
    expect(publicationEventSchema.safeParse({ ...event, revision: Number.MAX_SAFE_INTEGER + 1 }).success).toBe(false);
  });

  it('distingue reçu de construction et état courant', () => {
    expect(publicationBuildReceiptSchema.parse(receipt)).toEqual(receipt);
    expect(publicationBuildSchema.safeParse(receipt).success).toBe(false);
    expect(publicationBuildSchema.safeParse({ ...receipt, active: true, everPublished: false }).success).toBe(false);
    expect(publicationBuildSchema.safeParse({ ...receipt, active: false, everPublished: true }).success).toBe(true);
  });

  it('distingue le détail et les métadonnées de liste des sources', () => {
    expect(publicationSourceSchema.safeParse(sourceDetail).success).toBe(false);
    expect(publicationSourceDetailSchema.parse(sourceDetail).kind).toBe('official');
    expect(publicationSourceSchema.parse(source).publisher).toBe('Grand Est');
    expect(publicationSourceDetailSchema.safeParse({ ...sourceDetail, kind: 'effective' }).success).toBe(false);
  });

  it('valide le statut non vérifié et refuse une vérification incomplète', () => {
    expect(publicationSourceDetailSchema.safeParse({
      ...sourceDetail, reviewStatus: 'unverified', reviewedBy: null, reviewReason: null, reviewedAt: null,
    }).success).toBe(true);
    expect(publicationSourceDetailSchema.safeParse({ ...sourceDetail, reviewedAt: null }).success).toBe(false);
  });

  it('valide les pages vides et rejette les offsets hors contrat', () => {
    const page = { items: [], offset: 0, hasMore: false };
    for (const schema of [publicationSourcePageSchema, publicationBuildPageSchema, publicationHistoryPageSchema]) {
      expect(schema.safeParse(page).success).toBe(true);
      expect(schema.safeParse({ ...page, offset: 10_001 }).success).toBe(false);
    }
  });

  it('accepte un contrôle prêt avec avertissement et distances décimales', () => {
    const result = publicationPreflightSchema.parse(report);
    expect(result.preparationFingerprint).toBe(fingerprint);
    expect(result.warnings[0].code).toBe('future_warning_code');
    expect(result.distance.maxOffsetM).toBe(61.5);
  });

  it('accepte un contrôle bloqué sans empreinte et une distance différée', () => {
    expect(publicationPreflightSchema.safeParse({
      ...report, readyForPreparation: false, preparationFingerprint: undefined,
      correctionChecksPassed: false, distanceEvaluated: false, distanceChecksPassed: false,
      blockers: [{ code: 'distance_checks_deferred', count: 1 }],
    }).success).toBe(true);
  });

  it('refuse les contrôles prêts incohérents', () => {
    for (const patch of [
      { preparationFingerprint: undefined },
      { blockers: [{ code: 'missing_stops', count: 1 }] },
      { source: { ...sourceDetail, reviewStatus: 'test' } },
      { distanceEvaluated: false },
      { readyForPreparation: false },
      { stats: { ...report.stats, assignments: -1 } },
      { distancePolicy: { warningAboveM: 150, blockingAboveM: 50 } },
    ]) {
      expect(publicationPreflightSchema.safeParse({ ...report, ...patch }).success).toBe(false);
    }
  });
});
