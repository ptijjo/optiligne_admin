import { NetworkList } from '@/features/networks/network-list';

import { API, http, jsonOk } from '@/test/msw/http';
import { server } from '@/test/msw/server';
import * as assignmentApi from '@/features/networks/assignment-api';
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


const assignment: assignmentApi.AssignmentListItem = {
    id: 'assignment-1', networkId: 'network-casas', routeId: 'route-1',
    routeShortName: '57R004', routeLongName: 'Saint-Avold / Faulquemont',
    operatorId: 'operator-1', operatorCode: 'transavold', operatorName: 'Transavold',
    depotId: 'depot-1', depotCode: 'fluo57', depotName: 'FLUO 57',
    createdBy: 'admin-1', createdAt: '2026-12-27T18:00:00Z',
    updatedAt: '2026-12-27T18:00:00Z', revision: 1,
    revokedAt: null, revokedBy: null, routePresent: true,
};

function setupAssignments(initial = editorRights) {
    setup();
    let rights = initial;
    server.use(http.get(casas + '/permissions', () => jsonOk(rights)));
    const list = vi.spyOn(assignmentApi, 'listAssignments').mockResolvedValue({
        items: [assignment], offset: 0, hasMore: false,
    });
    const revoke = vi.spyOn(assignmentApi, 'revokeAssignment').mockResolvedValue(assignment);
    return { list, revoke, setRights: (next: typeof editorRights) => { rights = next; } };
}

async function openAssignments(user: ReturnType<typeof userEvent.setup>) {
    await user.click(await screen.findByRole('button', { name: /^Affectations$/ }));
    await screen.findByText('57R004');
}

function noCommands() {
    expect(screen.queryByRole('button', { name: 'Nouvelle affectation' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Révoquer' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Restaurer' })).not.toBeInTheDocument();
}

describe('Habilitations réseau — affectations', () => {
    it('un publisher consulte les affectations sans commandes', async () => {
        setupAssignments(publisherRights);
        const user = userEvent.setup();
        renderNetworkList();
        await openAssignments(user);
        expect(screen.getByRole('button', { name: 'Historique' })).toBeInTheDocument();
        noCommands();
    });

    it('un éditeur dispose des commandes sur une version inactive', async () => {
        setupAssignments();
        const user = userEvent.setup();
        renderNetworkList();
        await openAssignments(user);
        expect(screen.getByRole('button', { name: 'Nouvelle affectation' })).toBeEnabled();
        expect(screen.getByRole('button', { name: 'Révoquer' })).toBeEnabled();
    });

    it('un compte sans droit ne charge pas les affectations', async () => {
        const { list } = setupAssignments(noRights);
        renderNetworkList();
        await screen.findByText('Accès au réseau refusé.');
        expect(screen.queryByRole('button', { name: /^Affectations$/ })).not.toBeInTheDocument();
        expect(list).not.toHaveBeenCalled();
    });

    it('un publisher ne peut pas restaurer une affectation', async () => {
        const { list } = setupAssignments(publisherRights);
        list.mockResolvedValue({ items: [{ ...assignment, revokedAt: '2026-12-28T10:00:00Z', revokedBy: 'admin-1' }], offset: 0, hasMore: false });
        const user = userEvent.setup();
        renderNetworkList();
        await openAssignments(user);
        expect(screen.getByText('Révoquée')).toBeInTheDocument();
        noCommands();
    });

    it('ferme le motif après révocation des droits et ne le restaure pas', async () => {
        const { setRights, revoke } = setupAssignments();
        const user = userEvent.setup();
        renderNetworkList();
        await openAssignments(user);
        await user.click(screen.getByRole('button', { name: 'Révoquer' }));
        await user.type(screen.getByLabelText('Motif'), 'Motif confidentiel');
        await user.click(screen.getByLabelText('Je confirme cette opération.'));
        expect(screen.getByRole('button', { name: 'Confirmer la révocation' })).toBeEnabled();
        setRights(publisherRights);
        await user.click(screen.getByRole('button', { name: 'Actualiser les droits du réseau' }));
        await screen.findByText('Consultation uniquement');
        if (!screen.queryByText('57R004')) await openAssignments(user);
        noCommands();
        expect(screen.queryByLabelText('Motif')).not.toBeInTheDocument();
        setRights(editorRights);
        await user.click(screen.getByRole('button', { name: 'Actualiser les droits du réseau' }));
        await screen.findByText('Édition autorisée');
        if (!screen.queryByText('57R004')) await openAssignments(user);
        await user.click(await screen.findByRole('button', { name: 'Révoquer' }));
        expect(screen.getByLabelText('Motif')).toHaveValue('');
        expect(screen.getByLabelText('Je confirme cette opération.')).not.toBeChecked();
        expect(screen.getByRole('button', { name: 'Confirmer la révocation' })).toBeDisabled();
        expect(revoke).not.toHaveBeenCalled();
    });

    it.each([401, 403])('bloque une révocation refusée (%s) sans rejeu', async (status) => {
        const { revoke } = setupAssignments();
        revoke.mockRejectedValue(new ApiError(status, 'network_forbidden', 'Accès refusé'));
        const user = userEvent.setup();
        renderNetworkList();
        await openAssignments(user);
        await user.click(screen.getByRole('button', { name: 'Révoquer' }));
        await user.type(screen.getByLabelText('Motif'), 'Fin de contrat');
        await user.click(screen.getByLabelText('Je confirme cette opération.'));
        await user.click(screen.getByRole('button', { name: 'Confirmer la révocation' }));
        expect(await screen.findByText('Accès au réseau refusé.')).toBeInTheDocument();
        noCommands();
        expect(revoke).toHaveBeenCalledTimes(1);
        await user.click(screen.getByRole('button', { name: 'Actualiser les droits du réseau' }));
        await screen.findByText('Édition autorisée');
        expect(revoke).toHaveBeenCalledTimes(1);
    });

    it('masque les affectations après un refus de lecture', async () => {
        const { list } = setupAssignments();
        const user = userEvent.setup();
        renderNetworkList();
        await openAssignments(user);
        list.mockRejectedValue(new ApiError(403, 'network_forbidden', 'Accès refusé'));
        await user.click(screen.getByRole('button', { name: /^Actualiser$/ }));
        expect(await screen.findByText('Accès au réseau refusé.')).toBeInTheDocument();
        expect(screen.queryByText('57R004')).not.toBeInTheDocument();
        noCommands();
    });
});
