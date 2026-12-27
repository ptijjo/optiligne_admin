import { restoreSession } from '@/features/auth/api';

import {
  getAccessToken,
  setAccessToken,
} from '@/auth/session';

import {
  afterEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

afterEach(() => {
  vi.unstubAllGlobals();
  setAccessToken(null);
});

describe('restoreSession', () => {
  it('partage une seule requête entre plusieurs appels simultanés', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          data: {
            accessToken: 'test-access-token',
          },
        }),
        {
          status: 200,
          headers: {
            'Content-Type': 'application/json',
          },
        },
      ),
    );

    vi.stubGlobal('fetch', fetchMock);

    await Promise.all([
      restoreSession(),
      restoreSession(),
      restoreSession(),
    ]);

    expect(fetchMock).toHaveBeenCalledTimes(1);

    expect(getAccessToken()).toBe('test-access-token');

    // Une restauration ultérieure doit lancer une nouvelle requête.
    await restoreSession();

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('libère la requête partagée après un refus', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(null, { status: 401 }),
    );

    vi.stubGlobal('fetch', fetchMock);

    const results = await Promise.all([
      restoreSession(),
      restoreSession(),
    ]);

    expect(results).toEqual([null, null]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(getAccessToken()).toBeNull();

    await restoreSession();

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});