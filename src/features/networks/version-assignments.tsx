'use client';

import { useState, type ReactNode } from 'react';
import { AssignmentLifecycle } from '@/features/networks/assignment-lifecycle';
import { AssignmentHistory } from '@/features/networks/assignment-history';
import { AssignmentCreate } from '@/features/networks/assignment-create';
import { useQuery } from '@tanstack/react-query';
import { Bus, Building2, MapPin, RefreshCw } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Skeleton } from '@/components/ui/skeleton';

import {
  ASSIGNMENT_PAGE_SIZE,
  listAssignments,
  type AssignmentListItem,
} from '@/features/networks/assignment-api';

type Props = {
  networkId: string;
  versionId: string;
  active: boolean;
  canEdit?: boolean;
};

function AssignmentCard({
  assignment,
  children,
}: {
  assignment: AssignmentListItem;
  children?: ReactNode;
}) {
  const revoked = assignment.revokedAt != null;

  return (
    <article className="space-y-3 rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b pb-3">
        <div className="flex min-w-0 items-start gap-3">
          {assignment.routeShortName && (
            <span className="shrink-0 rounded-md bg-primary px-2.5 py-1.5 text-sm font-semibold text-primary-foreground">
              {assignment.routeShortName}
            </span>
          )}

          <div className="min-w-0">
            <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              Ligne
            </p>
            <h4 className="break-all text-sm font-semibold">
              {assignment.routeLongName || assignment.routeId}
            </h4>

            {assignment.routeLongName && (
              <p className="mt-1 break-all text-xs text-muted-foreground">
                {assignment.routeId}
              </p>
            )}
          </div>
        </div>

        <Badge
          variant={revoked ? 'secondary' : 'outline'}
          className={
            revoked
              ? ''
              : 'border-primary/30 bg-primary/5 text-primary'
          }
        >
          {revoked ? 'Révoquée' : 'Affectée'}
        </Badge>
      </div>

      <div data-assignment-summary className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="flex min-w-0 items-center gap-3 rounded-lg border bg-muted/30 p-3">
          <Building2 className="size-4 shrink-0 text-muted-foreground" />

          <div className="min-w-0">
            <p className="text-xs text-muted-foreground">
              Transporteur
            </p>

            <p className="break-words text-sm font-medium">
              {assignment.operatorName ||
                assignment.operatorCode ||
                assignment.operatorId}
            </p>
          </div>
        </div>

        <div className="flex min-w-0 items-center gap-3 rounded-lg border bg-muted/30 p-3">
          <MapPin className="size-4 shrink-0 text-muted-foreground" />

          <div className="min-w-0">
            <p className="text-xs text-muted-foreground">
              Dépôt
            </p>

            <p className="break-words text-sm font-medium">
              {assignment.depotName ||
                assignment.depotCode ||
                assignment.depotId}
            </p>
          </div>
        </div>
      </div>

      {!assignment.routePresent && (
        <Alert className="border-amber-500/30">
          <AlertDescription className="text-amber-700 dark:text-amber-400">
            Ligne absente de cette version
          </AlertDescription>
        </Alert>
      )}

      <div className="border-t pt-3">
        <p className="text-xs text-muted-foreground">
          Révision {assignment.revision}
        </p>
      </div>

      {children}
    </article>
  );
}

