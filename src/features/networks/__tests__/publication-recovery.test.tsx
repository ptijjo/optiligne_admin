import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { api } from '@/api/client';
import { PublicationDashboard } from '@/features/networks/publication-dashboard';
import type { PublicationBuild, PublicationEvent, PublicationRollbackRequest, PublicationRestoreLegacyRequest, PublicationState } from '@/features/networks/publication-api';
import { API, http, jsonError, jsonOk } from '@/test/msw/http';
import { server } from '@/test/msw/server';

const networkId = 'network-rge';
const path = `${API}/admin/networks/${networkId}/publications`;
const ts = '2026-12-28T09:00:00Z';
const fingerprint = 'a'.repeat(64);
const target: PublicationBuild = { networkId, effectiveVersionId: 'effective-old', sourceVersionId: 'source-old', fingerprint,
  requestedBy: 'admin-1', createdAt: ts, active: false, everPublished: true };
const current: PublicationBuild = { ...target, effectiveVersionId: 'effective-current', sourceVersionId: 'source-current', fingerprint: 'b'.repeat(64), active: true };
const rollbackPath = `${path}/builds/${target.effectiveVersionId}/rollback`;
const restorePath = `${path}/builds/${current.effectiveVersionId}/restore-legacy`;
const reason = 'Rétablissement du service après incident';
const rollbackLabel = 'Revenir à cette version';
const restoreLabel = 'Restaurer la version historique';
const rollbackConfirm = 'Confirmer le retour arrière';
const restoreConfirm = 'Confirmer la restauration historique';
const rollbackConsent = 'Je confirme le retour arrière en exploitation.';
const restoreConsent = 'Je confirme la restauration historique en exploitation.';
const globalConsent = 'Je confirme l’impact global de cette restauration.';

const firstEvent: PublicationEvent = { id: 'event-1', networkId, revision: 1, action: 'activated', previousVersionId: null,
  effectiveVersionId: target.effectiveVersionId, fingerprint, retiredLegacyVersionId: 'legacy-1', restoredLegacyVersionId: null,
  resumedLegacyVersionId: null, requestedBy: 'admin-1', reason: 'Première bascule', createdAt: ts };
const currentEvent: PublicationEvent = { ...firstEvent, id: 'event-2', revision: 2, previousVersionId: target.effectiveVersionId,
  effectiveVersionId: current.effectiveVersionId, fingerprint: current.fingerprint, retiredLegacyVersionId: null };
const active: PublicationState = { networkId, enabled: true, timezone: 'Europe/Paris', status: 'active', revision: 2,
  activeEffectiveVersionId: current.effectiveVersionId, globalActiveLegacyVersionId: null, globalActiveLegacyRetired: false, latestEvent: currentEvent };
const cutoverEvent: PublicationEvent = { ...firstEvent, effectiveVersionId: current.effectiveVersionId, fingerprint: current.fingerprint };
const cutover: PublicationState = { ...active, revision: 1, latestEvent: cutoverEvent };
const restoredEvent: PublicationEvent = { ...cutoverEvent, id: 'event-restored', action: 'legacy_restored', revision: 2,
  previousVersionId: current.effectiveVersionId, retiredLegacyVersionId: null, restoredLegacyVersionId: 'legacy-1', reason };
const recovery: PublicationState = { ...cutover, status: 'legacy_recovery', revision: 2, activeEffectiveVersionId: null,
  globalActiveLegacyVersionId: 'legacy-1', globalActiveLegacyRetired: true, latestEvent: restoredEvent };
const unpublished: PublicationState = { ...active, status: 'unpublished', revision: 0, activeEffectiveVersionId: null, latestEvent: null };
const rollbackRequest: PublicationRollbackRequest = { expectedFingerprint: fingerprint, expectedRevision: 2,
  expectedCurrentVersionId: current.effectiveVersionId, reason, confirmed: true };
const restoreRequest: PublicationRestoreLegacyRequest = { expectedFingerprint: current.fingerprint, expectedRevision: 1,
  legacyVersionId: 'legacy-1', reason, confirmed: true };
