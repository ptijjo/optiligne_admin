import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import { api } from '@/api/client';

import {
  createAssignment,
  listAssignments,
  listAssignmentOptions,
  type AssignmentListItem,
} from '../assignment-api';

import { VersionAssignments } from '../version-assignments';

vi.mock('@/api/client', () => ({
  api: {
    get: vi.fn(),
  },
}));

vi.mock('../assignment-api', async (importOriginal) => {
  const original =
    await importOriginal<typeof import('../assignment-api')>();

  return {
    ...original,
    createAssignment: vi.fn(),
    listAssignments: vi.fn(),
    listAssignmentOptions: vi.fn(),
  };
});

const assignment: AssignmentListItem = {
  id: 'assignment-1',
  networkId: 'network-rge',
  routeId: 'rge:R1',
  routeShortName: '57R004',
  routeLongName: 'CREUTZWALD / METZ',
  operatorId: 'operator-1',
  operatorCode: 'transavold',
  operatorName: 'Transavold',
  depotId: 'depot-1',
  depotCode: 'fluo57',
  depotName: 'RGE Fluo 57',
  routePresent: true,
  createdBy: 'admin-1',
  createdAt: '2026-12-27T18:00:00Z',
  updatedAt: '2026-12-27T18:00:00Z',
  revision: 1,
  revokedAt: null,
  revokedBy: null,
};

function renderPanel(active = false) {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

  return render(
    <QueryClientProvider client={client}>
      <VersionAssignments canEdit={true}
        networkId="network-rge"
        versionId="version-1"
        active={active}
      />
    </QueryClientProvider>,
  );
}

describe('VersionAssignments creation', () => {
  beforeEach(() => {
    vi.resetAllMocks();

    vi.mocked(listAssignments).mockResolvedValue({
      items: [],
      offset: 0,
      hasMore: false,
    });

    vi.mocked(api.get).mockResolvedValue({
      items: [{
        route_id: assignment.routeId,
        short_name: assignment.routeShortName,
        long_name: assignment.routeLongName,
        route_type: 3,
        trip_count: 10,
      }],
      has_more: false,
    });

    vi.mocked(listAssignmentOptions).mockResolvedValue({
      items: [{
        operatorId: assignment.operatorId,
        operatorCode: assignment.operatorCode,
        operatorName: assignment.operatorName,
        depotId: assignment.depotId,
        depotCode: assignment.depotCode,
        depotName: assignment.depotName,
      }],
      offset: 0,
      hasMore: false,
    });

    vi.mocked(createAssignment).mockResolvedValue(assignment);
  });

  it('n’affiche pas le bouton de création sur une version active', async () => {
    renderPanel(true);

    await screen.findByText('Aucune affectation enregistrée.');

    expect(
      screen.queryByRole('button', {
        name: 'Nouvelle affectation',
      }),
    ).not.toBeInTheDocument();

    expect(createAssignment).not.toHaveBeenCalled();
  });

  it('ouvre et ferme le formulaire sans créer de données', async () => {
    renderPanel();

    await screen.findByText('Aucune affectation enregistrée.');

    expect(listAssignmentOptions).not.toHaveBeenCalled();

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Nouvelle affectation',
      }),
    );

    await screen.findByRole('option', {
      name: 'Transavold — RGE Fluo 57',
    });

    expect(
      screen.getByRole('heading', {
        name: 'Nouvelle affectation',
      }),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: 'Annuler' }),
    );

    expect(
      screen.queryByRole('heading', {
        name: 'Nouvelle affectation',
      }),
    ).not.toBeInTheDocument();

    expect(createAssignment).not.toHaveBeenCalled();
  });

  it('actualise la liste après la création', async () => {
    vi.mocked(listAssignments)
      .mockResolvedValueOnce({
        items: [],
        offset: 0,
        hasMore: false,
      })
      .mockResolvedValue({
        items: [assignment],
        offset: 0,
        hasMore: false,
      });

    renderPanel();

    await screen.findByText('Aucune affectation enregistrée.');

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Nouvelle affectation',
      }),
    );

    await screen.findByRole('option', {
      name: '57R004 — CREUTZWALD / METZ',
    });

    await screen.findByRole('option', {
      name: 'Transavold — RGE Fluo 57',
    });

    fireEvent.change(screen.getByLabelText('Ligne'), {
      target: { value: assignment.routeId },
    });

    fireEvent.change(
      screen.getByLabelText('Transporteur et dépôt'),
      {
        target: { value: assignment.depotId },
      },
    );

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Créer l’affectation',
      }),
    );

    expect(
      await screen.findByText('Affectation créée avec succès.'),
    ).toBeInTheDocument();

    expect(
      await screen.findByText('57R004'),
    ).toBeInTheDocument();

    expect(
      screen.queryByRole('heading', {
        name: 'Nouvelle affectation',
      }),
    ).not.toBeInTheDocument();

    await waitFor(() => {
      expect(listAssignments).toHaveBeenCalledTimes(2);
    });

    expect(createAssignment).toHaveBeenCalledTimes(1);
  });
});