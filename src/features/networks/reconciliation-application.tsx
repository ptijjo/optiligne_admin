'use client';

import { useId, useState } from 'react';

import {
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';

import {
  applyReconciliationRun,
  type ReconciliationChoice,
  type ReconciliationRun,
  type ExpectedReconciliationDecision,
} from '@/features/networks/reconciliation-api';

import {
  prepareReconciliationApplication,
} from '@/features/networks/reconciliation-snapshot';

import {
  Alert,
  AlertDescription,
} from '@/components/ui/alert';

import { Button } from '@/components/ui/button';
import { networkDraftMutationOptions, runNetworkDraftWrite } from '@/features/networks/network-draft-mutation';

type Props = {
  report: ReconciliationRun;
  active: boolean;
};

const choiceLabels: Record<
  ReconciliationChoice,
  string
> = {
  keep_manual: 'Conserver la correction manuelle',
  use_official: 'Accepter la position officielle',
  custom_position: 'Utiliser la position personnalisée',
  ignore_missing: 'Ignorer l’arrêt absent',
};

export function ReconciliationApplication({
  report,
  active,
}: Props) {
  const confirmationId = useId();

  const [confirmed, setConfirmed] = useState(false);

  const queryClient = useQueryClient();

  const prepare = useMutation({
    ...networkDraftMutationOptions,
    mutationKey: ['networks', report.networkId, 'reconciliation-write', report.id, 'prepare'],
    mutationFn: () =>
      runNetworkDraftWrite(() => prepareReconciliationApplication(
        report.networkId,
        report.targetVersionId,
        report.id,
      )),
  });

  const apply = useMutation({
    ...networkDraftMutationOptions,
    mutationKey: ['networks', report.networkId, 'reconciliation-write', report.id, 'apply'],
    mutationFn: (
      expectedDecisions: ExpectedReconciliationDecision[],
    ) =>
      runNetworkDraftWrite(() => applyReconciliationRun(
        report.networkId,
        report.id,
        expectedDecisions,
      )),

    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: [
          'networks',
          report.networkId,
        ],
      });
    },
  });

  const snapshot = prepare.data;

  if (active || report.appliedAt || report.unresolved > 0) {
    return null;
  }

  function startPreparation() {
    setConfirmed(false);

    apply.reset();

    prepare.mutate();
  }

  function cancelPreparation() {
    setConfirmed(false);
    prepare.reset();
    apply.reset();
  }

  function confirmApplication() {
    if (
      !snapshot ||
      !confirmed ||
      prepare.isPending ||
      apply.isPending ||
      apply.isSuccess ||
      apply.isError ||
      active ||
      report.appliedAt ||
      report.unresolved > 0
    ) {
      return;
    }

    apply.mutate(snapshot.expectedDecisions);
  }

  return (
    <section className="space-y-4 rounded-xl border p-4">
      <div>
        <h4 className="font-semibold">
          Appliquer la réconciliation
        </h4>

        <p className="mt-1 text-sm text-muted-foreground">
          Reportez les corrections retenues sur cette
          version GTFS sans la publier.
        </p>
      </div>

      {!snapshot && (
        <Button
          type="button"
          disabled={prepare.isPending}
          onClick={startPreparation}
        >
          {prepare.isPending
            ? 'Préparation en cours...'
            : 'Préparer l’application'}
        </Button>
      )}

      {prepare.isError && (
        <Alert variant="destructive">
          <AlertDescription>
            {prepare.error instanceof Error
              ? prepare.error.message
              : 'Impossible de préparer le rapport.'}
          </AlertDescription>
        </Alert>
      )}

      {snapshot && !apply.isSuccess && (
        <div className="space-y-4">
          <div className="rounded-lg bg-muted/50 p-3">
            <p className="text-sm font-medium">
              {snapshot.report.total} correction(s) analysée(s)
            </p>

            <p className="text-xs text-muted-foreground">
              {snapshot.expectedDecisions.length}
              {' décision(s) manuelle(s) à appliquer'}
            </p>
          </div>

          {snapshot.manualItems.length === 0 && (
            <p className="text-sm text-muted-foreground">
              Toutes les corrections ont été résolues automatiquement.
            </p>
          )}

          {snapshot.manualItems.length > 0 && (
            <div className="max-h-96 space-y-2 overflow-y-auto">
              {snapshot.manualItems.map((item) => (
                <div
                  key={item.id}
                  className="space-y-1 rounded-lg border p-3"
                >
                  <p className="text-sm font-medium">
                    {item.stopName || item.stopId}
                  </p>

                  {item.decision && (
                    <>
                      <p className="text-sm text-primary">
                        {choiceLabels[item.decision.action]}
                      </p>

                      <p className="text-xs text-muted-foreground">
                        Révision : {item.decision.revision}
                      </p>

                      {item.decision.selectedValue && (
                        <p className="font-mono text-xs">
                          {item.decision.selectedValue.lat}
                          {', '}
                          {item.decision.selectedValue.lon}
                        </p>
                      )}
                    </>
                  )}
                </div>
              ))}
            </div>
          )}

          <Alert>
            <AlertDescription>
              L’application crée les nouvelles révisions
              des corrections. Les données officielles
              importées restent inchangées.
            </AlertDescription>
          </Alert>

          <div className="flex items-start gap-2">
            <input
              id={confirmationId}
              type="checkbox"
              className="mt-1 size-4 accent-primary"
              checked={confirmed}
              disabled={
                apply.isPending || apply.isError
              }
              onChange={(event) =>
                setConfirmed(event.target.checked)
              }
            />

            <label
              htmlFor={confirmationId}
              className="text-sm"
            >
              J’ai vérifié les corrections à appliquer.
            </label>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={apply.isPending}
              onClick={cancelPreparation}
            >
              Annuler
            </Button>

            <Button
              type="button"
              disabled={
                !confirmed ||
                apply.isPending ||
                apply.isError
              }
              onClick={confirmApplication}
            >
              {apply.isPending
                ? 'Application en cours...'
                : 'Confirmer l’application'}
            </Button>
          </div>
        </div>
      )}

      {apply.isError && (
        <Alert variant="destructive">
          <AlertDescription>
            {apply.error instanceof Error
              ? apply.error.message
              : 'Impossible d’appliquer la réconciliation.'}

            <p className="mt-2 text-sm">
              Actualisez le rapport et vérifiez son état
              avant une nouvelle tentative.
            </p>
          </AlertDescription>
        </Alert>
      )}

      {apply.isSuccess && (
        <Alert>
          <AlertDescription>
            <p className="font-medium text-emerald-600 dark:text-emerald-400">
              Réconciliation appliquée.
            </p>

            <p className="mt-1 text-sm">
              La version GTFS reste inactive.
            </p>
          </AlertDescription>
        </Alert>
      )}
    </section>
  );
}
