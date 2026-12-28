// @vitest-environment node

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { api } from '@/api/client';

const session = vi.hoisted(() => ({ token: 'expired-token' as string | null }));

vi.mock('@/lib/api-base-url', () => ({
  resolveApiBaseUrl: () => 'http://localhost:9191',
}));

vi.mock('@/auth/session', () => ({
  getAccessToken: () => session.token,
  setAccessToken: (token: string | null) => { session.token = token; },
}));

const circuitPath = '/admin/networks/network-casas/versions/version-1/circuit';
const patchPath = circuitPath + '/stops/position';
const origin = 'http://localhost:9191';
const correction = {
  routeId: 'casas:R1', tripId: 'casas:T1', stopId: 'casas:S1',
  lat: 49.1, lng: 6.1, expectedRevision: 0,
};

beforeEach(() => {
  session.token = 'expired-token';
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Transport API — absence de rejeu des corrections réseau', () => {
  it.each([401, 403])('ne rejoue pas le PATCH refusé (%s), même si le refresh réussit', async (status) => {
    let patchCount = 0;
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/auth/refresh') {
        return Response.json({ data: { accessToken: 'fresh-token' } });
      }
      if (url === origin + patchPath && init?.method === 'PATCH') {
        patchCount += 1;
        if (patchCount === 1) {
          return Response.json({ error: { code: 'network_forbidden', message: 'Accès refusé' } }, { status });
        }
        // Un rejeu pourrait réussir : ce succès ne doit jamais être atteint.
        return Response.json({ data: { revision: 1 } });
      }
      throw new Error('Requête inattendue : ' + url);
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(api.patch(patchPath, correction, z.object({ revision: z.number() })))
      .rejects.toMatchObject({ status, code: 'network_forbidden' });
    expect(patchCount).toBe(1);
    if (status === 403) {
      expect(fetchMock.mock.calls.some(([url]) => url === '/api/auth/refresh')).toBe(false);
    }
  });

  it.each(['JSON', 'multipart'] as const)('ne rejoue pas un POST %s après un 401', async (kind) => {
    const path = kind === 'multipart'
      ? '/admin/networks/network-casas/imports'
      : '/admin/networks/network-casas/versions/version-1/assignments';
    const body = kind === 'multipart'
      ? new FormData()
      : { routeId: 'R1', operatorId: 'operator-1', depotId: 'depot-1' };
    if (body instanceof FormData) {
      body.append('file', new File(['archive'], 'casas.zip', { type: 'application/zip' }));
    }

    let postCount = 0;
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/auth/refresh') {
        return Response.json({ data: { accessToken: 'fresh-token' } });
      }
      if (url === origin + path && init?.method === 'POST') {
        postCount += 1;
        if (postCount === 1) {
          expect(new Headers(init.headers).get('authorization')).toBe('Bearer expired-token');
          return Response.json({ error: { code: 'unauthorized', message: 'Token expiré' } }, { status: 401 });
        }
        // A replay could create a second server operation.
        return Response.json({ data: { id: 'created-1' } });
      }
      throw new Error('Requête inattendue : ' + url);
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(api.post(path, body, z.object({ id: z.string() })))
      .rejects.toMatchObject({ status: 401, code: 'unauthorized' });
    expect(postCount).toBe(1);
    expect(fetchMock.mock.calls.filter(([url]) => url === '/api/auth/refresh')).toHaveLength(1);
  });

  it('conserve le rafraîchissement et le rejeu unique des lectures GET', async () => {
    let getCount = 0;
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/auth/refresh') {
        return Response.json({ data: { accessToken: 'fresh-token' } });
      }
      if (url === origin + circuitPath && init?.method === 'GET') {
        getCount += 1;
        const authorization = new Headers(init.headers).get('authorization');
        if (getCount === 1) {
          expect(authorization).toBe('Bearer expired-token');
          return Response.json({ error: { code: 'unauthorized', message: 'Token expiré' } }, { status: 401 });
        }
        expect(authorization).toBe('Bearer fresh-token');
        return Response.json({ data: { routeId: 'casas:R1' } });
      }
      throw new Error('Requête inattendue : ' + url);
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(api.get(circuitPath, z.object({ routeId: z.string() })))
      .resolves.toEqual({ routeId: 'casas:R1' });
    expect(getCount).toBe(2);
    expect(fetchMock.mock.calls.filter(([url]) => url === '/api/auth/refresh')).toHaveLength(1);
  });
});
