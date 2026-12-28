import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import { ApiError } from '@/api/errors';

import {
    revokeAssignment,
    restoreAssignment,
    type AssignmentListItem,
} from '../assignment-api';

import { AssignmentLifecycle } from '../assignment-lifecycle';
import { expectOfflineRefusal } from './network-offline-test-utils';

vi.mock('../assignment-api', async (importOriginal) => {
    const original =
        await importOriginal<typeof import('../assignment-api')>();

    return {
        ...original,
        revokeAssignment: vi.fn(),
        restoreAssignment: vi.fn(),
    };
});

const assignment: AssignmentListItem = {
    id: 'assignment-1',
    networkId: 'network-casas',
    routeId: 'casas:R1',
    routeShortName: 'L1',
    routeLongName: 'Gare routière - Gare SNCF',
    operatorId: 'operator-1',
    operatorCode: 'transavold',
    operatorName: 'Transavold',
    depotId: 'depot-1',
    depotCode: 'casas',
    depotName: 'CASAS Transavold (urbain)',
    createdBy: 'admin-1',
    createdAt: '2026-12-27T18:00:00Z',
    updatedAt: '2026-12-27T18:00:00Z',
    revision: 1,
    revokedAt: null,
    revokedBy: null,
    routePresent: true,
};

const revoked: AssignmentListItem = {
    ...assignment,
    revision: 2,
    revokedAt: '2026-12-27T19:00:00Z',
    revokedBy: 'admin-1',
};

function renderLifecycle(
    item = assignment,
    active = false,
) {
    const client = new QueryClient({
        defaultOptions: {
            queries: { retry: false },
            mutations: { retry: false },
        },
    });

    const onCancel = vi.fn();
    const onUpdated = vi.fn();

    render(
        <QueryClientProvider client={client}>
            <AssignmentLifecycle
                assignment={item}
                versionId="version-1"
                active={active}
                onCancel={onCancel}
                onUpdated={onUpdated}
            />
        </QueryClientProvider>,
    );

    return { onCancel, onUpdated, client };
}

function enterReason(reason = 'Changement de dépôt') {
    fireEvent.change(screen.getByLabelText('Motif'), {
        target: { value: reason },
    });

    fireEvent.click(
        screen.getByRole('checkbox', {
            name: 'Je confirme cette opération.',
        }),
    );
}

