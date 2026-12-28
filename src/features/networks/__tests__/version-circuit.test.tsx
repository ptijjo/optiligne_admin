import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  cleanup,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  QueryClient,
  QueryClientProvider,
} from '@tanstack/react-query';

import { VersionCircuit } from '@/features/networks/version-circuit';
import { expectOfflineRefusal } from './network-offline-test-utils';

const { getMock, patchMock } = vi.hoisted(() => ({
  getMock: vi.fn(),
  patchMock: vi.fn(),
}));

vi.mock('@/api/client', () => ({
  api: {
    get: getMock,
    patch: patchMock,
  },
}));

type MockMapProps = {
  stops: {
    stopId: string;
    lat: number;
    lng: number;
  }[];
  stopDragEnabled: boolean;
  lockedStopIds: string[];
  onStopMove: (
    stopId: string,
    lat: number,
    lng: number,
  ) => void;
};

// Simulation de la carte Leaflet.
vi.mock('next/dynamic', () => ({
  default: () =>
    function MockMap({
      stops,
      stopDragEnabled,
      lockedStopIds,
      onStopMove,
    }: MockMapProps) {
      const stop = stops[0];

      return (
        <div>
          <p data-testid="stop-position">
            {stop.lat}, {stop.lng}
          </p>

          <button
            type="button"
            disabled={
              !stopDragEnabled ||
              lockedStopIds.includes(stop.stopId)
            }
            onClick={() =>
              onStopMove(stop.stopId, 49.1, 6.1)
            }
          >
            Déplacer arrêt
          </button>
        </div>
      );
    },
}));

afterEach(() => {
  cleanup();
  getMock.mockReset();
  patchMock.mockReset();
});

function makeCircuit({
  active = false,
  revision = 0,
  canEdit = true,
  needsRebase = false,
  lat = 49,
  lng = 6,
} = {}) {
  return {
    routeId: 'casas:R1',
    shortName: 'L1',
    longName: 'Gare routière - Gare SNCF',
    tripId: 'casas:T1',
    shapeId: '',
    feedVersion: '20261227',
    active,
    hasOfficialShape: false,
    shape: {
      type: 'LineString',
      coordinates: [],
    },
    stops: [
      {
        stopId: 'casas:S1',
        name: 'Saint-Avold Gare routière',
        sequence: 1,
        lat,
        lng,
        officialLat: 49,
        officialLng: 6,
        arrivalSec: 28800,
        departureSec: 28800,
        revision,
        canEdit,
        needsRebase,
      },
    ],
  };
}

function renderCircuit() {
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
      <VersionCircuit
        canEdit={true}
        networkId="network-casas"
        versionId="version-1"
        routeId="casas:R1"
        tripId="casas:T1"
      />
    </QueryClientProvider>,
  );
  return client;
}

