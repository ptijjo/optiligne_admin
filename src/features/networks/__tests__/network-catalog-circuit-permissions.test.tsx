import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

import CircuitPage from '@/app/(app)/networks/[networkId]/versions/[versionId]/circuit/page';
import { NetworkList } from '@/features/networks/network-list';
import { ApiError } from '@/api/errors';

const { getMock, patchMock } = vi.hoisted(() => ({
  getMock: vi.fn(),
  patchMock: vi.fn(),
}));

vi.mock('@/api/client', () => ({
  api: { get: getMock, patch: patchMock },
}));

vi.mock('next/navigation', async (importOriginal) => ({
  ...await importOriginal<typeof import('next/navigation')>(),
  useSearchParams: () => new URLSearchParams({
    route_id: 'casas:R1',
    trip_id: 'casas:T1',
  }),
}));

vi.mock('@/features/networks/publication-dashboard', () => ({
  PublicationDashboard: () => null,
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


const editorRights = {
  canRead: true, canEdit: true, canPublish: false, canManageEditorGrants: false,
};
const publisherRights = {
  canRead: true, canEdit: false, canPublish: true, canManageEditorGrants: false,
};
const noRights = {
  canRead: false, canEdit: false, canPublish: false, canManageEditorGrants: false,
};

const networkId = 'network-casas';
const versionId = 'version-1';
const networkPath = '/admin/networks/' + networkId;
const versionPath = networkPath + '/versions/' + versionId;
const stopName = 'Saint-Avold Gare routière';

const network = {
  id: networkId, code: 'casas', name: 'CASAS', timezone: 'Europe/Paris',
  enabled: true, version_count: 1, active_version_id: null,
};
const version = {
  id: versionId, network_id: networkId, feed_version: '20261227',
  publisher: 'CASAS', start_date: '20260101', end_date: '20261231',
  active: false, created_at: '2026-12-27T15:00:00Z',
  route_count: 1, trip_count: 1, stop_count: 1, stop_time_count: 1, shape_count: 1,
};
const routePage = {
  items: [{
    route_id: 'casas:R1', short_name: 'L10', long_name: 'Folschviller - Saint-Avold',
    route_type: 3, trip_count: 1,
  }],
  has_more: false,
};
const tripPage = {
  items: [{
    trip_id: 'casas:T1', headsign: stopName, shape_id: 'casas:S1', service_id: 'casas:C1',
  }],
  has_more: false,
};

function setup(initial = editorRights) {
  let rights = initial;
  const permissions = vi.fn(async () => rights);
  const circuit = vi.fn(async () => makeCircuit());
  const routes = vi.fn(async () => routePage);
  const trips = vi.fn(async () => tripPage);
  getMock.mockImplementation(async (path: string) => {
    switch (path) {
      case '/admin/networks': return [network];
      case networkPath + '/permissions': return permissions();
      case networkPath + '/versions': return [version];
      case networkPath + '/imports': return [];
      case versionPath + '/circuit': return circuit();
      case versionPath + '/routes': return routes();
      case versionPath + '/trips': return trips();
      default: throw new Error('Requête inattendue : ' + path);
    }
  });
  patchMock.mockResolvedValue({ revision: 1 });
  return { permissions, circuit, routes, trips, setRights: (next: typeof editorRights) => { rights = next; } };
}

function renderWithClient(children: ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(<QueryClientProvider client={client}>{children}</QueryClientProvider>);
}

async function renderPage() {
  const params = Promise.resolve({ networkId, versionId });
  await act(async () => {
    renderWithClient(<CircuitPage params={params} />);
    await params;
  });
}

async function startCorrection(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: 'Déplacer arrêt' }));
  expect(screen.getByText('Nouvelle position à enregistrer.')).toBeInTheDocument();
}

async function openCatalog(user: ReturnType<typeof userEvent.setup>) {
  renderWithClient(<NetworkList />);
  await user.click(await screen.findByRole('button', { name: 'Consulter les lignes' }));
}

function denied(status: number) {
  return new ApiError(status, 'network_forbidden', 'Accès refusé');
}

function expectClosedCircuit() {
  expect(screen.queryByText(stopName)).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Déplacer arrêt' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Enregistrer la correction' })).not.toBeInTheDocument();
}

function expectClosedCatalog() {
  expect(screen.queryByText('Catalogue de cette version')).not.toBeInTheDocument();
  expect(screen.queryByText('Folschviller - Saint-Avold')).not.toBeInTheDocument();
  expect(screen.queryByText(stopName)).not.toBeInTheDocument();
  expect(screen.queryByText('Version 20261227')).not.toBeInTheDocument();
}

beforeEach(() => {
  getMock.mockReset();
  patchMock.mockReset();
});

afterEach(() => {
  cleanup();
});

