import { NetworkList } from '@/features/networks/network-list';

import { API, http, jsonOk } from '@/test/msw/http';
import { server } from '@/test/msw/server';
import * as reconciliationApi from '@/features/networks/reconciliation-api';
import * as networkApi from '@/features/networks/api';
import { ApiError } from '@/api/errors';

import {
    QueryClient,
    QueryClientProvider,
} from '@tanstack/react-query';

import {
    cleanup,
    render,
    screen,
} from '@testing-library/react';

import userEvent from '@testing-library/user-event';

import {
    afterAll,
    afterEach,
    beforeAll,
    describe,
    expect,
    it,
    vi,
} from 'vitest';

const networkData = [
    {
        id: 'network-casas',
        code: 'casas',
        name: 'CASAS',
        timezone: 'Europe/Paris',
        enabled: true,
        version_count: 1,
        active_version_id: null,
    },
    {
        id: 'network-forbus',
        code: 'forbus',
        name: 'Forbus',
        timezone: 'Europe/Paris',
        enabled: true,
        version_count: 1,
        active_version_id: null,
    },
];

const casasVersion = {
    id: 'casas-v1',
    network_id: 'network-casas',
    feed_version: '20260101',
    publisher: 'CASAS',
    start_date: '20260101',
    end_date: '20261231',
    active: false,
    created_at: '2026-01-01T10:00:00Z',
    route_count: 13,
    trip_count: 765,
    stop_count: 347,
    stop_time_count: 9908,
    shape_count: 62,
};

const forbusVersion = {
    ...casasVersion,
    id: 'forbus-v1',
    network_id: 'network-forbus',
    feed_version: '20260201',
    publisher: 'Forbus',
    route_count: 32,
    trip_count: 589,
    stop_count: 886,
    stop_time_count: 14185,
    shape_count: 0,
};

function renderNetworkList() {
    const client = new QueryClient({
        defaultOptions: {
            queries: { retry: false },
        },
    });

    return render(
        <QueryClientProvider client={client}>
            <NetworkList />
        </QueryClientProvider>,
    );
}

// The publication dashboard has its own existing security boundary. These
// tests exercise the separate network draft and import capability checks.
vi.mock('@/features/networks/publication-dashboard', () => ({
    PublicationDashboard: () => null,
}));

const editorRights = {
    canRead: true,
    canEdit: true,
    canPublish: false,
    canManageEditorGrants: false,
};
const publisherRights = {
    canRead: true,
    canEdit: false,
    canPublish: true,
    canManageEditorGrants: false,
};
const noRights = {
    canRead: false,
    canEdit: false,
    canPublish: false,
    canManageEditorGrants: false,
};

const existingJob = {
    id: 'existing-job',
    network_id: 'network-casas',
    requested_by: 'admin-1',
    archive_name: 'ancien.zip',
    archive_bytes: 1024,
    status: 'failed',
    version_id: null,
    created_new: null,
    error_code: '',
    attempts: 1,
    created_at: '2026-12-27T01:00:00Z',
    started_at: null,
    finished_at: '2026-12-27T01:00:02Z',
};

const base = API + '/admin/networks';
const casas = base + '/network-casas';
const forbus = base + '/network-forbus';

function setup() {
    const versions = vi.fn(() => jsonOk([casasVersion]));
    const imports = vi.fn(() => jsonOk([existingJob]));
    const upload = vi.spyOn(networkApi, 'uploadNetworkArchive').mockResolvedValue({
        ...existingJob,
        id: 'new-job',
        archive_name: 'nouveau.zip',
        status: 'pending',
    });
    server.use(
        http.get(base, () => jsonOk(networkData)),
        http.get(casas + '/versions', versions),
        http.get(casas + '/imports', imports),
        http.get(forbus + '/versions', () => jsonOk([forbusVersion])),
        http.get(forbus + '/imports', () => jsonOk([])),
    );
    return { versions, imports, upload };
}

beforeAll(() => server.listen());
afterEach(() => {
    cleanup();
    server.resetHandlers();
    vi.restoreAllMocks();
});
afterAll(() => server.close());


