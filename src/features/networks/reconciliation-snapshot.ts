import {
    getReconciliationDetails,
    RECONCILIATION_ITEMS_PAGE_SIZE,
    type ReconciliationRun,
    type ReconciliationItem,
    type ExpectedReconciliationDecision,
  } from '@/features/networks/reconciliation-api';

  const MAX_ITEMS = 10_000;

  export type ReconciliationApplicationSnapshot = {
    report: ReconciliationRun;
    manualItems: ReconciliationItem[];
    expectedDecisions: ExpectedReconciliationDecision[];
  };

  export async function prepareReconciliationApplication(
    networkId: string,
    targetVersionId: string,
    runId: string,
  ): Promise<ReconciliationApplicationSnapshot> {
    const visited = new Set<string>();

    const manualItems: ReconciliationItem[] = [];

    const expectedDecisions:
      ExpectedReconciliationDecision[] = [];

    let report: ReconciliationRun | null = null;

    let offset = 0;

    while (true) {
      const page = await getReconciliationDetails(
        networkId,
        runId,
        offset,
      );

      const current = page.run;

      if (
        current.id !== runId ||
        current.networkId !== networkId ||
        current.targetVersionId !== targetVersionId ||
        page.offset !== offset
      ) {
        throw new Error(
          'Le rapport reçu ne correspond pas au rapport sélectionné.',
        );
      }

      if (current.appliedAt) {
        throw new Error(
          'Ce rapport a déjà été appliqué.',
        );
      }

      if (current.unresolved !== 0) {
        throw new Error(
          'Des décisions restent à prendre.',
        );
      }

      if (current.total > MAX_ITEMS) {
        throw new Error(
          'Le rapport dépasse la limite autorisée.',
        );
      }

      if (report === null) {
        report = current;
      } else if (
        current.total !== report.total ||
        current.conflicts !== report.conflicts ||
        current.orphaned !== report.orphaned ||
        current.preserved !== report.preserved ||
        current.integrated !== report.integrated ||
        current.noCorrection !== report.noCorrection
      ) {
        throw new Error(
          'Le rapport a changé pendant sa préparation.',
        );
      }

      const remaining = current.total - offset;

      if (
        page.items.length !== Math.min(
          remaining,
          RECONCILIATION_ITEMS_PAGE_SIZE,
        )
      ) {
        throw new Error(
          'Le rapport reçu est incomplet.',
        );
      }

      for (const item of page.items) {
        if (visited.has(item.id)) {
          throw new Error(
            'Une correction apparaît plusieurs fois.',
          );
        }

        visited.add(item.id);

        const requiresDecision =
          item.status === 'conflict' ||
          item.status === 'orphaned';

        if (!requiresDecision) {
          if (item.decision) {
            throw new Error(
              'Une correction automatique contient une décision inattendue.',
            );
          }

          continue;
        }

        if (!item.decision || item.decision.revision <= 0) {
          throw new Error(
            'Une correction nécessite encore une décision.',
          );
        }

        manualItems.push(item);

        expectedDecisions.push({
          itemId: item.id,
          revision: item.decision.revision,
        });
      }

      const expectedMore = visited.size < current.total;

      if (page.hasMore !== expectedMore) {
        throw new Error(
          'Pagination incohérente du rapport.',
        );
      }

      if (!page.hasMore) {
        break;
      }

      offset += RECONCILIATION_ITEMS_PAGE_SIZE;

      if (offset >= MAX_ITEMS) {
        throw new Error(
          'Limite de pagination atteinte.',
        );
      }
    }

    if (
      report === null ||
      visited.size !== report.total ||
      expectedDecisions.length !==
        report.conflicts + report.orphaned
    ) {
      throw new Error(
        'Le rapport ne peut pas être appliqué.',
      );
    }

    return {
      report,
      manualItems,
      expectedDecisions,
    };
  }