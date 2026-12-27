import { z } from 'zod';
import { api } from '@/api/client';

export const ASSIGNMENT_PAGE_SIZE = 100;
export const ASSIGNMENT_HISTORY_PAGE_SIZE = 50;
export const ASSIGNMENT_OPTIONS_PAGE_SIZE = 100;

const identifierSchema = z.string().min(1);

const revisionSchema = z
  .number()
  .int()
  .positive()
  .max(Number.MAX_SAFE_INTEGER);

const offsetSchema = z.number().int().nonnegative();

const lifecycleFields = {
  id: identifierSchema,
  revision: revisionSchema,
  revokedAt: z.string().nullish(),
  revokedBy: identifierSchema.nullish(),
  updatedAt: z.string(),
};

function validRevocation(value: {
  revokedAt?: string | null;
  revokedBy?: string | null;
}): boolean {
  return (
    (value.revokedAt == null) ===
    (value.revokedBy == null)
  );
}

export const assignmentLifecycleSchema = z
  .object(lifecycleFields)
  .refine(validRevocation, {
    message: '├ëtat de r├®vocation incoh├®rent.',
  });

export const assignmentSchema = z
  .object({
    ...lifecycleFields,
    networkId: identifierSchema,
    routeId: identifierSchema,
    operatorId: identifierSchema,
    depotId: identifierSchema,
    createdBy: identifierSchema,
    createdAt: z.string(),
    routePresent: z.boolean(),
  })
  .refine(validRevocation, {
    message: '├ëtat de r├®vocation incoh├®rent.',
  });

export const assignmentListItemSchema = assignmentSchema.and(
  z.object({
    routeShortName: z.string(),
    routeLongName: z.string(),
    operatorCode: z.string(),
    operatorName: z.string(),
    depotCode: z.string(),
    depotName: z.string(),
  }),
);

export type AssignmentListItem = z.infer<
  typeof assignmentListItemSchema
>;

export const assignmentPageSchema = z.object({
  items: z.array(assignmentListItemSchema),
  offset: offsetSchema,
  hasMore: z.boolean(),
});

export const assignmentEventSchema = z.object({
  revision: revisionSchema,
  action: z.enum([
    'created',
    'revoked',
    'restored',
  ]),
  requestedBy: identifierSchema,
  reason: z.string().nullish(),
  createdAt: z.string(),
});

export const assignmentHistoryPageSchema = z.object({
  items: z.array(assignmentEventSchema),
  offset: offsetSchema,
  hasMore: z.boolean(),
});

export const assignmentOptionSchema = z.object({
  operatorId: identifierSchema,
  operatorCode: z.string(),
  operatorName: z.string(),
  depotId: identifierSchema,
  depotCode: z.string(),
  depotName: z.string(),
});

export const assignmentOptionsPageSchema = z.object({
  items: z.array(assignmentOptionSchema),
  offset: offsetSchema,
  hasMore: z.boolean(),
});

export type Assignment = z.infer<
  typeof assignmentSchema
>;

export type AssignmentPage = z.infer<
  typeof assignmentPageSchema
>;

export type AssignmentLifecycle = z.infer<
  typeof assignmentLifecycleSchema
>;

export type AssignmentEvent = z.infer<
  typeof assignmentEventSchema
>;

export type AssignmentHistoryPage = z.infer<
  typeof assignmentHistoryPageSchema
>;

export type AssignmentOption = z.infer<
  typeof assignmentOptionSchema
>;

export type AssignmentOptionsPage = z.infer<
  typeof assignmentOptionsPageSchema
>;

export type CreateAssignmentRequest = {
  routeId: string;
  operatorId: string;
  depotId: string;
};

export type AssignmentLifecycleRequest = {
  expectedRevision: number;
  reason: string;
};

function networkPath(networkId: string): string {
  return `/admin/networks/${encodeURIComponent(networkId)}`;
}

function versionPath(
  networkId: string,
  versionId: string,
): string {
  return (
    networkPath(networkId) +
    `/versions/${encodeURIComponent(versionId)}`
  );
}

function assignmentPath(
  networkId: string,
  assignmentId: string,
): string {
  return (
    networkPath(networkId) +
    `/assignments/${encodeURIComponent(assignmentId)}`
  );
}

export function listAssignments(
  networkId: string,
  versionId: string,
  offset = 0,
): Promise<AssignmentPage> {
  return api.get(
    `${versionPath(networkId, versionId)}/assignments`,
    assignmentPageSchema,
    {
      query: {
        offset: String(offset),
      },
    },
  );
}

export function createAssignment(
  networkId: string,
  versionId: string,
  request: CreateAssignmentRequest,
): Promise<Assignment> {
  return api.post(
    `${versionPath(networkId, versionId)}/assignments`,
    {
      routeId: request.routeId,
      operatorId: request.operatorId,
      depotId: request.depotId,
    },
    assignmentSchema,
  );
}

export function revokeAssignment(
  networkId: string,
  assignmentId: string,
  request: AssignmentLifecycleRequest,
): Promise<AssignmentLifecycle> {
  return api.post(
    `${assignmentPath(networkId, assignmentId)}/revoke`,
    {
      expectedRevision: request.expectedRevision,
      reason: request.reason,
    },
    assignmentLifecycleSchema,
  );
}

export function restoreAssignment(
  networkId: string,
  versionId: string,
  assignmentId: string,
  request: AssignmentLifecycleRequest,
): Promise<AssignmentLifecycle> {
  const path =
    versionPath(networkId, versionId) +
    `/assignments/${encodeURIComponent(assignmentId)}` +
    '/restore';

  return api.post(
    path,
    {
      expectedRevision: request.expectedRevision,
      reason: request.reason,
    },
    assignmentLifecycleSchema,
  );
}

export function listAssignmentHistory(
  networkId: string,
  assignmentId: string,
  offset = 0,
): Promise<AssignmentHistoryPage> {
  return api.get(
    `${assignmentPath(networkId, assignmentId)}/history`,
    assignmentHistoryPageSchema,
    {
      query: {
        offset: String(offset),
      },
    },
  );
}

export function listAssignmentOptions(
  networkId: string,
  offset = 0,
): Promise<AssignmentOptionsPage> {
  return api.get(
    `${networkPath(networkId)}/assignment-options`,
    assignmentOptionsPageSchema,
    {
      query: {
        offset: String(offset),
      },
    },
  );
}
