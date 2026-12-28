'use client';

import { useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';

import { api } from '@/api/client';
import { isApiError } from '@/api/errors';
import { networkCircuitWriteKey } from '@/features/networks/network-permissions-api';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { editorStopSchema } from '@/features/editor/schemas';

const MapCanvas = dynamic(
  () =>
    import('@/features/editor/map-canvas').then(
      (module) => module.MapCanvas,
    ),
  { ssr: false },
);

const circuitStopSchema = editorStopSchema.extend({
  officialLat: z.number(),
  officialLng: z.number(),
  revision: z.number().int().nonnegative(),
  canEdit: z.boolean(),
  needsRebase: z.boolean(),
});

const circuitSchema = z.object({
  routeId: z.string(),
  shortName: z.string(),
  longName: z.string(),
  tripId: z.string(),
  shapeId: z.string(),
  feedVersion: z.string(),
  active: z.boolean(),
  hasOfficialShape: z.boolean(),
  shape: z.object({
    type: z.literal('LineString'),
    coordinates: z.array(z.array(z.number()).min(2)),
  }),
  stops: z.array(circuitStopSchema),
});

const correctionResponseSchema = z.object({
  revision: z.number().int().positive(),
});

type Props = {
  networkId: string;
  versionId: string;
  routeId: string;
  tripId: string;
  canEdit: boolean;
};

type PendingPosition = {
  stopId: string;
  lat: number;
  lng: number;
  expectedRevision: number;
};

function formatTime(seconds?: number) {
  if (seconds === undefined) return '—';

  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);

  return (
    String(hours).padStart(2, '0') +
    ':' +
    String(minutes).padStart(2, '0')
  );
}

