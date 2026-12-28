import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { PublicationDashboard } from '@/features/networks/publication-dashboard';
import { PublicationSourceReview } from '@/features/networks/publication-source-review';
import type { PublicationSource, PublicationSourceDetail } from '@/features/networks/publication-api';
import { API, http, jsonError, jsonOk } from '@/test/msw/http';
import { server } from '@/test/msw/server';

const networkId = 'network-rge';
const versionId = 'source-1';
const path = `${API}/admin/networks/${networkId}/publications`;
const detailPath = `${path}/sources/${versionId}`;
const timestamp = '2026-12-28T09:00:00Z';

const source: PublicationSource = {
  networkId, versionId, checksum: 'source-checksum',
  feedVersion: '20261201', publisher: 'Grand Est', startDate: '20261201', endDate: '20271231',
  createdAt: timestamp, reviewStatus: 'unverified', reviewedBy: null, reviewReason: null, reviewedAt: null,
};
const detail: PublicationSourceDetail = { ...source, kind: 'official', active: false };
const reviewed: PublicationSourceDetail = {
  ...detail, reviewStatus: 'approved', reviewedBy: 'admin-1',
  reviewReason: 'Origine vérifiée', reviewedAt: timestamp,
};

function queryClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

function installDetail(value: PublicationSourceDetail = detail) {
  server.use(http.get(detailPath, () => jsonOk(value)));
}

function renderReview() {
  const onCancel = vi.fn();
  const onReviewed = vi.fn();
  render(<QueryClientProvider client={queryClient()}>
    <PublicationSourceReview source={source} onCancel={onCancel} onReviewed={onReviewed} />
  </QueryClientProvider>);
  return { onCancel, onReviewed };
}

async function startReview() {
  const user = userEvent.setup();
  const callbacks = renderReview();
  await screen.findByText('Somme de contrôle consultée');
  return { user, ...callbacks };
}

const save = () => screen.getByRole('button', { name: 'Enregistrer la classification' });
const official = () => screen.getByRole('radio', { name: /Source officielle vérifiée/ });
const testChoice = () => screen.getByRole('radio', { name: /Archive de test/ });
const reason = () => screen.getByLabelText('Motif de classification');
const confirm = () => screen.getByRole('checkbox', { name: 'Je confirme cette classification définitive.' });

async function fill(user: ReturnType<typeof userEvent.setup>, status: 'approved' | 'test' = 'approved') {
  await user.click(status === 'approved' ? official() : testChoice());
  await user.type(reason(), 'Origine vérifiée');
  await user.click(confirm());
}

beforeAll(() => server.listen());
beforeEach(() => {
  // Existing publication scenarios run with explicitly granted global access.
  const permissions = { canPublish: true, canManageGrants: true, canManageLegacy: true };
  server.use(http.get(`${path}/permissions`, () => jsonOk(permissions)));
});
afterEach(() => {
  cleanup();
  server.resetHandlers();
  vi.restoreAllMocks();
});
afterAll(() => server.close());

