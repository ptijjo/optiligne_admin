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
  import { expectOfflineRefusal } from './network-offline-test-utils';

  import {
    QueryClient,
    QueryClientProvider,
  } from '@tanstack/react-query';

  import {
    VersionReconciliations,
  } from '@/features/networks/version-reconciliations';

  import type {
    ReconciliationRun,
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

  const basePath =
    '/admin/networks/network-casas' +
    '/versions/version-1/reconciliations';

  const report: ReconciliationRun = {
    id: 'report-1',
    networkId: 'network-casas',
    targetVersionId: 'version-1',
    requestedBy: 'admin-1',
    createdAt: '2026-12-27T15:00:00Z',

    total: 10,
    preserved: 5,
    integrated: 2,
    conflicts: 2,
    orphaned: 1,
    noCorrection: 0,
    unresolved: 3,

    appliedAt: null,
    appliedBy: null,
  };

  afterEach(() => {
    cleanup();
    getMock.mockReset();
    postMock.mockReset();
  });

  function renderReports(active = false) {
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
        <VersionReconciliations
          canEdit={true}
          networkId="network-casas"
          versionId="version-1"
          active={active}
        />
      </QueryClientProvider>,
    );
    return client;
  }

  describe('VersionReconciliations', () => {
    it('affiche un historique vide', async () => {
      getMock.mockResolvedValue({
        items: [],
        offset: 0,
        hasMore: false,
      });

      renderReports();

      expect(
        await screen.findByText('Aucun rapport de réconciliation.'),
      ).toBeInTheDocument();

      expect(getMock).toHaveBeenCalledWith(
        basePath,
        expect.anything(),
        {
          query: {
            offset: '0',
          },
        },
      );
    });

    it('affiche les statistiques du rapport', async () => {
      getMock.mockResolvedValue({
        items: [report],
        offset: 0,
        hasMore: false,
      });

      renderReports();

      expect(
        await screen.findByText('3 décisions restantes'),
      ).toBeInTheDocument();

      expect(
        screen.getByText('Corrections conservées'),
      ).toBeInTheDocument();

      expect(
        screen.getByText('Conflits'),
      ).toBeInTheDocument();

      expect(
        screen.getByText('Arrêts disparus'),
      ).toBeInTheDocument();
    });

    it('crée un rapport et recharge son historique', async () => {
      getMock
        .mockResolvedValueOnce({
          items: [],
          offset: 0,
          hasMore: false,
        })
        .mockResolvedValue({
          items: [report],
          offset: 0,
          hasMore: false,
        });

      postMock.mockResolvedValue({
        id: report.id,
        networkId: report.networkId,
        targetVersionId: report.targetVersionId,
        requestedBy: report.requestedBy,
        createdAt: report.createdAt,
      });

      renderReports();

      await screen.findByText(
        'Aucun rapport de réconciliation.',
      );

      await userEvent.click(
        screen.getByRole('button', {
          name: 'Générer un rapport',
        }),
      );

      expect(
        await screen.findByText('Rapport généré.'),
      ).toBeInTheDocument();

      expect(
        await screen.findByText('3 décisions restantes'),
      ).toBeInTheDocument();

      expect(postMock).toHaveBeenCalledTimes(1);

      expect(postMock).toHaveBeenCalledWith(
        basePath,
        {},
        expect.anything(),
        {
          timeoutMs: 120_000,
        },
      );
    });

    it('refuse une génération hors ligne sans la rejouer à la reconnexion', async () => {
      getMock.mockResolvedValue({ items: [], offset: 0, hasMore: false });
      postMock.mockResolvedValue({
        id: report.id,
        networkId: report.networkId,
        targetVersionId: report.targetVersionId,
        requestedBy: report.requestedBy,
        createdAt: report.createdAt,
      });

      const client = renderReports();
      await screen.findByText('Aucun rapport de réconciliation.');

      await expectOfflineRefusal(
        client,
        screen.getByRole('button', { name: 'Générer un rapport' }),
        () => expect(postMock).not.toHaveBeenCalled(),
      );
      expect(screen.queryByText('Rapport généré.')).not.toBeInTheDocument();
    });

    it('interdit la génération sur une version active', async () => {
      getMock.mockResolvedValue({
        items: [],
        offset: 0,
        hasMore: false,
      });

      renderReports(true);

      await screen.findByText(
        'Aucun rapport de réconciliation.',
      );

      expect(
        screen.queryByRole('button', {
          name: 'Générer un rapport',
        }),
      ).not.toBeInTheDocument();

      expect(postMock).not.toHaveBeenCalled();
    });

    it('affiche un rapport déjà appliqué', async () => {
      getMock.mockResolvedValue({
        items: [
          {
            ...report,
            unresolved: 0,
            appliedAt: '2026-12-27T16:00:00Z',
            appliedBy: 'admin-1',
          },
        ],
        offset: 0,
        hasMore: false,
      });

      renderReports();

      expect(
        await screen.findByText('Appliqué'),
      ).toBeInTheDocument();
    });

    it('affiche une erreur lorsque la création échoue', async () => {
      getMock.mockResolvedValue({
        items: [],
        offset: 0,
        hasMore: false,
      });

      postMock.mockRejectedValue(
        new Error('Impossible de générer le rapport.'),
      );

      renderReports();

      await screen.findByText(
        'Aucun rapport de réconciliation.',
      );

      await userEvent.click(
        screen.getByRole('button', {
          name: 'Générer un rapport',
        }),
      );

      expect(
        await screen.findByText(
          'Impossible de générer le rapport.',
        ),
      ).toBeInTheDocument();

      expect(
        screen.queryByText('Rapport généré.'),
      ).not.toBeInTheDocument();
    });

    it('pagine les rapports par groupes de 20', async () => {
      getMock.mockImplementation(
        (
          _path: string,
          _schema: unknown,
          options: {
            query: {
              offset: string;
            };
          },
        ) => {
          const offset = Number(options.query.offset);

          return Promise.resolve({
            items: [
              {
                ...report,
                id: `report-${offset}`,
              },
            ],
            offset,
            hasMore: offset === 0,
          });
        },
      );

      renderReports();

      await screen.findByText('3 décisions restantes');

      await userEvent.click(
        screen.getByRole('button', {
          name: 'Suivant',
        }),
      );

      expect(
        await screen.findByText('Page 2'),
      ).toBeInTheDocument();

      expect(getMock).toHaveBeenCalledWith(
        basePath,
        expect.anything(),
        {
          query: {
            offset: '20',
          },
        },
      );
    });
  });
