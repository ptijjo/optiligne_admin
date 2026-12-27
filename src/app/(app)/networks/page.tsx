import { NetworkList } from '@/features/networks/network-list';

export default function NetworksPage() {
  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight">
          Réseaux de transport
        </h1>

        <p className="mt-1 text-sm text-muted-foreground">
          Consultez les versions et les données GTFS de chaque réseau.
        </p>
      </div>

      <NetworkList />
    </main>
  );
}