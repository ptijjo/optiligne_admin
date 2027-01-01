import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { PropsWithChildren } from 'react';

import {
  listAssignments,
  revokeAssignment,
  restoreAssignment,
  listAssignmentHistory,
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
    revokeAssignment: vi.fn(),
    restoreAssignment: vi.fn(),
    listAssignmentHistory: vi.fn(),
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

function renderAssignments(active = false) {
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
    <VersionAssignments canEdit={true} active={active}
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
    expect(screen.getByText('Ligne', { selector: 'p' })).toBeInTheDocument();
    expect(screen.getByText('Transporteur')).toBeInTheDocument();
    expect(screen.getByText('Dépôt')).toBeInTheDocument();
    expect(screen.getByText('Affectée')).toBeInTheDocument();

    expect(listAssignments).toHaveBeenCalledWith(
      'network-rge',
      'version-1',
      0,
    );
  });

  it('adapte les associations et les actions aux petits écrans', async () => {
    renderAssignments();

    const lineLabel = await screen.findByText('Ligne', { selector: 'p' });
    const associations = lineLabel.closest('article')?.querySelector('[data-assignment-summary]');
    expect(associations).toHaveClass('grid-cols-1', 'sm:grid-cols-2');
    expect(screen.getByRole('button', { name: 'Historique' })).toHaveClass('w-full', 'sm:w-auto');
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

  it('révoque puis actualise la carte', async () => {
    const revoked = {
      ...assignment,
      revision: 2,
      revokedAt: '2026-12-27T20:00:00Z',
      revokedBy: 'admin-1',
    };

    vi.mocked(listAssignments)
      .mockResolvedValueOnce({
        items: [assignment],
        offset: 0,
        hasMore: false,
      })
      .mockResolvedValue({
        items: [revoked],
        offset: 0,
        hasMore: false,
      });

    vi.mocked(revokeAssignment).mockResolvedValue(revoked);

    renderAssignments();

    fireEvent.click(
      await screen.findByRole('button', { name: 'Révoquer' }),
    );

    fireEvent.change(screen.getByLabelText('Motif'), {
      target: { value: 'Fin de contrat' },
    });

    fireEvent.click(
      screen.getByLabelText('Je confirme cette opération.'),
    );

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Confirmer la révocation',
      }),
    );

    expect(await screen.findByText('Révoquée')).toBeInTheDocument();

    expect(revokeAssignment).toHaveBeenCalledWith(
      'network-rge',
      'assignment-1',
      {
        expectedRevision: 1,
        reason: 'Fin de contrat',
      },
    );

    expect(screen.getByText('Révision 2')).toBeInTheDocument();
    expect(listAssignments).toHaveBeenCalledTimes(2);
  });

  it('restaure puis actualise la carte', async () => {
    const revoked = {
      ...assignment,
      revision: 2,
      revokedAt: '2026-12-27T20:00:00Z',
      revokedBy: 'admin-1',
    };

    const restored = {
      ...assignment,
      revision: 3,
    };

    vi.mocked(listAssignments)
      .mockResolvedValueOnce({
        items: [revoked],
        offset: 0,
        hasMore: false,
      })
      .mockResolvedValue({
        items: [restored],
        offset: 0,
        hasMore: false,
      });

    vi.mocked(restoreAssignment).mockResolvedValue(restored);

    renderAssignments();

    fireEvent.click(
      await screen.findByRole('button', { name: 'Restaurer' }),
    );

    fireEvent.change(screen.getByLabelText('Motif'), {
      target: { value: 'Reprise du contrat' },
    });

    fireEvent.click(
      screen.getByLabelText('Je confirme cette opération.'),
    );

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Confirmer la restauration',
      }),
    );

    expect(await screen.findByText('Affectée')).toBeInTheDocument();

    expect(restoreAssignment).toHaveBeenCalledWith(
      'network-rge',
      'version-1',
      'assignment-1',
      {
        expectedRevision: 2,
        reason: 'Reprise du contrat',
      },
    );

    expect(screen.getByText('Révision 3')).toBeInTheDocument();
  });

  it('interdit les modifications sur une version active', async () => {
    renderAssignments(true);

    await screen.findByText('Affectée');

    expect(
      screen.queryByRole('button', { name: 'Révoquer' }),
    ).not.toBeInTheDocument();

    expect(
      screen.queryByRole('button', { name: 'Restaurer' }),
    ).not.toBeInTheDocument();
  });

  it('interdit la restauration d’une ligne absente', async () => {
    vi.mocked(listAssignments).mockResolvedValue({
      items: [{
        ...assignment,
        revision: 2,
        routePresent: false,
        revokedAt: '2026-12-27T20:00:00Z',
        revokedBy: 'admin-1',
      }],
      offset: 0,
      hasMore: false,
    });

    renderAssignments();

    await screen.findByText('Révoquée');

    expect(
      screen.queryByRole('button', { name: 'Restaurer' }),
    ).not.toBeInTheDocument();
  });

  it('annule une révocation sans mutation', async () => {
    renderAssignments();

    fireEvent.click(
      await screen.findByRole('button', { name: 'Révoquer' }),
    );

    fireEvent.click(
      screen.getByRole('button', { name: 'Annuler' }),
    );

    expect(screen.queryByLabelText('Motif')).not.toBeInTheDocument();
    expect(revokeAssignment).not.toHaveBeenCalled();

    expect(
      screen.getByRole('button', { name: 'Révoquer' }),
    ).toBeEnabled();
  });

  it('empêche plusieurs modifications simultanées', async () => {
    vi.mocked(listAssignments).mockResolvedValue({
      items: [
        assignment,
        {
          ...assignment,
          id: 'assignment-2',
          routeShortName: '57R007',
        },
      ],
      offset: 0,
      hasMore: true,
    });

    renderAssignments();

    const buttons = await screen.findAllByRole('button', {
      name: 'Révoquer',
    });

    fireEvent.click(buttons[0]);

    expect(screen.getAllByLabelText('Motif')).toHaveLength(1);

    expect(
      screen.getByRole('button', { name: 'Révoquer' }),
    ).toBeDisabled();

    expect(
      screen.getByRole('button', { name: 'Suivant' }),
    ).toBeDisabled();

    expect(
      screen.getByRole('button', { name: 'Actualiser' }),
    ).toBeDisabled();

    expect(
      screen.queryByRole('button', {
        name: 'Nouvelle affectation',
      }),
    ).not.toBeInTheDocument();
  });

  it('affiche les événements et les motifs enregistrés', async () => {
    vi.mocked(listAssignmentHistory).mockResolvedValue({
      items: [
        {
          revision: 3,
          action: 'restored',
          requestedBy: 'admin-2',
          reason: 'Reprise du contrat',
          createdAt: '2026-12-27T20:00:00Z',
        },
        {
          revision: 2,
          action: 'revoked',
          requestedBy: 'admin-1',
          reason: 'Fin de contrat',
          createdAt: '2026-12-27T19:00:00Z',
        },
        {
          revision: 1,
          action: 'created',
          requestedBy: 'admin-1',
          reason: null,
          createdAt: '2026-12-27T18:00:00Z',
        },
      ],
      offset: 0,
      hasMore: false,
    });

    renderAssignments();

    fireEvent.click(
      await screen.findByRole('button', { name: 'Historique' }),
    );

    expect(await screen.findByText('Restauration')).toBeInTheDocument();
    expect(screen.getByText('Révocation')).toBeInTheDocument();
    expect(screen.getByText('Création')).toBeInTheDocument();
    expect(screen.getByText('Reprise du contrat')).toBeInTheDocument();
    expect(screen.getByText('Fin de contrat')).toBeInTheDocument();
    expect(screen.getByText('Auteur : admin-2')).toBeInTheDocument();

    expect(listAssignmentHistory).toHaveBeenCalledWith(
      'network-rge',
      'assignment-1',
      0,
    );
  });

  it('autorise la consultation sur une version active', async () => {
    vi.mocked(listAssignmentHistory).mockResolvedValue({
      items: [],
      offset: 0,
      hasMore: false,
    });

    renderAssignments(true);

    fireEvent.click(
      await screen.findByRole('button', { name: 'Historique' }),
    );

    expect(
      await screen.findByText(
        'Aucun événement enregistré sur cette page.',
      ),
    ).toBeInTheDocument();

    expect(revokeAssignment).not.toHaveBeenCalled();
    expect(restoreAssignment).not.toHaveBeenCalled();
  });

  it('permet de fermer l’historique', async () => {
    vi.mocked(listAssignmentHistory).mockResolvedValue({
      items: [],
      offset: 0,
      hasMore: false,
    });

    renderAssignments();

    fireEvent.click(
      await screen.findByRole('button', { name: 'Historique' }),
    );

    await screen.findByText('Historique des opérations');

    fireEvent.click(
      screen.getByRole('button', { name: 'Masquer l’historique' }),
    );

    expect(
      screen.queryByText('Historique des opérations'),
    ).not.toBeInTheDocument();
  });

  it('permet de réessayer après une erreur de chargement', async () => {
    vi.mocked(listAssignmentHistory)
      .mockRejectedValueOnce(new Error('API unavailable'))
      .mockResolvedValue({
        items: [],
        offset: 0,
        hasMore: false,
      });

    renderAssignments();

    fireEvent.click(
      await screen.findByRole('button', { name: 'Historique' }),
    );

    await screen.findByText('Impossible de charger l’historique.');

    fireEvent.click(
      screen.getByRole('button', { name: 'Actualiser l’historique' }),
    );

    expect(
      await screen.findByText(
        'Aucun événement enregistré sur cette page.',
      ),
    ).toBeInTheDocument();

    expect(listAssignmentHistory).toHaveBeenCalledTimes(2);
  });

  it('pagine les événements par groupes de 50', async () => {
    vi.mocked(listAssignmentHistory)
      .mockResolvedValueOnce({
        items: [{
          revision: 51,
          action: 'restored',
          requestedBy: 'admin-1',
          reason: 'Dernière opération',
          createdAt: '2026-12-27T20:00:00Z',
        }],
        offset: 0,
        hasMore: true,
      })
      .mockResolvedValue({
        items: [{
          revision: 1,
          action: 'created',
          requestedBy: 'admin-1',
          reason: null,
          createdAt: '2026-12-27T18:00:00Z',
        }],
        offset: 50,
        hasMore: false,
      });

    renderAssignments();

    fireEvent.click(
      await screen.findByRole('button', { name: 'Historique' }),
    );

    await screen.findByText('Dernière opération');

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Page suivante de l’historique',
      }),
    );

    expect(await screen.findByText('Création')).toBeInTheDocument();

    expect(listAssignmentHistory).toHaveBeenCalledWith(
      'network-rge',
      'assignment-1',
      50,
    );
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
      <VersionAssignments canEdit={true} active={false}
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
