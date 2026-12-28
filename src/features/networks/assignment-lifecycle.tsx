'use client';

import { useId, useRef, useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';

import { ApiError } from '@/api/errors';
import { networkDraftMutationOptions, runNetworkDraftWrite } from '@/features/networks/network-draft-mutation';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';

import {
    revokeAssignment,
    restoreAssignment,
    type AssignmentListItem,
    type AssignmentLifecycleRequest,
} from '@/features/networks/assignment-api';

type Props = {
    assignment: AssignmentListItem;
    versionId: string;
    active: boolean;
    onCancel: () => void;
    onUpdated: () => void;
};

const MAX_REASON_LENGTH = 500;

function requiresRefresh(error: unknown): boolean {
    return (
        error instanceof ApiError &&
        [
            'revision_conflict',
            'assignment_state_conflict',
            'assignment_not_found',
            'route_not_found',
            'active_version',
        ].includes(error.code)
    );
}

function errorMessage(error: unknown): string {
    if (requiresRefresh(error)) {
        return 'Cette affectation a changé. Fermez le formulaire et actualisez la liste.';
    }

    return 'Impossible de confirmer la modification. Vérifiez la liste avant de réessayer.';
}

function LifecycleForm({
    assignment,
    versionId,
    onCancel,
    onUpdated,
}: Props) {
    const queryClient = useQueryClient();
    const reasonId = useId();
    const confirmId = useId();

    // Capture de l’affectation telle qu’elle a été consultée.
    const [snapshot] = useState(() => ({ ...assignment }));

    const [reason, setReason] = useState('');
    const [confirmed, setConfirmed] = useState(false);

    const submitting = useRef(false);

    const restoring = snapshot.revokedAt != null;

    const normalizedReason = reason.trim();

    const reasonLength = Array.from(reason).length;

    const validReason =
        normalizedReason.length > 0 &&
        Array.from(normalizedReason).length <= MAX_REASON_LENGTH &&
        !normalizedReason.includes('\0');

    const mutation = useMutation({
        ...networkDraftMutationOptions,
        mutationKey: ['networks', snapshot.networkId, 'assignment-write', versionId, snapshot.id, restoring ? 'restore' : 'revoke'],
        mutationFn: (request: AssignmentLifecycleRequest) =>
            runNetworkDraftWrite(() => {
                if (restoring) {
                    return restoreAssignment(
                        snapshot.networkId,
                        versionId,
                        snapshot.id,
                        request,
                    );
                }

                return revokeAssignment(
                    snapshot.networkId,
                    snapshot.id,
                    request,
                );
            }),

        onSuccess: () => {
            void queryClient.invalidateQueries({
                predicate: ({ queryKey }) =>
                    queryKey[0] === 'networks' &&
                    queryKey[1] === snapshot.networkId &&
                    (
                        queryKey[3] === 'assignments' ||
                        queryKey[2] === 'assignment-history'
                    ),
            });

            onUpdated();
        },

        onSettled: () => {
            submitting.current = false;
        },
    });

    const changed =
        assignment.revision !== snapshot.revision;

    const busy = mutation.isPending || mutation.isSuccess;

    const blocked =
        changed ||
        requiresRefresh(mutation.error);

    const canSubmit =
        validReason &&
        confirmed &&
        !busy &&
        !blocked;

    function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();

        if (!canSubmit || submitting.current) {
            return;
        }

        submitting.current = true;

        mutation.mutate({
            expectedRevision: snapshot.revision,
            reason: normalizedReason,
        });
    }

    return (
        <form
            onSubmit={submit}
            className="space-y-4 rounded-lg border bg-background p-4"
        >
            <div>
                <h4 className="text-sm font-semibold">
                    {restoring
                        ? 'Restaurer cette affectation'
                        : 'Révoquer cette affectation'}
                </h4>

                <p className="mt-1 text-xs text-muted-foreground">
                    Révision consultée : {snapshot.revision}
                </p>
            </div>

            <Alert>
                <AlertDescription>
                    {restoring
                        ? 'L’affectation sera rétablie dans le réseau. Son historique restera conservé.'
                        : 'L’affectation sera désactivée sans être supprimée. Son historique restera conservé.'}
                </AlertDescription>
            </Alert>

            <fieldset disabled={busy || blocked} className="space-y-3">
                <label
                    htmlFor={reasonId}
                    className="block text-sm font-medium"
                >
                    Motif
                </label>

                <textarea
                    id={reasonId}
                    value={reason}
                    rows={3}
                    onChange={(event) => {
                        setReason(event.target.value);
                        setConfirmed(false);
                    }}
                    className="w-full resize-y rounded-md border bg-background p-3 text-sm"
                    placeholder={
                        restoring
                            ? 'Motif de la restauration...'
                            : 'Motif de la révocation...'
                    }
                />

                <p
                    className={
                        reasonLength > MAX_REASON_LENGTH
                            ? 'text-right text-xs text-destructive'
                            : 'text-right text-xs text-muted-foreground'
                    }
                >
                    {reasonLength} / {MAX_REASON_LENGTH}
                </p>

                <div className="flex items-start gap-2">
                    <input
                        id={confirmId}
                        type="checkbox"
                        checked={confirmed}
                        onChange={(event) =>
                            setConfirmed(event.target.checked)
                        }
                        className="mt-1 size-4 accent-primary"
                    />

                    <label
                        htmlFor={confirmId}
                        className="text-sm"
                    >
                        Je confirme cette opération.
                    </label>
                </div>
            </fieldset>

            {(mutation.isError || changed) && (
                <Alert variant="destructive">
                    <AlertDescription>
                        {changed
                            ? 'Cette affectation a changé. Fermez le formulaire et actualisez la liste.'
                            : errorMessage(mutation.error)}
                    </AlertDescription>
                </Alert>
            )}

            {mutation.isPending && (
                <p
                    role="status"
                    className="text-sm text-muted-foreground"
                >
                    Modification en cours...
                </p>
            )}

            <div className="flex flex-wrap justify-end gap-2">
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
                    variant={restoring ? 'default' : 'destructive'}
                    disabled={!canSubmit}
                >
                    {restoring
                        ? 'Confirmer la restauration'
                        : 'Confirmer la révocation'}
                </Button>
            </div>
        </form>
    );
}

export function AssignmentLifecycle(props: Props) {
    const { active, assignment } = props;

    if (active) {
        return (
            <Alert>
                <AlertDescription>
                    Cette version est en lecture seule.
                </AlertDescription>
            </Alert>
        );
    }

    if (
        assignment.revokedAt != null &&
        !assignment.routePresent
    ) {
        return (
            <Alert>
                <AlertDescription>
                    Cette ligne est absente de la version sélectionnée.
                    <div className="mt-3">
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={props.onCancel}
                        >
                            Annuler
                        </Button>
                    </div>
                </AlertDescription>
            </Alert>
        );
    }

    return (
        <LifecycleForm
            key={`${assignment.networkId}:${props.versionId}:${assignment.id}`}
            {...props}
        />
    );
}
