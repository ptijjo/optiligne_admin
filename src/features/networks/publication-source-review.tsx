'use client';

import { useId, useRef, useState, type FormEvent } from 'react';
import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { ApiError } from '@/api/errors';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  getPublicationSource,
  reviewPublicationSource,
  type PublicationSource,
  type PublicationSourceReviewRequest,
} from '@/features/networks/publication-api';

type Props = {
  source: PublicationSource;
  onCancel: () => void;
  onReviewed: () => void;
};

type ReviewChoice = PublicationSourceReviewRequest['status'];

const choices = [
  { value: 'approved', label: 'Source officielle vérifiée', description: 'L’origine de cette archive et son authenticité ont été vérifiées.' },
  { value: 'test', label: 'Archive de test', description: 'Archive modifiée, synthétique ou réservée aux essais. Elle ne pourra pas être publiée.' },
] as const;

export function PublicationSourceReview({ source, onCancel, onReviewed }: Props) {
  const queryClient = useQueryClient();
  const reasonId = useId();
  const confirmId = useId();
  const radioName = useId();
  const [choice, setChoice] = useState<ReviewChoice | null>(null);
  const [reason, setReason] = useState('');
  const [confirmedChecksum, setConfirmedChecksum] = useState<string | null>(null);
  const submitting = useRef(false);

  const prefix = ['networks', source.networkId, 'publications'] as const;
  const detailKey = [...prefix, 'source-detail', source.versionId];
  const mutationKey = [...prefix, 'source-review', source.versionId];

  const detail = useQuery({
    queryKey: detailKey,
    queryFn: async ({ signal }) => {
      const current = await getPublicationSource(source.networkId, source.versionId, signal);
      if (current.networkId !== source.networkId || current.versionId !== source.versionId) {
        throw new Error('Source inattendue.');
      }
      return current;
    },
    refetchOnMount: 'always',
    retry: false,
  });

  const mutation = useMutation({
    mutationKey,
    retry: false,
    mutationFn: async (request: PublicationSourceReviewRequest) => {
      const result = await reviewPublicationSource(source.networkId, source.versionId, request);
      if (result.networkId !== source.networkId || result.versionId !== source.versionId ||
        result.checksum !== request.expectedChecksum || result.reviewStatus !== request.status) {
        throw new Error('Reçu de vérification inattendu.');
      }
      return result;
    },
    onSuccess: (result) => {
      queryClient.setQueryData(detailKey, result);
      void queryClient.invalidateQueries({ queryKey: [...prefix, 'sources'] });
      void queryClient.invalidateQueries({ queryKey: [...prefix, 'preflight', source.versionId] });
      onReviewed();
    },
    onError: () => {
      // A transport failure can occur after the server committed the review.
      // Refresh reads, but never repeat a classification automatically.
      void queryClient.invalidateQueries({ queryKey: [...prefix, 'sources'] });
      void queryClient.invalidateQueries({ queryKey: detailKey, exact: true });
    },
    onSettled: () => {
      submitting.current = false;
    },
  });

  const pendingReviews = useIsMutating({ mutationKey, exact: true });
  const busy = pendingReviews > 0 || mutation.isPending || mutation.isSuccess;
  const current = detail.isSuccess ? detail.data : undefined;
  const matchesChecksum = current !== undefined && current.checksum === source.checksum;
  const reviewable = current !== undefined && matchesChecksum &&
    source.reviewStatus === 'unverified' && current.reviewStatus === 'unverified' && !current.active;
  const ready = reviewable && !detail.isFetching && !busy && !mutation.isError;
  const normalizedReason = reason.trim();
  const reasonLength = Array.from(normalizedReason).length;
  const validReason = reasonLength > 0 && reasonLength <= 500 &&
    !normalizedReason.includes('\0');
  const confirmed = current !== undefined && confirmedChecksum === current.checksum;
  const canSubmit = ready && choice !== null && validReason && confirmed;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit || !current || choice === null || submitting.current) return;
    submitting.current = true;
    mutation.mutate({
      expectedChecksum: current.checksum,
      status: choice,
      reason: normalizedReason,
    });
  }

  async function reload() {
    setConfirmedChecksum(null);
    const result = await detail.refetch();
    void queryClient.invalidateQueries({ queryKey: [...prefix, 'sources'] });
    if (result.isSuccess) mutation.reset();
  }

  return (
    <form aria-label="Classification de la source" onSubmit={submit}
      className="space-y-4 rounded-lg border bg-background p-4">
      <div>
        <h4 className="font-semibold">Classifier cette source GTFS</h4>
        <p className="mt-1 break-all text-xs text-muted-foreground">{source.versionId}</p>
      </div>
      <Alert>
        <AlertDescription>
          Cette classification est définitive pour cette version. Une source de test ne peut pas être publiée.
          Vérifier une source ne déclenche ni sa construction, ni sa publication.
        </AlertDescription>
      </Alert>

      {detail.isPending && <p role="status" className="text-sm text-muted-foreground">Chargement de la source…</p>}
      {detail.isError && (
        <Alert variant="destructive"><AlertDescription>Impossible de vérifier l’état actuel de la source.</AlertDescription></Alert>
      )}
      {current && !matchesChecksum && (
        <Alert variant="destructive"><AlertDescription>La somme de contrôle a changé. Rechargez le statut avant de continuer.</AlertDescription></Alert>
      )}
      {current && (current.reviewStatus !== 'unverified' || source.reviewStatus !== 'unverified') && (
        <Alert><AlertDescription>Cette source a déjà été classifiée. Sa classification ne peut plus être modifiée.</AlertDescription></Alert>
      )}
      {current?.active && (
        <Alert variant="destructive"><AlertDescription>Une source active ne peut pas être classifiée.</AlertDescription></Alert>
      )}

      {reviewable && (
        <>
          <div className="rounded-md bg-muted/50 p-3">
            <p className="text-xs text-muted-foreground">Somme de contrôle consultée</p>
            <p className="mt-1 break-all font-mono text-xs">{current.checksum}</p>
          </div>
          <fieldset disabled={!ready} className="space-y-3">
            <legend className="mb-2 text-sm font-medium">Classification</legend>
            {choices.map((option) => (
              <label key={option.value} className="flex items-start gap-2 rounded-md border p-3 text-sm">
                <input type="radio" name={radioName} value={option.value}
                  checked={choice === option.value}
                  onChange={() => { setChoice(option.value); setConfirmedChecksum(null); }}
                  className="mt-1 size-4 shrink-0 accent-primary"
                />
                <span>
                  <span className="block font-medium">{option.label}</span>
                  <span className="mt-1 block text-xs text-muted-foreground">{option.description}</span>
                </span>
              </label>
            ))}
            <label htmlFor={reasonId} className="block text-sm font-medium">Motif de classification</label>
            <textarea id={reasonId} rows={3} value={reason}
              placeholder="Origine contrôlée, référence de l’archive ou raison du classement en test…"
              onChange={(event) => { setReason(event.target.value); setConfirmedChecksum(null); }}
              className="w-full resize-y rounded-md border bg-background p-3 text-sm"
            />
            <p className={`text-right text-xs ${reasonLength > 500 ? 'text-destructive' : 'text-muted-foreground'}`}>
              {reasonLength} / 500
            </p>
            <div className="flex items-start gap-2">
              <input id={confirmId} type="checkbox" checked={confirmed}
                onChange={(event) => setConfirmedChecksum(event.target.checked ? current.checksum : null)}
                className="mt-1 size-4 shrink-0 accent-primary"
              />
              <label htmlFor={confirmId} className="text-sm">Je confirme cette classification définitive.</label>
            </div>
          </fieldset>
        </>
      )}

      {mutation.isError && (
        <Alert variant="destructive">
          <AlertDescription>
            {mutation.error instanceof ApiError && mutation.error.status === 409
              ? 'La classification a changé ou la source a déjà été vérifiée. Rechargez le statut.'
              : 'Impossible de confirmer la classification. Rechargez le statut avant toute nouvelle tentative.'}
          </AlertDescription>
        </Alert>
      )}

      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="outline" size="sm" disabled={busy} onClick={onCancel}>Annuler</Button>
        {(mutation.isError || detail.isError || (current && !matchesChecksum)) && (
          <Button type="button" variant="outline" size="sm" disabled={busy || detail.isFetching}
            onClick={() => void reload()}>Recharger le statut</Button>
        )}
        {reviewable && (
          <Button type="submit" size="sm" variant={choice === 'test' ? 'destructive' : 'default'} disabled={!canSubmit}>
            {busy ? 'Enregistrement…' : 'Enregistrer la classification'}
          </Button>
        )}
      </div>
    </form>
  );
}
