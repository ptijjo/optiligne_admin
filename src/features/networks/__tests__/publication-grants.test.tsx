import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { api } from '@/api/client';
import { PublicationDashboard } from '@/features/networks/publication-dashboard';
import { API, http, jsonError, jsonOk } from '@/test/msw/http';
import { server } from '@/test/msw/server';

const networkId = 'network-rge';
const path = `${API}/admin/networks/${networkId}/publications`;
const grantsPath = `${path}/grants`;
const publisher = { canPublish: true, canManageGrants: false, canManageLegacy: false };
const superadmin = { canPublish: true, canManageGrants: true, canManageLegacy: true };
const denied = { canPublish: false, canManageGrants: false, canManageLegacy: false };
const granted = { adminUserId: 'publisher-1', email: 'publisher@example.invalid' };
const candidate = { adminUserId: 'candidate-2', email: 'candidate@example.invalid' };
const grantReason = 'Délégation opérationnelle';
const revokeReason = 'Fin de la délégation';
const manageLabel = 'Gérer les habilitations';
const grantLabel = 'Attribuer une habilitation';
const grantFormLabel = 'Attribution d’une habilitation';
const revokeFormLabel = 'Révocation d’une habilitation';
const grantConfirm = 'Je confirme l’attribution de ce droit.';
const revokeConfirm = 'Je confirme la révocation de ce droit.';
const state = {
  networkId, enabled: true, timezone: 'Europe/Paris', status: 'unpublished',
  revision: 0, activeEffectiveVersionId: null, globalActiveLegacyVersionId: null,
  globalActiveLegacyRetired: false, latestEvent: null,
};
const page = (items: unknown[], offset = 0, hasMore = false) => jsonOk({ items, offset, hasMore });
const receipt = (action: 'granted' | 'revoked', target: string, reason: string) => ({
  id: 'grant-event-1', networkId, adminUserId: target, action,
  requestedBy: 'superadmin-1', reason,
});

function installRoutes(permissions = superadmin) {
  const reads = vi.fn(() => page([granted]));
  server.use(
    http.get(`${path}/permissions`, () => jsonOk(permissions)),
    http.get(path, () => jsonOk(state)),
    http.get(`${path}/sources`, () => page([])),
    http.get(`${path}/builds`, () => page([])),
    http.get(`${path}/history`, () => page([])),
    http.get(grantsPath, reads),
  );
  return reads;
}
async function openDashboard() {
  const user = userEvent.setup();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}>
    <PublicationDashboard networkId={networkId} networkName="Grand Est" networkCode="rge" />
  </QueryClientProvider>);
  await user.click(screen.getByRole('button', { name: 'Consulter les publications' }));
  return user;
}
async function openGrants() {
  const user = await openDashboard();
  await user.click(await screen.findByRole('button', { name: manageLabel }));
  const panel = await screen.findByRole('region', { name: 'Habilitations de publication' });
  return { user, panel };
}
async function grantForm(user: Awaited<ReturnType<typeof openDashboard>>, panel: HTMLElement) {
  await user.click(await within(panel).findByRole('button', { name: grantLabel }));
  return within(panel).findByRole('form', { name: grantFormLabel });
}
async function fillGrant(user: Awaited<ReturnType<typeof openDashboard>>, form: HTMLElement) {
  await user.type(within(form).getByRole('textbox', { name: 'Identifiant du compte' }), candidate.adminUserId);
  await user.type(within(form).getByRole('textbox', { name: 'Motif de l’attribution' }), grantReason);
  await user.click(within(form).getByRole('checkbox', { name: grantConfirm }));
}
async function revokeForm(user: Awaited<ReturnType<typeof openDashboard>>, panel: HTMLElement) {
  const row = await within(panel).findByRole('listitem', { name: granted.adminUserId });
  await user.click(within(row).getByRole('button', { name: 'Révoquer' }));
  return within(panel).findByRole('form', { name: revokeFormLabel });
}

beforeAll(() => server.listen());
afterEach(() => { cleanup(); server.resetHandlers(); vi.restoreAllMocks(); });
afterAll(() => server.close());