describe('VersionCircuit', () => {
  it('charge le circuit de la version sélectionnée', async () => {
    getMock.mockResolvedValue(makeCircuit());

    renderCircuit();

    expect(
      await screen.findByText('Saint-Avold Gare routière'),
    ).toBeInTheDocument();

    expect(screen.getByText('08:00')).toBeInTheDocument();

    expect(
      screen.getByText(/Aucun tracé officiel disponible/),
    ).toBeInTheDocument();

    expect(getMock).toHaveBeenCalledWith(
      '/admin/networks/network-casas/versions/version-1/circuit',
      expect.anything(),
      {
        signal: expect.any(AbortSignal),
        query: {
          route_id: 'casas:R1',
          trip_id: 'casas:T1',
        },
      },
    );
  });

  it('demande une confirmation et permet d’annuler le déplacement', async () => {
    getMock.mockResolvedValue(makeCircuit());

    renderCircuit();

    await userEvent.click(
      await screen.findByRole('button', {
        name: 'Déplacer arrêt',
      }),
    );

    expect(
      screen.getByText('Nouvelle position à enregistrer.'),
    ).toBeInTheDocument();

    expect(
      screen.getByTestId('stop-position'),
    ).toHaveTextContent('49.1, 6.1');

    expect(patchMock).not.toHaveBeenCalled();

    await userEvent.click(
      screen.getByRole('button', {
        name: 'Annuler',
      }),
    );

    expect(
      screen.getByTestId('stop-position'),
    ).toHaveTextContent('49, 6');

    expect(
      screen.queryByText('Nouvelle position à enregistrer.'),
    ).not.toBeInTheDocument();

    expect(patchMock).not.toHaveBeenCalled();
  });

  it('enregistre une correction et actualise la révision', async () => {
    getMock
      .mockResolvedValueOnce(makeCircuit())
      .mockResolvedValue(
        makeCircuit({
          revision: 1,
          lat: 49.1,
          lng: 6.1,
        }),
      );

    patchMock.mockResolvedValue({
      revision: 1,
    });

    renderCircuit();

    await userEvent.click(
      await screen.findByRole('button', {
        name: 'Déplacer arrêt',
      }),
    );

    await userEvent.click(
      screen.getByRole('button', {
        name: 'Enregistrer la correction',
      }),
    );

    expect(
      await screen.findByText(
        'Position corrigée — révision 1',
      ),
    ).toBeInTheDocument();

    expect(patchMock).toHaveBeenCalledTimes(1);

    expect(patchMock).toHaveBeenCalledWith(
      '/admin/networks/network-casas/versions/version-1/circuit/stops/position',
      {
        routeId: 'casas:R1',
        tripId: 'casas:T1',
        stopId: 'casas:S1',
        lat: 49.1,
        lng: 6.1,
        expectedRevision: 0,
      },
      expect.anything(),
    );

    expect(
      screen.getByText('Correction enregistrée.'),
    ).toBeInTheDocument();

    await waitFor(() => {
      expect(getMock).toHaveBeenCalledTimes(2);
    });

    expect(
      screen.getByTestId('stop-position'),
    ).toHaveTextContent('49.1, 6.1');
  });

  it('refuse une correction hors ligne sans la rejouer à la reconnexion', async () => {
    getMock.mockResolvedValue(makeCircuit());
    patchMock.mockResolvedValue({ revision: 1 });
    const client = renderCircuit();

    await userEvent.click(await screen.findByRole('button', { name: 'Déplacer arrêt' }));
    expect(screen.getByText('Nouvelle position à enregistrer.')).toBeInTheDocument();

    await expectOfflineRefusal(
      client,
      screen.getByRole('button', { name: 'Enregistrer la correction' }),
      () => expect(patchMock).not.toHaveBeenCalled(),
    );
    expect(screen.queryByText('Correction enregistrée.')).not.toBeInTheDocument();
    expect(screen.getByTestId('stop-position')).toHaveTextContent('49, 6');
  });

  it('interdit le déplacement sur une version active', async () => {
    getMock.mockResolvedValue(
      makeCircuit({
        active: true,
        canEdit: false,
      }),
    );

    renderCircuit();

    expect(
      await screen.findByText(
        'Version active — consultation uniquement.',
      ),
    ).toBeInTheDocument();

    expect(
      screen.getByRole('button', {
        name: 'Déplacer arrêt',
      }),
    ).toBeDisabled();

    expect(patchMock).not.toHaveBeenCalled();
  });

  it('verrouille un arrêt nécessitant une réconciliation', async () => {
    getMock.mockResolvedValue(
      makeCircuit({
        revision: 1,
        needsRebase: true,
        canEdit: false,
      }),
    );

    renderCircuit();

    expect(
      await screen.findByText(
        'Réconciliation nécessaire',
      ),
    ).toBeInTheDocument();

    expect(
      screen.getByRole('button', {
        name: 'Déplacer arrêt',
      }),
    ).toBeDisabled();

    expect(patchMock).not.toHaveBeenCalled();
  });

  it('actualise le circuit après un échec d’enregistrement', async () => {
    getMock
      .mockResolvedValueOnce(makeCircuit())
      .mockResolvedValue(
        makeCircuit({
          revision: 2,
          lat: 49.2,
          lng: 6.2,
        }),
      );

    patchMock.mockRejectedValue(
      new Error('Revision conflict'),
    );

    renderCircuit();

    await userEvent.click(
      await screen.findByRole('button', {
        name: 'Déplacer arrêt',
      }),
    );

    await userEvent.click(
      screen.getByRole('button', {
        name: 'Enregistrer la correction',
      }),
    );

    expect(
      await screen.findByText(
        'Position corrigée — révision 2',
      ),
    ).toBeInTheDocument();

    expect(
      screen.getByRole('status'),
    ).toHaveTextContent('Enregistrement non confirmé');

    expect(
      screen.getByTestId('stop-position'),
    ).toHaveTextContent('49.2, 6.2');

    expect(
      screen.queryByText('Nouvelle position à enregistrer.'),
    ).not.toBeInTheDocument();
  });

  it('affiche une erreur lorsque le circuit est indisponible', async () => {
    getMock.mockRejectedValue(
      new Error('Server unavailable'),
    );

    renderCircuit();

    expect(
      await screen.findByText(
        'Impossible de charger le circuit.',
      ),
    ).toBeInTheDocument();

    expect(patchMock).not.toHaveBeenCalled();
  });
});
