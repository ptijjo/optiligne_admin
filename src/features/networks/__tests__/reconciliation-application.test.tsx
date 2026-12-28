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
    waitFor,
  } from '@testing-library/react';

  import userEvent from '@testing-library/user-event';
  import { expectOfflineRefusal } from './network-offline-test-utils';

  import {
    QueryClient,
    QueryClientProvider,
  } from '@tanstack/react-query';

  import {
    ReconciliationApplication,
  } from '@/features/networks/reconciliation-application';

  import {
    prepareReconciliationApplication,
  } from '@/features/networks/reconciliation-snapshot';

  import type {
    ReconciliationRun,
    ReconciliationItem,
  } from '@/features/networks/reconciliation-api';

  const { getMock, postMock } = vi.hoisted(() => ({
    getMock: vi.fn(),
    postMock: vi.fn(),
  }));

  vi.mock('@/api/client', () => ({
    api: {
      get: getMock,
      post: postMock,
    },
  }));

  const report: ReconciliationRun = {
    id: 'report-1',
    networkId: 'network-casas',
    targetVersionId: 'version-2',
    requestedBy: 'admin-1',
    createdAt: '2026-12-27T15:00:00Z',

    total: 1,
    preserved: 0,
    integrated: 0,
    conflicts: 1,
    orphaned: 0,
    noCorrection: 0,
    unresolved: 0,

    appliedAt: null,
    appliedBy: null,
  };

  const item: ReconciliationItem = {
    id: 'item-1',
    stopId: 'casas:S1',
    stopName: 'VALMONT Gare SNCF 1',
    baseVersionId: 'version-1',
    overrideRevision: 1,
    status: 'conflict',

    base: {
      lat: 49,
      lon: 6,
    },

    desired: {
      lat: 49.1,
      lon: 6.1,
    },

    incoming: {
      lat: 49.2,
      lon: 6.2,
    },

    effective: null,

    decision: {
      id: 'decision-2',
      revision: 2,
      action: 'keep_manual',
      selectedValue: {
        lat: 49.1,
        lon: 6.1,
      },
      requestedBy: 'admin-1',
    },

    newOverrideId: null,
  };

  const applyPath =
    '/admin/networks/network-casas' +
    '/reconciliations/report-1/apply';

  afterEach(() => {
    cleanup();
    getMock.mockReset();
    postMock.mockReset();
  });

  function renderApplication(
    run = report,
    active = false,
  ) {
    const client = new QueryClient({
      defaultOptions: {
        queries: {
          retry: false,
        },
        mutations: {
          retry: false,
        },
      },
    });

    render(
      <QueryClientProvider client={client}>
        <ReconciliationApplication
          report={run}
          active={active}
        />
      </QueryClientProvider>,
    );
    return client;
  }

  function mockCompleteReport() {
    getMock.mockResolvedValue({
      run: report,
      items: [item],
      offset: 0,
      hasMore: false,
    });
  }

  describe('prepareReconciliationApplication', () => {
    it('collecte les révisions de toutes les pages', async () => {
      const firstPage = Array.from(
        { length: 50 },
        (_, index) => ({
          ...item,
          id: `item-${index}`,
          stopId: `stop-${index}`,
        }),
      );

      const lastItem = {
        ...item,
        id: 'item-50',
        stopId: 'stop-50',
      };

      const paginatedReport = {
        ...report,
        total: 51,
        conflicts: 51,
      };

      getMock
        .mockResolvedValueOnce({
          run: paginatedReport,
          items: firstPage,
          offset: 0,
          hasMore: true,
        })
        .mockResolvedValueOnce({
          run: paginatedReport,
          items: [lastItem],
          offset: 50,
          hasMore: false,
        });

      const snapshot =
        await prepareReconciliationApplication(
          'network-casas',
          'version-2',
          'report-1',
        );

      expect(snapshot.expectedDecisions).toHaveLength(51);

      expect(snapshot.expectedDecisions).toContainEqual({
        itemId: 'item-50',
        revision: 2,
      });

      expect(getMock).toHaveBeenCalledTimes(2);
    });

    it('rejette un rapport non résolu', async () => {
      getMock.mockResolvedValue({
        run: {
          ...report,
          unresolved: 1,
        },

        items: [
          {
            ...item,
            decision: null,
          },
        ],

        offset: 0,
        hasMore: false,
      });

      await expect(
        prepareReconciliationApplication(
          'network-casas',
          'version-2',
          'report-1',
        ),
      ).rejects.toThrow();
    });

    it('rejette une pagination incomplète', async () => {
      getMock.mockResolvedValue({
        run: {
          ...report,
          total: 2,
          conflicts: 2,
        },

        items: [item],
        offset: 0,
        hasMore: false,
      });

      await expect(
        prepareReconciliationApplication(
          'network-casas',
          'version-2',
          'report-1',
        ),
      ).rejects.toThrow();
    });

    it('prépare un rapport automatique sans décision manuelle', async () => {
      getMock.mockResolvedValue({
        run: {
          ...report,
          preserved: 1,
          conflicts: 0,
        },

        items: [
          {
            ...item,
            status: 'preserved',
            decision: null,
            effective: item.desired,
          },
        ],

        offset: 0,
        hasMore: false,
      });

      const snapshot =
        await prepareReconciliationApplication(
          'network-casas',
          'version-2',
          'report-1',
        );

      expect(snapshot.expectedDecisions).toEqual([]);
    });
  });

  describe('ReconciliationApplication', () => {
    it('exige une confirmation explicite', async () => {
      mockCompleteReport();
      renderApplication();

      await userEvent.click(
        screen.getByRole('button', {
          name: 'Préparer l’application',
        }),
      );

      expect(
        await screen.findByText('VALMONT Gare SNCF 1'),
      ).toBeInTheDocument();

      expect(
        screen.getByRole('button', {
          name: 'Confirmer l’application',
        }),
      ).toBeDisabled();

      expect(postMock).not.toHaveBeenCalled();
    });

    it('applique exactement les révisions consultées', async () => {
      mockCompleteReport();

      postMock.mockResolvedValue({
        runId: 'report-1',
        networkId: 'network-casas',
        requestedBy: 'admin-1',
        appliedAt: '2026-12-27T16:00:00Z',
      });

      renderApplication();

      await userEvent.click(
        screen.getByRole('button', {
          name: 'Préparer l’application',
        }),
      );

      await screen.findByText('VALMONT Gare SNCF 1');

      // Une nouvelle décision pourrait désormais exister.
      // Le frontend ne doit pas la récupérer silencieusement.
      getMock.mockResolvedValue({
        run: report,
        items: [
          {
            ...item,

            decision: {
              ...item.decision!,
              revision: 3,
              action: 'use_official',
              selectedValue: item.incoming,
            },
          },
        ],
        offset: 0,
        hasMore: false,
      });

      await userEvent.click(
        screen.getByRole('checkbox', {
          name: 'J’ai vérifié les corrections à appliquer.',
        }),
      );

      await userEvent.click(
        screen.getByRole('button', {
          name: 'Confirmer l’application',
        }),
      );

      await waitFor(() => {
        expect(postMock).toHaveBeenCalledWith(
          applyPath,
          {
            expectedDecisions: [
              {
                itemId: 'item-1',
                revision: 2,
              },
            ],
          },
          expect.anything(),
          {
            timeoutMs: 120_000,
          },
        );
      });

      expect(getMock).toHaveBeenCalledTimes(1);

      expect(
        await screen.findByText('Réconciliation appliquée.'),
      ).toBeInTheDocument();
    });

    it('refuse une préparation hors ligne sans la rejouer à la reconnexion', async () => {
      mockCompleteReport();
      const client = renderApplication();

      await expectOfflineRefusal(
        client,
        screen.getByRole('button', { name: 'Préparer l’application' }),
        () => {
          expect(getMock).not.toHaveBeenCalled();
          expect(postMock).not.toHaveBeenCalled();
        },
      );
      expect(screen.queryByRole('button', { name: 'Confirmer l’application' })).not.toBeInTheDocument();
    });

    it('refuse une application confirmée hors ligne sans la rejouer à la reconnexion', async () => {
      mockCompleteReport();
      postMock.mockResolvedValue({
        runId: 'report-1',
        networkId: 'network-casas',
        requestedBy: 'admin-1',
        appliedAt: '2026-12-27T16:00:00Z',
      });
      const client = renderApplication();
      await userEvent.click(screen.getByRole('button', { name: 'Préparer l’application' }));
      await screen.findByText('VALMONT Gare SNCF 1');
      await userEvent.click(screen.getByRole('checkbox', {
        name: 'J’ai vérifié les corrections à appliquer.',
      }));

      await expectOfflineRefusal(
        client,
        screen.getByRole('button', { name: 'Confirmer l’application' }),
        () => expect(postMock).not.toHaveBeenCalled(),
      );
      expect(getMock).toHaveBeenCalledTimes(1);
      expect(screen.queryByText('Réconciliation appliquée.')).not.toBeInTheDocument();
    });

    it('interdit l’application d’un rapport non résolu', () => {
      renderApplication({
        ...report,
        unresolved: 1,
      });

      expect(
        screen.queryByRole('button', {
          name: 'Préparer l’application',
        }),
      ).not.toBeInTheDocument();
    });

    it('interdit une seconde application', () => {
      renderApplication({
        ...report,
        appliedAt: '2026-12-27T16:00:00Z',
      });

      expect(
        screen.queryByRole('button', {
          name: 'Préparer l’application',
        }),
      ).not.toBeInTheDocument();
    });

    it('interdit l’application sur une version active', () => {
      renderApplication(report, true);

      expect(
        screen.queryByRole('button', {
          name: 'Préparer l’application',
        }),
      ).not.toBeInTheDocument();
    });

    it('affiche un refus du serveur sans annoncer de succès', async () => {
      mockCompleteReport();

      postMock.mockRejectedValue(
        new Error('Le rapport est devenu obsolète.'),
      );

      renderApplication();

      await userEvent.click(
        screen.getByRole('button', {
          name: 'Préparer l’application',
        }),
      );

      await screen.findByText('VALMONT Gare SNCF 1');

      await userEvent.click(
        screen.getByRole('checkbox', {
          name: 'J’ai vérifié les corrections à appliquer.',
        }),
      );

      await userEvent.click(
        screen.getByRole('button', {
          name: 'Confirmer l’application',
        }),
      );

      expect(
        await screen.findByText(
          'Le rapport est devenu obsolète.',
        ),
      ).toBeInTheDocument();

      expect(
        screen.queryByText('Réconciliation appliquée.'),
      ).not.toBeInTheDocument();
    });
  });
