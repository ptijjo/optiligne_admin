import { z } from 'zod';
import { api } from '@/api/client';

export const PUBLICATION_PAGE_SIZE = 50;
export const PUBLICATION_MAX_OFFSET = 10_000;
// Allow the backend's 30-second operational deadline to return its own error.
export const PUBLICATION_TIMEOUT_MS = 40_000;

const identifierSchema = z.string().min(1);
const fingerprintSchema = z.string().regex(/^[a-f0-9]{64}$/);
const countSchema = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const revisionSchema = countSchema.positive();
const offsetSchema = countSchema.max(PUBLICATION_MAX_OFFSET);
const timestampSchema = z.iso.datetime({ offset: true });
const reasonSchema = z.string().trim().min(1).refine(
  (value) => Array.from(value).length <= 500 && !value.includes('\0'),
  'Le motif doit contenir au maximum 500 caractères et aucun caractère nul.',
);

export const publicationPermissionsSchema = z.object({
  canPublish: z.boolean(),
  canManageGrants: z.boolean(),
  canManageLegacy: z.boolean(),
}).refine((value) =>
  value.canManageGrants === value.canManageLegacy &&
  (!value.canManageGrants || value.canPublish),
  'Habilitations de publication incohérentes.',
);
export type PublicationPermissions = z.infer<typeof publicationPermissionsSchema>;

// Grant identifiers follow the backend's bounded, exact lifecycle IDs.
export const publicationGrantIdSchema = z.string().refine((value) =>
  value !== '' && value === value.trim() && Array.from(value).length <= 32 && !value.includes('\0'),
  'Identifiant de compte invalide.',
);
export const publicationGrantSchema = z.object({
  adminUserId: publicationGrantIdSchema,
  email: z.string(),
});
export const publicationGrantPageSchema = z.object({
  items: z.array(publicationGrantSchema).max(PUBLICATION_PAGE_SIZE),
  offset: offsetSchema,
  hasMore: z.boolean(),
}).refine((value) => new Set(value.items.map((item) => item.adminUserId)).size === value.items.length,
  'Liste des habilitations incohérente.');
export const publicationGrantRequestSchema = z.object({
  adminUserId: publicationGrantIdSchema,
  reason: reasonSchema,
}).strict();
export const publicationRevokeGrantRequestSchema = z.object({ reason: reasonSchema }).strict();
export const publicationGrantReceiptSchema = z.object({
  id: publicationGrantIdSchema,
  networkId: publicationGrantIdSchema,
  adminUserId: publicationGrantIdSchema,
  action: z.enum(['granted', 'revoked']),
  requestedBy: publicationGrantIdSchema,
  reason: reasonSchema,
});
export type PublicationGrant = z.infer<typeof publicationGrantSchema>;
export type PublicationGrantPage = z.infer<typeof publicationGrantPageSchema>;
export type PublicationGrantRequest = z.infer<typeof publicationGrantRequestSchema>;
export type PublicationRevokeGrantRequest = z.infer<typeof publicationRevokeGrantRequestSchema>;
export type PublicationGrantReceipt = z.infer<typeof publicationGrantReceiptSchema>;

export const publicationReviewStatusSchema = z.enum(['unverified', 'approved', 'test']);

const sourceFields = {
  networkId: identifierSchema,
  versionId: identifierSchema,
  checksum: z.string().min(1).max(128),
  reviewStatus: publicationReviewStatusSchema,
  reviewedBy: identifierSchema.nullable(),
  reviewReason: z.string().nullable(),
  reviewedAt: timestampSchema.nullable(),
};

function validReview(value: {
  reviewStatus: z.infer<typeof publicationReviewStatusSchema>;
  reviewedBy: string | null;
  reviewReason: string | null;
  reviewedAt: string | null;
}) {
  if (value.reviewStatus === 'unverified') {
    return value.reviewedBy === null && value.reviewReason === null && value.reviewedAt === null;
  }
  return value.reviewedBy !== null && value.reviewReason !== null &&
    value.reviewReason.trim() !== '' && value.reviewedAt !== null;
}

