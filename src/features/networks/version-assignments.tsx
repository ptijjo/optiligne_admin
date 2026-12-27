'use client';

import { useState } from 'react';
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
};

function AssignmentCard({
  assignment,
}: {
  assignment: AssignmentListItem;
}) {
  const revoked = assignment.revokedAt != null;

  return (
    <article className="space-y-3 rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          {assignment.routeShortName && (
            <span className="shrink-0 rounded-md bg-primary px-2.5 py-1.5 text-sm font-semibold text-primary-foreground">
              {assignment.routeShortName}
            </span>
          )}

          <div className="min-w-0">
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

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex items-center gap-3 rounded-lg bg-muted/50 p-3">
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

        <div className="flex items-center gap-3 rounded-lg bg-muted/50 p-3">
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
    </article>
  );
}

function AssignmentList({
  networkId,
  versionId,
  active,
}: Props) {
  const [offset, setOffset] = useState(0);
  const [showCreate, setShowCreate] = useState(false);
  const [created, setCreated] = useState(false);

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
          {!active && !showCreate && (
            <Button
              type="button"
              size="sm"
              onClick={() => {
                setCreated(false);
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
            disabled={assignments.isFetching}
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

      {!active && showCreate && (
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
              />
            ))}
          </div>
        </>
      )}

      <div className="flex items-center justify-between gap-3">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={offset === 0 || assignments.isFetching}
          onClick={() =>
            setOffset((current) =>
              Math.max(0, current - ASSIGNMENT_PAGE_SIZE),
            )
          }
        >
          Précédent
        </Button>

        <span className="text-xs text-muted-foreground">
          Page {Math.floor(offset / ASSIGNMENT_PAGE_SIZE) + 1}
        </span>

        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={
            !assignments.data?.hasMore ||
            assignments.isFetching ||
            assignments.isError ||
            offset + ASSIGNMENT_PAGE_SIZE > 10000
          }
          onClick={() =>
            setOffset((current) =>
              current + ASSIGNMENT_PAGE_SIZE,
            )
          }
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
      key={`${props.networkId}:${props.versionId}`}
      {...props}
    />
  );
}