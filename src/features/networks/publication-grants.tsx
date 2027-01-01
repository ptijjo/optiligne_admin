'use client';

import { useId, useRef, useState, type FormEvent } from 'react';
import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  grantPublicationAccess,
  listPublicationGrants,
  publicationGrantRequestSchema,
  publicationRevokeGrantRequestSchema,
  revokePublicationAccess,
  PUBLICATION_MAX_OFFSET,
  PUBLICATION_PAGE_SIZE,
  type PublicationGrant,
} from '@/features/networks/publication-api';

const publicationGrantListKey = (networkId: string) => ['networks', networkId, 'publications', 'grants'] as const;
export const PUBLICATION_GRANT_MUTATION_KEY = (networkId: string) =>
  [...publicationGrantListKey(networkId), 'change'] as const;

type Editor = { action: 'granted' } | { action: 'revoked'; grant: PublicationGrant };
type Change = { action: 'granted' | 'revoked'; adminUserId: string; reason: string };

type FormProps = {
  editor: Editor;
  busy: boolean;
  available: boolean;
  onCancel: () => void;
  onConfirm: (change: Change) => void;
};

function PublicationGrantForm({ editor, busy, available, onCancel, onConfirm }: FormProps) {
  const grant = editor.action === 'granted';
  const accountId = useId();
  const reasonId = useId();
  const confirmId = useId();
  const [account, setAccount] = useState('');
  const [reason, setReason] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const target = editor.action === 'revoked' ? editor.grant.adminUserId : account.trim();
  const parsed = grant
    ? publicationGrantRequestSchema.safeParse({ adminUserId: target, reason })
    : publicationRevokeGrantRequestSchema.safeParse({ reason });
  const canSubmit = available && !busy && parsed.success && confirmed;
  const length = Array.from(reason.trim()).length;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit || !parsed.success) return;
    onConfirm({ action: editor.action, adminUserId: target, reason: parsed.data.reason });
  }

  return (
    <form aria-label={grant ? 'Attribution d’une habilitation' : 'Révocation d’une habilitation'}
      onSubmit={submit} className="space-y-4 rounded-xl border bg-card p-4 sm:p-5">
      <div className="space-y-1">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          {grant ? 'Nouvelle habilitation réseau' : 'Habilitation à révoquer'}
        </p>
        <h4 className="font-semibold">{grant ? 'Attribuer un droit de publication' : 'Révoquer un droit de publication'}</h4>
      </div>
      {!grant && editor.action === 'revoked' && (
        <div className="space-y-1 rounded-lg border bg-muted/30 p-3">
          <p className="break-all text-sm font-medium">{editor.grant.email || 'Compte administrateur'}</p>
          <p className="break-all font-mono text-xs">{editor.grant.adminUserId}</p>
        </div>
      )}
      <Alert className="items-start" variant={grant ? 'default' : 'destructive'}><AlertDescription>
        {grant ? 'Ce droit autorise les publications ordinaires sur ce réseau uniquement.' :
          'Ce compte perdra son droit de publication sur ce réseau. Cette opération ne modifie pas les droits globaux.'}
      </AlertDescription></Alert>
      <fieldset disabled={busy} className="space-y-3">
        {grant && (
          <div className="space-y-2">
            <label htmlFor={accountId} className="block text-sm font-medium">Identifiant du compte</label>
            <input id={accountId} value={account} onChange={(event) => {
              setAccount(event.target.value); setConfirmed(false);
            }} className="min-h-11 w-full rounded-md border bg-background px-3 py-2 text-sm" autoComplete="off" />
            <p className="text-xs text-muted-foreground">Identifiant exact du compte administrateur (32 caractères maximum).</p>
          </div>
        )}
        <div className="space-y-2">
          <label htmlFor={reasonId} className="block text-sm font-medium">
            {grant ? 'Motif de l’attribution' : 'Motif de la révocation'}
          </label>
          <textarea id={reasonId} rows={3} value={reason} onChange={(event) => {
            setReason(event.target.value); setConfirmed(false);
          }} className="min-h-24 w-full resize-y rounded-md border bg-background p-3 text-sm" />
          <p className={`text-right text-xs ${length > 500 ? 'text-destructive' : 'text-muted-foreground'}`}>{length} / 500</p>
        </div>
        <div className="flex items-start gap-3 rounded-lg border bg-muted/30 p-3">
          <input id={confirmId} type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)}
            className="mt-1 size-4 shrink-0 accent-primary" />
          <label htmlFor={confirmId} className="text-sm">
            {grant ? 'Je confirme l’attribution de ce droit.' : 'Je confirme la révocation de ce droit.'}
          </label>
        </div>
      </fieldset>
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button className="w-full sm:w-auto" type="button" variant="outline" disabled={busy} onClick={onCancel}>Annuler</Button>
        <Button className="w-full sm:w-auto" type="submit" variant={grant ? 'default' : 'destructive'} disabled={!canSubmit}>
          {grant ? 'Confirmer l’attribution' : 'Confirmer la révocation'}
        </Button>
      </div>
      {busy && <p role="status" className="text-sm text-muted-foreground">Enregistrement en cours…</p>}
    </form>
  );
}

