const LEGACY_PHASE_MAP = [0, 1, 2, 2, 3, 3, 4, 5, 6, 6, 6, 6, 6];

const validText = (value) => typeof value === "string" && value.trim().length >= 3;

export function inferFocusStep(focus) {
  if (!validText(focus?.name)) return 0;
  if (!validText(focus?.startPoint) || !validText(focus?.goal)) return 1;
  if (!validText(focus?.dailyCriterion)) return 2;
  return 3;
}

export function mapLegacyOnboardingStep(step) {
  const safeStep = Number.isFinite(step) ? Math.max(0, Math.floor(step)) : 0;
  return LEGACY_PHASE_MAP[Math.min(safeStep, LEGACY_PHASE_MAP.length - 1)];
}

export function migrateAppState(saved, initialState) {
  if (!saved || (saved.version !== 2 && saved.version !== 3)) return initialState;

  const savedDraft = saved.draft ?? {};
  const focuses = initialState.draft.focuses.map((fallback, index) => ({
    ...fallback,
    ...(savedDraft.focuses?.[index] ?? {}),
    kind: fallback.kind,
  }));
  const focusSteps = focuses.map((focus, index) => {
    const savedStep = savedDraft.focusSteps?.[index];
    return saved.version === 3 && Number.isFinite(savedStep)
      ? Math.max(0, Math.min(3, Math.floor(savedStep)))
      : inferFocusStep(focus);
  });
  const isActive = saved.status === "active" && Boolean(saved.cycle);
  const legacyActiveHelp = {
    cycleStarted: true,
    dailyCheck: true,
    progress: true,
    story: true,
    mirror: true,
  };

  return {
    ...initialState,
    version: 3,
    status: isActive ? "active" : "onboarding",
    onboardingStep: isActive
      ? 6
      : saved.version === 3
        ? Math.max(0, Math.min(6, Number(saved.onboardingStep) || 0))
        : mapLegacyOnboardingStep(saved.onboardingStep),
    draft: {
      ...initialState.draft,
      ...savedDraft,
      focuses,
      focusSteps,
    },
    cycle: saved.cycle ?? null,
    checks: Array.isArray(saved.checks) ? saved.checks : initialState.checks,
    profile: { ...initialState.profile, ...(saved.profile ?? {}) },
    help:
      saved.version === 3
        ? { ...initialState.help, ...(saved.help ?? {}) }
        : isActive
          ? legacyActiveHelp
          : initialState.help,
    demo: { ...initialState.demo, ...(saved.demo ?? {}) },
  };
}
