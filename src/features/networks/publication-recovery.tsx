'use client';

import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError } from '@/api/errors';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { rollbackPublication, restoreLegacyPublication, type PublicationBuild, type PublicationState,
  type PublicationEvent, type PublicationRollbackRequest, type PublicationRestoreLegacyRequest } from '@/features/networks/publication-api';
import { PUBLICATION_LIFECYCLE_KEY, samePublicationState, readFreshPublicationTarget,
  invalidatePublicationLifecycleReads } from '@/features/networks/publication-lifecycle';

export type RecoveryOperation = 'rollback' | 'restore';
type RecoveryContext =
  | { operation: 'rollback'; context: Omit<PublicationRollbackRequest, 'reason' | 'confirmed'> }
  | { operation: 'restore'; context: Omit<PublicationRestoreLegacyRequest, 'reason' | 'confirmed'> };
type RecoveryCheck = { state: PublicationState } & RecoveryContext;
type RecoveryRequest =
  | { operation: 'rollback'; request: PublicationRollbackRequest }
  | { operation: 'restore'; request: PublicationRestoreLegacyRequest };

function recoveryContext(operation: RecoveryOperation, build: PublicationBuild, state: PublicationState, networkCode?: string): RecoveryContext | null {
  if (state.networkId !== build.networkId || !state.enabled || state.status !== 'active' ||
    !state.activeEffectiveVersionId || !state.latestEvent || state.globalActiveLegacyRetired ||
    state.revision >= Number.MAX_SAFE_INTEGER || !build.everPublished || build.effectiveVersionId === build.sourceVersionId) return null;

  if (operation === 'rollback') {
    if (state.revision < 2 || build.active || build.effectiveVersionId === state.activeEffectiveVersionId) return null;
    return { operation, context: { expectedFingerprint: build.fingerprint, expectedRevision: state.revision,
      expectedCurrentVersionId: state.activeEffectiveVersionId } };
  }
  // Emergency legacy recovery is only possible immediately after RGE's first historic cutover.
  const event = state.latestEvent;
  if (state.globalActiveLegacyVersionId !== null || networkCode !== 'rge' || state.revision !== 1 || event.action !== 'activated' ||
    event.previousVersionId !== null || !event.retiredLegacyVersionId || event.restoredLegacyVersionId !== null ||
    event.resumedLegacyVersionId !== null || !build.active || build.effectiveVersionId !== state.activeEffectiveVersionId ||
    build.effectiveVersionId !== event.effectiveVersionId || build.fingerprint !== event.fingerprint ||
    build.effectiveVersionId === event.retiredLegacyVersionId) return null;
  return { operation, context: { expectedFingerprint: build.fingerprint, expectedRevision: 1, legacyVersionId: event.retiredLegacyVersionId } };
}

export function canRecoverPublication(operation: RecoveryOperation, build: PublicationBuild, state: PublicationState | undefined, networkCode?: string) {
  return state !== undefined && recoveryContext(operation, build, state, networkCode) !== null;
}

function validReceipt(event: PublicationEvent, build: PublicationBuild, submission: RecoveryRequest) {
  const { request } = submission;
  if (event.networkId !== build.networkId || event.effectiveVersionId !== build.effectiveVersionId ||
    event.revision !== request.expectedRevision + 1 || event.fingerprint !== request.expectedFingerprint ||
    event.reason !== request.reason || event.retiredLegacyVersionId !== null || event.resumedLegacyVersionId !== null) return false;
  if (submission.operation === 'rollback') {
    return event.action === 'rolled_back' && event.previousVersionId === submission.request.expectedCurrentVersionId &&
      event.restoredLegacyVersionId === null;
  }
  // The event records the failed effective feed in both effective and previous ID, not the restored legacy ID.
  return event.action === 'legacy_restored' && event.previousVersionId === build.effectiveVersionId &&
    event.restoredLegacyVersionId === submission.request.legacyVersionId;
}

type ConfirmationProps = { build: PublicationBuild; check: RecoveryCheck; busy: boolean;
  onCancel: () => void; onConfirm: (reason: string) => void };

