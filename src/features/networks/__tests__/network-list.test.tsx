import { NetworkList } from '@/features/networks/network-list';

import { API, http, jsonOk, jsonError } from '@/test/msw/http';
import { server } from '@/test/msw/server';

import {
  QueryClient,
  QueryClientProvider,
} from '@tanstack/react-query';

import {
  cleanup,
  render,
  screen,
} from '@testing-library/react';

import userEvent from '@testing-library/user-event';

import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
} from 'vitest';

const networkData = [
  {
    id: 'network-casas',
    code: 'casas',
    name: 'CASAS',
    timezone: 'Europe/Paris',
    enabled: true,
    version_count: 1,
    active_version_id: null,
  },
  {
    id: 'network-forbus',
    code: 'forbus',
    name: 'Forbus',
    timezone: 'Europe/Paris',
    enabled: true,
    version_count: 1,
    active_version_id: null,
  },
];

const casasVersion = {
  id: 'casas-v1',
  network_id: 'network-casas',
  feed_version: '20260101',
  publisher: 'CASAS',
  start_date: '20260101',
  end_date: '20261231',
  active: false,
  created_at: '2026-01-01T10:00:00Z',
  route_count: 13,
  trip_count: 765,
  stop_count: 347,
  stop_time_count: 9908,
  shape_count: 62,
};

const forbusVersion = {
  ...casasVersion,
  id: 'forbus-v1',
  network_id: 'network-forbus',
  feed_version: '20260201',
  publisher: 'Forbus',
  route_count: 32,
  trip_count: 589,
  stop_count: 886,
  stop_time_count: 14185,
  shape_count: 0,
};

function renderNetworkList() {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });

  return render(
    <QueryClientProvider client={client}>
      <NetworkList />
    </QueryClientProvider>,
  );
}

beforeAll(() => server.listen());

afterEach(() => {
  cleanup();
  server.resetHandlers();
});

afterAll(() => server.close());

describe('NetworkList', () => {
  it('affiche les réseaux et leurs statistiques', async () => {
    server.use(
      http.get(`${API}/admin/networks`, () =>
        jsonOk(networkData),
      ),

      http.get(
        `${API}/admin/networks/network-casas/versions`,
        () => jsonOk([casasVersion]),
      ),
    );

    renderNetworkList();

    expect(
      await screen.findByRole('button', { name: /CASAS/ }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole('button', { name: /Forbus/ }),
    ).toBeInTheDocument();

    expect(
      await screen.findByText('Version 20260101'),
    ).toBeInTheDocument();

    expect(screen.getByText('765')).toBeInTheDocument();
    expect(screen.getByText('62')).toBeInTheDocument();
  });

  it('change de réseau et signale les tracés manquants', async () => {
    const user = userEvent.setup();

    server.use(
      http.get(`${API}/admin/networks`, () =>
        jsonOk(networkData),
      ),

      http.get(
        `${API}/admin/networks/network-casas/versions`,
        () => jsonOk([casasVersion]),
      ),

      http.get(
        `${API}/admin/networks/network-forbus/versions`,
        () => jsonOk([forbusVersion]),
      ),
    );

    renderNetworkList();

    await screen.findByText('Version 20260101');

    await user.click(
      screen.getByRole('button', { name: /Forbus/ }),
    );

    expect(
      await screen.findByText('Version 20260201'),
    ).toBeInTheDocument();

    expect(screen.getByText('589')).toBeInTheDocument();

    expect(
      screen.getByText(/Aucun tracé disponible/),
    ).toBeInTheDocument();

    expect(
      screen.queryByText('Version 20260101'),
    ).not.toBeInTheDocument();
  });

  it('affiche une liste vide correctement', async () => {
    server.use(
      http.get(`${API}/admin/networks`, () =>
        jsonOk([]),
      ),
    );

    renderNetworkList();

    expect(
      await screen.findByText('Aucun réseau disponible.'),
    ).toBeInTheDocument();
  });

  it('affiche une erreur lorsque le serveur échoue', async () => {
    server.use(
      http.get(`${API}/admin/networks`, () =>
        jsonError(500, 'internal', 'Erreur interne.'),
      ),
    );

    renderNetworkList();

    expect(
      await screen.findByText('Impossible de charger les réseaux.'),
    ).toBeInTheDocument();
  });
});