export const publicationSourceSchema = z.object({
  ...sourceFields,
  feedVersion: z.string(),
  publisher: z.string(),
  startDate: z.string(),
  endDate: z.string(),
  createdAt: timestampSchema,
}).refine(validReview, 'Vérification de source incohérente.');

export const publicationSourceDetailSchema = z.object({
  ...sourceFields,
  kind: z.literal('official'),
  active: z.boolean(),
}).refine(validReview, 'Vérification de source incohérente.');

export const publicationEventSchema = z.object({
  id: identifierSchema,
  networkId: identifierSchema,
  revision: revisionSchema,
  action: z.enum(['activated', 'rolled_back', 'legacy_restored']),
  previousVersionId: identifierSchema.nullable(),
  effectiveVersionId: identifierSchema,
  fingerprint: fingerprintSchema,
  retiredLegacyVersionId: identifierSchema.nullable(),
  restoredLegacyVersionId: identifierSchema.nullable(),
  resumedLegacyVersionId: identifierSchema.nullable(),
  requestedBy: identifierSchema,
  reason: z.string(),
  createdAt: timestampSchema,
});

export const publicationStateSchema = z.object({
  networkId: identifierSchema,
  enabled: z.boolean(),
  timezone: z.string().min(1),
  status: z.enum(['unpublished', 'active', 'legacy_recovery']),
  revision: countSchema,
  activeEffectiveVersionId: identifierSchema.nullable(),
  globalActiveLegacyVersionId: identifierSchema.nullable(),
  globalActiveLegacyRetired: z.boolean(),
  latestEvent: publicationEventSchema.nullable(),
}).refine((value) => {
  const event = value.latestEvent;
  if (value.globalActiveLegacyRetired && value.globalActiveLegacyVersionId === null) return false;
  if (value.status === 'unpublished') {
    return value.revision === 0 && event === null && value.activeEffectiveVersionId === null;
  }
  if (!event || event.networkId !== value.networkId || event.revision !== value.revision) return false;
  if (value.status === 'legacy_recovery') {
    return value.activeEffectiveVersionId === null &&
      value.globalActiveLegacyVersionId !== null && value.globalActiveLegacyRetired &&
      event.action === 'legacy_restored' &&
      event.restoredLegacyVersionId === value.globalActiveLegacyVersionId;
  }
  return !value.globalActiveLegacyRetired &&
    event.action !== 'legacy_restored' &&
    (value.globalActiveLegacyVersionId === null || (event.retiredLegacyVersionId === null && event.resumedLegacyVersionId === null)) &&
    value.activeEffectiveVersionId === event.effectiveVersionId;
}, 'État de publication incohérent.');

export const publicationBuildReceiptSchema = z.object({
  effectiveVersionId: identifierSchema,
  networkId: identifierSchema,
  sourceVersionId: identifierSchema,
  fingerprint: fingerprintSchema,
  requestedBy: identifierSchema,
  createdAt: timestampSchema,
});

export const publicationBuildSchema = publicationBuildReceiptSchema.extend({
  active: z.boolean(),
  everPublished: z.boolean(),
}).refine((value) => !value.active || value.everPublished, 'Version effective incohérente.');

function pageSchema<T extends z.ZodType>(itemSchema: T) {
  return z.object({
    items: z.array(itemSchema).max(PUBLICATION_PAGE_SIZE),
    offset: offsetSchema,
    hasMore: z.boolean(),
  });
}

export const publicationSourcePageSchema = pageSchema(publicationSourceSchema);
export const publicationBuildPageSchema = pageSchema(publicationBuildSchema);
export const publicationHistoryPageSchema = pageSchema(publicationEventSchema);

const publicationIssueSchema = z.object({
  // New diagnostic codes remain readable without forcing a frontend release.
  code: z.string().min(1),
  count: countSchema,
});