function RecoveryConfirmation({ build, check, busy, onCancel, onConfirm }: ConfirmationProps) {
  const restore = check.operation === 'restore';
  const reasonId = useId();
  const confirmId = useId();
  const globalId = useId();
  const [reason, setReason] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [globalConfirmed, setGlobalConfirmed] = useState(false);
  const normalized = reason.trim();
  const length = Array.from(normalized).length;
  const canSubmit = !busy && length > 0 && length <= 500 && !normalized.includes('\0') && confirmed && (!restore || globalConfirmed);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (canSubmit) onConfirm(normalized);
  }

  return (
    <form aria-label={restore ? 'Confirmation de restauration historique' : 'Confirmation du retour arrière'} className="space-y-4" onSubmit={submit}>
      <Alert variant="destructive"><AlertDescription>
        {restore ? 'Cette opération rétablit le GTFS historique global en lecture seule. Le serveur vérifie notamment qu’aucun autre réseau n’est actif et que le snapshot historique reste exploitable.'
          : 'Cette opération remet en exploitation une version effective précédemment publiée. Le serveur vérifie ses données scellées et ses jours de service restants, sans utiliser les brouillons actuels.'}
      </AlertDescription></Alert>
      <dl className="grid gap-3 rounded-lg bg-muted/50 p-3 text-xs sm:grid-cols-2">
        <div><dt className="text-muted-foreground">Réseau</dt><dd className="break-all font-mono">{build.networkId}</dd></div>
        <div><dt className="text-muted-foreground">Révision vérifiée</dt><dd className="tabular-nums">{check.context.expectedRevision}</dd></div>
        <div><dt className="text-muted-foreground">Version effective actuellement active</dt><dd className="break-all font-mono">{check.state.activeEffectiveVersionId}</dd></div>
        <div><dt className="text-muted-foreground">{restore ? 'Version historique cible (globale)' : 'Version effective cible'}</dt>
          <dd className="break-all font-mono">{check.operation === 'restore' ? check.context.legacyVersionId : build.effectiveVersionId}</dd></div>
        <div className="sm:col-span-2"><dt className="text-muted-foreground">{restore ? 'Empreinte de la version effective remplacée' : 'Empreinte de la version effective cible'}</dt>
          <dd className="break-all font-mono">{check.context.expectedFingerprint}</dd></div>
      </dl>
      <fieldset disabled={busy} className="space-y-3">
        <label htmlFor={reasonId} className="block text-sm font-medium">Motif de l’opération</label>
        <textarea id={reasonId} rows={3} value={reason} onChange={(event) => { setReason(event.target.value); setConfirmed(false); setGlobalConfirmed(false); }}
          className="w-full resize-y rounded-md border bg-background p-3 text-sm" />
        <p className={`text-right text-xs ${length > 500 ? 'text-destructive' : 'text-muted-foreground'}`}>{length} / 500</p>
        <div className="flex items-start gap-2">
          <input id={confirmId} type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} className="mt-1 size-4 shrink-0 accent-primary" />
          <label htmlFor={confirmId} className="text-sm">{restore ? 'Je confirme la restauration historique en exploitation.' : 'Je confirme le retour arrière en exploitation.'}</label>
        </div>
        {restore && <div className="flex items-start gap-2">
          <input id={globalId} type="checkbox" checked={globalConfirmed} onChange={(event) => setGlobalConfirmed(event.target.checked)} className="mt-1 size-4 shrink-0 accent-primary" />
          <label htmlFor={globalId} className="text-sm">Je confirme l’impact global de cette restauration.</label>
        </div>}
      </fieldset>
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={onCancel}>Annuler l’opération</Button>
        <Button type="submit" size="sm" variant="destructive" disabled={!canSubmit}>{restore ? 'Confirmer la restauration historique' : 'Confirmer le retour arrière'}</Button>
      </div>
    </form>
  );
}

type PanelProps = { operation: RecoveryOperation; build: PublicationBuild; offset: number; networkCode?: string;
  currentState: PublicationState | undefined; stateFetching: boolean; onClose: () => void };

