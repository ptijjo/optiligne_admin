'use client';

import { HealthBanner } from '@/components/health-banner';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/auth/provider';
import { cn } from '@/lib/utils';
import { BusFront, ChevronRight, CircleUserRound, LogOut, Menu, Network, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';

const navigationGroups = [
  {
    label: 'Espace opérationnel',
    items: [{ label: 'Lignes', href: '/', icon: BusFront, matches: (path: string) => path === '/' || path.startsWith('/routes/') }],
  },
  {
    label: 'Réseaux et données GTFS',
    items: [
      { label: 'Réseaux', href: '/networks', icon: Network, matches: (path: string) => path === '/networks' || path.startsWith('/networks/') },
    ],
  },
  { label: 'Publications', items: [] },
  { label: 'Administration', items: [] },
];

export function AppShell({ children }: { children: ReactNode }) {
  const { user, ready, logout } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    if (ready && !user) router.replace('/login');
  }, [ready, user, router]);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileMenuOpen]);

  if (!ready || !user) {
    return <div className="flex min-h-full flex-1 items-center justify-center text-sm text-muted-foreground">Chargement…</div>;
  }

  const sidebar = (
    <>
      <div className="flex h-16 shrink-0 items-center gap-3 border-b border-sidebar-border px-5">
        <div className="flex size-9 items-center justify-center rounded-xl bg-sidebar-primary text-sidebar-primary-foreground">
          <BusFront aria-hidden="true" className="size-5" />
        </div>
        <div className="min-w-0">
          <div className="truncate text-base font-semibold tracking-tight">Optiligne</div>
          <div className="text-[0.68rem] font-semibold uppercase tracking-[0.16em] text-sidebar-foreground/60">Administration</div>
        </div>
      </div>

      <nav aria-label="Navigation principale" className="min-h-0 flex-1 space-y-6 overflow-y-auto px-3 py-5">
        {navigationGroups.map((group) => (
          <section key={group.label} aria-label={group.label}>
            <h2 className="mb-2 px-3 text-[0.68rem] font-semibold uppercase tracking-[0.13em] text-sidebar-foreground/55">{group.label}</h2>
            {group.items.length ? (
              <ul className="space-y-1">
                {group.items.map((item) => {
                  const active = item.matches(pathname);
                  const Icon = item.icon;
                  return (
                    <li key={item.label}>
                      <Link
                        href={item.href}
                        onNavigate={() => setMobileMenuOpen(false)}
                        aria-current={active ? 'page' : undefined}
                        className={cn(
                          'group flex min-h-10 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring',
                          active
                            ? 'bg-sidebar-primary text-sidebar-primary-foreground shadow-sm'
                            : 'text-sidebar-foreground/75 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
                        )}
                      >
                        <Icon aria-hidden="true" className="size-[18px] shrink-0" />
                        <span className="flex-1">{item.label}</span>
                        {active && <ChevronRight aria-hidden="true" className="size-4 opacity-75" />}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="px-3 py-1 text-xs text-sidebar-foreground/45">Aucune page disponible</p>
            )}
          </section>
        ))}
      </nav>

      <div className="shrink-0 border-t border-sidebar-border p-3">
        <div className="mb-2 flex min-w-0 items-center gap-2.5 rounded-lg px-2 py-2">
          <CircleUserRound aria-hidden="true" className="size-5 shrink-0 text-sidebar-foreground/60" />
          <span className="truncate text-xs text-sidebar-foreground/75">{user.email}</span>
        </div>
        <Button type="button" variant="ghost" className="h-9 w-full justify-start gap-3 px-3 text-sidebar-foreground/75 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground" onClick={() => logout()}>
          <LogOut aria-hidden="true" className="size-[18px]" />
          Déconnexion
        </Button>
      </div>
    </>
  );

  return (
    <div className="flex min-h-dvh flex-1 bg-background">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground shadow-[1px_0_8px_rgb(18_32_51/0.04)] md:flex">
        {sidebar}
      </aside>

      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 md:hidden">
          <button type="button" aria-label="Fermer le menu" className="absolute inset-0 bg-slate-950/40" onClick={() => setMobileMenuOpen(false)} />
          <aside className="relative flex h-full w-[min(19rem,calc(100vw-2.5rem))] flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground shadow-2xl" aria-label="Menu latéral mobile">
            <div className="absolute right-3 top-3 z-10">
              <Button type="button" variant="ghost" size="icon" aria-label="Fermer le menu" onClick={() => setMobileMenuOpen(false)}><X aria-hidden="true" /></Button>
            </div>
            {sidebar}
          </aside>
        </div>
      )}

      <div className="flex min-h-dvh min-w-0 flex-1 flex-col md:pl-64">
        <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center gap-3 border-b border-border/80 bg-card/95 px-3 shadow-[0_1px_0_rgb(18_32_51/0.04)] backdrop-blur-md sm:px-5 md:hidden">
          <Button type="button" variant="ghost" size="icon" aria-label="Ouvrir le menu" aria-expanded={mobileMenuOpen} onClick={() => setMobileMenuOpen(true)}><Menu aria-hidden="true" /></Button>
          <Link href="/" className="truncate text-sm font-semibold tracking-tight">Optiligne <span className="font-normal text-muted-foreground">/ Admin</span></Link>
        </header>
        <HealthBanner />
        <div className="flex min-h-0 flex-1 flex-col">{children}</div>
      </div>
    </div>
  );
}
