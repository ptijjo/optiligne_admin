'use client';

import { RouteList } from '@/features/catalog/route-list';
import { newRouteHref, sectorFromSearch, type SectorCode } from '@/features/catalog/sector';
import { useAuth } from '@/auth/provider';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';

function HomeInner() {
  const { user } = useAuth();
  const searchParams = useSearchParams();
  const router = useRouter();
  const [sector, setSector] = useState<SectorCode>(() =>
    sectorFromSearch(searchParams.get('sector'), user?.depotCode ?? ''),
  );
  if (!user) {
    return null;
  }

  const onSectorChange = (next: SectorCode) => {
    setSector(next);
    router.replace(`/?sector=${next}`);
  };

  return (
    <main className="w-full flex-1 overflow-auto px-3 py-5 sm:px-6 sm:py-7 xl:px-8">
      <div className="mb-5 flex flex-col gap-4 sm:mb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
            Lignes
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Choisissez un circuit à corriger sur la carte.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:flex sm:shrink-0 sm:items-center">
          <Link
            href="/networks"
            className="inline-flex min-h-10 items-center justify-center rounded-lg border border-primary px-2.5 text-center text-xs font-medium leading-tight text-primary transition-colors hover:bg-primary/10 sm:px-3.5 sm:text-sm"
          >
            Gérer les réseaux
          </Link>

          <Link
            href={newRouteHref(sector)}
            className="inline-flex min-h-10 items-center justify-center rounded-lg bg-primary px-2.5 text-center text-xs font-medium leading-tight text-primary-foreground shadow-sm transition-[transform,background-color] duration-150 ease-[var(--ease-out)] hover:bg-primary/90 active:scale-[0.98] sm:px-3.5 sm:text-sm"
          >
            Nouvelle ligne
          </Link>
        </div>
      </div>
      <RouteList
        operatorCode={user.operatorCode}
        depotCode={user.depotCode}
        sector={sector}
        onSectorChange={onSectorChange}
      />
    </main>
  );
}

export default function HomePage() {
  return (
    <Suspense fallback={<p className="p-6 text-sm text-muted-foreground">Chargement…</p>}>
      <HomeInner />
    </Suspense>
  );
}
