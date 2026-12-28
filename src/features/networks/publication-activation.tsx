'use client';

import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { ApiError } from '@/api/errors';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  activatePublication, getPublicationPreflight, getPublicationState, listPublicationBuilds,
  type PublicationActivateRequest, type PublicationBuild, type PublicationEvent,
  type PublicationPreflight, type PublicationState,
} from '@/features/networks/publication-api';

export const PUBLICATION_LIFECYCLE_KEY = ['publication-lifecycle'] as const;

type ActivationContext = Omit<PublicationActivateRequest, 'confirmed' | 'reason'>;
type ActivationCheck = { state: PublicationState; context: ActivationContext; report: PublicationPreflight };

function activationContext(build: PublicationBuild, state: PublicationState): ActivationContext | null {
  if (state.networkId !== build.networkId || !state.enabled || build.active || build.everPublished ||
    state.revision >= Number.MAX_SAFE_INTEGER || build.effectiveVersionId === build.sourceVersionId ||
    build.effectiveVersionId === state.activeEffectiveVersionId ||
    build.effectiveVersionId === state.latestEvent?.effectiveVersionId ||
    build.effectiveVersionId === state.globalActiveLegacyVersionId) return null;

  const context: ActivationContext = {
    expectedFingerprint: build.fingerprint,
    expectedRevision: state.revision,
    expectedPreviousVersionId: state.latestEvent?.effectiveVersionId ?? null,
  };
  if (state.status === 'legacy_recovery') {
    const legacy = state.globalActiveLegacyVersionId;
    if (state.revision !== 2 || !legacy || !state.globalActiveLegacyRetired ||
      state.latestEvent?.action !== 'legacy_restored' || state.latestEvent.restoredLegacyVersionId !== legacy ||
      context.expectedPreviousVersionId === legacy) return null;
    return { ...context, resumeLegacyVersionId: legacy };
  }
  // A retired legacy feed is active only during global emergency recovery. Another network cannot take it over.
  if (state.globalActiveLegacyRetired) return null;
  if (state.globalActiveLegacyVersionId) {
    if (state.status !== 'unpublished' || state.revision !== 0) return null;
    return { ...context, retireLegacyVersionId: state.globalActiveLegacyVersionId };
  }
  return context;
}

export function canActivatePublication(build: PublicationBuild, state: PublicationState | undefined): boolean {
  return state !== undefined && activationContext(build, state) !== null;
}

function sameState(a: PublicationState, b: PublicationState) {
  return a.networkId === b.networkId && a.enabled === b.enabled && a.timezone === b.timezone &&
    a.revision === b.revision && a.status === b.status && a.activeEffectiveVersionId === b.activeEffectiveVersionId &&
    a.globalActiveLegacyVersionId === b.globalActiveLegacyVersionId && a.globalActiveLegacyRetired === b.globalActiveLegacyRetired &&
    a.latestEvent?.id === b.latestEvent?.id;
}

function validReceipt(event: PublicationEvent, build: PublicationBuild, request: PublicationActivateRequest) {
  return event.networkId === build.networkId && event.action === 'activated' &&
    event.revision === request.expectedRevision + 1 && event.previousVersionId === request.expectedPreviousVersionId &&
    event.effectiveVersionId === build.effectiveVersionId && event.fingerprint === request.expectedFingerprint &&
    event.retiredLegacyVersionId === (request.retireLegacyVersionId ?? null) &&
    event.resumedLegacyVersionId === (request.resumeLegacyVersionId ?? null) &&
    event.restoredLegacyVersionId === null && event.reason === request.reason;
}

type ConfirmationProps = { build: PublicationBuild; check: ActivationCheck; busy: boolean;
  onCancel: () => void; onConfirm: (request: PublicationActivateRequest) => void };