describe('AssignmentLifecycle', () => {
    beforeEach(() => {
        vi.resetAllMocks();

        vi.mocked(revokeAssignment).mockResolvedValue({
            id: revoked.id,
            revision: 2,
            revokedAt: revoked.revokedAt,
            revokedBy: revoked.revokedBy,
            updatedAt: '2026-12-27T19:00:00Z',
        });

        vi.mocked(restoreAssignment).mockResolvedValue({
            id: revoked.id,
            revision: 3,
            revokedAt: null,
            revokedBy: null,
            updatedAt: '2026-12-27T20:00:00Z',
        });
    });

    it('exige un motif', () => {
        renderLifecycle();

        expect(
            screen.getByRole('button', {
                name: 'Confirmer la révocation',
            }),
        ).toBeDisabled();
    });

    it('refuse un motif composé uniquement d’espaces', () => {
        renderLifecycle();

        enterReason('   ');

        expect(
            screen.getByRole('button', {
                name: 'Confirmer la révocation',
            }),
        ).toBeDisabled();
    });

    it('exige une confirmation explicite', () => {
        renderLifecycle();

        fireEvent.change(screen.getByLabelText('Motif'), {
            target: { value: 'Changement de dépôt' },
        });

        expect(
            screen.getByRole('button', {
                name: 'Confirmer la révocation',
            }),
        ).toBeDisabled();
    });

    it('révoque avec la révision consultée', async () => {
        const { onUpdated } = renderLifecycle();

        enterReason();

        fireEvent.click(
            screen.getByRole('button', {
                name: 'Confirmer la révocation',
            }),
        );

        await waitFor(() => {
            expect(revokeAssignment).toHaveBeenCalledWith(
                'network-casas',
                'assignment-1',
                {
                    expectedRevision: 1,
                    reason: 'Changement de dépôt',
                },
            );
        });

        await waitFor(() => {
            expect(onUpdated).toHaveBeenCalledTimes(1);
        });
    });

    it('restaure avec la révision de révocation', async () => {
        const { onUpdated } = renderLifecycle(revoked);

        enterReason('Reprise de l’exploitation');

        fireEvent.click(
            screen.getByRole('button', {
                name: 'Confirmer la restauration',
            }),
        );

        await waitFor(() => {
            expect(restoreAssignment).toHaveBeenCalledWith(
                'network-casas',
                'version-1',
                'assignment-1',
                {
                    expectedRevision: 2,
                    reason: 'Reprise de l’exploitation',
                },
            );
        });

        await waitFor(() => {
            expect(onUpdated).toHaveBeenCalledTimes(1);
        });
    });

    it.each([
        { item: assignment, label: 'révocation' },
        { item: revoked, label: 'restauration' },
    ])('refuse la $label hors ligne sans rejeu à la reconnexion', async ({ item, label }) => {
        const { client, onUpdated } = renderLifecycle(item);
        enterReason();

        await expectOfflineRefusal(
            client,
            screen.getByRole('button', { name: `Confirmer la ${label}` }),
            () => {
                expect(revokeAssignment).not.toHaveBeenCalled();
                expect(restoreAssignment).not.toHaveBeenCalled();
            },
        );
        expect(onUpdated).not.toHaveBeenCalled();
    });

    it('permet de révoquer une ligne disparue', async () => {
        renderLifecycle({
            ...assignment,
            routePresent: false,
        });

        enterReason('Ligne supprimée du réseau');

        fireEvent.click(
            screen.getByRole('button', {
                name: 'Confirmer la révocation',
            }),
        );

        await waitFor(() => {
            expect(revokeAssignment).toHaveBeenCalledTimes(1);
        });
    });

    it('interdit la restauration d’une ligne absente', () => {
        renderLifecycle({
            ...revoked,
            routePresent: false,
        });

        expect(
            screen.getByText(
                'Cette ligne est absente de la version sélectionnée.',
            ),
        ).toBeInTheDocument();

        expect(restoreAssignment).not.toHaveBeenCalled();
    });

    it('interdit les modifications depuis une version active', () => {
        renderLifecycle(revoked, true);

        expect(
            screen.getByText('Cette version est en lecture seule.'),
        ).toBeInTheDocument();

        expect(restoreAssignment).not.toHaveBeenCalled();
    });

    it('signale un conflit de révision sans réessayer automatiquement', async () => {
        vi.mocked(revokeAssignment).mockRejectedValue(
            new ApiError(
                409,
                'revision_conflict',
                'L’affectation a été modifiée.',
            ),
        );

        const { onUpdated } = renderLifecycle();

        enterReason();

        fireEvent.click(
            screen.getByRole('button', {
                name: 'Confirmer la révocation',
            }),
        );

        expect(
            await screen.findByText(
                'Cette affectation a changé. Fermez le formulaire et actualisez la liste.',
            ),
        ).toBeInTheDocument();

        expect(revokeAssignment).toHaveBeenCalledTimes(1);
        expect(onUpdated).not.toHaveBeenCalled();

        expect(
            screen.getByRole('button', {
                name: 'Confirmer la révocation',
            }),
        ).toBeDisabled();
    });

    it('refuse un motif trop long', () => {
        renderLifecycle();

        enterReason('a'.repeat(501));

        expect(
            screen.getByRole('button', {
                name: 'Confirmer la révocation',
            }),
        ).toBeDisabled();
    });

    it('annule sans modifier les données', () => {
        const { onCancel } = renderLifecycle();

        enterReason();

        fireEvent.click(
            screen.getByRole('button', { name: 'Annuler' }),
        );

        expect(onCancel).toHaveBeenCalledTimes(1);
        expect(revokeAssignment).not.toHaveBeenCalled();
        expect(restoreAssignment).not.toHaveBeenCalled();
    });
});
