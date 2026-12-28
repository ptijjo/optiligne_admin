import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';

import { ApiError } from '@/api/errors';
import { NetworkPermissionGate } from '@/features/networks/network-permissions';
import type { NetworkPermissions } from '@/features/networks/network-permissions-api';
import { useUploadNetworkArchive } from '@/features/networks/hooks';
import type { ImportJob } from '@/features/networks/types';

const { getMock, postMock } = vi.hoisted(() => ({
  getMock: vi.fn(),
  postMock: vi.fn(),
}));

vi.mock('@/api/client', () => ({
  api: { get: getMock, post: postMock },
}));

const networkId = 'network-casas';
const otherNetworkId = 'network-forbus';
const versionId = 'version-1';

const editorRights: NetworkPermissions = {
  canRead: true, canEdit: true, canPublish: false, canManageEditorGrants: false,
};
const noRights: NetworkPermissions = {
  canRead: false, canEdit: false, canPublish: false, canManageEditorGrants: false,
};

const versionsKey = ['networks', networkId, 'versions'] as const;
const importsKey = ['networks', networkId, 'imports'] as const;
const routesKey = ['networks', networkId, versionId, 'routes', '', 0] as const;
const tripsKey = ['networks', networkId, versionId, 'trips', 'R1', 0] as const;
const draftKeys = [
  versionsKey,
  importsKey,
  ['networks', networkId, 'assignment-options', 0],
  ['networks', networkId, 'assignment-history', 'assignment-1', 0],
  ['networks', networkId, versionId, 'assignments', 0],
  ['networks', networkId, versionId, 'assignment-create-routes', '', 0],
  ['networks', networkId, versionId, 'reconciliations', 0],
  ['networks', networkId, 'reconciliations', 'run-1', 'details', 0],
  routesKey,
  tripsKey,
  ['networks', networkId, versionId, 'circuit', 'R1', 'T1'],
] as const;

const otherVersionsKey = ['networks', otherNetworkId, 'versions'] as const;
const publicationKey = ['networks', networkId, 'publications', 'state'] as const;
const networksKey = ['networks'] as const;
const unrelatedKeys = [otherVersionsKey, publicationKey, networksKey] as const;

const secret = { value: 'données protégées du cache' };
const refreshLabel = 'Actualiser les droits du réseau';
const deniedLabel = 'Accès au réseau refusé.';
const protectedLabel = 'Contenu protégé';

const job: ImportJob = {
  id: 'job-1',
  network_id: networkId,
  requested_by: 'admin-1',
  archive_name: 'casas.zip',
  archive_bytes: 7,
  status: 'pending',
  version_id: null,
  created_new: null,
  error_code: '',
  attempts: 0,
  created_at: '2026-12-27T15:00:00Z',
  started_at: null,
  finished_at: null,
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

// The real upload hook is exercised inside the real gate. The fake button
// replaces only the file-selection UI, already covered by its own tests.
function UploadProbe() {
  const upload = useUploadNetworkArchive(networkId);
  return (
    <button
      type="button"
      disabled={upload.isPending}
      onClick={() => upload.mutate(new File(['archive'], 'casas.zip', { type: 'application/zip' }))}
    >
      Envoyer une archive
    </button>
  );
}

let client: QueryClient;

function renderGate() {
  return render(
    <QueryClientProvider client={client}>
      <NetworkPermissionGate networkId={networkId}>
        {({ canEdit }) => (
          <>
            <p>{protectedLabel}</p>
            {canEdit && <UploadProbe />}
          </>
        )}
      </NetworkPermissionGate>
    </QueryClientProvider>,
  );
}

async function openGate() {
  renderGate();
  await screen.findByText(protectedLabel);
}

function seedDrafts() {
  for (const key of draftKeys) client.setQueryData(key, secret);
}

function seedUnrelated() {
  for (const key of unrelatedKeys) client.setQueryData(key, secret);
}

function expectDraftsPurged() {
  for (const key of draftKeys) {
    expect(client.getQueryData(key), JSON.stringify(key)).toBeUndefined();
  }
}

function expectUnrelatedPreserved() {
  for (const key of unrelatedKeys) {
    expect(client.getQueryData(key), JSON.stringify(key)).toEqual(secret);
  }
}

async function refuseRead(key: readonly unknown[]) {
  // A real query-cache error, not a fabricated notification.
  await act(async () => {
    await client.fetchQuery({
      queryKey: key,
      queryFn: async () => {
        throw new ApiError(403, 'network_forbidden', 'Accès refusé.');
      },
      retry: false,
      staleTime: 0,
    }).catch(() => undefined);
  });
}

beforeEach(() => {
  onlineManager.setOnline(true);
  getMock.mockReset();
  postMock.mockReset();
  getMock.mockResolvedValue(editorRights);
  postMock.mockResolvedValue(job);
  client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: Infinity },
      mutations: { retry: false, gcTime: Infinity },
    },
  });
});

