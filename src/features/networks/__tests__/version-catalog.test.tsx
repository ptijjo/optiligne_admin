import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  QueryClient,
  QueryClientProvider,
} from '@tanstack/react-query';

import { VersionCatalog } from '@/features/networks/version-catalog';

const { getMock } = vi.hoisted(() => ({
  getMock: vi.fn(),
}));

vi.mock('@/api/client', () => ({
  api: {
    get: getMock,
  },
}));

afterEach(() => {
  cleanup();
  getMock.mockReset();
});

function renderCatalog() {
  const client = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  });

  return render(
    <QueryClientProvider client={client}>
      <VersionCatalog
        networkId="network-casas"
        versionId="version-1"
      />
    </QueryClientProvider>,
  );
}

describe('VersionCatalog', () => {
  it('charge les lignes et les courses de la version sélectionnée', async () => {
    getMock.mockImplementation((path: string) => {
      if (path.endsWith('/routes')) {
        return Promise.resolve({
          items: [
            {
              route_id: 'casas:R1',
              short_name: 'L10',
              long_name: 'Folschviller - Saint-Avold',
              route_type: 3,
              trip_count: 1,
            },
          ],
          has_more: false,
        });
      }

      if (path.endsWith('/trips')) {
        return Promise.resolve({
          items: [
            {
              trip_id: 'casas:T1',
              headsign: 'Saint-Avold Gare routière',
              shape_id: 'casas:S1',
              service_id: 'casas:C1',
            },
          ],
          has_more: false,
        });
      }

      return Promise.reject(new Error('Unexpected request'));
    });

    renderCatalog();

    const line = await screen.findByRole('button', {
      name: /Folschviller - Saint-Avold/,
    });

    await userEvent.click(line);

    expect(
      await screen.findByText('Saint-Avold Gare routière'),
    ).toBeInTheDocument();

    expect(getMock).toHaveBeenCalledWith(
      '/admin/networks/network-casas/versions/version-1/trips',
      expect.anything(),
      {
        signal: expect.any(AbortSignal),
        query: {
          route_id: 'casas:R1',
          offset: '0',
        },
      },
    );
  });

  it('affiche un catalogue vide', async () => {
    getMock.mockResolvedValue({
      items: [],
      has_more: false,
    });

    renderCatalog();

    expect(
      await screen.findByText('Aucune ligne trouvée.'),
    ).toBeInTheDocument();
  });

  it('affiche une erreur lorsque le serveur échoue', async () => {
    getMock.mockRejectedValue(
      new Error('Server unavailable'),
    );

    renderCatalog();

    expect(
      await screen.findByText(
        'Impossible de charger les lignes.',
      ),
    ).toBeInTheDocument();
  });
});
