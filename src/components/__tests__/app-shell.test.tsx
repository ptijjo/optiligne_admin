import { AppShell } from '@/components/app-shell';
import { useAuth } from '@/auth/provider';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { usePathname } from 'next/navigation';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/auth/provider', () => ({ useAuth: vi.fn() }));
vi.mock('@/components/health-banner', () => ({ HealthBanner: () => null }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn() }),
  usePathname: vi.fn(),
}));

describe('AppShell navigation', () => {
  beforeEach(() => {
    vi.mocked(useAuth).mockReturnValue({
      user: { email: 'admin@optiligne.fr' } as ReturnType<typeof useAuth>['user'],
      ready: true,
      login: vi.fn(),
      logout: vi.fn(),
    });
    vi.mocked(usePathname).mockReturnValue('/networks/42/versions/7/circuit');
  });

  it('exposes only existing routes grouped by métier and marks the matching section active', () => {
    render(<AppShell><div>Contenu</div></AppShell>);

    const nav = screen.getByRole('navigation', { name: 'Navigation principale' });
    expect(nav).toHaveTextContent('Espace opérationnel');
    expect(nav).toHaveTextContent('Réseaux et données GTFS');
    expect(nav).toHaveTextContent('Publications');
    expect(nav).toHaveTextContent('Administration');
    expect(screen.getByRole('link', { name: /Lignes/ })).toHaveAttribute('href', '/');
    expect(screen.getByRole('link', { name: /Réseaux/ })).toHaveAttribute('href', '/networks');
    expect(screen.getByRole('link', { name: /Réseaux/ })).toHaveAttribute('aria-current', 'page');
    expect(screen.queryByRole('link', { name: /Publications/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Administration/ })).not.toBeInTheDocument();
  });

  it('opens and closes the mobile menu and keeps the editor route in the operational section', async () => {
    vi.mocked(usePathname).mockReturnValue('/routes/123');
    render(<AppShell><div>Contenu</div></AppShell>);

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Ouvrir le menu' }));
    expect(screen.getByRole('complementary', { name: 'Menu latéral mobile' })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('complementary', { name: 'Menu latéral mobile' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Lignes/ })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByText('admin@optiligne.fr')).toBeInTheDocument();
  });
});
