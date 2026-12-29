import { useCallback, useEffect, useState } from 'react';
import type { AssetRef, MentionItem } from '../../../../shared/types.ts';

export const PENDING_DRAFT_SCOPE = 'pending';

export function resolveComposerScope(
  hasAccountStatus: boolean,
  fallbackScope: string,
  sessionOwner?: string,
  originScope?: string,
): string {
  return originScope ?? sessionOwner ?? (hasAccountStatus ? fallbackScope : PENDING_DRAFT_SCOPE);
}

// Move a draft entered before account status arrived into the resolved scope once.
// Never copy between confirmed local and signed-in scopes, or between accounts.
export function adoptPendingDraft<T>(
  fields: Record<string, T>,
  scope: string,
  suffix: string,
): Record<string, T> {
  if (scope === PENDING_DRAFT_SCOPE) return fields;
  const pendingKey = PENDING_DRAFT_SCOPE + suffix;
  if (!Object.hasOwn(fields, pendingKey)) return fields;
  const next = { ...fields, [scope + suffix]: fields[pendingKey] };
  delete next[pendingKey];
  return next;
}

// Keep the original destination even when an upload finishes after a tab switch.
export function useCanvasDraftField<T extends string | MentionItem[] | AssetRef[]>(
  scope: string,
  suffix: string,
  initial: T,
) {
  const key = scope + suffix;
  const pendingKey = PENDING_DRAFT_SCOPE + suffix;
  const [fields, setFields] = useState<Record<string, T>>({});
  const hasPending = scope !== PENDING_DRAFT_SCOPE && Object.hasOwn(fields, pendingKey);
  useEffect(() => {
    if (!hasPending) return;
    setFields((prev) => adoptPendingDraft(prev, scope, suffix));
  }, [hasPending, scope, suffix]);
  const current = Object.hasOwn(fields, key)
    ? fields[key]
    : hasPending
      ? fields[pendingKey]
      : initial;
  const update = useCallback(
    (next: React.SetStateAction<T>) => {
      setFields((prev) => {
        const adopted = adoptPendingDraft(prev, scope, suffix);
        const target = scope + suffix;
        const base = Object.hasOwn(adopted, target) ? adopted[target] : initial;
        return {
          ...adopted,
          [target]: typeof next === 'function' ? next(base) : next,
        };
      });
    },
    [scope, suffix, initial],
  );
  return [current, update] as const;
}
