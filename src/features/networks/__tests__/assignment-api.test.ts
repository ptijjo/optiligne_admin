import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/api/client';

import {
  assignmentSchema,
  assignmentPageSchema,
  assignmentEventSchema,
  assignmentOptionsPageSchema,
  assignmentLifecycleSchema,
  listAssignments,
  createAssignment,
  revokeAssignment,
  restoreAssignment,
  listAssignmentHistory,
  listAssignmentOptions,
  assignmentHistoryPageSchema,
} from '../assignment-api';

vi.mock('@/api/client', () => ({
  api: {
    get: vi.fn(),
    post: vi.fn(),
  },
}));

const networkId = 'network-rge';
const versionId = 'version-1';
const assignmentId = 'assignment-1';

const networkPath = `/admin/networks/${networkId}`;
const versionPath = `${networkPath}/versions/${versionId}`;

const assignment = {
  id: assignmentId,
  networkId,
  routeId: 'rge:1006275',
  operatorId: 'operator-1',
  depotId: 'depot-1',
  createdBy: 'admin-1',
  createdAt: '2026-12-27T18:00:00Z',
  updatedAt: '2026-12-27T18:00:00Z',
  revision: 1,
  revokedAt: null,
  revokedBy: null,
  routePresent: true,
};

describe('assignment-api', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('charge les affectations de la version sélectionnée', async () => {
    await listAssignments(networkId, versionId, 100);

    expect(api.get).toHaveBeenCalledWith(
      `${versionPath}/assignments`,
      assignmentPageSchema,
      {
        query: { offset: '100' },
      },
    );
  });

  it('crée une affectation sans transmettre son auteur', async () => {
    const request = {
      routeId: 'rge:1006275',
      operatorId: 'operator-1',
      depotId: 'depot-1',
    };

    await createAssignment(networkId, versionId, request);

    expect(api.post).toHaveBeenCalledWith(
      `${versionPath}/assignments`,
      request,
      assignmentSchema,
    );
  });

  it('révoque une affectation avec sa révision attendue', async () => {
    const request = {
      expectedRevision: 1,
      reason: 'Changement de dépôt',
    };

    await revokeAssignment(
      networkId,
      assignmentId,
      request,
    );

    expect(api.post).toHaveBeenCalledWith(
      `${networkPath}/assignments/${assignmentId}/revoke`,
      request,
      assignmentLifecycleSchema,
    );
  });

  it('restaure une affectation dans la version sélectionnée', async () => {
    const request = {
      expectedRevision: 2,
      reason: 'Reprise de la ligne',
    };

    await restoreAssignment(
      networkId,
      versionId,
      assignmentId,
      request,
    );

    expect(api.post).toHaveBeenCalledWith(
      `${versionPath}/assignments/${assignmentId}/restore`,
      request,
      assignmentLifecycleSchema,
    );
  });

  it('charge l’historique paginé', async () => {
    await listAssignmentHistory(
      networkId,
      assignmentId,
      50,
    );

    expect(api.get).toHaveBeenCalledWith(
      `${networkPath}/assignments/${assignmentId}/history`,
      assignmentHistoryPageSchema,
      {
        query: { offset: '50' },
      },
    );
  });

  it('charge les transporteurs et dépôts disponibles', async () => {
    await listAssignmentOptions(networkId);

    expect(api.get).toHaveBeenCalledWith(
      `${networkPath}/assignment-options`,
      assignmentOptionsPageSchema,
      {
        query: { offset: '0' },
      },
    );
  });

  it('encode les identifiants dans les URL', async () => {
    await listAssignmentHistory('network/a', 'assignment/b');

    expect(api.get).toHaveBeenCalledWith(
      '/admin/networks/network%2Fa/assignments/assignment%2Fb/history',
      assignmentHistoryPageSchema,
      {
        query: { offset: '0' },
      },
    );
  });

  it('valide une affectation non révoquée', () => {
    expect(
      assignmentSchema.safeParse(assignment).success,
    ).toBe(true);
  });

  it('conserve une affectation dont la ligne a disparu', () => {
    const result = assignmentSchema.parse({
      ...assignment,
      routePresent: false,
    });

    expect(result.routePresent).toBe(false);
  });

  it('valide une affectation révoquée', () => {
    expect(
      assignmentSchema.safeParse({
        ...assignment,
        revision: 2,
        revokedAt: '2026-12-27T19:00:00Z',
        revokedBy: 'admin-1',
      }).success,
    ).toBe(true);
  });

  it('rejette une révocation incohérente', () => {
    expect(
      assignmentSchema.safeParse({
        ...assignment,
        revokedAt: '2026-12-27T19:00:00Z',
        revokedBy: null,
      }).success,
    ).toBe(false);
  });

  it('rejette une révision invalide', () => {
    expect(
      assignmentSchema.safeParse({
        ...assignment,
        revision: 0,
      }).success,
    ).toBe(false);
  });

  it('accepte une page vide', () => {
    expect(
      assignmentPageSchema.safeParse({
        items: [],
        offset: 0,
        hasMore: false,
      }).success,
    ).toBe(true);
  });

  it('rejette un offset négatif', () => {
    expect(
      assignmentPageSchema.safeParse({
        items: [],
        offset: -1,
        hasMore: false,
      }).success,
    ).toBe(false);
  });

  it('rejette une action historique inconnue', () => {
    expect(
      assignmentEventSchema.safeParse({
        revision: 2,
        action: 'deleted',
        requestedBy: 'admin-1',
        reason: 'Test',
        createdAt: '2026-12-27T19:00:00Z',
      }).success,
    ).toBe(false);
  });

  it('valide une restauration sans révocation résiduelle', () => {
    expect(
      assignmentLifecycleSchema.safeParse({
        id: assignmentId,
        revision: 3,
        revokedAt: null,
        revokedBy: null,
        updatedAt: '2026-12-27T19:00:00Z',
      }).success,
    ).toBe(true);
  });
});