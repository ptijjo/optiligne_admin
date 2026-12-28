import { act, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { onlineManager, type QueryClient } from '@tanstack/react-query';
import { expect } from 'vitest';

/**
 * Execute an enabled real command while disconnected. Verify a new mutation
 * actually fails (rather than the test silently clicking a disabled control),
 * then explicitly drain any paused mutations on reconnect.
 */
export async function expectOfflineRefusal(
  client: QueryClient,
  button: HTMLElement,
  expectNoRequest: () => void,
) {
  expect(button).toBeEnabled();

  const before = new Set(client.getMutationCache().getAll());

  try {
    await act(async () => { onlineManager.setOnline(false); });
    expect(button).toBeEnabled();
    await userEvent.click(button);

    await waitFor(() => {
      const attempted = client.getMutationCache().getAll().find(
        (mutation) => !before.has(mutation),
      );
      expect(attempted?.state.status).toBe('error');
      expect(attempted?.state.error).toMatchObject({ status: 0, code: 'offline' });
      expect(attempted?.state.isPaused).toBe(false);
    });

    expectNoRequest();
  } finally {
    await act(async () => {
      onlineManager.setOnline(true);
      await client.resumePausedMutations();
    });
  }

  await waitFor(() => {
    expect(client.isMutating()).toBe(0);
    expect(client.isFetching()).toBe(0);
  });
  expectNoRequest();
}
