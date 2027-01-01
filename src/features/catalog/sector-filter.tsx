'use client';

import { SECTORS, type SectorCode } from '@/features/catalog/sector';
import { cn } from '@/lib/utils';

type Props = {
  value: SectorCode;
  onChange: (sector: SectorCode) => void;
};

export function SectorFilter({ value, onChange }: Props) {
  return (
    <section aria-label="Sélection du réseau" className="min-w-0">
      <h2 className="mb-2 text-sm font-semibold text-foreground">Réseau</h2>
      <div className="flex min-w-0 touch-pan-x gap-2 overflow-x-auto overscroll-x-contain pb-2" role="tablist" aria-label="Réseau">
        {SECTORS.map((sector) => {
          const active = value === sector.code;
          return (
            <button
              key={sector.code}
              type="button"
              role="tab"
              aria-selected={active}
              className={cn(
                'min-h-10 shrink-0 rounded-lg px-4 text-sm whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                active
                  ? 'bg-primary font-semibold text-primary-foreground shadow-sm'
                  : 'bg-background font-medium text-muted-foreground ring-1 ring-border hover:bg-muted hover:text-foreground',
              )}
              onClick={() => onChange(sector.code)}
            >
              {sector.label}
            </button>
          );
        })}
      </div>
    </section>
  );
}
