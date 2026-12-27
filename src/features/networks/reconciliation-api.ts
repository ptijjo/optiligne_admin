import { z } from 'zod';
import { api } from '@/api/client';

export const RECONCILIATION_PAGE_SIZE = 20;

const countSchema = z.number().int().nonnegative();

export const reconciliationRunSchema = z.object({
  id: z.string().min(1),
  networkId: z.string().min(1),
  targetVersionId: z.string().min(1),
  requestedBy: z.string(),
  createdAt: z.string(),

  total: countSchema,
  preserved: countSchema,
  integrated: countSchema,
  conflicts: countSchema,
  orphaned: countSchema,
  noCorrection: countSchema,
  unresolved: countSchema,

  appliedAt: z.string().nullish(),
  appliedBy: z.string().nullish(),
});

export const reconciliationPageSchema = z.object({
  items: z.array(reconciliationRunSchema),
  offset: countSchema,
  hasMore: z.boolean(),
});

const createdReconciliationSchema = z.object({
  id: z.string().min(1),
  networkId: z.string(),
  targetVersionId: z.string(),
  requestedBy: z.string(),
  createdAt: z.string(),
});

export type ReconciliationRun = z.infer<
  typeof reconciliationRunSchema
>;

export type ReconciliationPage = z.infer<
  typeof reconciliationPageSchema
>;

export type CreatedReconciliation = z.infer<
  typeof createdReconciliationSchema
>;

function reconciliationPath(
  networkId: string,
  versionId: string,
): string {
  return (
    `/admin/networks/${encodeURIComponent(networkId)}` +
    `/versions/${encodeURIComponent(versionId)}` +
    '/reconciliations'
  );
}

export function listReconciliations(
  networkId: string,
  versionId: string,
  offset = 0,
): Promise<ReconciliationPage> {
  return api.get(
    reconciliationPath(networkId, versionId),
    reconciliationPageSchema,
    {
      query: {
        offset: String(offset),
      },
    },
  );
}

export function createReconciliation(
  networkId: string,
  versionId: string,
): Promise<CreatedReconciliation> {
  return api.post(
    reconciliationPath(networkId, versionId),
    {},
    createdReconciliationSchema,
    {
      timeoutMs: 120_000,
    },
  );
}

export const RECONCILIATION_ITEMS_PAGE_SIZE = 50;

export const positionSchema = z.object({
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
});

export const reconciliationStatusSchema = z.enum([
  'preserved',
  'integrated',
  'conflict',
  'orphaned',
  'no_correction',
]);

export const reconciliationChoiceSchema = z.enum([
  'keep_manual',
  'use_official',
  'custom_position',
  'ignore_missing',
]);

export const reconciliationDecisionSchema = z.object({
  id: z.string(),
  revision: z.number().int().positive(),
  action: reconciliationChoiceSchema,
  selectedValue: positionSchema.nullish(),
  requestedBy: z.string(),
});

export const reconciliationItemSchema = z.object({
  id: z.string().min(1),
  stopId: z.string(),
  stopName: z.string(),
  baseVersionId: z.string(),
  overrideRevision: z.number().int().positive(),

  status: reconciliationStatusSchema,

  base: positionSchema,
  desired: positionSchema,
  incoming: positionSchema.nullish(),
  effective: positionSchema.nullish(),

  decision: reconciliationDecisionSchema.nullish(),
  newOverrideId: z.string().nullish(),
});

export const reconciliationDetailsSchema = z.object({
  run: reconciliationRunSchema,
  items: z.array(reconciliationItemSchema),
  offset: countSchema,
  hasMore: z.boolean(),
});

export type Position = z.infer<typeof positionSchema>;

export type ReconciliationStatus = z.infer<
  typeof reconciliationStatusSchema
>;

export type ReconciliationChoice = z.infer<
  typeof reconciliationChoiceSchema
>;

export type ReconciliationItem = z.infer<
  typeof reconciliationItemSchema
>;

export type ReconciliationDetailsData = z.infer<
  typeof reconciliationDetailsSchema
>;

export function getReconciliationDetails(
  networkId: string,
  runId: string,
  offset = 0,
): Promise<ReconciliationDetailsData> {
  const path =
    `/admin/networks/${encodeURIComponent(networkId)}` +
    `/reconciliations/${encodeURIComponent(runId)}`;

  return api.get(
    path,
    reconciliationDetailsSchema,
    {
      query: {
        offset: String(offset),
      },
    },
  );
}

export type ReconciliationDecisionRequest = {
    action: ReconciliationChoice;
    expectedRevision: number;
    customPosition?: Position;
  };

  const recordedDecisionSchema =
    reconciliationDecisionSchema.extend({
      itemId: z.string(),
      createdAt: z.string(),
    });

  export function recordReconciliationDecision(
    networkId: string,
    runId: string,
    itemId: string,
    request: ReconciliationDecisionRequest,
  ) {
    const path =
      `/admin/networks/${encodeURIComponent(networkId)}` +
      `/reconciliations/${encodeURIComponent(runId)}` +
      `/items/${encodeURIComponent(itemId)}/decisions`;

    return api.post(
      path,
      request,
      recordedDecisionSchema,
    );
  }

  export type ExpectedReconciliationDecision = {
    itemId: string;
    revision: number;
  };

  const reconciliationApplicationSchema = z.object({
    runId: z.string(),
    networkId: z.string(),
    requestedBy: z.string(),
    appliedAt: z.string(),
  });

  export function applyReconciliationRun(
    networkId: string,
    runId: string,
    expectedDecisions: ExpectedReconciliationDecision[],
  ) {
    const path =
      `/admin/networks/${encodeURIComponent(networkId)}` +
      `/reconciliations/${encodeURIComponent(runId)}/apply`;

    return api.post(
      path,
      {
        expectedDecisions,
      },
      reconciliationApplicationSchema,
      {
        timeoutMs: 120_000,
      },
    );
  }