// Mounted only after the parent permission gate has verified canManageGrants.
// This component has no way to change the global superadmin role.
export function PublicationGrantPanel({ networkId }: { networkId: string }) {
  const queryClient = useQueryClient();
  const [offset, setOffset] = useState(0);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [success, setSuccess] = useState<Change['action'] | null>(null);
  const submitting = useRef(false);
  const prefix = publicationGrantListKey(networkId);
  const mutationKey = PUBLICATION_GRANT_MUTATION_KEY(networkId);
  const pending = useIsMutating({ mutationKey });
  const page = useQuery({
    queryKey: [...prefix, offset],
    queryFn: ({ signal }) => listPublicationGrants(networkId, offset, signal),
    retry: false,
    staleTime: 0,
    refetchOnMount: 'always',
  });
  const mutation = useMutation({
    mutationKey,
    retry: false,
    networkMode: 'always',
    mutationFn: async (change: Change) => {
      const result = change.action === 'granted'
        ? await grantPublicationAccess(networkId, { adminUserId: change.adminUserId, reason: change.reason })
        : await revokePublicationAccess(networkId, change.adminUserId, { reason: change.reason });
      if (result.networkId !== networkId || result.adminUserId !== change.adminUserId ||
          result.action !== change.action || result.reason !== change.reason) {
        throw new Error('Reçu d’habilitation incohérent.');
      }
      return result;
    },
    onSuccess: (_receipt, change) => {
      setSuccess(change.action);
      setEditor(null);
    },
    onError: () => {
      setSuccess(null);
      setEditor(null);
    },
    onSettled: async () => {
      // Errors may follow a committed change. Reconcile only through a read.
      // Never repeat a command automatically.
      try {
        await queryClient.invalidateQueries({ queryKey: prefix });
      } finally {
        submitting.current = false;
      }
    },
  });
  const busy = mutation.isPending || pending > 0;
  const fresh = page.isSuccess && !page.isFetching;
  const canEdit = fresh && !busy && editor === null;
  const targetStillPresent = editor?.action !== 'revoked' ||
    (page.isSuccess && page.data.items.some((item) => item.adminUserId === editor.grant.adminUserId));

  function start(next: Editor) {
    if (!canEdit) return;
    mutation.reset();
    setSuccess(null);
    setEditor(next);
  }
  function submit(change: Change) {
    if (!editor || !fresh || !targetStillPresent || busy || submitting.current || queryClient.isMutating({ mutationKey }) > 0 ||
        queryClient.isFetching({ queryKey: [...prefix, offset], exact: true }) > 0 ||
        editor.action !== change.action ||
        (editor.action === 'revoked' && editor.grant.adminUserId !== change.adminUserId)) return;
    submitting.current = true;
    mutation.mutate(change);
  }
  function changePage(next: number) {
    if (busy || editor !== null || page.isFetching) return;
    mutation.reset();
    setSuccess(null);
    setOffset(next);
  }

  return (
    <section aria-label="Habilitations de publication" className="space-y-4 rounded-lg border p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="font-semibold">Habilitations de publication</h3>
          <p className="mt-1 text-sm text-muted-foreground">Comptes autorisés à publier sur ce réseau.</p>
        </div>
        <Button className="w-full sm:w-auto" type="button" variant="outline" size="sm" disabled={page.isFetching || busy || editor !== null}
          onClick={() => void page.refetch()}>
          <RefreshCw className="size-3" /> Actualiser la liste des habilitations
        </Button>
      </div>
      {page.isPending && <p role="status" className="text-sm text-muted-foreground">Chargement des habilitations…</p>}
      {page.isError && <Alert variant="destructive"><AlertDescription>Impossible de charger les habilitations.</AlertDescription></Alert>}
      {success && <p role="status" className="text-sm font-medium text-primary">
        {success === 'granted' ? 'Habilitation attribuée.' : 'Habilitation révoquée.'}
      </p>}
      {mutation.isError && <Alert variant="destructive"><AlertDescription>
        Impossible de confirmer la modification. Consultez la liste actualisée avant toute nouvelle tentative.
      </AlertDescription></Alert>}
      {editor && !targetStillPresent && <Alert variant="destructive"><AlertDescription>
        Cette habilitation a changé. Annulez puis consultez la liste actualisée.
      </AlertDescription></Alert>}
      {editor && <PublicationGrantForm editor={editor} busy={busy} available={fresh && targetStillPresent}
        onCancel={() => setEditor(null)} onConfirm={submit} />}
      {page.isSuccess && (
        <>
          {page.data.items.length === 0 ? (
            <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">Aucun compte habilité sur ce réseau.</p>
          ) : (
            <ul className="space-y-2">
              {page.data.items.map((item) => (
                <li key={item.adminUserId} aria-label={item.adminUserId} className="flex flex-col items-stretch gap-3 rounded-lg border-l-4 border-l-primary bg-card p-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Compte habilité sur ce réseau</p>
                    <p className="break-all text-sm font-medium">{item.email || 'Compte administrateur'}</p>
                    <p className="mt-1 break-all font-mono text-xs text-muted-foreground">{item.adminUserId}</p>
                  </div>
                  <Button className="w-full sm:w-auto" type="button" variant="outline" size="sm" disabled={!canEdit}
                    onClick={() => start({ action: 'revoked', grant: item })}>Révoquer</Button>
                </li>
              ))}
            </ul>
          )}
          {editor === null && fresh && <Button className="w-full sm:w-auto" type="button" size="sm" disabled={!canEdit}
            onClick={() => start({ action: 'granted' })}>Attribuer une habilitation</Button>}
        </>
      )}
      <div className="flex flex-col items-stretch gap-2 sm:flex-row sm:items-center sm:justify-between">
        <Button className="w-full sm:w-auto" type="button" variant="outline" size="sm"
          disabled={offset === 0 || busy || editor !== null || page.isFetching}
          onClick={() => changePage(Math.max(0, offset - PUBLICATION_PAGE_SIZE))}>Précédent</Button>
        <p className="order-first self-center text-xs text-muted-foreground sm:order-none">Page {Math.floor(offset / PUBLICATION_PAGE_SIZE) + 1}</p>
        <Button className="w-full sm:w-auto" type="button" variant="outline" size="sm"
          disabled={!fresh || !page.data?.hasMore || offset + PUBLICATION_PAGE_SIZE > PUBLICATION_MAX_OFFSET ||
            busy || editor !== null}
          onClick={() => changePage(offset + PUBLICATION_PAGE_SIZE)}>Suivant</Button>
      </div>
    </section>
  );
}
