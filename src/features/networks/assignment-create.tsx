'use client';

import { useId, useRef, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';

import { api } from '@/api/client';
import { ApiError } from '@/api/errors';
import { networkDraftMutationOptions, runNetworkDraftWrite } from '@/features/networks/network-draft-mutation';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Alert, AlertDescription } from '@/components/ui/alert';

import {
    ASSIGNMENT_OPTIONS_PAGE_SIZE,
    createAssignment,
    listAssignmentOptions,
    type CreateAssignmentRequest,
} from '@/features/networks/assignment-api';

const ROUTE_PAGE_SIZE = 50;
const MAX_OFFSET = 10000;

const routePageSchema = z.object({
    items: z.array(
        z.object({
            route_id: z.string().min(1),
            short_name: z.string(),
            long_name: z.string(),
            route_type: z.number(),
            trip_count: z.number(),
        }),
    ),
    has_more: z.boolean(),
});

type Props = {
    networkId: string;
    versionId: string;
    active: boolean;
    onCancel: () => void;
    onCreated: () => void;
};

function creationError(error: unknown): string {
    if (error instanceof ApiError) {
        switch (error.code) {
            case 'already_assigned':
                return 'Cette affectation existe déjà.';

            case 'active_version':
                return 'Cette version active ne peut pas être utilisée.';

            case 'route_not_found':
                return 'Cette ligne n’existe plus dans la version sélectionnée.';

            case 'invalid_depot':
                return 'Le dépôt sélectionné ne correspond pas au transporteur.';

            case 'network':
            case 'timeout':
                return 'Impossible de confirmer la création. Vérifiez la liste avant de réessayer.';
        }
    }

    return 'Impossible de confirmer la création. Vérifiez la liste avant de réessayer.';
}

