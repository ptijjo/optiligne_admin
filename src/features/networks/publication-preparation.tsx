'use client';

import { useId, useRef, useState, type FormEvent } from 'react';
import { useIsMutating, useMutation, useQueryClient } from '@tanstack/react-query';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  buildPublication,
  type PublicationBuildReceipt,
  type PublicationSource,
} from '@/features/networks/publication-api';

export function usePublicationPreparation(source: PublicationSource) {
  const queryClient = useQueryClient();
  const prefix = ['networks', source.networkId, 'publications'] as const;
  const networkBuildKey = [...prefix, 'build'];
  const submitting = useRef(false);
  const pendingBuilds = useIsMutating({ mutationKey: networkBuildKey });

  const mutation = useMutation({
    mutationKey: [...networkBuildKey, source.versionId],
    retry: false,
    networkMode: 'always',
    mutationFn: async (fingerprint: string) => {
      const receipt = await buildPublication(source.networkId, source.versionId, {
        expectedFingerprint: fingerprint,
      });
      // A receipt may refer to a previously built or published version.
      // Verify its immutable identity, never infer its publication status.
      if (receipt.networkId !== source.networkId || receipt.sourceVersionId !== source.versionId ||
        receipt.fingerprint !== fingerprint || receipt.effectiveVersionId === source.versionId) {
        throw new Error('Reçu de préparation incohérent.');
      }
      return receipt;
    },
    onSettled: () => {
      submitting.current = false;
      // Even a transport error can follow a committed build. Reconcile only through reads.
      void queryClient.invalidateQueries({ queryKey: [...prefix, 'builds'] });
      void queryClient.invalidateQueries({ queryKey: [...prefix, 'state'] });
      // A prepared effective version also appears in the network's version
      // history and total count. Reconcile those projections via GET.
      void queryClient.invalidateQueries({ queryKey: ['networks'], exact: true });
      void queryClient.invalidateQueries({ queryKey: ['networks', source.networkId, 'versions'], exact: true });
      // Explicitly require the operator to start a new preflight; do not loop into another POST.
      void queryClient.invalidateQueries({ queryKey: [...prefix, 'preflight', source.versionId], refetchType: 'none' });
    },
  });

  function prepare(fingerprint: string) {
    if (submitting.current || queryClient.isMutating({ mutationKey: networkBuildKey }) > 0) return;
    submitting.current = true;
    mutation.mutate(fingerprint);
  }

  return { mutation, prepare, busy: pendingBuilds > 0 || mutation.isPending };
}

type ConfirmationProps = {
  source: PublicationSource;
  fingerprint: string;
  warningCount: number;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
};

export function PublicationPreparationConfirmation({ source, fingerprint, warningCount, busy, onCancel, onConfirm }: ConfirmationProps) {
  const confirmId = useId();
  const [confirmed, setConfirmed] = useState(false);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!busy && confirmed) onConfirm();
  }

  return (
    <form aria-label="Confirmation de préparation" onSubmit={submit} className="space-y-3 rounded-lg border p-3">
      <h5 className="font-semibold">Confirmer la préparation</h5>
      <p className="text-sm text-muted-foreground">
        La préparation construit ou réutilise une version effective à partir de cette source. Elle ne modifie pas la version en exploitation.
      </p>
      <dl className="space-y-2 rounded-md bg-muted/50 p-3 text-xs">
        <div><dt className="text-muted-foreground">Source</dt><dd className="break-all font-mono">{source.versionId}</dd></div>
        <div><dt className="text-muted-foreground">Empreinte confirmée</dt><dd className="break-all font-mono">{fingerprint}</dd></div>
      </dl>
      {warningCount > 0 && (
        <Alert><AlertDescription>Le contrôle comporte {warningCount} type(s) d’avertissement. Consultez-les avant de confirmer.</AlertDescription></Alert>
      )}
      <div className="flex items-start gap-2">
        <input id={confirmId} type="checkbox" checked={confirmed} disabled={busy}
          className="mt-1 size-4 shrink-0 accent-primary"
          onChange={(event) => setConfirmed(event.target.checked)} />
        <label htmlFor={confirmId} className="text-sm">Je confirme la préparation de cette version.</label>
      </div>
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={onCancel}>Annuler la préparation</Button>
        <Button type="submit" size="sm" disabled={!confirmed || busy}>Confirmer la préparation</Button>
      </div>
    </form>
  );
}

export function PublicationPreparationReceipt({ receipt }: { receipt: PublicationBuildReceipt }) {
  const createdAt = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(receipt.createdAt));
  return (
    <section aria-label="Reçu de préparation" className="space-y-3 rounded-lg border p-3">
      <p role="status" className="font-semibold text-primary">Version effective préparée</p>
      <p className="text-sm text-muted-foreground">
        La version est disponible dans les versions effectives. Le reçu peut correspondre à une version existante ; il ne renseigne pas sur son état de publication actuel.
      </p>
      <dl className="space-y-2 rounded-md bg-muted/50 p-3 text-xs">
        <div><dt className="text-muted-foreground">Identifiant effectif</dt><dd className="break-all font-mono">{receipt.effectiveVersionId}</dd></div>
        <div><dt className="text-muted-foreground">Source d’origine</dt><dd className="break-all font-mono">{receipt.sourceVersionId}</dd></div>
        <div><dt className="text-muted-foreground">Empreinte</dt><dd className="break-all font-mono">{receipt.fingerprint}</dd></div>
        <div><dt className="text-muted-foreground">Auteur de la construction</dt><dd className="break-all">{receipt.requestedBy}</dd></div>
        <div><dt className="text-muted-foreground">Date de construction</dt><dd>{createdAt}</dd></div>
      </dl>
    </section>
  );
}
