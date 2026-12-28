'use client';

import { useId, useState } from 'react';

import {
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';

import {
  positionSchema,
  reconciliationChoiceSchema,
  recordReconciliationDecision,
  type ReconciliationChoice,
  type ReconciliationItem,
  type ReconciliationDecisionRequest,
} from '@/features/networks/reconciliation-api';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { networkDraftMutationOptions, runNetworkDraftWrite } from '@/features/networks/network-draft-mutation';

import {
  Alert,
  AlertDescription,
} from '@/components/ui/alert';

type Props = {
  networkId: string;
  runId: string;
  targetVersionId: string;
  item: ReconciliationItem;
  readOnly: boolean;
  disabled?: boolean;
};

const conflictChoices: {
  value: ReconciliationChoice;
  label: string;
}[] = [
  {
    value: 'keep_manual',
    label: 'Conserver ma correction',
  },
  {
    value: 'use_official',
    label: 'Accepter la position officielle',
  },
  {
    value: 'custom_position',
    label: 'Définir une nouvelle position',
  },
];

const orphanChoices: {
  value: ReconciliationChoice;
  label: string;
}[] = [
  {
    value: 'ignore_missing',
    label: 'Ignorer l’arrêt absent',
  },
];

export function ReconciliationDecision({
  networkId,
  runId,
  targetVersionId,
  item,
  readOnly,
  disabled = false,
}: Props) {
  const choiceId = useId();
  const latitudeId = useId();
  const longitudeId = useId();

  const [choice, setChoice] =
    useState<ReconciliationChoice | ''>('');

  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');

  const queryClient = useQueryClient();

  const mutation = useMutation({
    ...networkDraftMutationOptions,
    mutationKey: ['networks', networkId, 'reconciliation-write', runId, item.id, 'decision'],
    mutationFn: (request: ReconciliationDecisionRequest) =>
      runNetworkDraftWrite(() => recordReconciliationDecision(
        networkId,
        runId,
        item.id,
        request,
      )),

    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: [
            'networks',
            networkId,
            'reconciliations',
            runId,
            'details',
          ],
        }),

        queryClient.invalidateQueries({
          queryKey: [
            'networks',
            networkId,
            targetVersionId,
            'reconciliations',
          ],
        }),
      ]);
    },
  });

  const requiresDecision =
    item.status === 'conflict' ||
    item.status === 'orphaned';

  if (readOnly || !requiresDecision) {
    return null;
  }

  const choices =
    item.status === 'orphaned'
      ? orphanChoices
      : conflictChoices;

  const customPosition = positionSchema.safeParse({
    lat: latitude.trim() === ''
      ? Number.NaN
      : Number(latitude),

    lon: longitude.trim() === ''
      ? Number.NaN
      : Number(longitude),
  });

  const validChoice = choices.some(
    (option) => option.value === choice,
  );

  const locked =
    disabled ||
    mutation.isPending ||
    mutation.isSuccess;

  const canSubmit =
    !locked &&
    validChoice &&
    (
      choice !== 'custom_position' ||
      customPosition.success
    );

  function save() {
    if (!canSubmit || !choice) {
      return;
    }

    const request: ReconciliationDecisionRequest = {
      action: choice,
      expectedRevision: item.decision?.revision ?? 0,
    };

    if (choice === 'custom_position') {
      if (!customPosition.success) {
        return;
      }

      request.customPosition = customPosition.data;
    }

    mutation.mutate(request);
  }

  return (
    <div className="space-y-3 rounded-xl border p-4">
      <h5 className="text-sm font-semibold">
        {item.decision
          ? 'Modifier la décision'
          : 'Résoudre le conflit'}
      </h5>

      <div className="space-y-2">
        <label
          htmlFor={choiceId}
          className="text-sm font-medium"
        >
          Décision
        </label>

        <select
          id={choiceId}
          value={choice}
          disabled={locked}
          className="h-10 w-full rounded-md border bg-background px-3 text-sm disabled:opacity-50"
          onChange={(event) => {
            const result =
              reconciliationChoiceSchema.safeParse(
                event.target.value,
              );

            setChoice(
              result.success ? result.data : '',
            );

            mutation.reset();
          }}
        >
          <option value="">
            Choisir une décision...
          </option>

          {choices.map((option) => (
            <option
              key={option.value}
              value={option.value}
            >
              {option.label}
            </option>
          ))}
        </select>
      </div>

      {choice === 'custom_position' && (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-2">
            <label
              htmlFor={latitudeId}
              className="text-sm font-medium"
            >
              Latitude personnalisée
            </label>

            <Input
              id={latitudeId}
              type="number"
              step="any"
              min={-90}
              max={90}
              value={latitude}
              disabled={locked}
              onChange={(event) =>
                setLatitude(event.target.value)
              }
            />
          </div>

          <div className="space-y-2">
            <label
              htmlFor={longitudeId}
              className="text-sm font-medium"
            >
              Longitude personnalisée
            </label>

            <Input
              id={longitudeId}
              type="number"
              step="any"
              min={-180}
              max={180}
              value={longitude}
              disabled={locked}
              onChange={(event) =>
                setLongitude(event.target.value)
              }
            />
          </div>

          {!customPosition.success && (
            <p className="text-xs text-muted-foreground sm:col-span-2">
              Saisissez une latitude comprise entre -90 et 90
              et une longitude comprise entre -180 et 180.
            </p>
          )}
        </div>
      )}

      {choice === 'ignore_missing' && (
        <p className="text-sm text-muted-foreground">
          Cette correction reste dans l’historique.
          Elle n’est pas appliquée à un arrêt absent.
        </p>
      )}

      {mutation.isError && (
        <Alert variant="destructive">
          <AlertDescription>
            {mutation.error instanceof Error
              ? mutation.error.message
              : 'Impossible d’enregistrer la décision.'}
          </AlertDescription>
        </Alert>
      )}

      {mutation.isSuccess && (
        <div role="status" className="space-y-1">
          <p className="text-sm text-emerald-600 dark:text-emerald-400">
            Décision enregistrée.
          </p>

          <p className="text-xs text-muted-foreground">
            Si le rapport ne s’actualise pas, utilisez
            le bouton Actualiser.
          </p>
        </div>
      )}

      <Button
        type="button"
        disabled={!canSubmit}
        onClick={save}
      >
        {mutation.isPending
          ? 'Enregistrement...'
          : 'Enregistrer la décision'}
      </Button>
    </div>
  );
}