afterEach(() => {
  cleanup();
  client.clear();
  onlineManager.setOnline(true);
});

describe('Habilitations réseau — cache, concurrence et reconnexion', () => {
  it('purge les brouillons déjà en cache si le contrôle initial refuse la lecture', async () => {
    seedDrafts();
    seedUnrelated();
    getMock.mockResolvedValue(noRights);
    renderGate();

    await screen.findByText(deniedLabel);
    expect(screen.queryByText(protectedLabel)).not.toBeInTheDocument();
    await waitFor(expectDraftsPurged);
    expectUnrelatedPreserved();
  });

  it('purge les données du réseau après révocation explicite de la lecture', async () => {
    await openGate();
    seedDrafts();
    seedUnrelated();

    getMock.mockResolvedValue(noRights);
    await userEvent.click(screen.getByRole('button', { name: refreshLabel }));

    await screen.findByText(deniedLabel);
    expect(screen.queryByText(protectedLabel)).not.toBeInTheDocument();
    await waitFor(expectDraftsPurged);
    expectUnrelatedPreserved();
  });

  it('purge les brouillons si le serveur ne peut plus confirmer les droits', async () => {
    await openGate();
    seedDrafts();
    seedUnrelated();

    getMock.mockRejectedValue(new ApiError(500, 'internal', 'Erreur serveur.'));
    await userEvent.click(screen.getByRole('button', { name: refreshLabel }));

    await screen.findByText('Impossible de vérifier les droits du réseau.');
    expect(screen.queryByText(protectedLabel)).not.toBeInTheDocument();
    await waitFor(expectDraftsPurged);
    expectUnrelatedPreserved();
  });

  it('purge tous les brouillons du réseau lorsqu’une lecture protégée est refusée', async () => {
    await openGate();
    seedDrafts();
    seedUnrelated();

    await refuseRead(routesKey);

    await screen.findByText(deniedLabel);
    expect(screen.queryByText(protectedLabel)).not.toBeInTheDocument();
    await waitFor(expectDraftsPurged);
    expectUnrelatedPreserved();
  });

  it('ne laisse pas un GET tardif repeupler le cache après révocation', async () => {
    await openGate();
    const response = deferred<typeof secret>();
    const read = vi.fn(() => response.promise);
    // The simulated server ignores the AbortSignal. Cancellation must still
    // prevent the obsolete result from being retained in the query cache.
    const completion = client.fetchQuery({
      queryKey: routesKey,
      queryFn: read,
      retry: false,
    }).catch(() => undefined);

    try {
      await waitFor(() => expect(read).toHaveBeenCalledTimes(1));
      getMock.mockResolvedValue(noRights);
      await userEvent.click(screen.getByRole('button', { name: refreshLabel }));
      await screen.findByText(deniedLabel);
    } finally {
      await act(async () => {
        response.resolve(secret);
        await completion;
      });
    }

    expect(client.getQueryData(routesKey)).toBeUndefined();
    expect(screen.queryByText(protectedLabel)).not.toBeInTheDocument();
  });

  it('ne laisse pas un import déjà parti recréer le cache après révocation', async () => {
    await openGate();
    const response = deferred<ImportJob>();
    postMock.mockReturnValueOnce(response.promise);

    try {
      await userEvent.click(screen.getByRole('button', { name: 'Envoyer une archive' }));
      await waitFor(() => expect(postMock).toHaveBeenCalledTimes(1));

      getMock.mockResolvedValue(noRights);
      await userEvent.click(screen.getByRole('button', { name: refreshLabel }));
      await screen.findByText(deniedLabel);
    } finally {
      await act(async () => { response.resolve(job); });
    }

    await waitFor(() => expect(client.isMutating()).toBe(0));
    expect(client.getQueryData(importsKey)).toBeUndefined();
    expect(screen.queryByText(protectedLabel)).not.toBeInTheDocument();
    expect(postMock).toHaveBeenCalledTimes(1);
  });

  it('un nouveau refus invalide une vérification manuelle démarrée avant ce refus', async () => {
    await openGate();
    await refuseRead(routesKey);
    await screen.findByText(deniedLabel);

    const previousChecks = getMock.mock.calls.length;
    const oldCheck = deferred<NetworkPermissions>();
    getMock.mockReturnValueOnce(oldCheck.promise);

    try {
      await userEvent.click(screen.getByRole('button', { name: refreshLabel }));
      await waitFor(() => expect(getMock.mock.calls.length).toBeGreaterThan(previousChecks));

      // The gate is already blocked, but this second refusal is newer
      // than the in-flight manual permission check.
      await refuseRead(tripsKey);
    } finally {
      await act(async () => { oldCheck.resolve(editorRights); });
    }

    await waitFor(() => {
      expect(screen.getByRole('button', { name: refreshLabel })).toBeEnabled();
      expect(screen.getByText(deniedLabel)).toBeInTheDocument();
      expect(screen.queryByText(protectedLabel)).not.toBeInTheDocument();
    });

    // A check deliberately started after the latest refusal can reopen it.
    await userEvent.click(screen.getByRole('button', { name: refreshLabel }));
    await screen.findByText(protectedLabel);
  });

  it.each([
    { label: 'révoqués', rights: noRights },
    { label: 'inchangés', rights: editorRights },
  ])('ne rejoue pas un import demandé hors ligne avec des droits $label', async ({ rights }) => {
    await openGate();
    await act(async () => { onlineManager.setOnline(false); });

    try {
      await userEvent.click(screen.getByRole('button', { name: 'Envoyer une archive' }));
      expect(postMock).not.toHaveBeenCalled();
    } finally {
      getMock.mockResolvedValue(rights);
      await act(async () => {
        onlineManager.setOnline(true);
        await client.resumePausedMutations();
      });
    }

    await waitFor(() => expect(client.isMutating()).toBe(0));
    expect(postMock).not.toHaveBeenCalled();
  });

  it('ne bloque pas ce réseau à cause d’un refus sur un autre réseau', async () => {
    await openGate();
    seedDrafts();

    await refuseRead(otherVersionsKey);

    expect(screen.getByText(protectedLabel)).toBeInTheDocument();
    expect(screen.queryByText(deniedLabel)).not.toBeInTheDocument();
    expect(client.getQueryData(versionsKey)).toEqual(secret);
  });

  it('autorise la reprise après une nouvelle vérification explicitement demandée', async () => {
    await openGate();
    await refuseRead(routesKey);

    await screen.findByText(deniedLabel);
    expect(screen.queryByText(protectedLabel)).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: refreshLabel }));
    await screen.findByText(protectedLabel);
    expect(postMock).not.toHaveBeenCalled();
  });
});