const rolledBack: PublicationEvent = { ...currentEvent, id: 'event-3', action: 'rolled_back', revision: 3,
  previousVersionId: current.effectiveVersionId, effectiveVersionId: target.effectiveVersionId, fingerprint, reason };

function installRoutes(state: PublicationState = active, builds: PublicationBuild[] = [target, current]) {
  server.use(http.get(path, () => jsonOk(state)),
    http.get(`${path}/sources`, () => jsonOk({ items: [], offset: 0, hasMore: false })),
    http.get(`${path}/builds`, () => jsonOk({ items: builds, offset: 0, hasMore: false })),
    http.get(`${path}/history`, () => jsonOk({ items: [], offset: 0, hasMore: false })));
}
async function openBuilds(code = 'rge') {
  const user = userEvent.setup();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}>
    <PublicationDashboard networkId={networkId} networkName="Grand Est" networkCode={code} />
  </QueryClientProvider>);
  await user.click(screen.getByRole('button', { name: 'Consulter les publications' }));
  await user.click(await screen.findByRole('button', { name: 'Versions effectives' }));
  await screen.findByText('Versions effectives préparées');
  // Wait for the loaded list, rather than merely the section heading.
  await screen.findAllByText('Source d’origine');
  await screen.findByText('Révision de publication');
  return user;
}
async function openPanel(user: Awaited<ReturnType<typeof openBuilds>>, operation: 'rollback' | 'restore') {
  await user.click(await screen.findByRole('button', { name: operation === 'rollback' ? rollbackLabel : restoreLabel }));
  return screen.getByRole('region', { name: operation === 'rollback' ? 'Retour arrière de publication' : 'Restauration historique' });
}
async function getForm(panel: HTMLElement, operation: 'rollback' | 'restore') {
  return within(panel).findByRole('form', { name: operation === 'rollback' ? 'Confirmation du retour arrière' : 'Confirmation de restauration historique' });
}
async function fill(user: Awaited<ReturnType<typeof openBuilds>>, form: HTMLElement, operation: 'rollback' | 'restore') {
  await user.type(within(form).getByRole('textbox', { name: 'Motif de l’opération' }), reason);
  await user.click(within(form).getByRole('checkbox', { name: operation === 'rollback' ? rollbackConsent : restoreConsent }));
}

beforeAll(() => server.listen());
beforeEach(() => {
  // Existing publication scenarios run with explicitly granted global access.
  const permissions = { canPublish: true, canManageGrants: true, canManageLegacy: true };
  server.use(http.get(`${path}/permissions`, () => jsonOk(permissions)));
});
afterEach(() => { cleanup(); server.resetHandlers(); vi.restoreAllMocks(); });
afterAll(() => server.close());

