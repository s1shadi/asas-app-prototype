export function inferFocusStep(focus: {
  name?: string;
  startPoint?: string;
  goal?: string;
  dailyCriterion?: string;
}): number;

export function mapLegacyOnboardingStep(step: unknown): number;

export function migrateAppState<T>(saved: Record<string, unknown> | Partial<T> | null | undefined, initialState: T): T;