const report: reconciliationApi.ReconciliationRun = {
    id: 'report-1', networkId: 'network-casas', targetVersionId: 'casas-v1',
    requestedBy: 'admin-1', createdAt: '2026-12-27T15:00:00Z',
    total: 1, preserved: 0, integrated: 0, conflicts: 1, orphaned: 0,
    noCorrection: 0, unresolved: 1, appliedAt: null, appliedBy: null,
};
const item: reconciliationApi.ReconciliationItem = {
    id: 'item-1', stopId: 'casas:S1', stopName: 'VALMONT Gare SNCF 1',
    baseVersionId: 'old-version', overrideRevision: 2, status: 'conflict',
    base: { lat: 49, lon: 6 }, desired: { lat: 49.1, lon: 6.1 },
    incoming: { lat: 49.2, lon: 6.2 }, effective: null, decision: null, newOverrideId: null,
};
function setupReports(initial = editorRights, run = report) {
    setup();
    let rights = initial;
    server.use(http.get(casas + '/permissions', () => jsonOk(rights)));
    const list = vi.spyOn(reconciliationApi, 'listReconciliations').mockResolvedValue({ items: [run], offset: 0, hasMore: false });
    const details = vi.spyOn(reconciliationApi, 'getReconciliationDetails').mockResolvedValue({ run, items: [item], offset: 0, hasMore: false });
    const create = vi.spyOn(reconciliationApi, 'createReconciliation').mockResolvedValue(run);
    return { list, details, create, setRights: (next: typeof editorRights) => { rights = next; } };
}
async function openReports(user: ReturnType<typeof userEvent.setup>) {
    await user.click(await screen.findByRole('button', { name: /^Réconcilier les corrections$/ }));
    await screen.findByText('Corrections conservées');
}
async function openDetails(user: ReturnType<typeof userEvent.setup>) {
    await user.click(await screen.findByRole('button', { name: 'Consulter les corrections' }));
    await screen.findByText('VALMONT Gare SNCF 1');
}
function noCommands() {
    expect(screen.queryByRole('button', { name: 'Générer un rapport' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Enregistrer la décision' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Préparer l’application' })).not.toBeInTheDocument();
}
describe('Habilitations réseau — réconciliations', () => {
    it('un publisher consulte les rapports et détails sans commandes', async () => {
        setupReports(publisherRights);
        const user = userEvent.setup();
        renderNetworkList();
        await openReports(user);
        await openDetails(user);
        expect(screen.queryByLabelText('Décision')).not.toBeInTheDocument();
        noCommands();
    });
    it('un publisher ne peut pas préparer une application', async () => {
        setupReports(publisherRights, { ...report, unresolved: 0 });
        const user = userEvent.setup();
        renderNetworkList();
        await openReports(user);
        expect(screen.queryByRole('button', { name: 'Préparer l’application' })).not.toBeInTheDocument();
    });
    it('un éditeur dispose des commandes sur une version inactive', async () => {
        setupReports();
        const user = userEvent.setup();
        renderNetworkList();
        await openReports(user);
        await openDetails(user);
        expect(screen.getByRole('button', { name: 'Générer un rapport' })).toBeEnabled();
        expect(screen.getByLabelText('Décision')).toBeEnabled();
    });
    it('un compte sans droit ne charge aucun rapport', async () => {
        const { list, details } = setupReports(noRights);
        renderNetworkList();
        await screen.findByText('Accès au réseau refusé.');
        expect(screen.queryByRole('button', { name: /^Réconcilier les corrections$/ })).not.toBeInTheDocument();
        expect(list).not.toHaveBeenCalled();
        expect(details).not.toHaveBeenCalled();
    });
    it('efface une décision temporaire après révocation des droits', async () => {
        const { setRights } = setupReports();
        const user = userEvent.setup();
        renderNetworkList();
        await openReports(user);
        await openDetails(user);
        await user.selectOptions(screen.getByLabelText('Décision'), screen.getByRole('option', { name: 'Conserver ma correction' }));
        setRights(publisherRights);
        await user.click(screen.getByRole('button', { name: 'Actualiser les droits du réseau' }));
        await screen.findByText('Consultation uniquement');
        if (!screen.queryByText('Corrections conservées')) await openReports(user);
        if (!screen.queryByText('VALMONT Gare SNCF 1')) await openDetails(user);
        expect(screen.queryByLabelText('Décision')).not.toBeInTheDocument();
        setRights(editorRights);
        await user.click(screen.getByRole('button', { name: 'Actualiser les droits du réseau' }));
        await screen.findByText('Édition autorisée');
        if (!screen.queryByText('Corrections conservées')) await openReports(user);
        if (!screen.queryByText('VALMONT Gare SNCF 1')) await openDetails(user);
        expect(screen.getByLabelText('Décision')).toHaveValue('');
    });
    it('exige une nouvelle préparation et confirmation après restauration des droits', async () => {
        const resolved = { ...report, unresolved: 0 };
        const { details, setRights } = setupReports(editorRights, resolved);
        const decision: reconciliationApi.ReconciliationItem = {
            ...item,
            decision: {
                id: 'decision-1', revision: 2, action: 'keep_manual',
                selectedValue: item.desired, requestedBy: 'admin-1',
            },
        };
        details.mockResolvedValue({ run: resolved, items: [decision], offset: 0, hasMore: false });
        const apply = vi.spyOn(reconciliationApi, 'applyReconciliationRun').mockResolvedValue({
            runId: resolved.id, networkId: resolved.networkId, requestedBy: 'admin-1',
            appliedAt: '2026-12-27T16:00:00Z',
        });

        const user = userEvent.setup();
        renderNetworkList();
        await openReports(user);
        await user.click(screen.getByRole('button', { name: 'Préparer l’application' }));
        await screen.findByText('1 décision(s) manuelle(s) à appliquer');
        await user.click(screen.getByRole('checkbox', { name: 'J’ai vérifié les corrections à appliquer.' }));
        expect(screen.getByRole('button', { name: 'Confirmer l’application' })).toBeEnabled();

        setRights(publisherRights);
        await user.click(screen.getByRole('button', { name: 'Actualiser les droits du réseau' }));
        await screen.findByText('Consultation uniquement');
        if (!screen.queryByText('Corrections conservées')) await openReports(user);
        noCommands();
        expect(screen.queryByRole('button', { name: 'Confirmer l’application' })).not.toBeInTheDocument();
        expect(screen.queryByText('1 décision(s) manuelle(s) à appliquer')).not.toBeInTheDocument();

        setRights(editorRights);
        await user.click(screen.getByRole('button', { name: 'Actualiser les droits du réseau' }));
        await screen.findByText('Édition autorisée');
        if (!screen.queryByText('Corrections conservées')) await openReports(user);

        const prepare = await screen.findByRole('button', { name: 'Préparer l’application' });
        expect(screen.queryByRole('button', { name: 'Confirmer l’application' })).not.toBeInTheDocument();
        expect(details).toHaveBeenCalledTimes(1);

        await user.click(prepare);
        await screen.findByText('1 décision(s) manuelle(s) à appliquer');
        expect(details).toHaveBeenCalledTimes(2);
        expect(screen.getByRole('checkbox', { name: 'J’ai vérifié les corrections à appliquer.' })).not.toBeChecked();
        expect(screen.getByRole('button', { name: 'Confirmer l’application' })).toBeDisabled();
        expect(apply).not.toHaveBeenCalled();
    });

    it.each([401, 403])('bloque une génération refusée (%s) sans rejeu', async (status) => {
        const { create } = setupReports();
        create.mockRejectedValue(new ApiError(status, 'network_forbidden', 'Accès refusé'));
        const user = userEvent.setup();
        renderNetworkList();
        await openReports(user);
        await user.click(screen.getByRole('button', { name: 'Générer un rapport' }));
        await screen.findByText('Accès au réseau refusé.');
        noCommands();
        expect(create).toHaveBeenCalledTimes(1);
        await user.click(screen.getByRole('button', { name: 'Actualiser les droits du réseau' }));
        await screen.findByText('Édition autorisée');
        expect(create).toHaveBeenCalledTimes(1);
    });
    it('masque les rapports après un refus de lecture des détails', async () => {
        const { details } = setupReports();
        const user = userEvent.setup();
        renderNetworkList();
        await openReports(user);
        await openDetails(user);
        details.mockRejectedValue(new ApiError(403, 'network_forbidden', 'Accès refusé'));
        await user.click(screen.getByRole('button', { name: /^Actualiser$/ }));
        await screen.findByText('Accès au réseau refusé.');
        expect(screen.queryByText('VALMONT Gare SNCF 1')).not.toBeInTheDocument();
        expect(screen.queryByText('Corrections conservées')).not.toBeInTheDocument();
        noCommands();
    });
});