export function PublicationRecoveryPanel({ operation, build, offset, networkCode, currentState, stateFetching, onClose }: PanelProps) {
  const queryClient = useQueryClient();
  const panelRef = useRef<HTMLElement>(null);
  const submitting = useRef(false);
  useEffect(() => { panelRef.current?.focus(); }, []);
  const pending = useIsMutating({ mutationKey: PUBLICATION_LIFECYCLE_KEY });
  const prefix = ['networks', build.networkId, 'publications'] as const;
  const restore = operation === 'restore';
  const title = restore ? 'Restauration historique' : 'Retour arrière de publication';
  const checks = useQuery({
    queryKey: [...prefix, 'recovery-check', operation, build.effectiveVersionId, build.fingerprint, offset, networkCode],
    queryFn: async ({ signal }): Promise<RecoveryCheck> => {
      // 1. Re-read state and immutable build, but never run a preflight on current drafts.
      const { state, fresh } = await readFreshPublicationTarget(queryClient, build, offset, signal);
      const eligibility = recoveryContext(operation, fresh, state, networkCode);
      if (!eligibility) throw new Error('La version ou l’état du réseau ne permet plus cette opération.');
      return { state, ...eligibility };
    },
    retry: false, gcTime: 0, staleTime: Infinity, refetchOnMount: 'always',
    refetchOnWindowFocus: false, refetchOnReconnect: false, networkMode: 'always',
  });
  const mutation = useMutation({
    mutationKey: [...PUBLICATION_LIFECYCLE_KEY, build.networkId, build.effectiveVersionId, operation],
    retry: false, networkMode: 'always',
    mutationFn: async (submission: RecoveryRequest) => {
      // 2. Submit only the explicitly confirmed operation. The server validates the frozen snapshot under locks.
      const event = submission.operation === 'rollback'
        ? await rollbackPublication(build.networkId, build.effectiveVersionId, submission.request)
        : await restoreLegacyPublication(build.networkId, build.effectiveVersionId, submission.request);
      if (!validReceipt(event, build, submission)) throw new Error('Reçu incohérent.');
      return event;
    },
    onSettled: () => {
      submitting.current = false;
      // 3. Reconcile from GET projections on every outcome, including ambiguous timeout.
      invalidatePublicationLifecycleReads(queryClient, build.networkId);
    },
  });
  const busy = pending > 0 || mutation.isPending;
  const checking = checks.isPending || checks.fetchStatus !== 'idle' || stateFetching;
  const current = checks.isSuccess && !checks.isStale && currentState !== undefined && samePublicationState(checks.data.state, currentState);
  const ready = !checking && current && !mutation.isError && !mutation.isSuccess;

  function confirm(reason: string) {
    if (!ready || !checks.data || busy || submitting.current || queryClient.isFetching({ queryKey: [...prefix, 'state'], exact: true }) > 0 ||
      queryClient.isMutating({ mutationKey: PUBLICATION_LIFECYCLE_KEY }) > 0) return;
    const check = checks.data;
    submitting.current = true;
    if (check.operation === 'rollback') mutation.mutate({ operation: 'rollback', request: { ...check.context, reason, confirmed: true } });
    else mutation.mutate({ operation: 'restore', request: { ...check.context, reason, confirmed: true } });
  }

  return (
    <section ref={panelRef} tabIndex={-1} aria-label={title} aria-busy={checking || busy} className="space-y-4 rounded-lg border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">{title}</h3>
        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={onClose}>Fermer l’opération</Button>
      </div>
      {checking && !mutation.isSuccess && !mutation.isError && <p role="status" className="text-sm text-muted-foreground">Vérification de l’état et de la version scellée…</p>}
      {!checking && !current && !mutation.isSuccess && !mutation.isError && <Alert variant="destructive"><AlertDescription>
        Opération indisponible. {checks.isError && checks.error instanceof Error ? checks.error.message : 'L’état a changé. Fermez puis relancez les vérifications.'}
      </AlertDescription></Alert>}
      {ready && checks.data && <RecoveryConfirmation build={build} check={checks.data} busy={busy} onCancel={onClose} onConfirm={confirm} />}
      {mutation.isPending && <p role="status" className="text-sm text-muted-foreground">Opération en cours, ne répétez pas la demande.</p>}
      {mutation.isError && <Alert variant="destructive"><AlertDescription>
        {restore ? 'Impossible de confirmer la restauration historique.' : 'Impossible de confirmer le retour arrière.'}{' '}
        {mutation.error instanceof ApiError ? mutation.error.message : 'Le reçu ne correspond pas à la demande.'}
        {' '}Consultez l’état, les versions et l’historique actualisés avant toute nouvelle tentative.
      </AlertDescription></Alert>}
      {mutation.isSuccess && <Alert><AlertDescription>
        <p role="status" className="font-semibold">{restore ? 'Restauration historique enregistrée' : 'Retour arrière enregistré'}</p>
        <p>Révision de l’événement : {mutation.data.revision}. L’état de publication et l’historique sont relus pour connaître la version effectivement en exploitation.</p>
      </AlertDescription></Alert>}
    </section>
  );
}