function ActivationConfirmation({ build, check, busy, onCancel, onConfirm }: ConfirmationProps) {
  const reasonId = useId();
  const confirmId = useId();
  const legacyId = useId();
  const [reason, setReason] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [legacyConfirmed, setLegacyConfirmed] = useState(false);
  const legacyTarget = check.context.retireLegacyVersionId ?? check.context.resumeLegacyVersionId;
  const normalized = reason.trim();
  const length = Array.from(normalized).length;
  const validReason = length > 0 && length <= 500 && !normalized.includes('\0');
  const canSubmit = !busy && validReason && confirmed && (!legacyTarget || legacyConfirmed);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (canSubmit) onConfirm({ ...check.context, confirmed: true, reason: normalized });
  }

  return (
    <form aria-label="Confirmation d’activation" className="space-y-4" onSubmit={submit}>
      <Alert variant="destructive"><AlertDescription>
        Cette opération modifie le GTFS utilisé en exploitation. Le serveur vérifie à nouveau les conditions de publication avant toute bascule.
      </AlertDescription></Alert>
      <dl className="grid gap-3 rounded-lg bg-muted/50 p-3 text-xs sm:grid-cols-2">
        <div><dt className="text-muted-foreground">Réseau</dt><dd className="break-all font-mono">{build.networkId}</dd></div>
        <div><dt className="text-muted-foreground">Version effective cible</dt><dd className="break-all font-mono">{build.effectiveVersionId}</dd></div>
        <div><dt className="text-muted-foreground">Source d’origine</dt><dd className="break-all font-mono">{build.sourceVersionId}</dd></div>
        <div><dt className="text-muted-foreground">Révision vérifiée</dt><dd className="tabular-nums">{check.context.expectedRevision}</dd></div>
        <div><dt className="text-muted-foreground">{check.state.status === 'active' ? 'Version effective actuellement active (précédente)' : 'Version effective précédente (historique)'}</dt><dd className="break-all font-mono">{check.context.expectedPreviousVersionId ?? 'Aucune'}</dd></div>
        {check.state.status === 'legacy_recovery' && <div><dt className="text-muted-foreground">Version effective actuellement active</dt><dd className="break-all font-mono">Aucune</dd></div>}
        <div className="sm:col-span-2"><dt className="text-muted-foreground">Empreinte vérifiée</dt><dd className="break-all font-mono">{check.context.expectedFingerprint}</dd></div>
      </dl>
      {check.report.warnings.length > 0 && (
        <Alert><AlertDescription>
          <p>Le contrôle opérationnel a signalé les avertissements suivants :</p>
          <ul className="mt-2 space-y-1">
            {check.report.warnings.map((issue, index) => <li key={`${issue.code}:${index}`} className="break-words">
              {issue.code === 'stop_distance_warning' ? 'Distances arrêt-tracé au-delà du seuil d’avertissement' : issue.code} : {issue.count}
            </li>)}
          </ul>
        </AlertDescription></Alert>
      )}
      {legacyTarget && (
        <Alert variant="destructive"><AlertDescription>
          <p>{check.context.retireLegacyVersionId ? 'Bascule initiale : retrait du GTFS historique global.' : 'Reprise : sortie de la récupération historique globale.'}</p>
          <p className="mt-1 break-all font-mono text-xs">{legacyTarget}</p>
          <p>Cette opération affecte le mode historique global, au-delà de la seule version affichée.</p>
        </AlertDescription></Alert>
      )}
      <fieldset disabled={busy} className="space-y-3">
        <label htmlFor={reasonId} className="block text-sm font-medium">Motif d’activation</label>
        <textarea id={reasonId} rows={3} value={reason} onChange={(event) => { setReason(event.target.value); setConfirmed(false); setLegacyConfirmed(false); }}
          className="w-full resize-y rounded-md border bg-background p-3 text-sm" />
        <p className={`text-right text-xs ${length > 500 ? 'text-destructive' : 'text-muted-foreground'}`}>{length} / 500</p>
        <div className="flex items-start gap-2">
          <input id={confirmId} type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} className="mt-1 size-4 shrink-0 accent-primary" />
          <label htmlFor={confirmId} className="text-sm">Je confirme l’activation en exploitation.</label>
        </div>
        {legacyTarget && (
          <div className="flex items-start gap-2">
            <input id={legacyId} type="checkbox" checked={legacyConfirmed} onChange={(event) => setLegacyConfirmed(event.target.checked)} className="mt-1 size-4 shrink-0 accent-primary" />
            <label htmlFor={legacyId} className="text-sm">{check.context.retireLegacyVersionId
              ? 'Je confirme le retrait de la version historique globale.' : 'Je confirme la sortie de récupération historique.'}</label>
          </div>
        )}
      </fieldset>
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={onCancel}>Annuler l’activation</Button>
        <Button type="submit" size="sm" variant="destructive" disabled={!canSubmit}>Confirmer l’activation</Button>
      </div>
    </form>
  );
}

type PanelProps = { build: PublicationBuild; offset: number; currentState: PublicationState | undefined; stateFetching: boolean; onClose: () => void };

