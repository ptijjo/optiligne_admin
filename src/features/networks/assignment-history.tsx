'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { History, RefreshCw, PlusCircle, Ban, CheckCircle } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription } from '@/components/ui/alert';

import {
  ASSIGNMENT_HISTORY_PAGE_SIZE,
  listAssignmentHistory,
  type AssignmentEvent,
} from '@/features/networks/assignment-api';

type Props = {
  networkId: string;
  assignmentId: string;
};

const actions = {
  created: {
    label: 'Création',
    icon: PlusCircle,
    color: 'text-primary',
  },
  revoked: {
    label: 'Révocation',
    icon: Ban,
    color: 'text-destructive',
  },
  restored: {
    label: 'Restauration',
    icon: CheckCircle,
    color: 'text-primary',
  },
};

function formatDate(value: string): string {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return new Intl.DateTimeFormat('fr-FR', {
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(date);
}

function HistoryEvent({ event }: { event: AssignmentEvent }) {
  const action = actions[event.action];
  const Icon = action.icon;

  return (
    <li className="flex gap-3 border-l pl-4">
      <Icon className={`mt-1 size-4 shrink-0 ${action.color}`} />

      <div className="min-w-0 flex-1 space-y-2 pb-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-semibold">{action.label}</p>
          <Badge variant="outline">Révision {event.revision}</Badge>
        </div>

        <p className="text-xs text-muted-foreground">
          {formatDate(event.createdAt)}
        </p>

        <p className="break-all text-xs text-muted-foreground">
          Auteur : {event.requestedBy}
        </p>

        {event.reason && (
          <p className="whitespace-pre-wrap break-words rounded-md bg-muted/50 p-3 text-sm">
            {event.reason}
          </p>
        )}
      </div>
    </li>
  );
}

function HistoryList({ networkId, assignmentId }: Props) {
  const [offset, setOffset] = useState(0);

  const history = useQuery({
    queryKey: [
      'networks',
      networkId,
      'assignment-history',
      assignmentId,
      offset,
    ],
    queryFn: () =>
      listAssignmentHistory(networkId, assignmentId, offset),
    retry: false,
  });

  return (
    <section className="space-y-4 rounded-lg border bg-background p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <History className="size-4 text-primary" />
          <h4 className="text-sm font-semibold">
            Historique des opérations
          </h4>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={history.isFetching}
          onClick={() => void history.refetch()}
        >
          <RefreshCw className="mr-2 size-3" />
          Actualiser l’historique
        </Button>
      </div>

      {history.isPending && (
        <p role="status" className="text-sm text-muted-foreground">
          Chargement de l’historique...
        </p>
      )}

      {history.isError && (
        <Alert variant="destructive">
          <AlertDescription>
            Impossible de charger l’historique.
          </AlertDescription>
        </Alert>
      )}

      {history.isSuccess && (
        history.data.items.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Aucun événement enregistré sur cette page.
          </p>
        ) : (
          <ol className="space-y-2">
            {history.data.items.map((event) => (
              <HistoryEvent key={event.revision} event={event} />
            ))}
          </ol>
        )
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-label="Page précédente de l’historique"
          disabled={offset === 0 || history.isFetching}
          onClick={() =>
            setOffset((current) =>
              Math.max(0, current - ASSIGNMENT_HISTORY_PAGE_SIZE),
            )
          }
        >
          Précédent
        </Button>

        <span className="text-xs text-muted-foreground">
          Page {Math.floor(offset / ASSIGNMENT_HISTORY_PAGE_SIZE) + 1}
        </span>

        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-label="Page suivante de l’historique"
          disabled={
            !history.data?.hasMore ||
            history.isFetching ||
            history.isError ||
            offset + ASSIGNMENT_HISTORY_PAGE_SIZE > 10000
          }
          onClick={() =>
            setOffset((current) =>
              current + ASSIGNMENT_HISTORY_PAGE_SIZE,
            )
          }
        >
          Suivant
        </Button>
      </div>

      {history.isSuccess &&
        history.data.hasMore &&
        offset + ASSIGNMENT_HISTORY_PAGE_SIZE > 10000 && (
          <p className="text-xs text-muted-foreground">
            Limite de consultation atteinte.
          </p>
        )}
    </section>
  );
}

export function AssignmentHistory(props: Props) {
  return (
    <HistoryList
      key={`${props.networkId}:${props.assignmentId}`}
      {...props}
    />
  );
}