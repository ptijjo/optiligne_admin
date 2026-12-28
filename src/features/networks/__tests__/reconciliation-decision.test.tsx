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
    ReconciliationDecision,
  } from '@/features/networks/reconciliation-decision';

  import type {
    ReconciliationItem,
  } from '@/features/networks/reconciliation-api';

  const { postMock } = vi.hoisted(() => ({
    postMock: vi.fn(),
  }));

  vi.mock('@/api/client', () => ({
    api: {
      post: postMock,
    },
  }));

  const item: ReconciliationItem = {
    id: 'item-1',
    stopId: 'casas:S1',
    stopName: 'VALMONT Gare SNCF 1',
    baseVersionId: 'version-1',
    overrideRevision: 2,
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
    decision: null,
    newOverrideId: null,
  };

  const path =
    '/admin/networks/network-casas' +
    '/reconciliations/report-1/items/item-1/decisions';

  afterEach(() => {
    cleanup();
    postMock.mockReset();
  });

  function renderDecision(
    correction = item,
    readOnly = false,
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
        <ReconciliationDecision
          networkId="network-casas"
          runId="report-1"
          targetVersionId="version-2"
          item={correction}
          readOnly={readOnly}
        />
      </QueryClientProvider>,
    );
    return client;
  }

  describe('ReconciliationDecision', () => {
    it('demande un choix explicite avant enregistrement', () => {
      renderDecision();

      expect(
        screen.getByRole('button', {
          name: 'Enregistrer la décision',
        }),
      ).toBeDisabled();

      expect(postMock).not.toHaveBeenCalled();
    });

    it('enregistre la conservation de la correction manuelle', async () => {
      postMock.mockResolvedValue({
        id: 'decision-1',
        revision: 1,
      });

      renderDecision();

      await userEvent.selectOptions(
        screen.getByLabelText('Décision'),
        'keep_manual',
      );

      await userEvent.click(
        screen.getByRole('button', {
          name: 'Enregistrer la décision',
        }),
      );

      await waitFor(() => {
        expect(postMock).toHaveBeenCalledWith(
          path,
          {
            action: 'keep_manual',
            expectedRevision: 0,
          },
          expect.anything(),
        );
      });

      expect(
        await screen.findByText('Décision enregistrée.'),
      ).toBeInTheDocument();
    });

    it('refuse une décision hors ligne sans la rejouer à la reconnexion', async () => {
      postMock.mockResolvedValue({ id: 'decision-1', revision: 1 });
      const client = renderDecision();
      await userEvent.selectOptions(screen.getByLabelText('Décision'), 'keep_manual');

      await expectOfflineRefusal(
        client,
        screen.getByRole('button', { name: 'Enregistrer la décision' }),
        () => expect(postMock).not.toHaveBeenCalled(),
      );
      expect(screen.queryByText('Décision enregistrée.')).not.toBeInTheDocument();
    });

    it('permet d’accepter la nouvelle position officielle', async () => {
      postMock.mockResolvedValue({
        id: 'decision-1',
        revision: 1,
      });

      renderDecision();

      await userEvent.selectOptions(
        screen.getByLabelText('Décision'),
        'use_official',
      );

      await userEvent.click(
        screen.getByRole('button', {
          name: 'Enregistrer la décision',
        }),
      );

      await waitFor(() => {
        expect(postMock).toHaveBeenCalledWith(
          path,
          {
            action: 'use_official',
            expectedRevision: 0,
          },
          expect.anything(),
        );
      });
    });

    it('enregistre une position personnalisée valide', async () => {
      postMock.mockResolvedValue({
        id: 'decision-1',
        revision: 1,
      });

      renderDecision();

      await userEvent.selectOptions(
        screen.getByLabelText('Décision'),
        'custom_position',
      );

      await userEvent.type(
        screen.getByLabelText('Latitude personnalisée'),
        '49.3',
      );

      await userEvent.type(
        screen.getByLabelText('Longitude personnalisée'),
        '6.3',
      );

      await userEvent.click(
        screen.getByRole('button', {
          name: 'Enregistrer la décision',
        }),
      );

      await waitFor(() => {
        expect(postMock).toHaveBeenCalledWith(
          path,
          {
            action: 'custom_position',
            expectedRevision: 0,
            customPosition: {
              lat: 49.3,
              lon: 6.3,
            },
          },
          expect.anything(),
        );
      });
    });

    it('refuse une position personnalisée invalide', async () => {
      renderDecision();

      await userEvent.selectOptions(
        screen.getByLabelText('Décision'),
        'custom_position',
      );

      await userEvent.type(
        screen.getByLabelText('Latitude personnalisée'),
        '100',
      );

      await userEvent.type(
        screen.getByLabelText('Longitude personnalisée'),
        '6',
      );

      expect(
        screen.getByRole('button', {
          name: 'Enregistrer la décision',
        }),
      ).toBeDisabled();

      expect(postMock).not.toHaveBeenCalled();
    });

    it('limite les choix pour un arrêt disparu', async () => {
      postMock.mockResolvedValue({
        id: 'decision-1',
        revision: 1,
      });

      renderDecision({
        ...item,
        status: 'orphaned',
        incoming: null,
      });

      expect(
        screen.queryByRole('option', {
          name: 'Conserver ma correction',
        }),
      ).not.toBeInTheDocument();

      await userEvent.selectOptions(
        screen.getByLabelText('Décision'),
        'ignore_missing',
      );

      await userEvent.click(
        screen.getByRole('button', {
          name: 'Enregistrer la décision',
        }),
      );

      await waitFor(() => {
        expect(postMock).toHaveBeenCalledWith(
          path,
          {
            action: 'ignore_missing',
            expectedRevision: 0,
          },
          expect.anything(),
        );
      });
    });

    it('utilise la révision de la dernière décision', async () => {
      postMock.mockResolvedValue({
        id: 'decision-3',
        revision: 3,
      });

      renderDecision({
        ...item,

        decision: {
          id: 'decision-2',
          revision: 2,
          action: 'keep_manual',
          selectedValue: item.desired,
          requestedBy: 'admin-1',
        },
      });

      await userEvent.selectOptions(
        screen.getByLabelText('Décision'),
        'use_official',
      );

      await userEvent.click(
        screen.getByRole('button', {
          name: 'Enregistrer la décision',
        }),
      );

      await waitFor(() => {
        expect(postMock).toHaveBeenCalledWith(
          path,
          {
            action: 'use_official',
            expectedRevision: 2,
          },
          expect.anything(),
        );
      });
    });

    it('ne propose aucune décision pour une correction automatique', () => {
      renderDecision({
        ...item,
        status: 'preserved',
      });

      expect(
        screen.queryByLabelText('Décision'),
      ).not.toBeInTheDocument();
    });

    it('interdit les modifications en lecture seule', () => {
      renderDecision(item, true);

      expect(
        screen.queryByLabelText('Décision'),
      ).not.toBeInTheDocument();
    });

    it('affiche une erreur lorsque le serveur refuse la décision', async () => {
      postMock.mockRejectedValue(
        new Error('La décision a été modifiée. Actualisez le rapport.'),
      );

      renderDecision();

      await userEvent.selectOptions(
        screen.getByLabelText('Décision'),
        'keep_manual',
      );

      await userEvent.click(
        screen.getByRole('button', {
          name: 'Enregistrer la décision',
        }),
      );

      expect(
        await screen.findByText(
          'La décision a été modifiée. Actualisez le rapport.',
        ),
      ).toBeInTheDocument();

      expect(
        screen.queryByText('Décision enregistrée.'),
      ).not.toBeInTheDocument();
    });
  });