export function PublicationActivationPanel({ build, offset, currentState, stateFetching, onClose }: PanelProps) {
  const queryClient = useQueryClient();
  const submitting = useRef(false);
  const panelRef = useRef<HTMLElement>(null);
  useEffect(() => { panelRef.current?.focus(); }, []);
  const pending = useIsMutating({ mutationKey: PUBLICATION_LIFECYCLE_KEY });
  const prefix = ['networks', build.networkId, 'publications'] as const;
  const checks = useQuery({
    queryKey: [...prefix, 'activation-check', build.effectiveVersionId, build.fingerprint, offset],
    queryFn: async ({ signal }): Promise<ActivationCheck> => {
      // 1. Read the actual audit head and the selected immutable build again.
      const [state, page] = await Promise.all([
        queryClient.fetchQuery({ queryKey: [...prefix, 'state'], staleTime: 0, retry: false,
          queryFn: async ({ signal: stateSignal }) => {
            const fresh = await getPublicationState(build.networkId, stateSignal);
            if (fresh.networkId !== build.networkId) throw new Error('Réseau inattendu.');
            return fresh;
          } }),
        listPublicationBuilds(build.networkId, offset, signal),
      ]);
      if (page.offset !== offset || page.items.some((item) => item.networkId !== build.networkId)) throw new Error('Liste de versions incohérente.');
      const matches = page.items.filter((item) => item.effectiveVersionId === build.effectiveVersionId);
      const fresh = matches[0];
      if (matches.length !== 1 || !fresh || fresh.fingerprint !== build.fingerprint || fresh.sourceVersionId !== build.sourceVersionId) {
        throw new Error('La version a changé ou n’apparaît plus dans la page consultée. Actualisez la liste.');
      }
      const context = activationContext(fresh, state);
      if (!context) throw new Error('La version ou l’état du réseau ne permet plus une activation.');
      // 2. Require a new operational report with the exact fingerprint of the already-built version.
      const report = await getPublicationPreflight(build.networkId, build.sourceVersionId, signal);
      if (report.source.networkId !== build.networkId || report.source.versionId !== build.sourceVersionId ||
        !report.readyForPreparation || report.preparationFingerprint !== build.fingerprint) {
        throw new Error('Le contrôle ne correspond plus à la version préparée. Recontrôlez puis préparez une nouvelle version si nécessaire.');
      }
      return { state, context, report };
    },
    retry: false, gcTime: 0, staleTime: Infinity, refetchOnMount: 'always',
    refetchOnWindowFocus: false, refetchOnReconnect: false, networkMode: 'always',
  });
  const mutation = useMutation({
    mutationKey: [...PUBLICATION_LIFECYCLE_KEY, build.networkId, build.effectiveVersionId],
    retry: false, networkMode: 'always',
    mutationFn: async (request: PublicationActivateRequest) => {
      // 3. POST only the explicitly confirmed, checked snapshot; backend locks and revalidates it.
      const event = await activatePublication(build.networkId, build.effectiveVersionId, request);
      if (!validReceipt(event, build, request)) throw new Error('Reçu d’activation incohérent.');
      return event;
    },
    onSettled: () => {
      submitting.current = false;
      // 4. A timeout may follow a committed event. Invalidate read models, never infer state from the receipt, never retry POST.
      // Legacy cutover/recovery is global, so refresh cached publication projections for all networks.
      void queryClient.invalidateQueries({ predicate: ({ queryKey }) => queryKey[0] === 'networks' && queryKey[2] === 'publications' &&
        (queryKey[3] === 'state' || queryKey[3] === 'builds' || queryKey[3] === 'history') });
      void queryClient.invalidateQueries({ predicate: ({ queryKey }) => queryKey[0] === 'networks' && queryKey[2] === 'publications' &&
        queryKey[3] === 'activation-check', refetchType: 'none' });
    },
  });
  const busy = pending > 0 || mutation.isPending;
  const checking = checks.isPending || checks.fetchStatus !== 'idle' || stateFetching;
  const current = checks.isSuccess && !checks.isStale && currentState !== undefined && sameState(checks.data.state, currentState);
  const ready = !checking && current && !mutation.isError && !mutation.isSuccess;

  function confirm(request: PublicationActivateRequest) {
    if (!ready || busy || submitting.current || queryClient.isFetching({ queryKey: [...prefix, 'state'], exact: true }) > 0 ||
      queryClient.isMutating({ mutationKey: PUBLICATION_LIFECYCLE_KEY }) > 0) return;
    submitting.current = true;
    mutation.mutate(request);
  }

  return (
    <section ref={panelRef} tabIndex={-1} aria-label="Activation de la version effective" aria-busy={checking || busy} className="space-y-4 rounded-lg border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">Activation de la version effective</h3>
        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={onClose}>Fermer l’activation</Button>
      </div>
      {checking && !mutation.isSuccess && !mutation.isError && <p role="status" className="text-sm text-muted-foreground">Vérification de l’état et du contrôle opérationnel…</p>}
      {!checking && !current && !mutation.isSuccess && !mutation.isError && (
        <Alert variant="destructive"><AlertDescription>
          Activation indisponible. {checks.isError && checks.error instanceof Error ? checks.error.message : 'L’état a changé. Fermez puis relancez les vérifications.'}
        </AlertDescription></Alert>
      )}
      {ready && checks.data && <ActivationConfirmation build={build} check={checks.data} busy={busy} onCancel={onClose} onConfirm={confirm} />}
      {mutation.isPending && <p role="status" className="text-sm text-muted-foreground">Activation en cours, ne répétez pas la demande.</p>}
      {mutation.isError && <Alert variant="destructive"><AlertDescription>
        Impossible de confirmer l’activation. {mutation.error instanceof ApiError ? mutation.error.message : 'Le reçu ne correspond pas à la demande.'}
        {' '}Consultez l’état, les versions et l’historique actualisés avant toute nouvelle tentative.
      </AlertDescription></Alert>}
      {mutation.isSuccess && <Alert><AlertDescription>
        <p role="status" className="font-semibold">Activation enregistrée</p>
        <p>Révision de l’événement : {mutation.data.revision}. L’état de publication et l’historique sont relus pour connaître la version effectivement en exploitation.</p>
      </AlertDescription></Alert>}
    </section>
  );
}