function AssignmentCreateForm({
    networkId,
    versionId,
    onCancel,
    onCreated,
}: Props) {
    const queryClient = useQueryClient();

    const searchId = useId();
    const routeSelectId = useId();
    const depotSelectId = useId();

    const submitting = useRef(false);

    const [search, setSearch] = useState('');
    const [routeOffset, setRouteOffset] = useState(0);
    const [optionOffset, setOptionOffset] = useState(0);

    const [routeId, setRouteId] = useState('');
    const [depotId, setDepotId] = useState('');

    const base =
        `/admin/networks/${encodeURIComponent(networkId)}` +
        `/versions/${encodeURIComponent(versionId)}`;

    const routes = useQuery({
        queryKey: [
            'networks',
            networkId,
            versionId,
            'assignment-create-routes',
            search.trim(),
            routeOffset,
        ],
        queryFn: () =>
            api.get(`${base}/routes`, routePageSchema, {
                query: {
                    q: search.trim(),
                    offset: String(routeOffset),
                },
            }),
        retry: false,
    });

    const options = useQuery({
        queryKey: [
            'networks',
            networkId,
            'assignment-options',
            optionOffset,
        ],
        queryFn: () =>
            listAssignmentOptions(networkId, optionOffset),
        retry: false,
    });

    const selectedRoute = routes.data?.items.find(
        (route) => route.route_id === routeId,
    );

    const selectedOption = options.data?.items.find(
        (option) => option.depotId === depotId,
    );

    const mutation = useMutation({
        ...networkDraftMutationOptions,
        mutationKey: ['networks', networkId, 'assignment-write', versionId, 'create'],
        mutationFn: (request: CreateAssignmentRequest) =>
            runNetworkDraftWrite(() => createAssignment(networkId, versionId, request)),

        onSuccess: () => {
            void queryClient.invalidateQueries({
                predicate: ({ queryKey }) =>
                    queryKey[0] === 'networks' &&
                    queryKey[1] === networkId &&
                    queryKey[3] === 'assignments',
            });

            onCreated();
        },

        onSettled: () => {
            submitting.current = false;
        },
    });

    const busy = mutation.isPending || mutation.isSuccess;

    const canSubmit = Boolean(
        selectedRoute &&
        selectedOption &&
        routes.isSuccess &&
        options.isSuccess &&
        !routes.isFetching &&
        !options.isFetching &&
        !busy,
    );

    function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();

        if (
            !canSubmit ||
            !selectedRoute ||
            !selectedOption ||
            submitting.current
        ) {
            return;
        }

        submitting.current = true;

        mutation.mutate({
            routeId: selectedRoute.route_id,
            operatorId: selectedOption.operatorId,
            depotId: selectedOption.depotId,
        });
    }

    return (
        <form
            onSubmit={submit}
            className="space-y-5 rounded-xl border bg-card p-4 sm:p-5"
        >
            <div>
                <h4 className="font-semibold">
                    Nouvelle affectation
                </h4>

                <p className="mt-1 text-sm text-muted-foreground">
                    Sélectionnez une ligne et son dépôt d’exploitation.
                </p>
            </div>

            <fieldset disabled={busy} className="space-y-3">
                <label
                    htmlFor={searchId}
                    className="text-sm font-medium"
                >
                    Rechercher une ligne
                </label>

                <Input
                    id={searchId}
                    value={search}
                    placeholder="Numéro ou destination..."
                    onChange={(event) => {
                        setSearch(event.target.value);
                        setRouteOffset(0);
                        setRouteId('');
                        mutation.reset();
                    }}
                />

                <label
                    htmlFor={routeSelectId}
                    className="block text-sm font-medium"
                >
                    Ligne
                </label>

                <select
                    id={routeSelectId}
                    value={routeId}
                    disabled={
                        busy ||
                        !routes.isSuccess ||
                        routes.isFetching
                    }
                    onChange={(event) => {
                        setRouteId(event.target.value);
                        mutation.reset();
                    }}
                    className="h-10 w-full rounded-md border bg-background px-3 text-sm"
                >
                    <option value="">
                        Sélectionnez une ligne...
                    </option>

                    {routes.data?.items.map((route) => (
                        <option
                            key={route.route_id}
                            value={route.route_id}
                        >
                            {route.short_name || route.route_id}
                            {' — '}
                            {route.long_name || route.route_id}
                        </option>
                    ))}
                </select>

                {routes.isPending && (
                    <p className="text-sm text-muted-foreground">
                        Chargement des lignes...
                    </p>
                )}

                {routes.isError && (
                    <Alert>
                        <AlertDescription>
                            Impossible de charger les lignes.
                        </AlertDescription>
                    </Alert>
                )}

                {routes.isSuccess &&
                    routes.data.items.length === 0 && (
                        <p className="text-sm text-muted-foreground">
                            Aucune ligne disponible.
                        </p>
                    )}

                <div className="flex items-center justify-between gap-2">
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={
                            routeOffset === 0 ||
                            routes.isFetching ||
                            busy
                        }
                        onClick={() => {
                            setRouteId('');
                            setRouteOffset((current) =>
                                Math.max(0, current - ROUTE_PAGE_SIZE),
                            );
                            mutation.reset();
                        }}
                    >
                        Lignes précédentes
                    </Button>

                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={
                            !routes.isSuccess ||
                            !routes.data.has_more ||
                            routes.isFetching ||
                            busy ||
                            routeOffset + ROUTE_PAGE_SIZE > MAX_OFFSET
                        }
                        onClick={() => {
                            setRouteId('');
                            setRouteOffset((current) =>
                                current + ROUTE_PAGE_SIZE,
                            );
                            mutation.reset();
                        }}
                    >
                        Lignes suivantes
                    </Button>
                </div>
            </fieldset>

            <fieldset disabled={busy} className="space-y-3">
                <label
                    htmlFor={depotSelectId}
                    className="block text-sm font-medium"
                >
                    Transporteur et dépôt
                </label>

                <select
                    id={depotSelectId}
                    value={depotId}
                    disabled={
                        busy ||
                        !options.isSuccess ||
                        options.isFetching
                    }
                    onChange={(event) => {
                        setDepotId(event.target.value);
                        mutation.reset();
                    }}
                    className="h-10 w-full rounded-md border bg-background px-3 text-sm"
                >
                    <option value="">
                        Sélectionnez un dépôt...
                    </option>

                    {options.data?.items.map((option) => (
                        <option
                            key={option.depotId}
                            value={option.depotId}
                        >
                            {option.operatorName || option.operatorCode}
                            {' — '}
                            {option.depotName || option.depotCode}
                        </option>
                    ))}
                </select>

                {options.isPending && (
                    <p className="text-sm text-muted-foreground">
                        Chargement des transporteurs et dépôts...
                    </p>
                )}

                {options.isError && (
                    <Alert>
                        <AlertDescription>
                            Impossible de charger les transporteurs et dépôts.
                        </AlertDescription>
                    </Alert>
                )}

                {options.isSuccess &&
                    options.data.items.length === 0 && (
                        <p className="text-sm text-muted-foreground">
                            Aucun dépôt disponible.
                        </p>
                    )}

                {(optionOffset > 0 || options.data?.hasMore) && (
                    <div className="flex justify-between gap-2">
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={
                                optionOffset === 0 ||
                                options.isFetching ||
                                busy
                            }
                            onClick={() => {
                                setDepotId('');
                                setOptionOffset((current) =>
                                    Math.max(
                                        0,
                                        current - ASSIGNMENT_OPTIONS_PAGE_SIZE,
                                    ),
                                );
                                mutation.reset();
                            }}
                        >
                            Dépôts précédents
                        </Button>

                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={
                                !options.isSuccess ||
                                !options.data.hasMore ||
                                options.isFetching ||
                                busy ||
                                optionOffset + ASSIGNMENT_OPTIONS_PAGE_SIZE >
                                MAX_OFFSET
                            }
                            onClick={() => {
                                setDepotId('');
                                setOptionOffset((current) =>
                                    current + ASSIGNMENT_OPTIONS_PAGE_SIZE,
                                );
                                mutation.reset();
                            }}
                        >
                            Dépôts suivants
                        </Button>
                    </div>
                )}
            </fieldset>

            {selectedRoute && selectedOption && (
                <div className="space-y-1 rounded-lg bg-muted/50 p-3">
                    <p className="text-sm font-medium">
                        {selectedRoute.short_name || selectedRoute.route_id}
                        {' — '}
                        {selectedRoute.long_name}
                    </p>

                    <p className="text-sm text-muted-foreground">
                        {selectedOption.operatorName}
                        {' — '}
                        {selectedOption.depotName}
                    </p>
                </div>
            )}

            <Alert>
                <AlertDescription>
                    Cette affectation sera conservée lors des prochaines
                    mises à jour GTFS. Elle ne modifie pas les données
                    officielles ni la version actuellement publiée.
                </AlertDescription>
            </Alert>

            {mutation.isError && (
                <Alert variant="destructive">
                    <AlertDescription>
                        {creationError(mutation.error)}
                    </AlertDescription>
                </Alert>
            )}

            {mutation.isPending && (
                <p
                    role="status"
                    className="text-sm text-muted-foreground"
                >
                    Enregistrement en cours...
                </p>
            )}

            <div className="flex justify-end gap-2">
                <Button
                    type="button"
                    variant="outline"
                    disabled={busy}
                    onClick={onCancel}
                >
                    Annuler
                </Button>

                <Button
                    type="submit"
                    disabled={!canSubmit}
                >
                    Créer l’affectation
                </Button>
            </div>
        </form>
    );
}

export function AssignmentCreate(props: Props) {
    if (props.active) {
        return (
            <Alert>
                <AlertDescription>
                    Cette version active ne peut pas être utilisée.
                </AlertDescription>
            </Alert>
        );
    }

    return (
        <AssignmentCreateForm
            key={`${props.networkId}:${props.versionId}`}
            {...props}
        />
    );
}