export function VersionCircuit({
  networkId,
  versionId,
  routeId,
  tripId,
  canEdit,
}: Props) {
  const client = useQueryClient();

  const [pending, setPending] =
    useState<PendingPosition | null>(null);

  const [message, setMessage] = useState('');

  const base =
    `/admin/networks/${encodeURIComponent(networkId)}` +
    `/versions/${encodeURIComponent(versionId)}/circuit`;

  const queryKey = [
    'networks',
    networkId,
    versionId,
    'circuit',
    routeId,
    tripId,
  ];

  const circuit = useQuery({
    queryKey,
    retry: false,
    queryFn: ({ signal }) =>
      api.get(base, circuitSchema, {
        signal,
        query: {
          route_id: routeId,
          trip_id: tripId,
        },
      }),
  });

  const mutation = useMutation({
    mutationKey: networkCircuitWriteKey(networkId),
    retry: false,
    mutationFn: (position: PendingPosition) =>
      api.patch(
        `${base}/stops/position`,
        {
          ...position,
          routeId,
          tripId,
        },
        correctionResponseSchema,
      ),

    onSuccess: async (result, position) => {
      client.setQueryData<z.infer<typeof circuitSchema>>(
        queryKey,
        (previous) =>
          previous
            ? {
                ...previous,
                stops: previous.stops.map((stop) =>
                  stop.stopId === position.stopId
                    ? {
                        ...stop,
                        lat: position.lat,
                        lng: position.lng,
                        revision: result.revision,
                      }
                    : stop,
                ),
              }
            : previous,
      );

      setPending(null);
      setMessage('Correction enregistrée.');

      await client.invalidateQueries({
        queryKey: [
          'networks',
          networkId,
          versionId,
          'circuit',
        ],
      });
    },

    onError: async (error) => {
      setPending(null);
      // A refusal is handled by the permission gate, not by a new circuit read.
      if (isApiError(error) && (error.status === 401 || error.status === 403)) {
        return;
      }
      setMessage(
        'Enregistrement non confirmé. Le circuit a été actualisé.',
      );

      await circuit.refetch();
    },
  });

  if (circuit.isPending) {
    return <p>Chargement du circuit...</p>;
  }

  if (circuit.isError) {
    return (
      <Alert>
        <AlertDescription>
          Impossible de charger le circuit.
        </AlertDescription>
      </Alert>
    );
  }

  const data = circuit.data;
  const canCorrect = canEdit && !data.active;
  const editableStop = (stop: z.infer<typeof circuitStopSchema>) =>
    canCorrect && stop.canEdit && !stop.needsRebase;
  const pendingStop = pending && data.stops.find((stop) => stop.stopId === pending.stopId);
  const canSave = Boolean(pendingStop && editableStop(pendingStop));

  const stops = data.stops.map((stop) =>
    canSave && pending?.stopId === stop.stopId
      ? {
          ...stop,
          lat: pending.lat,
          lng: pending.lng,
        }
      : stop,
  );

  function moveStop(
    stopId: string,
    lat: number,
    lng: number,
  ) {
    const stop = data.stops.find(
      (item) => item.stopId === stopId,
    );

    if (!stop || !editableStop(stop) || pending || mutation.isPending) {
      return;
    }

    setMessage('');

    setPending({
      stopId,
      lat,
      lng,
      expectedRevision: stop.revision,
    });
  }

  return (
    <main className="space-y-4 p-4">
      <Link
        href="/networks"
        className="text-sm text-primary hover:underline"
      >
        ← Retour aux réseaux
      </Link>

      <div>
        <h1 className="text-xl font-semibold">
          {data.shortName} — {data.longName}
        </h1>

        <p className="text-sm text-muted-foreground">
          Version {data.feedVersion || versionId}
        </p>
      </div>

      <Alert>
        <AlertDescription>
          {data.active
            ? 'Version active — consultation uniquement.'
            : canCorrect
              ? 'Version non publiée. Les déplacements sont conservés comme corrections manuelles.'
              : 'Version non publiée — consultation uniquement.'}
        </AlertDescription>
      </Alert>

      {!data.hasOfficialShape && (
        <Alert>
          <AlertDescription>
            Aucun tracé officiel disponible.
            Seuls les arrêts sont affichés.
          </AlertDescription>
        </Alert>
      )}

      {message && (
        <p role="status" className="text-sm">
          {message}
        </p>
      )}

      {pending && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border bg-card p-3">
          <span className="flex-1 text-sm">
            {canSave
              ? 'Nouvelle position à enregistrer.'
              : 'Cette correction ne peut plus être enregistrée. Annulez le déplacement.'}
          </span>

          <Button
            variant="outline"
            disabled={mutation.isPending}
            onClick={() => setPending(null)}
          >
            Annuler
          </Button>

          {canSave && (
            <Button
              disabled={mutation.isPending}
              onClick={() => {
                if (canSave && !mutation.isPending) mutation.mutate(pending);
              }}
            >
              Enregistrer la correction
            </Button>
          )}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="h-[65vh] min-h-80 rounded-xl border">
          <MapCanvas
            shape={data.shape}
            stops={stops}
            waypoints={[]}
            addWaypointMode={false}
            addStopMode={false}
            editShapeMode={false}
            pickStopsMode={false}
            selectedStopIds={
              pending && canSave ? [pending.stopId] : []
            }
            pinnedVertexIndices={[]}
            stopDragEnabled={
              canCorrect &&
              !pending &&
              !mutation.isPending
            }
            lockedStopIds={data.stops
              .filter((stop) => !editableStop(stop))
              .map((stop) => stop.stopId)}
            onStopMove={moveStop}
            onStopPick={() => {}}
            onWaypointAdd={() => {}}
            onMapAddStop={() => {}}
            onWaypointMove={() => {}}
            onShapePin={() => {}}
            onVertexMove={() => {}}
            onShapeRedraw={() => {}}
          />
        </div>

        <aside className="max-h-[65vh] space-y-3 overflow-y-auto rounded-xl border bg-card p-4">
          <h2 className="font-semibold">
            Arrêts et horaires
          </h2>

          {stops.map((stop) => (
            <div
              key={`${stop.stopId}:${stop.sequence}`}
              className="flex items-start gap-3 rounded-lg border p-3"
            >
              <span className="text-sm font-semibold text-primary">
                {formatTime(
                  stop.departureSec ?? stop.arrivalSec,
                )}
              </span>

              <div className="flex-1">
                <p className="text-sm font-medium">
                  {stop.name}
                </p>

                {stop.needsRebase ? (
                  <p className="text-xs text-amber-600">
                    Réconciliation nécessaire
                  </p>
                ) : stop.revision > 0 ? (
                  <p className="text-xs text-primary">
                    Position corrigée — révision {stop.revision}
                  </p>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    Position officielle
                  </p>
                )}
              </div>
            </div>
          ))}
        </aside>
      </div>
    </main>
  );
}