describe('F2.7.8c — gestion des habilitations de publication', () => {
  it('ne propose pas la gestion ni la liste des droits à un publisher', async () => {
    const reads = installRoutes(publisher);
    await openDashboard();
    await screen.findByText('Aucune source GTFS pour ce réseau.');
    expect(screen.queryByRole('button', { name: manageLabel })).not.toBeInTheDocument();
    expect(reads).not.toHaveBeenCalled();
  });

  it('ne charge pas les habilitations pour un exploitant sans accès', async () => {
    const reads = installRoutes(denied);
    await openDashboard();
    expect(await screen.findByText('Accès aux publications refusé.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: manageLabel })).not.toBeInTheDocument();
    expect(reads).not.toHaveBeenCalled();
  });

  it('ouvre la liste uniquement à la demande du superadmin', async () => {
    const reads = installRoutes();
    const user = await openDashboard();
    const manage = await screen.findByRole('button', { name: manageLabel });
    expect(reads).not.toHaveBeenCalled();
    await user.click(manage);
    const panel = await screen.findByRole('region', { name: 'Habilitations de publication' });
    expect(await within(panel).findByText(granted.email)).toBeInTheDocument();
    expect(within(panel).getByText(granted.adminUserId)).toBeInTheDocument();
    expect(within(panel).getByText('Compte habilité sur ce réseau')).toBeInTheDocument();
    expect(within(panel).getByRole('listitem', { name: granted.adminUserId }))
      .toHaveClass('border-l-4', 'border-l-primary');
    expect(reads).toHaveBeenCalledTimes(1);
    expect(within(panel).queryByRole('combobox', { name: /rôle/i })).not.toBeInTheDocument();
    expect(within(panel).queryByRole('button', { name: /attribuer.*superadmin/i })).not.toBeInTheDocument();
  });

  it('pagine la liste avec les offsets attendus et revient à la première page', async () => {
    installRoutes();
    const offsets: string[] = [];
    server.use(http.get(grantsPath, ({ request }) => {
      const offset = new URL(request.url).searchParams.get('offset') ?? '';
      offsets.push(offset);
      return offset === '50' ? page([candidate], 50) : page([granted], 0, true);
    }));
    const { user, panel } = await openGrants();
    expect(await within(panel).findByText(granted.email)).toBeInTheDocument();
    await user.click(within(panel).getByRole('button', { name: 'Suivant' }));
    expect(await within(panel).findByText(candidate.email)).toBeInTheDocument();
    expect(within(panel).queryByText(granted.email)).not.toBeInTheDocument();
    await user.click(within(panel).getByRole('button', { name: 'Précédent' }));
    expect(await within(panel).findByText(granted.email)).toBeInTheDocument();
    await waitFor(() => expect(offsets).toEqual(['0', '50', '0']));
  });

  it.each([
    { items: [granted], offset: 50, hasMore: false },
    { items: [{ adminUserId: '', email: granted.email }], offset: 0, hasMore: false },
    { items: [granted, granted], offset: 0, hasMore: false },
  ])('refuse une liste incohérente sans proposer de mutation : %j', async (data) => {
    installRoutes();
    server.use(http.get(grantsPath, () => jsonOk(data)));
    const { panel } = await openGrants();
    expect(await within(panel).findByText('Impossible de charger les habilitations.')).toBeInTheDocument();
    expect(within(panel).queryByRole('button', { name: 'Révoquer' })).not.toBeInTheDocument();
    expect(within(panel).queryByRole('button', { name: grantLabel })).not.toBeInTheDocument();
  });

  it('exige un identifiant valide, un motif et une confirmation non présélectionnée', async () => {
    installRoutes();
    const post = vi.spyOn(api, 'post');
    const { user, panel } = await openGrants();
    const form = await grantForm(user, panel);
    const account = within(form).getByRole('textbox', { name: 'Identifiant du compte' });
    const reason = within(form).getByRole('textbox', { name: 'Motif de l’attribution' });
    const confirmation = within(form).getByRole('checkbox', { name: grantConfirm });
    const submit = within(form).getByRole('button', { name: 'Confirmer l’attribution' });
    expect(confirmation).not.toBeChecked();
    expect(submit).toBeDisabled();
    fireEvent.change(account, { target: { value: 'x'.repeat(33) } });
    fireEvent.change(reason, { target: { value: grantReason } });
    await user.click(confirmation);
    expect(submit).toBeDisabled();
    fireEvent.change(account, { target: { value: candidate.adminUserId } });
    expect(confirmation).not.toBeChecked();
    fireEvent.change(reason, { target: { value: '   ' } });
    await user.click(confirmation);
    expect(submit).toBeDisabled();
    fireEvent.change(reason, { target: { value: 'x'.repeat(501) } });
    await user.click(confirmation);
    expect(submit).toBeDisabled();
    fireEvent.change(reason, { target: { value: grantReason } });
    expect(confirmation).not.toBeChecked();
    await user.click(confirmation);
    expect(submit).toBeEnabled();
    expect(post).not.toHaveBeenCalled();
  });

  it('garde la confirmation et les actions lisibles sur mobile', async () => {
    installRoutes();
    const { user, panel } = await openGrants();
    const form = await grantForm(user, panel);
    expect(form).toHaveClass('p-4');
    expect(within(form).getByRole('checkbox', { name: grantConfirm }).parentElement)
      .toHaveClass('items-start');
    expect(within(form).getByRole('button', { name: 'Confirmer l’attribution' }))
      .toHaveClass('w-full', 'sm:w-auto');
  });

  it('attribue uniquement le droit réseau demandé, puis relit la liste', async () => {
    installRoutes();
    let items = [granted];
    const reads = vi.fn(() => page(items));
    const post = vi.fn(async ({ request }: { request: Request }) => {
      expect(await request.json()).toEqual({ adminUserId: candidate.adminUserId, reason: grantReason });
      items = [granted, candidate];
      return jsonOk(receipt('granted', candidate.adminUserId, grantReason), 201);
    });
    server.use(http.get(grantsPath, reads), http.post(grantsPath, post));
    const send = vi.spyOn(api, 'post');
    const { user, panel } = await openGrants();
    const form = await grantForm(user, panel);
    await fillGrant(user, form);
    await user.click(within(form).getByRole('button', { name: 'Confirmer l’attribution' }));
    expect(await within(panel).findByText(candidate.email)).toBeInTheDocument();
    expect(within(panel).getByText('Habilitation attribuée.')).toBeInTheDocument();
    expect(reads).toHaveBeenCalledTimes(2);
    expect(post).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('révoque seulement le compte confirmé et exige un motif', async () => {
    installRoutes();
    let items = [granted, candidate];
    const reads = vi.fn(() => page(items));
    const post = vi.fn(async ({ request }: { request: Request }) => {
      expect(await request.json()).toEqual({ reason: revokeReason });
      items = [candidate];
      return jsonOk(receipt('revoked', granted.adminUserId, revokeReason));
    });
    server.use(http.get(grantsPath, reads), http.post(`${grantsPath}/${granted.adminUserId}/revoke`, post));
    const send = vi.spyOn(api, 'post');
    const { user, panel } = await openGrants();
    const form = await revokeForm(user, panel);
    expect(within(form).getByText(granted.adminUserId)).toBeInTheDocument();
    const submit = within(form).getByRole('button', { name: 'Confirmer la révocation' });
    expect(submit).toBeDisabled();
    await user.type(within(form).getByRole('textbox', { name: 'Motif de la révocation' }), revokeReason);
    expect(submit).toBeDisabled();
    await user.click(within(form).getByRole('checkbox', { name: revokeConfirm }));
    await user.click(submit);
    await waitFor(() => expect(within(panel).queryByText(granted.email)).not.toBeInTheDocument());
    expect(within(panel).getByText(candidate.email)).toBeInTheDocument();
    expect(within(panel).getByText('Habilitation révoquée.')).toBeInTheDocument();
    expect(post).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledTimes(1);
    expect(reads).toHaveBeenCalledTimes(2);
  });

  it('ne réémet pas le POST lors d’une double soumission', async () => {
    installRoutes();
    let release!: () => void;
    const pending = new Promise<void>((resolve) => { release = resolve; });
    const post = vi.fn(async () => { await pending; return jsonOk(receipt('granted', candidate.adminUserId, grantReason), 201); });
    server.use(http.post(grantsPath, post));
    const { user, panel } = await openGrants();
    const form = await grantForm(user, panel);
    await fillGrant(user, form);
    try {
      fireEvent.submit(form);
      fireEvent.submit(form);
      await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
      expect(within(form).getByRole('button', { name: 'Confirmer l’attribution' })).toBeDisabled();
    } finally { release(); }
    await within(panel).findByText('Habilitation attribuée.');
    expect(post).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['conflit', () => jsonError(409, 'publication_grant_conflict', 'Conflit')],
    ['reçu incorrect', () => jsonOk({ ...receipt('granted', candidate.adminUserId, grantReason), networkId: 'other-network' }, 201)],
  ] as const)('relit la liste sans annoncer un succès ni relancer la mutation : %s', async (_title, response) => {
    const reads = installRoutes();
    const post = vi.fn(response);
    server.use(http.post(grantsPath, post));
    const { user, panel } = await openGrants();
    const form = await grantForm(user, panel);
    await fillGrant(user, form);
    await user.click(within(form).getByRole('button', { name: 'Confirmer l’attribution' }));
    expect(await within(panel).findByText(/Impossible de confirmer la modification/)).toBeInTheDocument();
    await waitFor(() => expect(reads).toHaveBeenCalledTimes(2));
    expect(within(panel).queryByText('Habilitation attribuée.')).not.toBeInTheDocument();
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('bloque la gestion après un 403 sur une opération', async () => {
    installRoutes();
    const post = vi.fn(() => {
      server.use(http.get(`${path}/permissions`, () => jsonOk(publisher)));
      return jsonError(403, 'publication_forbidden', 'Accès révoqué');
    });
    server.use(http.post(grantsPath, post));
    const { user, panel } = await openGrants();
    const form = await grantForm(user, panel);
    await fillGrant(user, form);
    await user.click(within(form).getByRole('button', { name: 'Confirmer l’attribution' }));
    expect(await screen.findByText('Accès aux publications refusé.')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Habilitations de publication' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: manageLabel })).not.toBeInTheDocument();
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('ferme le formulaire de gestion si le droit global disparaît pendant une actualisation', async () => {
    installRoutes();
    const send = vi.spyOn(api, 'post');
    const { user, panel } = await openGrants();
    const form = await grantForm(user, panel);
    await fillGrant(user, form);
    server.use(http.get(`${path}/permissions`, () => jsonOk(publisher)));
    await user.click(screen.getByRole('button', { name: 'Actualiser les habilitations' }));
    await screen.findByText('Aucune source GTFS pour ce réseau.');
    expect(screen.queryByRole('button', { name: manageLabel })).not.toBeInTheDocument();
    expect(screen.queryByRole('form', { name: grantFormLabel })).not.toBeInTheDocument();
    expect(send).not.toHaveBeenCalled();
  });
});
