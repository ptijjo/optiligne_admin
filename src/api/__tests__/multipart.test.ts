// @vitest-environment node

import {
    afterEach,
    describe,
    expect,
    it,
    vi,
  } from 'vitest';
  
  import {
    uploadNetworkArchive,
  } from '@/features/networks/api';
  
  vi.mock('@/lib/api-base-url', () => ({
    resolveApiBaseUrl: () => 'http://localhost:9191',
  }));
  
  vi.mock('@/auth/session', () => ({
    getAccessToken: () => 'test-access-token',
    setAccessToken: vi.fn(),
  }));
  
  afterEach(() => {
    vi.unstubAllGlobals();
  });
  
  describe('Multipart HTTP upload', () => {
    it('transmet le fichier GTFS avec son contenu et son authentification', async () => {
      const job = {
        id: 'job-1',
        network_id: 'network-casas',
        requested_by: 'admin-1',
        archive_name: 'casas.zip',
        archive_bytes: 7,
        status: 'pending',
        version_id: null,
        created_new: null,
        error_code: '',
        attempts: 0,
        created_at: '2026-12-27T01:00:00Z',
        started_at: null,
        finished_at: null,
      };
  
      const fetchMock = vi.fn(
        async (url: string, init?: RequestInit) => {
          const request = new Request(url, init);
  
          expect(request.url).toBe(
            'http://localhost:9191/admin/networks/network-casas/imports',
          );
  
          expect(request.method).toBe('POST');
  
          expect(
            request.headers.get('authorization'),
          ).toBe('Bearer test-access-token');
  
          expect(
            request.headers.get('content-type'),
          ).toContain('multipart/form-data;');
  
          const data = await request.formData();
  
          const archive = data.get('file');
  
          if (!archive || typeof archive === 'string') {
            throw new Error('Expected uploaded file');
          }
  
          expect(archive.name).toBe('casas.zip');
          expect(archive.size).toBe(7);
          expect(await archive.text()).toBe('archive');
  
          return Response.json(
            { data: job },
            { status: 202 },
          );
        },
      );
  
      vi.stubGlobal('fetch', fetchMock);
  
      const file = new File(
        ['archive'],
        'casas.zip',
        { type: 'application/zip' },
      );
  
      const result = await uploadNetworkArchive(
        'network-casas',
        file,
      );
  
      expect(result.id).toBe('job-1');
      expect(result.status).toBe('pending');
  
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });
  });