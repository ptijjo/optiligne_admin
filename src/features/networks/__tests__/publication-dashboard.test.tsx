import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { api } from '@/api/client';
import { NetworkList } from '@/features/networks/network-list';
import { PublicationDashboard } from '@/features/networks/publication-dashboard';
import { API, http, jsonError, jsonOk } from '@/test/msw/http';
import { server } from '@/test/msw/server';

const networkId = 'network-rge';
const path = `${API}/admin/networks/${networkId}/publications`;
const timestamp = '2026-12-28T09:00:00Z';
const fingerprint = 'a'.repeat(64);

const source = {
  networkId, versionId: 'source-1', checksum: 'source-checksum',
  feedVersion: '20261201', publisher: 'Grand Est',
  startDate: '20261201', endDate: '20271231', createdAt: timestamp,
  reviewStatus: 'approved', reviewedBy: 'admin-1',
  reviewReason: 'Source vérifiée auprès du fournisseur', reviewedAt: timestamp,
};
const build = {
  networkId, effectiveVersionId: 'effective-1', sourceVersionId: 'source-1',
  fingerprint, requestedBy: 'admin-1', createdAt: timestamp,
  active: false, everPublished: false,
};
const event = {
  id: 'event-1', networkId, revision: 1, action: 'activated',
  previousVersionId: null, effectiveVersionId: 'effective-1', fingerprint,
  retiredLegacyVersionId: 'legacy', restoredLegacyVersionId: null, resumedLegacyVersionId: null,
  requestedBy: 'admin-1', reason: 'Publication vérifiée', createdAt: timestamp,
};
const unpublished = {
  networkId, enabled: true, timezone: 'Europe/Paris', status: 'unpublished',
  revision: 0, activeEffectiveVersionId: null, globalActiveLegacyVersionId: 'legacy',
  globalActiveLegacyRetired: false, latestEvent: null,
};
const active = {
  ...unpublished, status: 'active', revision: 1, activeEffectiveVersionId: 'effective-1',
  globalActiveLegacyVersionId: null, latestEvent: event,
};
const recoveryEvent = {
  ...event, id: 'event-2', revision: 2, action: 'legacy_restored',
  previousVersionId: 'effective-1', retiredLegacyVersionId: null,
  restoredLegacyVersionId: 'legacy', reason: 'Secours historique',
};
const recovering = {
  ...unpublished, status: 'legacy_recovery', revision: 2,
  globalActiveLegacyRetired: true, latestEvent: recoveryEvent,
};

function page(items: unknown[] = [], offset = 0, hasMore = false) {
  return jsonOk({ items, offset, hasMore });
}

function installRoutes(state: unknown = unpublished) {
  server.use(
    http.get(path, () => jsonOk(state)),
    http.get(`${path}/sources`, () => page([source])),
    http.get(`${path}/builds`, () => page([build])),
    http.get(`${path}/history`, () => page([])),
  );
}

function client() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

function renderDashboard() {
  const queryClient = client();
  return render(
    <QueryClientProvider client={queryClient}>
      <PublicationDashboard networkId={networkId} networkName="Région Grand Est" />
    </QueryClientProvider>,
  );
}

async function openDashboard() {
  const user = userEvent.setup();
  renderDashboard();
  await user.click(screen.getByRole('button', { name: 'Consulter les publications' }));
  await screen.findByRole('button', { name: 'Actualiser l’état' });
  return user;
}

beforeAll(() => server.listen());
beforeEach(() => {
  // Existing publication scenarios run with explicitly granted global access.
  const permissions = { canPublish: true, canManageGrants: true, canManageLegacy: true };
  server.use(http.get(`${path}/permissions`, () => jsonOk(permissions)));
  server.use(http.get(`${API}/admin/networks/network-casas/publications/permissions`, () => jsonOk(permissions)));
});
afterEach(() => {
  cleanup();
  server.resetHandlers();
  vi.restoreAllMocks();
});
afterAll(() => server.close());

