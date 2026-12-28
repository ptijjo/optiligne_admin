import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import { api } from '@/api/client';
import { ApiError } from '@/api/errors';

import {
    createAssignment,
    listAssignmentOptions,
    type Assignment,
} from '../assignment-api';

import { AssignmentCreate } from '../assignment-create';
import { expectOfflineRefusal } from './network-offline-test-utils';

vi.mock('@/api/client', () => ({
    api: {
        get: vi.fn(),
    },
}));

vi.mock('../assignment-api', async (importOriginal) => {
    const original =
        await importOriginal<typeof import('../assignment-api')>();

    return {
        ...original,
        createAssignment: vi.fn(),
        listAssignmentOptions: vi.fn(),
    };
});

const route = {
    route_id: 'rge:1006275',
    short_name: '57R004',
    long_name: 'CREUTZWALD / METZ',
    route_type: 3,
    trip_count: 10,
};

const option = {
    operatorId: 'operator-1',
    operatorCode: 'transavold',
    operatorName: 'Transavold',
    depotId: 'depot-1',
    depotCode: 'fluo57',
    depotName: 'RGE Fluo 57',
};

const created: Assignment = {
    id: 'assignment-1',
    networkId: 'network-rge',
    routeId: route.route_id,
    operatorId: option.operatorId,
    depotId: option.depotId,
    createdBy: 'admin-1',
    createdAt: '2026-12-27T18:00:00Z',
    updatedAt: '2026-12-27T18:00:00Z',
    revision: 1,
    revokedAt: null,
    revokedBy: null,
    routePresent: true,
};

function renderForm(active = false) {
    const client = new QueryClient({
        defaultOptions: {
            queries: { retry: false },
            mutations: { retry: false },
        },
    });

    const onCancel = vi.fn();
    const onCreated = vi.fn();

    render(
        <QueryClientProvider client={client}>
            <AssignmentCreate
                networkId="network-rge"
                versionId="version-1"
                active={active}
                onCancel={onCancel}
                onCreated={onCreated}
            />
        </QueryClientProvider>,
    );

    return { onCancel, onCreated, client };
}

async function selectValues() {
    await screen.findByRole('option', {
        name: '57R004 — CREUTZWALD / METZ',
    });

    await screen.findByRole('option', {
        name: 'Transavold — RGE Fluo 57',
    });

    fireEvent.change(screen.getByLabelText('Ligne'), {
        target: { value: route.route_id },
    });

    fireEvent.change(
        screen.getByLabelText('Transporteur et dépôt'),
        {
            target: { value: option.depotId },
        },
    );
}

