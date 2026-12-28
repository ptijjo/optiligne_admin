import { onlineManager } from '@tanstack/react-query';

import { ApiError } from '@/api/errors';

function requireOnline() {
  if (!onlineManager.isOnline()) {
    throw new ApiError(
      0,
      'offline',
      'Connexion indisponible. Reconnectez-vous puis confirmez de nouveau la commande.',
    );
  }
}

// Never retain a draft write in TanStack Query's offline replay queue.
// Check both at submission and immediately before the actual API command.
export const networkDraftMutationOptions = {
  networkMode: 'always' as const,
  retry: false,
  // Bound retention without repeatedly scheduling a zero-delay GC for a
  // pending upload whose component has already unmounted.
  gcTime: 30_000,
  onMutate: requireOnline,
};

export function runNetworkDraftWrite<T>(write: () => Promise<T>): Promise<T> {
  requireOnline();
  return write();
}