const publicationOperationalStatsSchema = z.object({
  totalRoutes: countSchema,
  assignments: countSchema,
  assignedRoutes: countSchema,
  assignedTrips: countSchema,
  missingAssignedRoutes: countSchema,
  assignedRoutesWithoutTrips: countSchema,
  invalidTripShapes: countSchema,
  tripsWithInsufficientStops: countSchema,
  missingStops: countSchema,
  invalidStopPositions: countSchema,
  invalidStopProjections: countSchema,
  extraStopProjections: countSchema,
  decreasingStopProjections: countSchema,
});

const publicationCorrectionStatsSchema = z.object({
  total: countSchema,
  ready: countSchema,
  ignoredMissing: countSchema,
  pending: countSchema,
  invalid: countSchema,
  unsupported: countSchema,
});

const publicationScheduleStatsSchema = z.object({
  services: countSchema,
  tripsWithoutService: countSchema,
  missingServiceDefinitions: countSchema,
  invalidCalendars: countSchema,
  invalidCalendarExceptions: countSchema,
  servicesWithoutOperatingDays: countSchema,
  invalidStopTimes: countSchema,
  decreasingTripTimes: countSchema,
  projectionTimeMismatches: countSchema,
});

const publicationDistancePolicySchema = z.object({
  warningAboveM: z.number().positive(),
  blockingAboveM: z.number().positive(),
}).refine((value) => value.blockingAboveM > value.warningAboveM);

const publicationDistanceStatsSchema = z.object({
  checked: countSchema,
  unchecked: countSchema,
  warningCount: countSchema,
  blockingCount: countSchema,
  correctedOccurrences: countSchema,
  maxOffsetM: z.number().nonnegative(),
});

export const publicationPreflightSchema = z.object({
  source: publicationSourceDetailSchema,
  stats: publicationOperationalStatsSchema,
  blockers: z.array(publicationIssueSchema),
  operationalChecksPassed: z.boolean(),
  corrections: publicationCorrectionStatsSchema,
  correctionChecksPassed: z.boolean(),
  schedule: publicationScheduleStatsSchema,
  scheduleChecksPassed: z.boolean(),
  distancePolicy: publicationDistancePolicySchema,
  distance: publicationDistanceStatsSchema,
  distanceEvaluated: z.boolean(),
  distanceChecksPassed: z.boolean(),
  warnings: z.array(publicationIssueSchema),
  readyForPreparation: z.boolean(),
  preparationFingerprint: fingerprintSchema.optional(),
}).refine((value) => {
  if (!value.readyForPreparation) return value.preparationFingerprint === undefined;
  return value.preparationFingerprint !== undefined && value.blockers.length === 0 &&
    value.source.reviewStatus === 'approved' && !value.source.active &&
    value.operationalChecksPassed && value.correctionChecksPassed &&
    value.scheduleChecksPassed && value.distanceEvaluated && value.distanceChecksPassed;
}, 'Résultat de contrôle incohérent.');

export type PublicationSource = z.infer<typeof publicationSourceSchema>;
export type PublicationSourceDetail = z.infer<typeof publicationSourceDetailSchema>;
export type PublicationEvent = z.infer<typeof publicationEventSchema>;
export type PublicationState = z.infer<typeof publicationStateSchema>;
export type PublicationBuildReceipt = z.infer<typeof publicationBuildReceiptSchema>;
export type PublicationBuild = z.infer<typeof publicationBuildSchema>;
export type PublicationPreflight = z.infer<typeof publicationPreflightSchema>;
export type PublicationSourcePage = z.infer<typeof publicationSourcePageSchema>;
export type PublicationBuildPage = z.infer<typeof publicationBuildPageSchema>;
export type PublicationHistoryPage = z.infer<typeof publicationHistoryPageSchema>;

const requestIdentifierSchema = z.string().min(1).refine(
  (value) => value.trim() === value && Array.from(value).length <= 32 && !value.includes('\0'),
);
const sourceReviewRequestSchema = z.object({
  expectedChecksum: z.string().min(1).max(128).refine(
    (value) => value.trim() === value && !value.includes('\0'),
  ),
  status: z.enum(['approved', 'test']),
  reason: reasonSchema,
});