describe('AssignmentCreate', () => {
    beforeEach(() => {
        vi.resetAllMocks();

        vi.mocked(api.get).mockResolvedValue({
            items: [route],
            has_more: false,
        });

        vi.mocked(listAssignmentOptions).mockResolvedValue({
            items: [option],
            offset: 0,
            hasMore: false,
        });

        vi.mocked(createAssignment).mockResolvedValue(created);
    });

    it('interdit la création dans une version active', () => {
        renderForm(true);

        expect(
            screen.getByText('Cette version active ne peut pas être utilisée.'),
        ).toBeInTheDocument();

        expect(api.get).not.toHaveBeenCalled();
        expect(listAssignmentOptions).not.toHaveBeenCalled();
        expect(createAssignment).not.toHaveBeenCalled();
    });

    it('exige une ligne et un dépôt sélectionnés', async () => {
        renderForm();

        await screen.findByRole('option', {
            name: '57R004 — CREUTZWALD / METZ',
        });

        expect(
            screen.getByRole('button', { name: 'Créer l’affectation' }),
        ).toBeDisabled();

        expect(createAssignment).not.toHaveBeenCalled();
    });

    it('crée une affectation avec le couple transporteur et dépôt', async () => {
        const { onCreated } = renderForm();

        await selectValues();

        fireEvent.click(
            screen.getByRole('button', { name: 'Créer l’affectation' }),
        );

        await waitFor(() => {
            expect(createAssignment).toHaveBeenCalledWith(
                'network-rge',
                'version-1',
                {
                    routeId: 'rge:1006275',
                    operatorId: 'operator-1',
                    depotId: 'depot-1',
                },
            );
        });

        await waitFor(() => {
            expect(onCreated).toHaveBeenCalledTimes(1);
        });
    });

    it('refuse la création hors ligne sans la rejouer à la reconnexion', async () => {
        const { client, onCreated } = renderForm();
        await selectValues();

        await expectOfflineRefusal(
            client,
            screen.getByRole('button', { name: 'Créer l’affectation' }),
            () => expect(createAssignment).not.toHaveBeenCalled(),
        );
        expect(onCreated).not.toHaveBeenCalled();
    });

    it('signale une affectation déjà existante', async () => {
        vi.mocked(createAssignment).mockRejectedValue(
            new ApiError(
                409,
                'already_assigned',
                'Cette affectation existe déjà.',
            ),
        );

        const { onCreated } = renderForm();

        await selectValues();

        fireEvent.click(
            screen.getByRole('button', { name: 'Créer l’affectation' }),
        );

        expect(
            await screen.findByText('Cette affectation existe déjà.'),
        ).toBeInTheDocument();

        expect(onCreated).not.toHaveBeenCalled();
    });

    it('conserve le formulaire après une erreur réseau', async () => {
        vi.mocked(createAssignment).mockRejectedValue(
            new ApiError(
                0,
                'network',
                'Impossible de joindre le serveur.',
            ),
        );

        const { onCreated } = renderForm();

        await selectValues();

        fireEvent.click(
            screen.getByRole('button', { name: 'Créer l’affectation' }),
        );

        expect(
            await screen.findByText(
                'Impossible de confirmer la création. Vérifiez la liste avant de réessayer.',
            ),
        ).toBeInTheDocument();

        expect(screen.getByLabelText('Ligne')).toHaveValue(
            route.route_id,
        );

        expect(onCreated).not.toHaveBeenCalled();
    });

    it('réinitialise la ligne sélectionnée après une recherche', async () => {
        renderForm();

        await selectValues();

        fireEvent.change(
            screen.getByLabelText('Rechercher une ligne'),
            {
                target: { value: '57R007' },
            },
        );

        expect(screen.getByLabelText('Ligne')).toHaveValue('');

        expect(
            screen.getByRole('button', { name: 'Créer l’affectation' }),
        ).toBeDisabled();

        await waitFor(() => {
            expect(api.get).toHaveBeenCalledWith(
                '/admin/networks/network-rge/versions/version-1/routes',
                expect.anything(),
                {
                    query: {
                        q: '57R007',
                        offset: '0',
                    },
                },
            );
        });
    });

    it('permet d’annuler sans créer une affectation', async () => {
        const { onCancel } = renderForm();

        await selectValues();

        fireEvent.click(
            screen.getByRole('button', { name: 'Annuler' }),
        );

        expect(onCancel).toHaveBeenCalledTimes(1);
        expect(createAssignment).not.toHaveBeenCalled();
    });

    it('empêche une double soumission', async () => {
        let finish!: (value: Assignment) => void;

        vi.mocked(createAssignment).mockImplementation(
            () =>
                new Promise<Assignment>((resolve) => {
                    finish = resolve;
                }),
        );

        const { onCreated } = renderForm();

        await selectValues();

        const submit = screen.getByRole('button', {
            name: 'Créer l’affectation',
        });

        fireEvent.click(submit);
        fireEvent.click(submit);

        await waitFor(() => {
            expect(createAssignment).toHaveBeenCalledTimes(1);
        });

        expect(submit).toBeDisabled();

        finish(created);

        await waitFor(() => {
            expect(onCreated).toHaveBeenCalledTimes(1);
        });

        expect(createAssignment).toHaveBeenCalledTimes(1);
    });

    it('charge la page suivante des dépôts', async () => {
        vi.mocked(listAssignmentOptions)
            .mockResolvedValueOnce({
                items: [option],
                offset: 0,
                hasMore: true,
            })
            .mockResolvedValueOnce({
                items: [{
                    ...option,
                    depotId: 'depot-2',
                    depotName: 'CASC',
                    depotCode: 'casc',
                }],
                offset: 100,
                hasMore: false,
            });

        renderForm();

        await screen.findByRole('option', {
            name: 'Transavold — RGE Fluo 57',
        });

        fireEvent.click(
            screen.getByRole('button', {
                name: 'Dépôts suivants',
            }),
        );

        expect(
            await screen.findByRole('option', {
                name: 'Transavold — CASC',
            }),
        ).toBeInTheDocument();

        expect(listAssignmentOptions).toHaveBeenCalledWith(
            'network-rge',
            100,
        );
    });
});
