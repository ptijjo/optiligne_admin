import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { PropsWithChildren } from 'react';

import {
  listAssignments,
  assignmentListItemSchema,
  type AssignmentListItem,
} from '../assignment-api';

import { VersionAssignments } from '../version-assignments';

vi.mock('../assignment-api', async (importOriginal) => {
  const original =
    await importOriginal<typeof import('../assignment-api')>();

  return {
    ...original,
    listAssignments: vi.fn(),
  };
});

const assignment: AssignmentListItem = {
  id: 'assignment-1',
  networkId: 'network-rge',
  routeId: 'rge:1006275',
  routeShortName: '57R004',
  routeLongName: 'Saint-Avold / Faulquemont',
  operatorId: 'operator-1',
  operatorCode: 'transavold',
  operatorName: 'Transavold',
  depotId: 'depot-1',
  depotCode: 'fluo57',
  depotName: 'FLUO 57',
  createdBy: 'admin-1',
  createdAt: '2026-12-27T18:00:00Z',
  updatedAt: '2026-12-27T18:00:00Z',
  revision: 1,
  revokedAt: null,
  revokedBy: null,
  routePresent: true,
};

function renderAssignments() {
  const client = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  });

  function Wrapper({ children }: PropsWithChildren) {
    return (
      <QueryClientProvider client={client}>
        {children}
      </QueryClientProvider>
    );
  }

  return render(
    <VersionAssignments active={false}
      networkId="network-rge"
      versionId="version-1"
    />,
    { wrapper: Wrapper },
  );
}

describe('VersionAssignments', () => {
  beforeEach(() => {
    vi.resetAllMocks();

    vi.mocked(listAssignments).mockResolvedValue({
      items: [assignment],
      offset: 0,
      hasMore: false,
    });
  });

  it('valide le contrat API enrichi', () => {
    expect(
      assignmentListItemSchema.safeParse(assignment).success,
    ).toBe(true);
  });

  it('rejette une réponse sans les nouveaux libellés', () => {
    expect(
      assignmentListItemSchema.safeParse({
        ...assignment,
        operatorName: undefined,
      }).success,
    ).toBe(false);
  });

  it('affiche la ligne, le transporteur et le dépôt', async () => {
    renderAssignments();

    expect(await screen.findByText('57R004')).toBeInTheDocument();

    expect(
      screen.getByText('Saint-Avold / Faulquemont'),
    ).toBeInTheDocument();

    expect(screen.getByText('Transavold')).toBeInTheDocument();
    expect(screen.getByText('FLUO 57')).toBeInTheDocument();
    expect(screen.getByText('Affectée')).toBeInTheDocument();

    expect(listAssignments).toHaveBeenCalledWith(
      'network-rge',
      'version-1',
      0,
    );
  });

  it('affiche une affectation révoquée', async () => {
    vi.mocked(listAssignments).mockResolvedValue({
      items: [{
        ...assignment,
        revision: 2,
        revokedAt: '2026-12-27T19:00:00Z',
        revokedBy: 'admin-1',
      }],
      offset: 0,
      hasMore: false,
    });

    renderAssignments();

    expect(
      await screen.findByText('Révoquée'),
    ).toBeInTheDocument();
  });

  it('conserve une affectation dont la ligne a disparu', async () => {
    vi.mocked(listAssignments).mockResolvedValue({
      items: [{
        ...assignment,
        routePresent: false,
        routeShortName: '',
        routeLongName: '',
      }],
      offset: 0,
      hasMore: false,
    });

    renderAssignments();

    expect(
      await screen.findByText('Ligne absente de cette version'),
    ).toBeInTheDocument();

    expect(
      screen.getByText('rge:1006275'),
    ).toBeInTheDocument();

    expect(
      screen.getByText('Transavold'),
    ).toBeInTheDocument();
  });

  it('affiche un état vide', async () => {
    vi.mocked(listAssignments).mockResolvedValue({
      items: [],
      offset: 0,
      hasMore: false,
    });

    renderAssignments();

    expect(
      await screen.findByText('Aucune affectation enregistrée.'),
    ).toBeInTheDocument();
  });

  it('affiche une erreur de chargement', async () => {
    vi.mocked(listAssignments).mockRejectedValue(
      new Error('API unavailable'),
    );

    renderAssignments();

    expect(
      await screen.findByText(
        'Impossible de charger les affectations.',
      ),
    ).toBeInTheDocument();
  });

  it('charge la page suivante', async () => {
    vi.mocked(listAssignments)
      .mockResolvedValueOnce({
        items: [assignment],
        offset: 0,
        hasMore: true,
      })
      .mockResolvedValueOnce({
        items: [{
          ...assignment,
          id: 'assignment-2',
          routeShortName: '57R007',
        }],
        offset: 100,
        hasMore: false,
      });

    renderAssignments();

    await screen.findByText('57R004');

    fireEvent.click(
      screen.getByRole('button', { name: 'Suivant' }),
    );

    expect(
      await screen.findByText('57R007'),
    ).toBeInTheDocument();

    expect(listAssignments).toHaveBeenCalledWith(
      'network-rge',
      'version-1',
      100,
    );

    expect(
      screen.getByRole('button', { name: 'Suivant' }),
    ).toBeDisabled();
  });

  it('réinitialise la pagination au changement de version', async () => {
    vi.mocked(listAssignments).mockResolvedValue({
      items: [assignment],
      offset: 0,
      hasMore: true,
    });

    const view = renderAssignments();

    await screen.findByText('57R004');

    fireEvent.click(
      screen.getByRole('button', { name: 'Suivant' }),
    );

    await waitFor(() => {
      expect(listAssignments).toHaveBeenCalledWith(
        'network-rge',
        'version-1',
        100,
      );
    });

    view.rerender(
      <VersionAssignments active={false}
        networkId="network-rge"
        versionId="version-2"
      />,
    );

    await waitFor(() => {
      expect(listAssignments).toHaveBeenCalledWith(
        'network-rge',
        'version-2',
        0,
      );
    });
  });
});
