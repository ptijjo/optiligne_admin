import { NetworkList } from '@/features/networks/network-list';

import { API, http, jsonOk, jsonError } from '@/test/msw/http';
import { server } from '@/test/msw/server';
import * as networkApi from '@/features/networks/api';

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
    beforeEach,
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

beforeAll(() => server.listen());

beforeEach(() => {
    const rights = { canRead: true, canEdit: true, canPublish: false, canManageEditorGrants: false };
    server.use(
        http.get(`${API}/admin/networks/network-casas/permissions`, () => jsonOk(rights)),
        http.get(`${API}/admin/networks/network-forbus/permissions`, () => jsonOk(rights)),
        http.get(`${API}/admin/networks/network-casas/imports`, () => jsonOk([])),
        http.get(`${API}/admin/networks/network-forbus/imports`, () => jsonOk([])),
    );
});

afterEach(() => {
    cleanup();
    server.resetHandlers();
    vi.restoreAllMocks();
});

afterAll(() => server.close());

describe('NetworkList', () => {
    it('affiche les réseaux et leurs statistiques', async () => {
        server.use(
            http.get(`${API}/admin/networks`, () =>
                jsonOk(networkData),
            ),

            http.get(
                `${API}/admin/networks/network-casas/versions`,
                () => jsonOk([casasVersion]),
            ),
        );

        renderNetworkList();

        expect(
            await screen.findByRole('button', { name: /CASAS/ }),
        ).toBeInTheDocument();
        expect(screen.getByRole('group', { name: 'Réseaux disponibles' })).toBeInTheDocument();

        expect(
            screen.getByRole('button', { name: /Forbus/ }),
        ).toBeInTheDocument();

        expect(
            await screen.findByText('Version 20260101'),
        ).toBeInTheDocument();
        expect(screen.getByText('Historique')).toBeInTheDocument();

        expect(screen.getByText('765')).toBeInTheDocument();
        expect(screen.getByText('62')).toBeInTheDocument();
    });

    it('distingue la version active de l’historique', async () => {
        server.use(
            http.get(`${API}/admin/networks`, () => jsonOk([
                { ...networkData[0], active_version_id: 'casas-v1' },
            ])),
            http.get(`${API}/admin/networks/network-casas/versions`, () =>
                jsonOk([{ ...casasVersion, active: true }]),
            ),
        );

        renderNetworkList();

        expect(await screen.findByText('Version 20260101')).toBeInTheDocument();
        expect(screen.getAllByText('Version active')).toHaveLength(2);
        expect(screen.queryByText('Historique')).not.toBeInTheDocument();
    });

    it('change de réseau et signale les tracés manquants', async () => {
        const user = userEvent.setup();

        server.use(
            http.get(`${API}/admin/networks`, () =>
                jsonOk(networkData),
            ),

            http.get(
                `${API}/admin/networks/network-casas/versions`,
                () => jsonOk([casasVersion]),
            ),

            http.get(
                `${API}/admin/networks/network-forbus/versions`,
                () => jsonOk([forbusVersion]),
            ),
        );

        renderNetworkList();

        await screen.findByText('Version 20260101');

        await user.click(
            screen.getByRole('button', { name: /Forbus/ }),
        );

        expect(
            await screen.findByText('Version 20260201'),
        ).toBeInTheDocument();

        expect(screen.getByText('589')).toBeInTheDocument();

        expect(
            screen.getByText(/Aucun tracé disponible/),
        ).toBeInTheDocument();

        expect(
            screen.queryByText('Version 20260101'),
        ).not.toBeInTheDocument();
    });

    it('affiche une liste vide correctement', async () => {
        server.use(
            http.get(`${API}/admin/networks`, () =>
                jsonOk([]),
            ),
        );

        renderNetworkList();

        expect(
            await screen.findByText('Aucun réseau disponible.'),
        ).toBeInTheDocument();
    });

    it('affiche une erreur lorsque le serveur échoue', async () => {
        server.use(
            http.get(`${API}/admin/networks`, () =>
                jsonError(500, 'internal', 'Erreur interne.'),
            ),
        );

        renderNetworkList();

        expect(
            await screen.findByText('Impossible de charger les réseaux.'),
        ).toBeInTheDocument();
    });

    it('désactive les nouveaux imports lorsqu’un job est en cours', async () => {
        server.use(
            http.get(`${API}/admin/networks`, () =>
                jsonOk(networkData),
            ),

            http.get(
                `${API}/admin/networks/network-casas/versions`,
                () => jsonOk([casasVersion]),
            ),

            http.get(
                `${API}/admin/networks/network-casas/imports`,
                () =>
                    jsonOk([
                        {
                            id: 'job-1',
                            network_id: 'network-casas',
                            requested_by: 'admin-1',
                            archive_name: 'casas.zip',
                            archive_bytes: 1024,
                            status: 'running',
                            version_id: null,
                            created_new: null,
                            error_code: '',
                            attempts: 1,
                            created_at: '2026-12-27T01:00:00Z',
                            started_at: '2026-12-27T01:00:02Z',
                            finished_at: null,
                        },
                    ]),
            ),
        );

        renderNetworkList();

        expect(
            await screen.findByText('casas.zip'),
        ).toBeInTheDocument();

        expect(
            screen.getByText('En cours'),
        ).toBeInTheDocument();
        expect(screen.getByText('casas.zip').parentElement?.parentElement).toHaveClass('grid-cols-[auto_minmax(0,1fr)]');

        expect(
            screen.getByRole('button', {
                name: "Lancer l'import",
            }),
        ).toBeDisabled();

        expect(
            screen.getByLabelText('Archive GTFS (.zip)'),
        ).toBeDisabled();
    });

    it('envoie une archive GTFS et affiche le nouveau job', async () => {
        const user = userEvent.setup();

        const job = {
            id: 'job-upload',
            network_id: 'network-casas',
            requested_by: 'admin-1',
            archive_name: 'casas.zip',
            archive_bytes: 7,
            status: 'pending' as const,
            version_id: null,
            created_new: null,
            error_code: '',
            attempts: 0,
            created_at: '2026-12-27T01:00:00Z',
            started_at: null,
            finished_at: null,
        };

        let uploaded = false;

        const uploadSpy = vi
            .spyOn(networkApi, 'uploadNetworkArchive')
            .mockImplementation(async (networkId, file) => {
                expect(networkId).toBe('network-casas');
                expect(file.name).toBe('casas.zip');
                expect(file.size).toBe(7);

                uploaded = true;

                return job;
            });

        server.use(
            http.get(`${API}/admin/networks`, () =>
                jsonOk(networkData),
            ),

            http.get(
                `${API}/admin/networks/network-casas/versions`,
                () => jsonOk([casasVersion]),
            ),

            http.get(
                `${API}/admin/networks/network-casas/imports`,
                () => jsonOk(uploaded ? [job] : []),
            ),
        );

        renderNetworkList();

        await screen.findByText(
            'Aucun import enregistré pour ce réseau.',
        );

        const file = new File(
            ['archive'],
            'casas.zip',
            { type: 'application/zip' },
        );

        await user.upload(
            screen.getByLabelText('Archive GTFS (.zip)'),
            file,
        );

        const button = screen.getByRole('button', {
            name: "Lancer l'import",
        });

        expect(button).toBeEnabled();

        await user.click(button);

        expect(
            await screen.findByText('En attente'),
        ).toBeInTheDocument();

        expect(uploadSpy).toHaveBeenCalledTimes(1);

        expect(uploadSpy).toHaveBeenCalledWith(
            'network-casas',
            file,
        );

        expect(uploaded).toBe(true);
    });
});