describe('PublicationSourceReview', () => {
  it('ne présélectionne aucun statut et exige une confirmation explicite', async () => {
    installDetail();
    const { user } = await startReview();
    expect(official()).not.toBeChecked();
    expect(testChoice()).not.toBeChecked();
    expect(save()).toBeDisabled();
    await user.click(official());
    expect(save()).toBeDisabled();
    await user.type(reason(), 'Origine vérifiée');
    expect(save()).toBeDisabled();
    await user.click(confirm());
    expect(save()).toBeEnabled();
  });

  it('enregistre uniquement la classification et la somme consultées', async () => {
    installDetail();
    const post = vi.fn(async ({ request }: { request: Request }) => {
      expect(await request.json()).toEqual({
        expectedChecksum: 'source-checksum', status: 'approved', reason: 'Origine vérifiée',
      });
      return jsonOk(reviewed, 201);
    });
    server.use(http.post(`${detailPath}/review`, post));
    const { user, onReviewed } = await startReview();
    await user.click(official());
    await user.type(reason(), '  Origine vérifiée  ');
    await user.click(confirm());
    await user.click(save());
    await waitFor(() => expect(onReviewed).toHaveBeenCalledTimes(1));
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('peut classer définitivement une archive comme test', async () => {
    installDetail();
    const post = vi.fn(async ({ request }: { request: Request }) => {
      expect(await request.json()).toEqual({
        expectedChecksum: 'source-checksum', status: 'test', reason: 'Origine vérifiée',
      });
      return jsonOk({ ...reviewed, reviewStatus: 'test' }, 201);
    });
    server.use(http.post(`${detailPath}/review`, post));
    const { user, onReviewed } = await startReview();
    await fill(user, 'test');
    await user.click(save());
    await waitFor(() => expect(onReviewed).toHaveBeenCalledTimes(1));
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('refuse les motifs vides, composés d’espaces ou trop longs', async () => {
    installDetail();
    const { user } = await startReview();
    await user.click(official());
    await user.click(confirm());
    expect(save()).toBeDisabled();
    fireEvent.change(reason(), { target: { value: '   ' } });
    await user.click(confirm());
    expect(save()).toBeDisabled();
    fireEvent.change(reason(), { target: { value: 'a'.repeat(501) } });
    await user.click(confirm());
    expect(save()).toBeDisabled();
    expect(screen.getByText('501 / 500')).toBeInTheDocument();
  });

  it('annule la confirmation après toute modification du choix ou du motif', async () => {
    installDetail();
    const { user } = await startReview();
    await fill(user);
    expect(save()).toBeEnabled();
    await user.type(reason(), ' complément');
    expect(confirm()).not.toBeChecked();
    expect(save()).toBeDisabled();
    await user.click(confirm());
    await user.click(testChoice());
    expect(confirm()).not.toBeChecked();
    expect(save()).toBeDisabled();
  });

  it('empêche la double soumission pendant l’enregistrement', async () => {
    installDetail();
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => { finish = resolve; });
    const post = vi.fn(async () => { await pending; return jsonOk(reviewed, 201); });
    server.use(http.post(`${detailPath}/review`, post));
    const { user, onReviewed } = await startReview();
    await fill(user);
    await user.dblClick(save());
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect(screen.getByRole('button', { name: 'Enregistrement…' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Annuler' })).toBeDisabled();
    finish();
    await waitFor(() => expect(onReviewed).toHaveBeenCalledTimes(1));
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('interdit une source déjà classifiée depuis le dernier chargement', async () => {
    installDetail(reviewed);
    renderReview();
    expect(await screen.findByText(/Cette source a déjà été classifiée/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Enregistrer la classification' })).not.toBeInTheDocument();
  });

  it('interdit la classification d’une source active', async () => {
    installDetail({ ...detail, active: true });
    renderReview();
    expect(await screen.findByText('Une source active ne peut pas être classifiée.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Enregistrer la classification' })).not.toBeInTheDocument();
  });

  it('refuse une somme de contrôle différente de la liste', async () => {
    installDetail({ ...detail, checksum: 'different-checksum' });
    renderReview();
    expect(await screen.findByText(/La somme de contrôle a changé/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Enregistrer la classification' })).not.toBeInTheDocument();
  });

  it('rejette un détail issu d’un autre réseau ou d’une autre version', async () => {
    installDetail({ ...detail, versionId: 'other-version' });
    renderReview();
    expect(await screen.findByText('Impossible de vérifier l’état actuel de la source.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Enregistrer la classification' })).not.toBeInTheDocument();
  });

  it('recharge un détail initialement indisponible', async () => {
    server.use(http.get(detailPath, () => jsonError(500, 'internal', 'Erreur')));
    const user = userEvent.setup();
    renderReview();
    expect(await screen.findByText('Impossible de vérifier l’état actuel de la source.')).toBeInTheDocument();
    installDetail();
    await user.click(screen.getByRole('button', { name: 'Recharger le statut' }));
    expect(await screen.findByText('Somme de contrôle consultée')).toBeInTheDocument();
    expect(save()).toBeDisabled();
  });

  it('ne relance pas une classification en conflit et constate le statut réel', async () => {
    let current = detail;
    server.use(http.get(detailPath, () => jsonOk(current)));
    const post = vi.fn(() => {
      current = reviewed;
      return jsonError(409, 'source_already_reviewed', 'Déjà classifiée');
    });
    server.use(http.post(`${detailPath}/review`, post));
    const { user, onReviewed } = await startReview();
    await fill(user);
    await user.click(save());
    expect(await screen.findByText(/La classification a changé/)).toBeInTheDocument();
    expect(await screen.findByText(/Cette source a déjà été classifiée/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Enregistrer la classification' })).not.toBeInTheDocument();
    expect(post).toHaveBeenCalledTimes(1);
    expect(onReviewed).not.toHaveBeenCalled();
  });

  it('après un échec incertain exige un rechargement et une nouvelle confirmation', async () => {
    installDetail();
    const post = vi.fn(() => jsonError(504, 'publication_timeout', 'Délai dépassé'));
    server.use(http.post(`${detailPath}/review`, post));
    const { user, onReviewed } = await startReview();
    await fill(user);
    await user.click(save());
    expect(await screen.findByText(/Impossible de confirmer la classification/)).toBeInTheDocument();
    expect(save()).toBeDisabled();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Recharger le statut' })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'Recharger le statut' }));
    await waitFor(() => expect(confirm()).toBeEnabled());
    expect(confirm()).not.toBeChecked();
    expect(save()).toBeDisabled();
    expect(post).toHaveBeenCalledTimes(1);
    expect(onReviewed).not.toHaveBeenCalled();
  });

  it('refuse un reçu qui ne correspond pas à la demande', async () => {
    installDetail();
    server.use(http.post(`${detailPath}/review`, () => jsonOk({ ...reviewed, networkId: 'network-casas' }, 201)));
    const { user, onReviewed } = await startReview();
    await fill(user);
    await user.click(save());
    expect(await screen.findByText(/Impossible de confirmer la classification/)).toBeInTheDocument();
    expect(onReviewed).not.toHaveBeenCalled();
  });

  it('annule sans envoyer de classification', async () => {
    installDetail();
    const post = vi.fn(() => jsonOk(reviewed, 201));
    server.use(http.post(`${detailPath}/review`, post));
    const { user, onCancel } = await startReview();
    await fill(user);
    await user.click(screen.getByRole('button', { name: 'Annuler' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(post).not.toHaveBeenCalled();
  });

  it('intègre le formulaire, recharge la liste après succès et masque le bouton', async () => {
    let classified = false;
    const reads = vi.fn(() => jsonOk({
      items: [classified ? { ...source, ...reviewed } : source], offset: 0, hasMore: false,
    }));
    server.use(
      http.get(path, () => jsonOk({
        networkId, enabled: true, timezone: 'Europe/Paris', status: 'unpublished', revision: 0,
        activeEffectiveVersionId: null, globalActiveLegacyVersionId: 'legacy',
        globalActiveLegacyRetired: false, latestEvent: null,
      })),
      http.get(`${path}/sources`, reads),
      http.get(detailPath, () => jsonOk(classified ? reviewed : detail)),
      http.post(`${detailPath}/review`, () => { classified = true; return jsonOk(reviewed, 201); }),
    );
    const user = userEvent.setup();
    render(<QueryClientProvider client={queryClient()}>
      <PublicationDashboard networkId={networkId} networkName="Grand Est" />
    </QueryClientProvider>);
    await user.click(screen.getByRole('button', { name: 'Consulter les publications' }));
    await user.click(await screen.findByRole('button', { name: 'Classifier la source' }));
    await screen.findByText('Somme de contrôle consultée');
    await fill(user);
    await user.click(save());
    expect(await screen.findByText('Classification enregistrée.')).toBeInTheDocument();
    expect(await screen.findByText('Vérifiée')).toBeInTheDocument();
    expect(reads).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('button', { name: 'Classifier la source' })).not.toBeInTheDocument();
    expect(screen.queryByRole('form', { name: 'Classification de la source' })).not.toBeInTheDocument();
  });
});
