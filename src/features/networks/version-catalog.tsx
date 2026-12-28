'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight, Route } from 'lucide-react';
import { z } from 'zod';
import Link from 'next/link';
import { api } from '@/api/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Alert, AlertDescription } from '@/components/ui/alert';

const PAGE_SIZE = 50;

const routeSchema = z.object({
  route_id: z.string(),
  short_name: z.string(),
  long_name: z.string(),
  route_type: z.number(),
  trip_count: z.number(),
});

const tripSchema = z.object({
  trip_id: z.string(),
  headsign: z.string(),
  shape_id: z.string(),
  service_id: z.string(),
});

const routePageSchema = z.object({
  items: z.array(routeSchema),
  has_more: z.boolean(),
});

const tripPageSchema = z.object({
  items: z.array(tripSchema),
  has_more: z.boolean(),
});

type Props = {
  networkId: string;
  versionId: string;
};

export function VersionCatalog({
  networkId,
  versionId,
}: Props) {
  const [search, setSearch] = useState('');
  const [routeOffset, setRouteOffset] = useState(0);
  const [tripOffset, setTripOffset] = useState(0);
  const [selectedRoute, setSelectedRoute] = useState('');

  const base =
    `/admin/networks/${encodeURIComponent(networkId)}` +
    `/versions/${encodeURIComponent(versionId)}`;

  const routes = useQuery({
    queryKey: [
      'networks',
      networkId,
      versionId,
      'routes',
      search,
      routeOffset,
    ],
    retry: false,
    queryFn: ({ signal }) =>
      api.get(`${base}/routes`, routePageSchema, {
        signal,
        query: {
          q: search.trim(),
          offset: String(routeOffset),
        },
      }),
  });

  const trips = useQuery({
    queryKey: [
      'networks',
      networkId,
      versionId,
      'trips',
      selectedRoute,
      tripOffset,
    ],
    retry: false,
    queryFn: ({ signal }) =>
      api.get(`${base}/trips`, tripPageSchema, {
        signal,
        query: {
          route_id: selectedRoute,
          offset: String(tripOffset),
        },
      }),
    enabled: Boolean(selectedRoute),
  });

  function selectRoute(routeId: string) {
    setSelectedRoute(routeId);
    setTripOffset(0);
  }

  return (
    <section className="space-y-4 border-t pt-4">
      <div className="flex items-center gap-2">
        <Route className="size-5 text-primary" />
        <h3 className="font-semibold">
          Catalogue de cette version
        </h3>
      </div>

      <Input
        value={search}
        placeholder="Rechercher une ligne..."
        onChange={(event) => {
          setSearch(event.target.value);
          setRouteOffset(0);
          setSelectedRoute('');
          setTripOffset(0);
        }}
      />

      {routes.isPending && (
        <p className="text-sm text-muted-foreground">
          Chargement des lignes...
        </p>
      )}

      {routes.isError && (
        <Alert>
          <AlertDescription>
            Impossible de charger les lignes.
          </AlertDescription>
        </Alert>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-2">
          {routes.data?.items.map((route) => (
            <button
              type="button"
              key={route.route_id}
              aria-pressed={selectedRoute === route.route_id}
              onClick={() => selectRoute(route.route_id)}
              className={
                'flex w-full items-center gap-3 rounded-lg ' +
                'border p-3 text-left hover:bg-muted/50 ' +
                (selectedRoute === route.route_id
                  ? 'border-primary bg-primary/5'
                  : '')
              }
            >
              <span className="rounded-md bg-primary px-2 py-1 text-sm font-semibold text-primary-foreground">
                {route.short_name || '—'}
              </span>

              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium">
                  {route.long_name || route.route_id}
                </span>

                <span className="text-xs text-muted-foreground">
                  {route.trip_count} course(s)
                </span>
              </span>

              <ChevronRight className="size-4 shrink-0" />
            </button>
          ))}

          {routes.isSuccess &&
            routes.data.items.length === 0 && (
              <p className="text-sm text-muted-foreground">
                Aucune ligne trouvée.
              </p>
            )}

          <div className="flex justify-between gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={routeOffset === 0}
              onClick={() => {
                setRouteOffset(routeOffset - PAGE_SIZE);
                setSelectedRoute('');
              }}
            >
              Précédent
            </Button>

            <Button
              variant="outline"
              size="sm"
              disabled={!routes.data?.has_more}
              onClick={() => {
                setRouteOffset(routeOffset + PAGE_SIZE);
                setSelectedRoute('');
              }}
            >
              Suivant
            </Button>
          </div>
        </div>

        <div className="space-y-3 rounded-xl border p-4">
          <h4 className="font-semibold">Courses</h4>

          {!selectedRoute && (
            <p className="text-sm text-muted-foreground">
              Sélectionnez une ligne pour consulter ses courses.
            </p>
          )}

          {selectedRoute && trips.isPending && (
            <p className="text-sm text-muted-foreground">
              Chargement des courses...
            </p>
          )}

          {selectedRoute && trips.isError && (
            <Alert>
              <AlertDescription>
                Impossible de charger les courses.
              </AlertDescription>
            </Alert>
          )}

          {selectedRoute && trips.data?.items.map((trip) => (
            <Link
              key={trip.trip_id}
              href={
                `/networks/${encodeURIComponent(networkId)}` +
                `/versions/${encodeURIComponent(versionId)}/circuit?` +
                new URLSearchParams({
                  route_id: selectedRoute,
                  trip_id: trip.trip_id,
                }).toString()
              }
              className="block space-y-1 rounded-lg border p-3 hover:border-primary"
            >
              <p className="text-sm font-medium">
                {trip.headsign || trip.trip_id}
              </p>

              <p className="break-all text-xs text-muted-foreground">
                {trip.trip_id}
              </p>

              {!trip.shape_id && (
                <p className="text-xs text-amber-600">
                  Identifiant de tracé manquant
                </p>
              )}
            </Link>
          ))}

          {selectedRoute &&
            trips.isSuccess &&
            trips.data.items.length === 0 && (
              <p className="text-sm text-muted-foreground">
                Aucune course disponible.
              </p>
            )}

          {selectedRoute && (
            <div className="flex justify-between gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={tripOffset === 0}
                onClick={() =>
                  setTripOffset(tripOffset - PAGE_SIZE)
                }
              >
                Précédent
              </Button>

              <Button
                variant="outline"
                size="sm"
                disabled={!trips.data?.has_more}
                onClick={() =>
                  setTripOffset(tripOffset + PAGE_SIZE)
                }
              >
                Suivant
              </Button>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
