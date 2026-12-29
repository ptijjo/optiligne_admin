import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { PublicationDashboard } from '@/features/networks/publication-dashboard';
import type { PublicationBuild, PublicationEvent, PublicationSource, PublicationState } from '@/features/networks/publication-api';
import { API, http, jsonError, jsonOk } from '@/test/msw/http';
import { server } from '@/test/msw/server';

const networkId = 'network-rge';
const path = `${API}/admin/networks/${networkId}/publications`;
const timestamp = '2026-12-28T09:00:00Z';
const fingerprint = 'a'.repeat(64);
const denied = { canPublish: false, canManageGrants: false, canManageLegacy: false };
const publisher = { ...denied, canPublish: true };
const superadmin = { canPublish: true, canManageGrants: true, canManageLegacy: true };
const deniedMessage = 'Accès aux publications refusé.';
const errorMessage = 'Impossible de vérifier les habilitations.';
const refreshLabel = 'Actualiser les habilitations';

const source: PublicationSource = {
  networkId, versionId: 'source-1', checksum: 'source-checksum',
  reviewStatus: 'unverified', reviewedBy: null, reviewReason: null, reviewedAt: null,
  feedVersion: '20261201', publisher: 'Grand Est',
  startDate: '20261201', endDate: '20271231', createdAt: timestamp,
};
const target: PublicationBuild = {
  networkId, effectiveVersionId: 'effective-new', sourceVersionId: 'source-1', fingerprint,
  requestedBy: 'admin-1', createdAt: timestamp, active: false, everPublished: false,
};
const current: PublicationBuild = {
  ...target, effectiveVersionId: 'effective-current', active: true, everPublished: true,
  fingerprint: 'b'.repeat(64),
};
const old: PublicationBuild = {
  ...target, effectiveVersionId: 'effective-old', everPublished: true,
};
const unpublished: PublicationState = {
  networkId, enabled: true, timezone: 'Europe/Paris', status: 'unpublished', revision: 0,
  activeEffectiveVersionId: null, globalActiveLegacyVersionId: null, globalActiveLegacyRetired: false, latestEvent: null,
};
const firstEvent: PublicationEvent = {
  id: 'event-1', networkId, revision: 1, action: 'activated',
  previousVersionId: null, effectiveVersionId: current.effectiveVersionId,
  fingerprint: current.fingerprint, retiredLegacyVersionId: 'legacy',
  restoredLegacyVersionId: null, resumedLegacyVersionId: null,
  requestedBy: 'admin-1', reason: 'Publication vérifiée', createdAt: timestamp,
};
const cutover: PublicationState = {
  ...unpublished, status: 'active', revision: 1, activeEffectiveVersionId: current.effectiveVersionId,
  latestEvent: firstEvent,
};
const active: PublicationState = {
  ...cutover, revision: 2,
  latestEvent: { ...firstEvent, id: 'event-2', revision: 2, previousVersionId: old.effectiveVersionId, retiredLegacyVersionId: null },
};
const recovery: PublicationState = {
  ...cutover, status: 'legacy_recovery', revision: 2, activeEffectiveVersionId: null,
  globalActiveLegacyVersionId: 'legacy', globalActiveLegacyRetired: true,
  latestEvent: {
    ...firstEvent, id: 'event-recovery', revision: 2, action: 'legacy_restored',
    previousVersionId: current.effectiveVersionId, retiredLegacyVersionId: null, restoredLegacyVersionId: 'legacy',
  },
};
const legacyActive = { ...unpublished, globalActiveLegacyVersionId: 'legacy' };
const page = <T,>(items: T[]) => jsonOk({ items, offset: 0, hasMore: false });

function installRoutes(permissions: unknown = publisher, state: PublicationState = unpublished, builds: PublicationBuild[] = [target]) {
  const readPermissions = vi.fn(() => jsonOk(permissions));
  const readState = vi.fn(() => jsonOk(state));
  const readSources = vi.fn(() => page([source]));
  const readBuilds = vi.fn(() => page(builds));
  const readHistory = vi.fn(() => page([]));
  server.use(
    http.get(`${path}/permissions`, readPermissions),
    http.get(path, readState),
    http.get(`${path}/sources`, readSources),
    http.get(`${path}/builds`, readBuilds),
    http.get(`${path}/history`, readHistory),
    http.get(`${path}/sources/${source.versionId}`, () => jsonOk({ ...source, kind: 'official', active: false })),
  );
  return { readPermissions, readState, readSources, readBuilds, readHistory };
}