function AssignmentList({
  networkId,
  versionId,
  active,
  canEdit = false,
}: Props) {
  const [offset, setOffset] = useState(0);
  const [showCreate, setShowCreate] = useState(false);
  const [created, setCreated] = useState(false);
  const [updated, setUpdated] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [historyId, setHistoryId] = useState<string | null>(null);

  const editing = canEdit && !active && editingId !== null;

  const assignments = useQuery({
    queryKey: [
      'networks',
      networkId,
      versionId,
      'assignments',
      offset,
    ],
    queryFn: () =>
      listAssignments(networkId, versionId, offset),
    retry: false,
  });

  return (
    <section className="space-y-4 border-t pt-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Bus className="size-5 text-primary" />

          <h3 className="font-semibold">
            Gestion des affectations
          </h3>
        </div>

        <div className="flex flex-wrap gap-2">
          {canEdit && !active && !showCreate && !editing && (
            <Button
              type="button"
              size="sm"
              onClick={() => {
                setCreated(false);
                setUpdated(false);
                setEditingId(null);
                setHistoryId(null);
                setShowCreate(true);
              }}
            >
              Nouvelle affectation
            </Button>
          )}

          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={assignments.isFetching || editing || showCreate}
            onClick={() => void assignments.refetch()}
          >
            <RefreshCw className="mr-2 size-4" />
            Actualiser
          </Button>
        </div>
      </div>

      {created && (
        <p role="status" className="text-sm text-primary">
          Affectation créée avec succès.
        </p>
      )}

      {updated && (
        <p role="status" className="text-sm text-primary">
          Affectation mise à jour avec succès.
        </p>
      )}

      {editing &&
        (!assignments.isSuccess ||
          !assignments.data.items.some(
            (item) => item.id === editingId,
          )) && (
          <Alert>
            <AlertDescription className="space-y-3">
              <p>
                L’affectation sélectionnée n’est plus disponible.
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setEditingId(null)}
              >
                Fermer
              </Button>
            </AlertDescription>
          </Alert>
        )}

      {canEdit && !active && showCreate && (
        <AssignmentCreate
          networkId={networkId}
          versionId={versionId}
          active={active}
          onCancel={() => setShowCreate(false)}
          onCreated={() => {
            setShowCreate(false);
            setCreated(true);
            setOffset(0);
          }}
        />
      )}

      {assignments.isPending && (
        <div className="space-y-3">
          <Skeleton className="h-36 rounded-xl" />
          <Skeleton className="h-36 rounded-xl" />
        </div>
      )}

      {assignments.isError && (
        <Alert>
          <AlertDescription>
            Impossible de charger les affectations.
          </AlertDescription>
        </Alert>
      )}

      {assignments.isSuccess && (
        <>
          {assignments.data.items.length === 0 && (
            <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
              {offset === 0
                ? 'Aucune affectation enregistrée.'
                : 'Aucune affectation sur cette page.'}
            </p>
          )}

          <div className="grid gap-3 lg:grid-cols-2">
            {assignments.data.items.map((assignment) => (
              <AssignmentCard
                key={assignment.id}
                assignment={assignment}
              >
                {canEdit && !active && editingId === assignment.id ? (
                  <AssignmentLifecycle
                    assignment={assignment}
                    versionId={versionId}
                    active={active}
                    onCancel={() => setEditingId(null)}
                    onUpdated={() => {
                      setEditingId(null);
                      setCreated(false);
                      setUpdated(true);
                    }}
                  />
                ) : (
                    <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="w-full sm:w-auto"
                        aria-expanded={historyId === assignment.id}
                        disabled={editing || showCreate}
                        onClick={() =>
                          setHistoryId((current) =>
                            current === assignment.id
                              ? null
                              : assignment.id,
                          )
                        }
                      >
                        {historyId === assignment.id
                          ? 'Masquer l’historique'
                          : 'Historique'}
                      </Button>

                      {canEdit && !active &&
                        (assignment.revokedAt == null ||
                          assignment.routePresent) && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className={assignment.revokedAt == null ? 'w-full text-destructive sm:w-auto' : 'w-full sm:w-auto'}
                        disabled={
                          editing ||
                          showCreate ||
                          assignments.isFetching
                        }
                        onClick={() => {
                          setCreated(false);
                          setUpdated(false);
                          setHistoryId(null);
                          setEditingId(assignment.id);
                        }}
                      >
                        {assignment.revokedAt == null
                          ? 'Révoquer'
                          : 'Restaurer'}
                      </Button>
                      )}
                    </div>
                )}

                {historyId === assignment.id &&
                  !editing &&
                  !showCreate && (
                    <AssignmentHistory
                      networkId={networkId}
                      assignmentId={assignment.id}
                    />
                  )}
              </AssignmentCard>
            ))}
          </div>
        </>
      )}

      <div className="flex flex-col items-stretch justify-between gap-2 sm:flex-row sm:items-center">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={
            offset === 0 ||
            assignments.isFetching ||
            editing ||
            showCreate
          }
          onClick={() => {
            setHistoryId(null);
            setOffset((current) =>
              Math.max(0, current - ASSIGNMENT_PAGE_SIZE),
            );
          }}
        >
          Précédent
        </Button>

        <span className="order-first self-center text-xs text-muted-foreground sm:order-none">
          Page {Math.floor(offset / ASSIGNMENT_PAGE_SIZE) + 1}
        </span>

        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={
            !assignments.data?.hasMore ||
            editing ||
            showCreate ||
            assignments.isFetching ||
            assignments.isError ||
            offset + ASSIGNMENT_PAGE_SIZE > 10000
          }
          onClick={() => {
            setHistoryId(null);
            setOffset((current) =>
              current + ASSIGNMENT_PAGE_SIZE,
            );
          }}
        >
          Suivant
        </Button>
      </div>

      {assignments.isSuccess &&
        assignments.data.hasMore &&
        offset + ASSIGNMENT_PAGE_SIZE > 10000 && (
          <p className="text-xs text-muted-foreground">
            Limite de consultation atteinte.
          </p>
        )}
    </section>
  );
}

export function VersionAssignments(props: Props) {
  return (
    <AssignmentList
      key={`${props.networkId}:${props.versionId}:${props.active}:${props.canEdit ?? false}`}
      {...props}
    />
  );
}