describe('F2.7.6B — retour arrière et restauration historique', () => {
  it('réactive une ancienne version scellée sans consulter le brouillon, puis relit la vraie projection', async () => {
    installRoutes();
    let state: PublicationState = active;
    let builds = [target, current];
    const readState = vi.fn(() => jsonOk(state));
    const readBuilds = vi.fn(() => jsonOk({ items: builds, offset: 0, hasMore: false }));
    const preflight = vi.fn(() => jsonError(409, 'preparation_blocked', 'Brouillon modifié'));
    const post = vi.spyOn(api, 'post');
    const send = vi.fn(async ({ request }: { request: Request }) => {
      expect(await request.json()).toEqual(rollbackRequest);
      state = { ...active, revision: 3, activeEffectiveVersionId: target.effectiveVersionId, latestEvent: rolledBack };
      builds = [{ ...target, active: true }, { ...current, active: false }];
      return jsonOk(rolledBack, 201);
    });
    server.use(http.get(path, readState), http.get(`${path}/builds`, readBuilds),
      http.get(`${path}/sources/${target.sourceVersionId}/preflight`, preflight), http.post(rollbackPath, send));
    const user = await openBuilds();
    const panel = await openPanel(user, 'rollback');
    const form = await getForm(panel, 'rollback');
    expect(readState.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(within(form).getByText(fingerprint)).toBeInTheDocument();
    expect(within(form).getByText(current.effectiveVersionId)).toBeInTheDocument();
    expect(within(form).getByRole('button', { name: rollbackConfirm })).toBeDisabled();
    expect(post).not.toHaveBeenCalled();
    await fill(user, form, 'rollback');
    await user.click(within(form).getByRole('button', { name: rollbackConfirm }));
    expect(await within(panel).findByText('Retour arrière enregistré')).toBeInTheDocument();
    expect(await within(screen.getByRole('region', { name: 'État de publication' })).findByText(target.effectiveVersionId)).toBeInTheDocument();
    expect(preflight).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('confirme séparément l’impact global et ne confond pas le reçu avec la version historique active', async () => {
    installRoutes(cutover, [current]);
    let state: PublicationState = cutover;
    let builds = [current];
    const preflight = vi.fn(() => jsonError(409, 'preparation_blocked', 'Brouillon modifié'));
    const send = vi.fn(async ({ request }: { request: Request }) => {
      expect(await request.json()).toEqual(restoreRequest);
      state = recovery; builds = [{ ...current, active: false }];
      return jsonOk(restoredEvent, 201);
    });
    server.use(http.get(path, () => jsonOk(state)), http.get(`${path}/builds`, () => jsonOk({ items: builds, offset: 0, hasMore: false })),
      http.get(`${path}/sources/${current.sourceVersionId}/preflight`, preflight), http.post(restorePath, send));
    const user = await openBuilds();
    const panel = await openPanel(user, 'restore');
    const form = await getForm(panel, 'restore');
    expect(within(form).getByText('legacy-1')).toBeInTheDocument();
    expect(within(form).getByText(current.effectiveVersionId)).toBeInTheDocument();
    await fill(user, form, 'restore');
    expect(within(form).getByRole('button', { name: restoreConfirm })).toBeDisabled();
    expect(send).not.toHaveBeenCalled();
    await user.click(within(form).getByRole('checkbox', { name: globalConsent }));
    await user.click(within(form).getByRole('button', { name: restoreConfirm }));
    expect(await within(panel).findByText('Restauration historique enregistrée')).toBeInTheDocument();
    const statePanel = screen.getByRole('region', { name: 'État de publication' });
    expect(await within(statePanel).findByText('Récupération historique')).toBeInTheDocument();
    expect(within(statePanel).getByText('Aucune')).toBeInTheDocument();
    expect(within(statePanel).getByText('legacy-1')).toBeInTheDocument();
    expect(preflight).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['réseau sans publication', unpublished, target],
    ['réseau désactivé', { ...active, enabled: false }, target],
    ['récupération historique', recovery, target],
    ['version active', active, current],
    ['version jamais publiée', active, { ...target, everPublished: false }],
  ] as const)('ne propose pas de retour arrière : %s', async (_label, state, build) => {
    installRoutes(state, [build]);
    const post = vi.spyOn(api, 'post');
    await openBuilds();
    expect(screen.queryByRole('button', { name: rollbackLabel })).not.toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
  });

  it.each([
    ['après révision 1', active, 'rge'],
    ['hors RGE', cutover, 'casas'],
    ['sans retrait historique initial', { ...cutover, latestEvent: { ...cutoverEvent, retiredLegacyVersionId: null } }, 'rge'],
    ['réseau désactivé', { ...cutover, enabled: false }, 'rge'],
    ['déjà en récupération', recovery, 'rge'],
  ] as const)('ne propose pas la restauration historique : %s', async (_label, state, code) => {
    installRoutes(state, [current]);
    await openBuilds(code);
    expect(screen.queryByRole('button', { name: restoreLabel })).not.toBeInTheDocument();
  });

  it('propose la publication progressive de CASAS sans restauration historique globale', async () => {
    installRoutes({ ...unpublished, globalActiveLegacyVersionId: 'legacy-1' }, [{ ...target, everPublished: false }]);
    await openBuilds('casas');
    expect(await screen.findByRole('button', { name: 'Activer la version' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: restoreLabel })).not.toBeInTheDocument();
  });

  it('autorise le retour à une version effective pendant la coexistence historique', async () => {
    installRoutes({ ...active, globalActiveLegacyVersionId: 'legacy-1' });
    await openBuilds();
    expect(await screen.findByRole('button', { name: rollbackLabel })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: restoreLabel })).not.toBeInTheDocument();
  });

  it('refuse la confirmation si la cible de retour est devenue active depuis la sélection', async () => {
    installRoutes();
    let reads = 0;
    server.use(http.get(path, () => jsonOk(++reads === 1 ? active : { ...active, revision: 3, activeEffectiveVersionId: target.effectiveVersionId, latestEvent: rolledBack })));
    const post = vi.spyOn(api, 'post');
    const panel = await openPanel(await openBuilds(), 'rollback');
    expect(await within(panel).findByText(/Opération indisponible/i)).toBeInTheDocument();
    expect(within(panel).queryByRole('button', { name: rollbackConfirm })).not.toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
  });

  it.each([[409, 'rollback_expired'], [409, 'publication_revision_conflict'], [504, 'publication_timeout']] as const)
    ('actualise les lectures après %i %s sans relancer le retour arrière', async (status, code) => {
      installRoutes();
      const readState = vi.fn(() => jsonOk(active));
      const send = vi.fn(() => jsonError(status, code, 'Le retour arrière est impossible.'));
      server.use(http.get(path, readState), http.post(rollbackPath, send));
      const user = await openBuilds();
      const panel = await openPanel(user, 'rollback');
      const form = await getForm(panel, 'rollback');
      await fill(user, form, 'rollback');
      await user.click(within(form).getByRole('button', { name: rollbackConfirm }));
      expect(await within(panel).findByText(/Impossible de confirmer le retour arrière/i)).toBeInTheDocument();
      await waitFor(() => expect(readState.mock.calls.length).toBeGreaterThanOrEqual(3));
      expect(within(panel).queryByRole('button', { name: rollbackConfirm })).not.toBeInTheDocument();
      expect(send).toHaveBeenCalledTimes(1);
    });

  it('n’annonce pas une restauration lorsque le serveur refuse le snapshot historique', async () => {
    installRoutes(cutover, [current]);
    const send = vi.fn(() => jsonError(409, 'legacy_recovery_unsafe', 'Version historique non exploitable.'));
    server.use(http.post(restorePath, send));
    const user = await openBuilds();
    const panel = await openPanel(user, 'restore');
    const form = await getForm(panel, 'restore');
    await fill(user, form, 'restore');
    await user.click(within(form).getByRole('checkbox', { name: globalConsent }));
    await user.click(within(form).getByRole('button', { name: restoreConfirm }));
    expect(await within(panel).findByText(/Impossible de confirmer la restauration historique/i)).toBeInTheDocument();
    expect(within(panel).queryByRole('button', { name: restoreConfirm })).not.toBeInTheDocument();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('refuse un reçu de restauration qui confond version effective et version historique', async () => {
    installRoutes(cutover, [current]);
    server.use(http.post(restorePath, () => jsonOk({ ...restoredEvent, effectiveVersionId: 'legacy-1' }, 201)));
    const user = await openBuilds();
    const panel = await openPanel(user, 'restore');
    const form = await getForm(panel, 'restore');
    await fill(user, form, 'restore');
    await user.click(within(form).getByRole('checkbox', { name: globalConsent }));
    await user.click(within(form).getByRole('button', { name: restoreConfirm }));
    expect(await within(panel).findByText(/Impossible de confirmer la restauration historique/i)).toBeInTheDocument();
    expect(within(panel).queryByText('Restauration historique enregistrée')).not.toBeInTheDocument();
  });

  it('empêche une double demande de retour arrière', async () => {
    installRoutes();
    let complete!: (response: Response) => void;
    const pending = new Promise<Response>((resolve) => { complete = resolve; });
    const send = vi.fn(() => pending);
    server.use(http.post(rollbackPath, send));
    const user = await openBuilds();
    const panel = await openPanel(user, 'rollback');
    const form = await getForm(panel, 'rollback');
    try {
      await fill(user, form, 'rollback');
      await user.dblClick(within(form).getByRole('button', { name: rollbackConfirm }));
      await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
      expect(within(form).getByRole('button', { name: rollbackConfirm })).toBeDisabled();
    } finally { complete(jsonOk(rolledBack, 201)); }
    expect(await within(panel).findByText('Retour arrière enregistré')).toBeInTheDocument();
    expect(send).toHaveBeenCalledTimes(1);
  });
});