const buildRequestSchema = z.object({
  expectedFingerprint: fingerprintSchema,
});

const lifecycleFields = {
  expectedFingerprint: fingerprintSchema,
  expectedRevision: countSchema,
  reason: reasonSchema,
  confirmed: z.literal(true),
};

const activateRequestSchema = z.object({
  ...lifecycleFields,
  expectedPreviousVersionId: requestIdentifierSchema.nullable(),
  retireLegacyVersionId: requestIdentifierSchema.optional(),
  resumeLegacyVersionId: requestIdentifierSchema.optional(),
}).refine((value) => {
  if ((value.expectedRevision === 0) !== (value.expectedPreviousVersionId === null)) return false;
  if (value.retireLegacyVersionId !== undefined && value.expectedRevision !== 0) return false;
  if (value.resumeLegacyVersionId !== undefined) {
    return value.expectedRevision === 2 && value.retireLegacyVersionId === undefined &&
      value.resumeLegacyVersionId !== value.expectedPreviousVersionId;
  }
  return true;
}, 'Identifiants et révision de publication incohérents.');

const rollbackRequestSchema = z.object({
  ...lifecycleFields,
  expectedRevision: revisionSchema,
  expectedCurrentVersionId: requestIdentifierSchema,
});

const restoreLegacyRequestSchema = z.object({
  ...lifecycleFields,
  expectedRevision: z.literal(1),
  legacyVersionId: requestIdentifierSchema,
});

export type PublicationSourceReviewRequest = z.infer<typeof sourceReviewRequestSchema>;
export type PublicationBuildRequest = z.infer<typeof buildRequestSchema>;
export type PublicationActivateRequest = z.infer<typeof activateRequestSchema>;
export type PublicationRollbackRequest = z.infer<typeof rollbackRequestSchema>;
export type PublicationRestoreLegacyRequest = z.infer<typeof restoreLegacyRequestSchema>;

function publicationPath(networkId: string): string {
  return `/admin/networks/${encodeURIComponent(networkId)}/publications`;
}
function sourcePath(networkId: string, versionId: string): string {
  return `${publicationPath(networkId)}/sources/${encodeURIComponent(versionId)}`;
}
function buildPath(networkId: string, effectiveVersionId: string): string {
  return `${publicationPath(networkId)}/builds/${encodeURIComponent(effectiveVersionId)}`;
}
function pageOptions(offset: number, signal?: AbortSignal) {
  return { query: { offset: String(offsetSchema.parse(offset)) }, signal };
}

export function getPublicationPermissions(networkId: string, signal?: AbortSignal): Promise<PublicationPermissions> {
  return api.get(`${publicationPath(networkId)}/permissions`, publicationPermissionsSchema, { signal });
}

export async function listPublicationGrants(networkId: string, offset = 0, signal?: AbortSignal): Promise<PublicationGrantPage> {
  const page = await api.get(`${publicationPath(networkId)}/grants`, publicationGrantPageSchema, pageOptions(offset, signal));
  if (page.offset !== offset) throw new Error('Page des habilitations incohérente.');
  return page;
}

export function grantPublicationAccess(networkId: string, request: PublicationGrantRequest): Promise<PublicationGrantReceipt> {
  return api.post(`${publicationPath(networkId)}/grants`, publicationGrantRequestSchema.parse(request),
    publicationGrantReceiptSchema, { timeoutMs: PUBLICATION_TIMEOUT_MS });
}

export function revokePublicationAccess(networkId: string, adminUserId: string, request: PublicationRevokeGrantRequest): Promise<PublicationGrantReceipt> {
  const target = encodeURIComponent(publicationGrantIdSchema.parse(adminUserId));
  return api.post(`${publicationPath(networkId)}/grants/${target}/revoke`, publicationRevokeGrantRequestSchema.parse(request),
    publicationGrantReceiptSchema, { timeoutMs: PUBLICATION_TIMEOUT_MS });
}