function noPublicationReads(routes: ReturnType<typeof installRoutes>) {
  expect(routes.readState).not.toHaveBeenCalled();
  expect(routes.readSources).not.toHaveBeenCalled();
  expect(routes.readBuilds).not.toHaveBeenCalled();
  expect(routes.readHistory).not.toHaveBeenCalled();
}

function noPublicationContent() {
  expect(screen.queryByRole('region', { name: 'État de publication' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Classifier la source' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Contrôler la source' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Versions effectives' })).not.toBeInTheDocument();
}

function renderDashboard() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const result = render(<QueryClientProvider client={queryClient}>
    <PublicationDashboard networkId={networkId} networkName="Grand Est" networkCode="rge" />
  </QueryClientProvider>);
  return { ...result, queryClient };
}

async function openDashboard() {
  const user = userEvent.setup();
  renderDashboard();
  await user.click(screen.getByRole('button', { name: 'Consulter les publications' }));
  return user;
}

async function openBuilds() {
  const user = await openDashboard();
  await user.click(await screen.findByRole('button', { name: 'Versions effectives' }));
  await screen.findByText('Versions effectives préparées');
  await screen.findAllByText('Source d’origine');
  await screen.findByText('Révision de publication');
  return user;
}

beforeAll(() => server.listen());
afterEach(() => { cleanup(); server.resetHandlers(); vi.restoreAllMocks(); });
afterAll(() => server.close());

describe('F2.7.8b — habilitations effectives des publications', () => {
  it('ne lit aucune publication avant la réponse de permissions et ne charge rien lorsque le panneau est fermé', async () => {
    const routes = installRoutes();
    let release!: () => void;
    const pending = new Promise<void>((resolve) => { release = resolve; });
    const check = vi.fn(async () => { await pending; return jsonOk(publisher); });
    server.use(http.get(`${path}/permissions`, check));
    const user = userEvent.setup();
    renderDashboard();
    expect(check).not.toHaveBeenCalled();
    noPublicationReads(routes);
    try {
      await user.click(screen.getByRole('button', { name: 'Consulter les publications' }));
      await waitFor(() => expect(check).toHaveBeenCalledTimes(1));
      noPublicationReads(routes);
      noPublicationContent();
    } finally {
      release();
    }
    expect(await screen.findByRole('button', { name: 'Classifier la source' })).toBeInTheDocument();
  });

  it('refuse la lecture et toutes les commandes à un compte sans habilitation', async () => {
    const routes = installRoutes(denied);
    await openDashboard();
    expect(await screen.findByText(deniedMessage)).toBeInTheDocument();
    noPublicationReads(routes);
    noPublicationContent();
  });

  it.each([
    { canPublish: 'true', canManageGrants: false, canManageLegacy: false },
    { canPublish: true, canManageGrants: true },
    { canPublish: false, canManageGrants: true, canManageLegacy: true },
    { canPublish: true, canManageGrants: false, canManageLegacy: true },
  ])('refuse par défaut les permissions invalides ou incohérentes : %j', async (permissions) => {
    const routes = installRoutes(permissions);
    await openDashboard();
    expect(await screen.findByText(errorMessage)).toBeInTheDocument();
    noPublicationReads(routes);
    noPublicationContent();
  });

  it.each([403, 500])('ne consulte rien si la vérification des droits retourne %s', async (status) => {
    const routes = installRoutes();
    server.use(http.get(`${path}/permissions`, () => jsonError(status, 'integrity_error', 'Private server details')));
    await openDashboard();
    expect(await screen.findByText(status === 403 ? deniedMessage : errorMessage)).toBeInTheDocument();
    noPublicationReads(routes);
    noPublicationContent();
    expect(screen.queryByText('Private server details')).not.toBeInTheDocument();
  });

  it('autorise les actions ordinaires au publisher de ce réseau', async () => {
    const routes = installRoutes(publisher, active, [target, old, current]);
    const user = await openDashboard();
    expect(await screen.findByRole('button', { name: 'Classifier la source' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Contrôler la source' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Versions effectives' }));
    expect(await screen.findByRole('button', { name: 'Activer la version' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Revenir à cette version' })).toBeInTheDocument();
    expect(routes.readPermissions).toHaveBeenCalledTimes(1);
  });

  it('autorise la publication progressive au publisher sans droit historique global', async () => {
    installRoutes(publisher, legacyActive, [target]);
    await openBuilds();
    expect(await screen.findByRole('button', { name: 'Activer la version' })).toBeInTheDocument();
  });

  it.each([
    ['reprise après récupération', recovery, [target], 'Activer la version'],
    ['restauration historique', cutover, [current], 'Restaurer la version historique'],
  ] as const)('masque la commande globale (%s) au publisher', async (_title, state, builds, label) => {
    installRoutes(publisher, state, [...builds]);
    await openBuilds();
    expect(screen.queryByRole('button', { name: label })).not.toBeInTheDocument();
  });

  it.each([
    ['publication progressive', legacyActive, [target], 'Activer la version'],
    ['reprise après récupération', recovery, [target], 'Activer la version'],
    ['restauration historique', cutover, [current], 'Restaurer la version historique'],
  ] as const)('conserve la commande globale (%s) pour le superadmin', async (_title, state, builds, label) => {
    const routes = installRoutes(superadmin, state, [...builds]);
    await openBuilds();
    expect(await screen.findByRole('button', { name: label })).toBeInTheDocument();
    expect(routes.readPermissions).toHaveBeenCalled();
  });

  it('ferme un formulaire en cours lorsque la permission est révoquée au rafraîchissement', async () => {
    installRoutes();
    const user = await openDashboard();
    await user.click(await screen.findByRole('button', { name: 'Classifier la source' }));
    expect(await screen.findByRole('form', { name: 'Classification de la source' })).toBeInTheDocument();
    server.use(http.get(`${path}/permissions`, () => jsonOk(denied)));
    await user.click(screen.getByRole('button', { name: refreshLabel }));
    expect(await screen.findByText(deniedMessage)).toBeInTheDocument();
    expect(screen.queryByRole('form', { name: 'Classification de la source' })).not.toBeInTheDocument();
    noPublicationContent();
  });

  it('ne réutilise pas des permissions mises en cache lors de la réouverture', async () => {
    installRoutes();
    const user = await openDashboard();
    expect(await screen.findByRole('button', { name: 'Classifier la source' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Masquer les publications' }));
    let release!: () => void;
    const pending = new Promise<void>((resolve) => { release = resolve; });
    const check = vi.fn(async () => { await pending; return jsonOk(denied); });
    server.use(http.get(`${path}/permissions`, check));
    try {
      await user.click(screen.getByRole('button', { name: 'Consulter les publications' }));
      await waitFor(() => expect(check).toHaveBeenCalledTimes(1));
      noPublicationContent();
    } finally {
      release();
    }
    expect(await screen.findByText(deniedMessage)).toBeInTheDocument();
  });

  it('bloque le tableau et revérifie les droits après un 403 sur une classification', async () => {
    const routes = installRoutes();
    const post = vi.fn(() => {
      server.use(http.get(`${path}/permissions`, () => jsonOk(denied)));
      return jsonError(403, 'publication_forbidden', 'Accès retiré');
    });
    server.use(http.post(`${path}/sources/${source.versionId}/review`, post));
    const user = await openDashboard();
    await user.click(await screen.findByRole('button', { name: 'Classifier la source' }));
    const form = await screen.findByRole('form', { name: 'Classification de la source' });
    await user.click(await within(form).findByRole('radio', { name: /Source officielle vérifiée/ }));
    await user.type(within(form).getByRole('textbox', { name: 'Motif de classification' }), 'Origine vérifiée');
    await user.click(within(form).getByRole('checkbox', { name: 'Je confirme cette classification définitive.' }));
    await user.click(within(form).getByRole('button', { name: 'Enregistrer la classification' }));
    expect(await screen.findByText(deniedMessage)).toBeInTheDocument();
    expect(post).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('form', { name: 'Classification de la source' })).not.toBeInTheDocument();
    noPublicationContent();
    expect(routes.readPermissions).toHaveBeenCalled();
  });
});