describe('Habilitations réseau — catalogue et circuits', () => {
  it('attend une vérification serveur avant le GET circuit sur la page directe', async () => {
    const { permissions, circuit } = setup();
    let release!: () => void;
    const pending = new Promise<void>((resolve) => { release = resolve; });
    permissions.mockImplementation(async () => { await pending; return editorRights; });
    await renderPage();
    try {
      await waitFor(() => expect(permissions.mock.calls.length + circuit.mock.calls.length).toBeGreaterThan(0));
      expect(permissions).toHaveBeenCalledTimes(1);
      expect(circuit).not.toHaveBeenCalled();
      expectClosedCircuit();
    } finally {
      release();
    }
    await screen.findByText(stopName);
    expect(circuit).toHaveBeenCalledTimes(1);
  });

  it('ne charge aucun circuit en accès direct sans droit de lecture', async () => {
    const { circuit } = setup(noRights);
    await renderPage();
    await screen.findByText(/Accès au réseau refusé\.|Saint-Avold Gare routière/);
    expect(screen.getByText('Accès au réseau refusé.')).toBeInTheDocument();
    expect(circuit).not.toHaveBeenCalled();
    expectClosedCircuit();
    expect(patchMock).not.toHaveBeenCalled();
  });

  it('un publisher consulte mais ne déplace pas un arrêt même si stop.canEdit est vrai', async () => {
    setup(publisherRights);
    const user = userEvent.setup();
    await renderPage();
    await screen.findByText(stopName);
    const move = screen.getByRole('button', { name: 'Déplacer arrêt' });
    expect(move).toBeDisabled();
    await user.click(move);
    expect(screen.queryByText('Nouvelle position à enregistrer.')).not.toBeInTheDocument();
    expect(patchMock).not.toHaveBeenCalled();
  });

  it('un éditeur peut corriger un arrêt éditable sur une version inactive', async () => {
    setup();
    const user = userEvent.setup();
    await renderPage();
    await startCorrection(user);
    await user.click(screen.getByRole('button', { name: 'Enregistrer la correction' }));
    await screen.findByText('Correction enregistrée.');
    expect(patchMock).toHaveBeenCalledTimes(1);
    expect(patchMock.mock.calls[0]?.[0]).toBe(versionPath + '/circuit/stops/position');
    expect(patchMock.mock.calls[0]?.[1]).toMatchObject({
      stopId: 'casas:S1', routeId: 'casas:R1', tripId: 'casas:T1',
      lat: 49.1, lng: 6.1, expectedRevision: 0,
    });
  });

  it('efface la position temporaire après révocation puis restauration des droits', async () => {
    const { setRights } = setup();
    const user = userEvent.setup();
    await renderPage();
    await startCorrection(user);
    expect(screen.getByTestId('stop-position')).toHaveTextContent('49.1, 6.1');

    setRights(publisherRights);
    await user.click(await screen.findByRole('button', { name: 'Actualiser les droits du réseau' }));
    await screen.findByText('Consultation uniquement');
    await screen.findByText(stopName);
    expect(screen.getByRole('button', { name: 'Déplacer arrêt' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Enregistrer la correction' })).not.toBeInTheDocument();
    expect(screen.getByTestId('stop-position')).toHaveTextContent('49, 6');

    setRights(editorRights);
    await user.click(screen.getByRole('button', { name: 'Actualiser les droits du réseau' }));
    await screen.findByText('Édition autorisée');
    await screen.findByText(stopName);
    expect(screen.getByRole('button', { name: 'Déplacer arrêt' })).toBeEnabled();
    expect(screen.queryByText('Nouvelle position à enregistrer.')).not.toBeInTheDocument();
    expect(screen.getByTestId('stop-position')).toHaveTextContent('49, 6');
    expect(patchMock).not.toHaveBeenCalled();
  });

  it('bloque le réseau si le GET des lignes est refusé avec 403', async () => {
    const { routes } = setup();
    routes.mockRejectedValue(denied(403));
    await openCatalog(userEvent.setup());
    await screen.findByText('Accès au réseau refusé.');
    expectClosedCatalog();
    expect(routes).toHaveBeenCalledTimes(1);
  });

  it('bloque le réseau si le GET des courses est refusé avec 401', async () => {
    const { trips } = setup();
    trips.mockRejectedValue(denied(401));
    const user = userEvent.setup();
    await openCatalog(user);
    await user.click(await screen.findByRole('button', { name: /Folschviller - Saint-Avold/ }));
    await screen.findByText('Accès au réseau refusé.');
    expectClosedCatalog();
    expect(trips).toHaveBeenCalledTimes(1);
  });

  it('bloque le circuit si sa lecture est refusée avec 403', async () => {
    const { circuit } = setup();
    circuit.mockRejectedValue(denied(403));
    await renderPage();
    await screen.findByText('Accès au réseau refusé.');
    expectClosedCircuit();
    expect(circuit).toHaveBeenCalledTimes(1);
    expect(patchMock).not.toHaveBeenCalled();
  });

  it.each([401, 403])('bloque une correction refusée (%s) sans rejeu après actualisation', async (status) => {
    setup();
    patchMock.mockRejectedValue(denied(status));
    const user = userEvent.setup();
    await renderPage();
    await startCorrection(user);
    await user.click(screen.getByRole('button', { name: 'Enregistrer la correction' }));
    await screen.findByText('Accès au réseau refusé.');
    expectClosedCircuit();
    expect(patchMock).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Actualiser les droits du réseau' }));
    await screen.findByText('Édition autorisée');
    await screen.findByText(stopName);
    expect(screen.queryByText('Nouvelle position à enregistrer.')).not.toBeInTheDocument();
    expect(screen.getByTestId('stop-position')).toHaveTextContent('49, 6');
    expect(patchMock).toHaveBeenCalledTimes(1);
  });
});
