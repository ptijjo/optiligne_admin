'use client';

import { isApiError } from '@/api/errors';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { useRoutes } from '@/features/catalog/hooks';
import {
  classifyRoute,
  countByKind,
  filterRoutes,
  routeKindLabel,
  type KindFilter,
  type RouteKind,
} from '@/features/catalog/kind';
import { paginate, ROUTES_PER_PAGE } from '@/features/catalog/paginate';
import { newRouteHref, normalizeSector, routeEditorHref, type SectorCode } from '@/features/catalog/sector';
import { SectorFilter } from '@/features/catalog/sector-filter';
import { cn } from '@/lib/utils';
import Link from 'next/link';
import { ArrowRight, Search } from 'lucide-react';
import { useMemo, useState } from 'react';

const FILTERS: { id: KindFilter; label: string }[] = [
  { id: 'all', label: 'Toutes' },
  { id: 'reguliere', label: 'Régulières' },
  { id: 'scolaire', label: 'Scolaires' },
  { id: 'associee', label: 'Associées' },
];

function kindPillClass(kind: RouteKind): string {
  switch (kind) {
    case 'scolaire':
      return 'bg-[color-mix(in_srgb,var(--route-scolaire)_16%,white)] text-[var(--route-scolaire)] ring-[var(--route-scolaire)]/25';
    case 'reguliere':
      return 'bg-[color-mix(in_srgb,var(--route-reguliere)_14%,white)] text-[var(--route-reguliere)] ring-[var(--route-reguliere)]/25';
    case 'associee':
      return 'bg-[color-mix(in_srgb,var(--route-associee)_14%,white)] text-[var(--route-associee)] ring-[var(--route-associee)]/25';
    default: {
      const _exhaustive: never = kind;
      return _exhaustive;
    }
  }
}

function kindDotClass(kind: RouteKind): string {
  switch (kind) {
    case 'scolaire':
      return 'bg-[var(--route-scolaire)]';
    case 'reguliere':
      return 'bg-[var(--route-reguliere)]';
    case 'associee':
      return 'bg-[var(--route-associee)]';
    default: {
      const _exhaustive: never = kind;
      return _exhaustive;
    }
  }
}

type Props = {
  operatorCode: string;
  depotCode: string;
  sector?: SectorCode;
  onSectorChange?: (sector: SectorCode) => void;
};