describe('PublicationDashboard', () => {
  it('charge les publications seulement à l’ouverture et ne modifie pas une source vérifiée', async () => {
    const readState = vi.fn(() => jsonOk(unpublished));
    const readSources = vi.fn(() => page([source]));
    const post = vi.spyOn(api, 'post');
    installRoutes();
    server.use(http.get(path, readState), http.get(`${path}/sources`, readSources));

    const user = userEvent.setup();
    renderDashboard();
    expect(readState).not.toHaveBeenCalled();
    expect(readSources).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Consulter les publications' }));
    expect(await screen.findByText('Source 20261201')).toBeInTheDocument();
    expect(screen.getByText('Source officielle')).toBeInTheDocument();
    expect(await screen.findByText('Non publié')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Classifier la source' })).not.toBeInTheDocument();
    expect(readState).toHaveBeenCalledTimes(1);
    expect(readSources).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Version historique globale active')).toBeInTheDocument();
    expect(screen.getByText(/Cela ne signifie pas que ce réseau/)).toBeInTheDocument();

    await user.click(await screen.findByRole('button', { name: 'Versions effectives' }));
    expect(await screen.findByText('Jamais publiée')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Historique' }));
    expect(await screen.findByText('Aucune opération de publication enregistrée.')).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /^(Activer|Publier|Restaurer|Construire|Vérifier)/ })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Masquer les publications' }));
    expect(screen.queryByRole('region', { name: 'État de publication' })).not.toBeInTheDocument();
  });

  it('affiche la vraie version effective active et sa révision', async () => {
    installRoutes(active);
    await openDashboard();
    const state = screen.getByRole('region', { name: 'État de publication' });
    expect(await within(state).findByText('Version effective en exploitation')).toBeInTheDocument();
    expect(within(state).getByText('effective-1')).toBeInTheDocument();
    expect(within(state).getByText('1')).toBeInTheDocument();
    expect(within(state).queryByText('Version historique globale active')).not.toBeInTheDocument();
  });

  it('ne confond pas le rétablissement historique avec une version effective active', async () => {
    installRoutes(recovering);
    await openDashboard();
    const state = screen.getByRole('region', { name: 'État de publication' });
    expect(await within(state).findByText('Récupération historique')).toBeInTheDocument();
    expect(within(state).getByText('Aucune')).toBeInTheDocument();
    expect(within(state).getByText('Version historique rétablie')).toBeInTheDocument();
    expect(within(state).getByText('legacy')).toBeInTheDocument();
    expect(within(state).getByText('Version effective remplacée')).toBeInTheDocument();
    expect(within(state).getByText('effective-1')).toBeInTheDocument();
    expect(within(state).getByText(/rétablie en lecture seule/)).toBeInTheDocument();
  });

  it('signale un réseau désactivé et une récupération seulement globale', async () => {
    installRoutes({ ...unpublished, enabled: false, globalActiveLegacyRetired: true });
    await openDashboard();
    expect(await screen.findByText('Réseau désactivé')).toBeInTheDocument();
    expect(screen.getByText(/mode historique de récupération est actif au niveau global/)).toBeInTheDocument();
    expect(screen.queryByText('Récupération historique', { exact: true })).not.toBeInTheDocument();
  });

  it('affiche les trois statuts de source et leurs métadonnées', async () => {
    installRoutes();
    server.use(http.get(`${path}/sources`, () => page([
      source,
      { ...source, versionId: 'source-2', feedVersion: '20261202', reviewStatus: 'test', reviewReason: 'Archive synthétique' },
      { ...source, versionId: 'source-3', feedVersion: '20261203', reviewStatus: 'unverified', reviewedBy: null, reviewReason: null, reviewedAt: null },
    ])));
    await openDashboard();
    expect(await screen.findByText('Vérifiée')).toBeInTheDocument();
    expect(screen.getByText('Test — non publiable')).toBeInTheDocument();
    expect(screen.getByText('Non vérifiée')).toBeInTheDocument();
    expect(screen.getByText('Archive synthétique')).toBeInTheDocument();
    expect(screen.getByText('Source vérifiée auprès du fournisseur')).toBeInTheDocument();
    expect(screen.getAllByText('01/12/2026')).toHaveLength(3);
  });

  it('pagine les sources, puis revient à la première page', async () => {
    installRoutes();
    const offsets: string[] = [];
    server.use(http.get(`${path}/sources`, ({ request }) => {
      const offset = new URL(request.url).searchParams.get('offset') ?? '';
      offsets.push(offset);
      return offset === '50'
        ? page([{ ...source, versionId: 'source-2', feedVersion: '20261202' }], 50)
        : page([source], 0, true);
    }));
    const user = await openDashboard();
    expect(await screen.findByText('Source 20261201')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Précédent' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Suivant' }));
    expect(await screen.findByText('Source 20261202')).toBeInTheDocument();
    expect(screen.getByText('Page 2')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Suivant' })).toBeDisabled();
    expect(screen.queryByText('Source 20261201')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Précédent' }));
    expect(await screen.findByText('Source 20261201')).toBeInTheDocument();
    expect(offsets).toContain('50');
    expect(screen.getByText('Page 1')).toBeInTheDocument();
  });

  it('distingue les versions jamais publiées, anciennes et actives', async () => {
    installRoutes(active);
    server.use(http.get(`${path}/builds`, () => page([
      { ...build, effectiveVersionId: 'effective-3' },
      { ...build, effectiveVersionId: 'effective-2', everPublished: true },
      { ...build, active: true, everPublished: true },
    ])));
    const user = await openDashboard();
    await user.click(await screen.findByRole('button', { name: 'Versions effectives' }));
    const list = screen.getByRole('region', { name: 'Versions effectives préparées' });
    expect(await within(list).findByText('Jamais publiée')).toBeInTheDocument();
    expect(within(list).getByText('Déjà publiée')).toBeInTheDocument();
    expect(within(list).getByText('Active')).toBeInTheDocument();
    expect(within(list).getAllByText(fingerprint)).toHaveLength(3);
  });

  it('pagine les versions effectives et réinitialise la page en changeant de collection', async () => {
    installRoutes();
    server.use(http.get(`${path}/builds`, ({ request }) => {
      const offset = Number(new URL(request.url).searchParams.get('offset'));
      return offset === 50
        ? page([{ ...build, effectiveVersionId: 'effective-next' }], 50)
        : page([build], 0, true);
    }));
    const user = await openDashboard();
    await user.click(await screen.findByRole('button', { name: 'Versions effectives' }));
    expect(await screen.findByText('effective-1')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Suivant' }));
    expect(await screen.findByText('effective-next')).toBeInTheDocument();
    expect(screen.getByText('Page 2')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Historique' }));
    expect(await screen.findByText('Aucune opération de publication enregistrée.')).toBeInTheDocument();
    expect(screen.getByText('Page 1')).toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: 'Versions effectives' }));
    expect(await screen.findByText('effective-1')).toBeInTheDocument();
    expect(screen.queryByText('effective-next')).not.toBeInTheDocument();
  });

  it('affiche la chronologie de publication et les identifiants historiques', async () => {
    const rollbackEvent = { ...event, id: 'event-4', revision: 4, action: 'rolled_back', effectiveVersionId: 'effective-1', previousVersionId: 'effective-2', retiredLegacyVersionId: null, reason: 'Retour validé' };
    installRoutes({ ...active, revision: 4, latestEvent: rollbackEvent });
    server.use(http.get(`${path}/history`, () => page([
      rollbackEvent,
      { ...event, id: 'event-3', revision: 3, effectiveVersionId: 'effective-2', previousVersionId: 'effective-1', retiredLegacyVersionId: null, resumedLegacyVersionId: 'legacy', reason: 'Reprise validée' },
      recoveryEvent, event,
    ])));
    const user = await openDashboard();
    await user.click(screen.getByRole('button', { name: 'Historique' }));
    const list = screen.getByRole('region', { name: 'Historique des publications' });
    expect(await within(list).findByText('Retour à une publication précédente')).toBeInTheDocument();
    expect(within(list).getByText('Reprise après récupération historique')).toBeInTheDocument();
    expect(within(list).getByText('Récupération historique')).toBeInTheDocument();
    expect(within(list).getByText('Activation')).toBeInTheDocument();
    expect(within(list).getByText('Version historique retirée')).toBeInTheDocument();
    expect(within(list).getByText('Version historique rétablie')).toBeInTheDocument();
    expect(within(list).getByText('Version historique quittée')).toBeInTheDocument();
    expect(within(list).getByText('Secours historique')).toBeInTheDocument();
    expect(within(list).getAllByText('Auteur : admin-1')).toHaveLength(4);
  });

  it('pagine l’historique à la révision suivante', async () => {
    installRoutes();
    server.use(http.get(`${path}/history`, ({ request }) => {
      const offset = Number(new URL(request.url).searchParams.get('offset'));
      return offset === 50 ? page([event], 50) : page([recoveryEvent], 0, true);
    }));
    const user = await openDashboard();
    await user.click(screen.getByRole('button', { name: 'Historique' }));
    expect(await screen.findByText('Révision 2')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Suivant' }));
    expect(await screen.findByText('Révision 1')).toBeInTheDocument();
    expect(screen.queryByText('Révision 2')).not.toBeInTheDocument();
  });

  it('affiche les trois collections vides', async () => {
    installRoutes();
    server.use(http.get(`${path}/sources`, () => page()), http.get(`${path}/builds`, () => page()));
    const user = await openDashboard();
    expect(await screen.findByText('Aucune source GTFS pour ce réseau.')).toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: 'Versions effectives' }));
    expect(await screen.findByText('Aucune version effective préparée pour ce réseau.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Historique' }));
    expect(await screen.findByText('Aucune opération de publication enregistrée.')).toBeInTheDocument();
  });

  it('isole une erreur de collection et permet de recharger', async () => {
    installRoutes(active);
    let fail = true;
    server.use(http.get(`${path}/sources`, () => fail ? jsonError(500, 'internal', 'Erreur') : page([source])));
    const user = await openDashboard();
    expect(await screen.findByText('Impossible de charger les sources GTFS.')).toBeInTheDocument();
    expect(await screen.findByText('Version effective en exploitation')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Suivant' })).toBeDisabled();
    fail = false;
    await user.click(screen.getByRole('button', { name: 'Actualiser la liste' }));
    expect(await screen.findByText('Source 20261201')).toBeInTheDocument();
    expect(screen.queryByText('Impossible de charger les sources GTFS.')).not.toBeInTheDocument();
  });

  it('peut actualiser l’état et ne présente pas un ancien état après une erreur', async () => {
    installRoutes(active);
    let state: unknown = active;
    let fail = false;
    server.use(http.get(path, () => fail ? jsonError(500, 'internal', 'Erreur') : jsonOk(state)));
    const user = await openDashboard();
    expect(await screen.findByText('Version effective en exploitation')).toBeInTheDocument();
    fail = true;
    await user.click(screen.getByRole('button', { name: 'Actualiser l’état' }));
    expect(await screen.findByText('Impossible de charger l’état de publication.')).toBeInTheDocument();
    expect(screen.queryByText('Version effective en exploitation')).not.toBeInTheDocument();
    fail = false;
    state = recovering;
    await user.click(screen.getByRole('button', { name: 'Actualiser l’état' }));
    expect(await screen.findByText('Récupération historique')).toBeInTheDocument();
  });

  it('rejette une réponse appartenant à un autre réseau', async () => {
    installRoutes({ ...unpublished, networkId: 'network-casas' });
    server.use(http.get(`${path}/sources`, () => page([{ ...source, networkId: 'network-casas' }])));
    await openDashboard();
    expect(await screen.findByText('Impossible de charger l’état de publication.')).toBeInTheDocument();
    expect(await screen.findByText('Impossible de charger les sources GTFS.')).toBeInTheDocument();
    expect(screen.queryByText('Source 20261201')).not.toBeInTheDocument();
  });

  it('rejette une réponse de pagination incohérente', async () => {
    installRoutes();
    server.use(http.get(`${path}/sources`, () => page([source], 50)));
    await openDashboard();
    expect(await screen.findByText('Impossible de charger les sources GTFS.')).toBeInTheDocument();
    expect(screen.queryByText('Source 20261201')).not.toBeInTheDocument();
  });

  it('intègre le tableau de bord à Réseaux et change de réseau sans conserver les pages', async () => {
    installRoutes();
    const otherId = 'network-casas';
    const otherPath = `${API}/admin/networks/${otherId}/publications`;
    const network = {
      id: networkId, code: 'rge', name: 'Grand Est', enabled: true,
      timezone: 'Europe/Paris', version_count: 0, active_version_id: null,
    };
    server.use(
      http.get(`${API}/admin/networks`, () => jsonOk([network, { ...network, id: otherId, name: 'CASAS', code: 'casas' }])),
      http.get(`${API}/admin/networks/${networkId}/permissions`, () => jsonOk({ canRead: true, canEdit: false, canPublish: true, canManageEditorGrants: false })),
      http.get(`${API}/admin/networks/${otherId}/permissions`, () => jsonOk({ canRead: true, canEdit: false, canPublish: true, canManageEditorGrants: false })),
      http.get(`${API}/admin/networks/${networkId}/imports`, () => jsonOk([])),
      http.get(`${API}/admin/networks/${otherId}/imports`, () => jsonOk([])),
      http.get(`${API}/admin/networks/${networkId}/versions`, () => jsonOk([])),
      http.get(`${API}/admin/networks/${otherId}/versions`, () => jsonOk([])),
      http.get(`${path}/sources`, ({ request }) => {
        const offset = Number(new URL(request.url).searchParams.get('offset'));
        return offset === 50 ? page([{ ...source, feedVersion: 'RGE-PAGE-2' }], 50) : page([source], 0, true);
      }),
      http.get(otherPath, () => jsonOk({ ...unpublished, networkId: otherId })),
      http.get(`${otherPath}/sources`, ({ request }) => {
        expect(new URL(request.url).searchParams.get('offset')).toBe('0');
        return page([{ ...source, networkId: otherId, versionId: 'casas-source', feedVersion: 'CASAS-V1' }]);
      }),
    );
    const user = userEvent.setup();
    render(<QueryClientProvider client={client()}><NetworkList /></QueryClientProvider>);
    await user.click(await screen.findByRole('button', { name: 'Consulter les publications' }));
    expect(await screen.findByText('Source 20261201')).toBeInTheDocument();
    const dashboard = screen.getByRole('region', { name: 'Publications GTFS' });
    await user.click(within(dashboard).getByRole('button', { name: 'Suivant' }));
    expect(await within(dashboard).findByText('Source RGE-PAGE-2')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^CASAS/ }));
    expect(await within(dashboard).findByText('Source CASAS-V1')).toBeInTheDocument();
    expect(within(dashboard).getByText('Page 1')).toBeInTheDocument();
    await waitFor(() => expect(within(dashboard).queryByText('Source RGE-PAGE-2')).not.toBeInTheDocument());
  });
});
