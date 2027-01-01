import {
    afterEach,
    describe,
    expect,
    it,
    vi,
  } from 'vitest';

  import {
    cleanup,
    render,
    screen,
  } from '@testing-library/react';

  import userEvent from '@testing-library/user-event';

  import {
    QueryClient,
    QueryClientProvider,
  } from '@tanstack/react-query';

  import {
    ReconciliationDetails,
  } from '@/features/networks/reconciliation-details';

  import type {
    ReconciliationItem,
    ReconciliationRun,
  } from '@/features/networks/reconciliation-api';

  const { getMock } = vi.hoisted(() => ({
    getMock: vi.fn(),
  }));

  vi.mock('@/api/client', () => ({
    api: {
      get: getMock,
    },
  }));

  const run: ReconciliationRun = {
    id: 'report-1',
    networkId: 'network-casas',
    targetVersionId: 'version-2',
    requestedBy: 'admin-1',
    createdAt: '2026-12-27T15:00:00Z',

    total: 1,
    preserved: 1,
    integrated: 0,
    conflicts: 0,
    orphaned: 0,
    noCorrection: 0,
    unresolved: 0,

    appliedAt: null,
    appliedBy: null,
  };

  const item: ReconciliationItem = {
    id: 'item-1',
    stopId: 'casas:S1',
    stopName: 'ST AVOLD Gare routière',
    baseVersionId: 'version-1',
    overrideRevision: 1,

    status: 'preserved',

    base: {
      lat: 49,
      lon: 6,
    },

    desired: {
      lat: 49.1,
      lon: 6.1,
    },

    incoming: {
      lat: 49,
      lon: 6,
    },

    effective: {
      lat: 49.1,
      lon: 6.1,
    },

    decision: null,
    newOverrideId: null,
  };

  afterEach(() => {
    cleanup();
    getMock.mockReset();
  });

  function renderDetails() {
    const client = new QueryClient({
      defaultOptions: {
        queries: {
          retry: false,
        },
      },
    });

    return render(
      <QueryClientProvider client={client}>
        <ReconciliationDetails
          canEdit={true}
          networkId="network-casas"
          runId="report-1"
          active={false}
        />
      </QueryClientProvider>,
    );
  }

  describe('ReconciliationDetails', () => {
    it('affiche les quatre positions d’une correction conservée', async () => {
      getMock.mockResolvedValue({
        run,
        items: [item],
        offset: 0,
        hasMore: false,
      });

      renderDetails();

      expect(
        await screen.findByText('ST AVOLD Gare routière'),
      ).toBeInTheDocument();

      expect(
        screen.getByText('Conservée'),
      ).toBeInTheDocument();

      expect(
        screen.getByText('Ancienne position officielle'),
      ).toBeInTheDocument();

      expect(
        screen.getByText('Ma correction'),
      ).toBeInTheDocument();

      expect(
        screen.getByText('Nouvelle position officielle'),
      ).toBeInTheDocument();

      expect(
        screen.getByText('Position retenue'),
      ).toBeInTheDocument();

      expect(screen.getByText('Ancienne position officielle').parentElement)
        .toHaveClass('border-l-4');
      expect(screen.getByText('Position retenue').parentElement)
        .toHaveClass('border-primary', 'bg-primary/5');
      expect(screen.getByText('Ma correction').parentElement)
        .toHaveClass('border-l-4');
      expect(screen.getByLabelText('Comparaison des positions'))
        .toHaveClass('sm:grid-cols-2', 'xl:grid-cols-4');
    });

    it('signale un conflit non résolu', async () => {
      getMock.mockResolvedValue({
        run: {
          ...run,
          preserved: 0,
          conflicts: 1,
          unresolved: 1,
        },

        items: [
          {
            ...item,
            status: 'conflict',
            incoming: {
              lat: 49.2,
              lon: 6.2,
            },
            effective: null,
          },
        ],

        offset: 0,
        hasMore: false,
      });

      renderDetails();

      expect(
        await screen.findByText('Conflit'),
      ).toBeInTheDocument();

      expect(
        screen.getByText('Décision nécessaire'),
      ).toBeInTheDocument();
    });

    it('signale un arrêt absent du nouveau GTFS', async () => {
      getMock.mockResolvedValue({
        run: {
          ...run,
          preserved: 0,
          orphaned: 1,
          unresolved: 1,
        },

        items: [
          {
            ...item,
            status: 'orphaned',
            incoming: null,
            effective: null,
          },
        ],

        offset: 0,
        hasMore: false,
      });

      renderDetails();

      expect(
        await screen.findByText('Arrêt disparu'),
      ).toBeInTheDocument();

      expect(
        screen.getByText('Absent du nouveau GTFS'),
      ).toBeInTheDocument();
    });

    it('affiche la décision manuelle enregistrée', async () => {
      getMock.mockResolvedValue({
        run: {
          ...run,
          preserved: 0,
          conflicts: 1,
          unresolved: 0,
        },

        items: [
          {
            ...item,
            status: 'conflict',
            effective: null,

            decision: {
              id: 'decision-1',
              revision: 1,
              action: 'keep_manual',
              selectedValue: item.desired,
              requestedBy: 'admin-1',
            },
          },
        ],

        offset: 0,
        hasMore: false,
      });

      renderDetails();

      expect(
        await screen.findByText('Conserver ma correction', {
          selector: 'p',
        }),
      ).toBeInTheDocument();

      expect(
        screen.queryByText('Décision nécessaire'),
      ).not.toBeInTheDocument();
    });

    it('pagine les corrections par groupes de 50', async () => {
      getMock
        .mockResolvedValueOnce({
          run: {
            ...run,
            total: 51,
            preserved: 51,
          },
          items: [item],
          offset: 0,
          hasMore: true,
        })
        .mockResolvedValue({
          run: {
            ...run,
            total: 51,
            preserved: 51,
          },
          items: [
            {
              ...item,
              id: 'item-51',
              stopName: 'ST AVOLD Commissariat',
            },
          ],
          offset: 50,
          hasMore: false,
        });

      renderDetails();

      await screen.findByText('ST AVOLD Gare routière');

      await userEvent.click(
        screen.getByRole('button', {
          name: 'Corrections suivantes',
        }),
      );

      expect(
        await screen.findByText('ST AVOLD Commissariat'),
      ).toBeInTheDocument();

      expect(getMock).toHaveBeenLastCalledWith(
        '/admin/networks/network-casas/reconciliations/report-1',
        expect.anything(),
        {
          query: {
            offset: '50',
          },
        },
      );
    });

    it('affiche une erreur de chargement', async () => {
      getMock.mockRejectedValue(
        new Error('API indisponible'),
      );

      renderDetails();

      expect(
        await screen.findByText(
          'Impossible de charger le détail du rapport.',
        ),
      ).toBeInTheDocument();
    });
  });