export function RouteList({ operatorCode, depotCode, sector: sectorProp, onSectorChange }: Props) {
  const [internalSector, setInternalSector] = useState<SectorCode>(() => normalizeSector(depotCode));
  const sector = sectorProp ?? internalSector;
  const { data, isPending, error } = useRoutes(operatorCode, sector);
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<KindFilter>('all');
  const [page, setPage] = useState(1);

  const onSector = (next: SectorCode) => {
    setInternalSector(next);
    onSectorChange?.(next);
    setPage(1);
  };

  const counts = useMemo(() => countByKind(data ?? []), [data]);
  const visible = useMemo(() => filterRoutes(data ?? [], query, kind), [data, query, kind]);
  const paged = useMemo(() => paginate(visible, page, ROUTES_PER_PAGE), [visible, page]);

  if (!operatorCode || !depotCode) {
    return (
      <Alert>
        <AlertDescription>Compte sans dépôt. Contactez l’administrateur.</AlertDescription>
      </Alert>
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <div className="relative z-20 -mx-3 grid min-w-0 gap-5 border-y border-border/70 bg-card/95 px-3 py-4 shadow-sm sm:-mx-6 sm:px-6 lg:sticky lg:top-0 lg:rounded-xl lg:border lg:px-5 lg:py-5">
        <SectorFilter value={sector} onChange={onSector} />
        <div className="grid gap-4 lg:grid-cols-[minmax(16rem,1fr)_auto] lg:items-end">
          <div className="flex flex-col gap-2">
            <Label htmlFor="route-search" className="text-sm font-semibold text-foreground">
              Rechercher une ligne
            </Label>
            <div className="relative">
              <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-[18px] -translate-y-1/2 text-muted-foreground" />
              <Input
                id="route-search"
                type="search"
                placeholder="Numéro ou destination…"
                value={query}
                className="h-11 bg-background pl-10 text-sm"
                onChange={(e) => {
                  setQuery(e.target.value);
                  setPage(1);
                }}
              />
            </div>
          </div>
        {!isPending && !error && data && data.length > 0 ? (
          <div className="flex min-w-0 flex-col gap-2 lg:items-end">
            <span className="text-sm font-semibold text-foreground">Type de ligne</span>
            <div className="flex min-w-0 max-w-full touch-pan-x gap-1 overflow-x-auto overscroll-x-contain rounded-lg bg-muted/70 p-1" role="tablist" aria-label="Type de ligne">
              {FILTERS.map((filter) => {
                const active = kind === filter.id;
                return (
                  <button
                    key={filter.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    className={cn(
                      'min-h-9 shrink-0 rounded-md px-3 text-sm whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      active
                        ? 'bg-card font-semibold text-foreground shadow-sm'
                        : 'text-muted-foreground hover:bg-card/70 hover:text-foreground',
                    )}
                    onClick={() => {
                      setKind(filter.id);
                      setPage(1);
                    }}
                  >
                    {filter.label}
                    <span className={cn('ml-1.5 tabular-nums', active ? 'text-muted-foreground' : 'text-muted-foreground')}>
                      {counts[filter.id]}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}
        </div>
      </div>
      {isPending ? (
        <ul className="overflow-hidden rounded-xl border border-border/80 bg-card" aria-busy="true" aria-label="Chargement des lignes">
          <li><Skeleton className="m-2 h-[4.25rem] rounded-lg" /></li>
          <li><Skeleton className="m-2 h-[4.25rem] rounded-lg" /></li>
          <li><Skeleton className="m-2 h-[4.25rem] rounded-lg" /></li>
        </ul>
      ) : null}
      {error ? (
        <Alert>
          <AlertDescription>
            {isApiError(error) ? error.message : 'Impossible de charger les lignes.'}
          </AlertDescription>
        </Alert>
      ) : null}
      {!isPending && !error && !data?.length ? (
        <div className="flex flex-col gap-3 rounded-xl border border-dashed border-border bg-card/60 p-4">
          <p className="text-sm text-muted-foreground">
            Aucune ligne dans ce réseau. Toutes les lignes GTFS du secteur sont listées, pas seulement
            celles affectées à Transdev.
          </p>
          <Button asChild variant="outline" size="sm" className="w-fit">
            <Link href={newRouteHref(sector)}>Nouvelle ligne</Link>
          </Button>
        </div>
      ) : null}
      {!isPending && !error && data && data.length > 0 ? (
        <>
          {visible.length === 0 ? (
            <p className="text-sm text-muted-foreground">Aucune ligne ne correspond à ce filtre.</p>
          ) : (
            <ul className="overflow-hidden rounded-xl border border-border/80 bg-card shadow-sm divide-y divide-border/70">
              {paged.items.map((route) => {
                const routeKind = classifyRoute(route.routeType);
                return (
                  <li key={route.id}>
                    <Link
                      href={routeEditorHref(route.id, sector)}
                      className="group grid min-h-[4.75rem] grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 px-3 py-3 transition-colors hover:bg-accent/40 focus-visible:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:gap-5 sm:px-5"
                    >
                      <span className="flex min-w-0 items-center gap-3 sm:gap-4">
                        <span className="flex min-h-10 min-w-16 items-center justify-center rounded-lg bg-secondary px-2 font-mono text-sm font-bold tracking-tight text-secondary-foreground sm:min-w-20 sm:text-base">
                          {route.shortName}
                        </span>
                        <span className="min-w-0 truncate text-sm font-medium text-foreground sm:text-base">{route.longName}</span>
                      </span>
                      <span
                        className={cn(
                          'inline-flex min-h-7 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-xs font-semibold ring-1 ring-inset',
                          kindPillClass(routeKind),
                        )}
                      >
                        <span className={cn('size-1.5 rounded-full', kindDotClass(routeKind))} aria-hidden />
                        {routeKindLabel(routeKind)}
                      </span>
                      <span className="col-span-2 flex min-h-9 items-center justify-center gap-2 rounded-lg bg-primary px-3 text-sm font-semibold text-primary-foreground transition-colors group-hover:bg-primary/90 sm:col-span-1 sm:min-w-32">
                        Corriger
                        <ArrowRight aria-hidden="true" className="size-4" />
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
          {visible.length > ROUTES_PER_PAGE ? (
            <nav className="flex items-center justify-between gap-2" aria-label="Pagination des lignes">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-8 text-xs"
                disabled={paged.page <= 1}
                aria-label="Page précédente"
                onClick={() => setPage((p) => p - 1)}
              >
                <span className="sm:hidden">Préc.</span>
                <span className="hidden sm:inline">Page précédente</span>
              </Button>
              <p className="shrink-0 text-xs text-muted-foreground tabular-nums">
                Page {paged.page} sur {paged.pageCount}
              </p>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-8 text-xs"
                disabled={paged.page >= paged.pageCount}
                aria-label="Page suivante"
                onClick={() => setPage((p) => p + 1)}
              >
                <span className="sm:hidden">Suiv.</span>
                <span className="hidden sm:inline">Page suivante</span>
              </Button>
            </nav>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
