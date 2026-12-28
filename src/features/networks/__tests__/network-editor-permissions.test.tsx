import { NetworkList } from '@/features/networks/network-list';

import { API, http, jsonOk, jsonError } from '@/test/msw/http';
import { server } from '@/test/msw/server';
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
    waitFor,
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

function noUploadControls() {
    expect(screen.queryByLabelText('Archive GTFS (.zip)')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: "Lancer l'import" })).not.toBeInTheDocument();
}

function noDraftControls() {
    noUploadControls();
    expect(screen.queryByText('Version 20260101')).not.toBeInTheDocument();
    expect(screen.queryByText('Historique des imports')).not.toBeInTheDocument();
}

beforeAll(() => server.listen());
afterEach(() => {
    cleanup();
    server.resetHandlers();
    vi.restoreAllMocks();
});
afterAll(() => server.close());

describe('Habilitations réseau — catalogue et imports', () => {
    it('attend une vérification serveur avant tout chargement du brouillon', async () => {
        const { versions, imports, upload } = setup();
        let release!: () => void;
        const pending = new Promise<void>((resolve) => { release = resolve; });
        const permissions = vi.fn(async () => {
            await pending;
            return jsonOk(editorRights);
        });
        server.use(http.get(casas + '/permissions', permissions));
        renderNetworkList();
        try {
            await waitFor(() => expect(permissions).toHaveBeenCalledTimes(1));
            noDraftControls();
            expect(versions).not.toHaveBeenCalled();
            expect(imports).not.toHaveBeenCalled();
            expect(upload).not.toHaveBeenCalled();
        } finally {
            release();
        }
        expect(await screen.findByText('Version 20260101')).toBeInTheDocument();
    });

    it('un publisher lit les versions et les imports, sans formulaire d’envoi', async () => {
        const { upload } = setup();
        server.use(http.get(casas + '/permissions', () => jsonOk(publisherRights)));
        renderNetworkList();

        expect(await screen.findByText('Version 20260101')).toBeInTheDocument();
        expect(await screen.findByText('ancien.zip')).toBeInTheDocument();
        noUploadControls();
        expect(upload).not.toHaveBeenCalled();
    });

    it('un éditeur peut envoyer une archive sans être publisher', async () => {
        const user = userEvent.setup();
        const { upload } = setup();
        server.use(http.get(casas + '/permissions', () => jsonOk(editorRights)));
        renderNetworkList();

        await screen.findByText('ancien.zip');
        const file = new File(['archive'], 'nouveau.zip', { type: 'application/zip' });
        await user.upload(screen.getByLabelText('Archive GTFS (.zip)'), file);
        await user.click(screen.getByRole('button', { name: "Lancer l'import" }));
        await waitFor(() => expect(upload).toHaveBeenCalledWith('network-casas', file));
        expect(upload).toHaveBeenCalledTimes(1);
    });

    it('un compte sans droit ne charge ni versions ni imports', async () => {
        const { versions, imports, upload } = setup();
        server.use(http.get(casas + '/permissions', () => jsonOk(noRights)));
        renderNetworkList();

        expect(await screen.findByText('Accès au réseau refusé.')).toBeInTheDocument();
        noDraftControls();
        expect(versions).not.toHaveBeenCalled();
        expect(imports).not.toHaveBeenCalled();
        expect(upload).not.toHaveBeenCalled();
    });

    it.each<[string, () => Response]>([
        ['erreur serveur', () => jsonError(500, 'internal', 'Erreur interne.')],
        ['droits incomplets', () => jsonOk({ canRead: true, canEdit: true })],
        ['droits mal typés', () => jsonOk({ ...editorRights, canEdit: 'true' })],
        ['droits contradictoires', () => jsonOk({ ...editorRights, canRead: false })],
    ])('reste fermé si les droits sont invalides : %s', async (_label, reply) => {
        const { versions, imports, upload } = setup();
        server.use(http.get(casas + '/permissions', reply));
        renderNetworkList();

        expect(await screen.findByText('Impossible de vérifier les droits du réseau.')).toBeInTheDocument();
        noDraftControls();
        expect(versions).not.toHaveBeenCalled();
        expect(imports).not.toHaveBeenCalled();
        expect(upload).not.toHaveBeenCalled();
    });

    it('ne réutilise ni les droits ni le fichier sélectionné d’un autre réseau', async () => {
        const user = userEvent.setup();
        const { upload } = setup();
        server.use(
            http.get(casas + '/permissions', () => jsonOk(editorRights)),
            http.get(forbus + '/permissions', () => jsonOk(publisherRights)),
        );
        renderNetworkList();
        await screen.findByText('ancien.zip');
        await user.upload(screen.getByLabelText('Archive GTFS (.zip)'), new File(['archive'], 'casas.zip'));
        expect(screen.getByRole('button', { name: "Lancer l'import" })).toBeEnabled();

        await user.click(screen.getByRole('button', { name: /Forbus/ }));
        expect(await screen.findByText('Version 20260201')).toBeInTheDocument();
        noUploadControls();
        expect(screen.queryByText(/casas.zip/)).not.toBeInTheDocument();

        await user.click(screen.getByRole('button', { name: /CASAS/ }));
        await screen.findByText('ancien.zip');
        expect(screen.getByRole('button', { name: "Lancer l'import" })).toBeDisabled();
        expect(upload).not.toHaveBeenCalled();
    });

    it('retire les commandes après révocation et efface le fichier en attente', async () => {
        const user = userEvent.setup();
        const { upload } = setup();
        let rights = editorRights;
        server.use(http.get(casas + '/permissions', () => jsonOk(rights)));
        renderNetworkList();

        await screen.findByText('ancien.zip');
        await user.upload(screen.getByLabelText('Archive GTFS (.zip)'), new File(['archive'], 'casas.zip'));
        expect(screen.getByRole('button', { name: "Lancer l'import" })).toBeEnabled();

        rights = publisherRights;
        await user.click(screen.getByRole('button', { name: 'Actualiser les droits du réseau' }));
        await waitFor(noUploadControls);
        expect(await screen.findByText('ancien.zip')).toBeInTheDocument();
        expect(upload).not.toHaveBeenCalled();

        rights = editorRights;
        await user.click(screen.getByRole('button', { name: 'Actualiser les droits du réseau' }));
        expect(await screen.findByLabelText('Archive GTFS (.zip)')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: "Lancer l'import" })).toBeDisabled();
        expect(upload).not.toHaveBeenCalled();
    });

    it('bloque une commande refusée côté serveur sans la rejouer', async () => {
        const user = userEvent.setup();
        const { upload } = setup();
        let rights = editorRights;
        server.use(http.get(casas + '/permissions', () => jsonOk(rights)));
        upload.mockImplementationOnce(async () => {
            rights = publisherRights;
            throw new ApiError(403, 'network_forbidden', 'Habilitation révoquée.');
        });
        renderNetworkList();
        await screen.findByText('ancien.zip');
        await user.upload(screen.getByLabelText('Archive GTFS (.zip)'), new File(['archive'], 'casas.zip'));
        await user.click(screen.getByRole('button', { name: "Lancer l'import" }));
        expect(await screen.findByText('Accès au réseau refusé.')).toBeInTheDocument();
        noDraftControls();
        expect(upload).toHaveBeenCalledTimes(1);

        await user.click(screen.getByRole('button', { name: 'Actualiser les droits du réseau' }));
        expect(await screen.findByText('ancien.zip')).toBeInTheDocument();
        noUploadControls();
        expect(upload).toHaveBeenCalledTimes(1);
    });

    it('retire les brouillons si une lecture autorisée est ensuite refusée', async () => {
        const { upload } = setup();
        let rights = editorRights;
        server.use(
            http.get(casas + '/permissions', () => jsonOk(rights)),
            http.get(casas + '/versions', () => {
                rights = noRights;
                return jsonError(403, 'network_forbidden', 'Habilitation révoquée.');
            }),
        );
        renderNetworkList();
        expect(await screen.findByText('Accès au réseau refusé.')).toBeInTheDocument();
        noDraftControls();
        expect(upload).not.toHaveBeenCalled();
    });

});