export function getPublicationState(networkId: string, signal?: AbortSignal): Promise<PublicationState> {
  return api.get(publicationPath(networkId), publicationStateSchema, { signal });
}
export async function listPublicationSources(networkId: string, offset = 0, signal?: AbortSignal): Promise<PublicationSourcePage> {
  return api.get(`${publicationPath(networkId)}/sources`, publicationSourcePageSchema, pageOptions(offset, signal));
}
export async function listPublicationBuilds(networkId: string, offset = 0, signal?: AbortSignal): Promise<PublicationBuildPage> {
  return api.get(`${publicationPath(networkId)}/builds`, publicationBuildPageSchema, pageOptions(offset, signal));
}
export async function listPublicationHistory(networkId: string, offset = 0, signal?: AbortSignal): Promise<PublicationHistoryPage> {
  return api.get(`${publicationPath(networkId)}/history`, publicationHistoryPageSchema, pageOptions(offset, signal));
}
export function getPublicationSource(networkId: string, versionId: string, signal?: AbortSignal): Promise<PublicationSourceDetail> {
  return api.get(sourcePath(networkId, versionId), publicationSourceDetailSchema, { signal });
}
export async function reviewPublicationSource(networkId: string, versionId: string, request: PublicationSourceReviewRequest): Promise<PublicationSourceDetail> {
  return api.post(`${sourcePath(networkId, versionId)}/review`, sourceReviewRequestSchema.parse(request),
    publicationSourceDetailSchema, { timeoutMs: PUBLICATION_TIMEOUT_MS });
}
export function getPublicationPreflight(networkId: string, versionId: string, signal?: AbortSignal): Promise<PublicationPreflight> {
  return api.get(`${sourcePath(networkId, versionId)}/preflight`, publicationPreflightSchema,
    { signal, timeoutMs: PUBLICATION_TIMEOUT_MS });
}
export async function buildPublication(networkId: string, versionId: string, request: PublicationBuildRequest): Promise<PublicationBuildReceipt> {
  return api.post(`${sourcePath(networkId, versionId)}/build`, buildRequestSchema.parse(request),
    publicationBuildReceiptSchema, { timeoutMs: PUBLICATION_TIMEOUT_MS });
}

// A successful action returns an audit event, not the current publication state.
// Callers must refresh state/history after completion, conflict or timeout.
function ensureDifferentTarget(target: string, ...others: (string | null | undefined)[]) {
  if (others.some((other) => target === other)) {
    throw new Error('La version cible et la version de référence doivent être différentes.');
  }
}
export async function activatePublication(networkId: string, effectiveVersionId: string, request: PublicationActivateRequest): Promise<PublicationEvent> {
  const body = activateRequestSchema.parse(request);
  ensureDifferentTarget(effectiveVersionId, body.expectedPreviousVersionId, body.retireLegacyVersionId, body.resumeLegacyVersionId);
  return api.post(`${buildPath(networkId, effectiveVersionId)}/activate`, body, publicationEventSchema,
    { timeoutMs: PUBLICATION_TIMEOUT_MS });
}
export async function rollbackPublication(networkId: string, effectiveVersionId: string, request: PublicationRollbackRequest): Promise<PublicationEvent> {
  const body = rollbackRequestSchema.parse(request);
  ensureDifferentTarget(effectiveVersionId, body.expectedCurrentVersionId);
  return api.post(`${buildPath(networkId, effectiveVersionId)}/rollback`, body, publicationEventSchema,
    { timeoutMs: PUBLICATION_TIMEOUT_MS });
}
export async function restoreLegacyPublication(networkId: string, effectiveVersionId: string, request: PublicationRestoreLegacyRequest): Promise<PublicationEvent> {
  const body = restoreLegacyRequestSchema.parse(request);
  ensureDifferentTarget(effectiveVersionId, body.legacyVersionId);
  return api.post(`${buildPath(networkId, effectiveVersionId)}/restore-legacy`, body, publicationEventSchema,
    { timeoutMs: PUBLICATION_TIMEOUT_MS });
}
