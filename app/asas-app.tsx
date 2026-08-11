"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import {
  CYCLE_LENGTH,
  addDays,
  calculateMirror,
  calculateStreaks,
  checkWindowState,
  cycleDayFor,
  dateKeyLocal,
  getCyclePerformance,
  getFinalizedCycleDays,
  reconcileMissedChecks,
  resultForScore,
  scoreForCompleted,
} from "./lib/asas-logic.mjs";
import { clearAccountState, clearState, loadState, saveState } from "./lib/storage";
import { migrateAppState } from "./lib/onboarding-migration.mjs";
import { Bell, BookOpen, Check, ChevronLeft, ChevronRight, CircleHelp, Flame, Info, Lock, Share2, Shield, UserRound, X } from "lucide-react";
import { StoryStudio } from "./story-studio";

type FocusKind = "main" | "stability" | "discipline";

type Focus = {
  id: string;
  kind: FocusKind;
  name: string;
  startPoint: string;
  goal: string;
  dailyCriterion: string;
};

type FrameImpulse = {
  id: string;
  title: string;
  summary: string;
  lines: string[];
};

type DailyCheck = {
  day: string;
  status: "submitted" | "missed";
  answers: boolean[];
  completed: number;
  score: number;
  submittedAt: string | null;
  reflection?: string;
};

type Cycle = {
  id: string;
  startDay: string;
  endDay: string;
  timezone: string;
  checkTime: string;
  status?: "planned" | "active" | "completed";
  frameImpulse: FrameImpulse;
  focuses: Focus[];
};

type Draft = {
  focuses: Focus[];
  focusSteps: number[];
  checkTime: string;
  startChoice: "today" | "tomorrow";
  cycleIdempotencyKey: string;
  notificationPermission: NotificationPermission | "unsupported";
};

type ContextHelpState = {
  cycleStarted: boolean;
  dailyCheck: boolean;
  progress: boolean;
  story: boolean;
  mirror: boolean;
};

type UserProfile = {
  username: string;
  displayName: string;
  bio: string;
  avatarUrl: string;
  usernameLocked: boolean;
  usernameChangeAvailableAt: string;
};

type AppState = {
  version: 3;
  status: "onboarding" | "active";
  onboardingStep: number;
  draft: Draft;
  cycle: Cycle | null;
  checks: DailyCheck[];
  profile: UserProfile;
  help: ContextHelpState;
  demo: { enabled: boolean; nowIso: string };
};

const FOCUS_KINDS: FocusKind[] = ["main", "stability", "discipline"];


const EMPTY_PROFILE: UserProfile = {
  username: "",
  displayName: "",
  bio: "",
  avatarUrl: "",
  usernameLocked: false,
  usernameChangeAvailableAt: "",
};

const focusTemplate = (kind: FocusKind): Focus => ({
  id: `focus-${kind}`,
  kind,
  name: "",
  startPoint: "",
  goal: "",
  dailyCriterion: "",
});

const createInitialState = (): AppState => ({
  version: 3,
  status: "onboarding",
  onboardingStep: 0,
  draft: {
    focuses: FOCUS_KINDS.map(focusTemplate),
    focusSteps: [0, 0, 0],
    checkTime: "21:00",
    startChoice: "today",
    cycleIdempotencyKey: "",
    notificationPermission: "default",
  },
  cycle: null,
  checks: [],
  profile: { ...EMPTY_PROFILE },
  help: {
    cycleStarted: false,
    dailyCheck: false,
    progress: false,
    story: false,
    mirror: false,
  },
  demo: { enabled: false, nowIso: new Date().toISOString() },
});

const FRAME_IMPULSE: FrameImpulse = {
  id: "verdichtung-01",
  title: "Verdichtung",
  summary: "Bestehendes gezielt weiterführen, statt Neues zu beginnen.",
  lines: [
    "Dieser Zyklus folgt dem Prinzip der Verdichtung.",
    "Bestehende Vorhaben werden gezielt weitergeführt, anstatt neue zu beginnen.",
    "Der Fokus liegt darauf, die Umsetzung zu erhöhen, nicht neue Ansätze hinzuzufügen.",
    "Bewegung entsteht nicht durch mehr Ideen, sondern durch konsequente Umsetzung.",
  ],
};

const FOCUS_DEFINITIONS: Record<
  FocusKind,
  {
    title: string;
    shortTitle: string;
    role: string;
    description: string;
    purpose: string;
    requirements: string[];
    nameLabel: string;
    namePlaceholder: string;
    startLabel: string;
    startPlaceholder: string;
    goalLabel: string;
    goalPlaceholder: string;
    criterionLabel: string;
    criterionPlaceholder: string;
  }
> = {
  main: {
    title: "Hauptfokus",
    shortTitle: "Veränderung",
    role: "Messbare Verschiebung",
    description:
      "Der Bereich, der sich innerhalb dieses Zyklus messbar verändern soll.",
    purpose:
      "Am Ende vergleichst du den Ausgangszustand mit dem Zustand nach 30 Tagen.",
    requirements: [
      "messbar definiert",
      "im eigenen Einflussbereich",
      "innerhalb von 30 Tagen realistisch veränderbar",
      "klarer Ausgangspunkt",
      "eindeutiger Zielwert",
    ],
    nameLabel: "Bereich",
    namePlaceholder: "Was soll sich messbar verändern?",
    startLabel: "Ausgangspunkt",
    startPlaceholder: "Wo stehst du heute – konkret und messbar?",
    goalLabel: "Zielwert an Tag 30",
    goalPlaceholder: "Welche erkennbare Verschiebung soll entstehen?",
    criterionLabel: "Täglicher Beitrag",
    criterionPlaceholder: "Der Hauptfokus zählt heute als umgesetzt, wenn ich …",
  },
  stability: {
    title: "Stabilitätsfokus",
    shortTitle: "Stabilität",
    role: "Struktur und Ausgleich",
    description:
      "Eine klar definierte Aktivität, die deinem Alltag Struktur und Ausgleich gibt.",
    purpose: "Ziel ist nicht Fortschritt, sondern Stabilisierung.",
    requirements: [
      "regelmäßig umsetzbar",
      "klar definiert",
      "eindeutig festgelegt",
      "unabhängig von Leistung oder Fortschritt",
    ],
    nameLabel: "Aktivität",
    namePlaceholder: "Was stabilisiert deinen Alltag?",
    startLabel: "Ausgangslage",
    startPlaceholder: "Wie regelmäßig findet diese Aktivität aktuell statt?",
    goalLabel: "Stabilität nach 30 Tagen",
    goalPlaceholder: "Welcher verlässliche Zustand soll entstanden sein?",
    criterionLabel: "Klare Tagesregel",
    criterionPlaceholder: "Der Stabilitätsfokus zählt heute als umgesetzt, wenn ich …",
  },
  discipline: {
    title: "Disziplinfokus",
    shortTitle: "Disziplin",
    role: "Kontrolle über das eigene Handeln",
    description: "Eine bewusst gewählte Herausforderung mit einer einfachen Regel.",
    purpose: "Erfüllt oder nicht erfüllt. Es gibt keine Ausnahmen.",
    requirements: [
      "vollständig im eigenen Einflussbereich",
      "eindeutig mit Ja oder Nein prüfbar",
      "für 30 Tage verbindlich",
      "ohne Ausnahmen formuliert",
    ],
    nameLabel: "Herausforderung",
    namePlaceholder: "Welche Handlung willst du kontrollieren?",
    startLabel: "Aktueller Stand",
    startPlaceholder: "Wie gehst du heute mit dieser Herausforderung um?",
    goalLabel: "Zustand nach 30 Tagen",
    goalPlaceholder: "Welche Kontrolle soll nach 30 Tagen sichtbar sein?",
    criterionLabel: "Unverhandelbare Regel",
    criterionPlaceholder: "Heute erfüllt, wenn ich ohne Ausnahme …",
  },
};

const formatDay = (day: string) =>
  new Intl.DateTimeFormat("de-DE", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${day}T12:00:00Z`));

const formatDays = (value: number) => `${value} ${value === 1 ? "Tag" : "Tage"}`;
const formatFullDays = (value: number) =>
  `${value} ${value === 1 ? "voller Tag" : "volle Tage"}`;
const formatStreakDays = (value: number) =>
  `${value} ${value === 1 ? "Tag Streak" : "Tage Streak"}`;

type ChartDayPoint = {
  dayNumber: number;
  dayKey: string | null;
  score: number;
  completed: number;
  status: "submitted" | "missed" | "preview";
  answers: boolean[] | null;
};

const formatGermanList = (items: string[]) => {
  if (!items.length) return "nichts";
  if (items.length === 1) return items[0];
  return `${items.slice(0, -1).join(", ")} und ${items.at(-1)}`;
};

const smoothChartPath = (points: Array<{ x: number; y: number }>) => {
  if (!points.length) return "";
  if (points.length === 1) return `M${points[0].x},${points[0].y}`;
  const tension = 0.72;
  return points.slice(0, -1).reduce((path, point, index) => {
    const previous = points[index - 1] ?? point;
    const next = points[index + 1];
    const afterNext = points[index + 2] ?? next;
    const controlOne = {
      x: point.x + (next.x - previous.x) / 6 * tension,
      y: point.y + (next.y - previous.y) / 6 * tension,
    };
    const controlTwo = {
      x: next.x - (afterNext.x - point.x) / 6 * tension,
      y: next.y - (afterNext.y - point.y) / 6 * tension,
    };
    return `${path} C${controlOne.x},${controlOne.y} ${controlTwo.x},${controlTwo.y} ${next.x},${next.y}`;
  }, `M${points[0].x},${points[0].y}`);
};

/** Soft cubic path with control points clamped to neighboring values (no overshoot). */
const clampedSmoothPath = (
  points: Array<{ x: number; y: number }>,
  yMin: number,
  yMax: number,
  tension = 1,
) => {
  if (!points.length) return "";
  if (points.length === 1) return `M${points[0].x},${points[0].y}`;
  if (points.length === 2) {
    return `M${points[0].x},${points[0].y} L${points[1].x},${points[1].y}`;
  }

  const pull = Math.max(0.2, Math.min(1, tension));
  const clampY = (value: number, left: number, right: number) => {
    const low = Math.min(left, right);
    const high = Math.max(left, right);
    return Math.max(yMin, Math.min(yMax, Math.max(low, Math.min(high, value))));
  };

  let path = `M${points[0].x},${points[0].y}`;
  for (let index = 0; index < points.length - 1; index += 1) {
    const current = points[index];
    const next = points[index + 1];
    const previous = points[index - 1] ?? current;
    const afterNext = points[index + 2] ?? next;
    const dx = ((next.x - previous.x) / 6) * pull;
    const dy = ((next.y - previous.y) / 6) * pull;
    const dx2 = ((afterNext.x - current.x) / 6) * pull;
    const dy2 = ((afterNext.y - current.y) / 6) * pull;
    const c1y = clampY(current.y + dy, current.y, next.y);
    const c2y = clampY(next.y - dy2, current.y, next.y);
    path += ` C${current.x + dx},${c1y} ${next.x - dx2},${c2y} ${next.x},${next.y}`;
  }
  return path;
};

/**
 * Flowing premium curve for the home hero:
 * rounded extrema (no sharp peaks), clamped controls, continuous cubic spans.
 */
const premiumSmoothPath = (
  points: Array<{ x: number; y: number }>,
  yMin: number,
  yMax: number,
) => {
  if (!points.length) return "";
  if (points.length === 1) return `M${points[0].x},${points[0].y}`;
  if (points.length === 2) {
    const midX = (points[0].x + points[1].x) / 2;
    return `M${points[0].x},${points[0].y} C${midX},${points[0].y} ${midX},${points[1].y} ${points[1].x},${points[1].y}`;
  }

  const count = points.length;
  const tx = Array.from({ length: count }, () => 0);
  const ty = Array.from({ length: count }, () => 0);

  for (let index = 0; index < count; index += 1) {
    const previous = points[Math.max(0, index - 1)];
    const next = points[Math.min(count - 1, index + 1)];
    tx[index] = (next.x - previous.x) * 0.5;
    ty[index] = (next.y - previous.y) * 0.5;

    if (index > 0 && index < count - 1) {
      const y = points[index].y;
      // Local peak or valley → horizontal tangent for a rounded turn.
      if (
        (y <= previous.y && y <= next.y) ||
        (y >= previous.y && y >= next.y)
      ) {
        ty[index] = 0;
      }
    }
  }

  tx[0] = points[1].x - points[0].x;
  ty[0] = points[1].y - points[0].y;
  tx[count - 1] = points[count - 1].x - points[count - 2].x;
  ty[count - 1] = points[count - 1].y - points[count - 2].y;

  const strength = 0.32;
  const clampCtrl = (value: number, left: number, right: number) => {
    const low = Math.min(left, right);
    const high = Math.max(left, right);
    return Math.max(yMin, Math.min(yMax, Math.max(low, Math.min(high, value))));
  };

  let path = `M${points[0].x},${points[0].y}`;
  for (let index = 0; index < count - 1; index += 1) {
    const current = points[index];
    const next = points[index + 1];
    const c1x = current.x + tx[index] * strength;
    const c1y = clampCtrl(current.y + ty[index] * strength, current.y, next.y);
    const c2x = next.x - tx[index + 1] * strength;
    const c2y = clampCtrl(next.y - ty[index + 1] * strength, current.y, next.y);
    path += ` C${c1x},${c1y} ${c2x},${c2y} ${next.x},${next.y}`;
  }
  return path;
};

const currentMinutes = (date: Date) => date.getHours() * 60 + date.getMinutes();

const createLocalId = () => {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  const bytes = new Uint8Array(16);
  if (globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
    return [...bytes].map((value) => value.toString(16).padStart(2, "0")).join("");
  }
  throw new Error("Sichere Zufallswerte sind auf diesem Gerät nicht verfügbar.");
};

type ServerSnapshot = {
  profile: UserProfile | null;
  cycle: Cycle | null;
  checks: DailyCheck[];
  mirror: ReturnType<typeof calculateMirror> | null;
  canStartNewCycle: boolean;
  serverNow: string;
};

function applyServerSnapshot(current: AppState, snapshot: ServerSnapshot): AppState {
  if (!snapshot.cycle) {
    return {
      ...current,
      status: "onboarding",
      cycle: null,
      checks: [],
      profile: snapshot.profile ?? current.profile,
    };
  }
  return {
    ...current,
    status: "active",
    onboardingStep: 6,
    cycle: snapshot.cycle,
    checks: snapshot.checks,
    profile: snapshot.profile ?? current.profile,
    draft: {
      ...current.draft,
      focuses: snapshot.cycle.focuses.map((focus) => ({ ...focus })),
      focusSteps: [3, 3, 3],
      checkTime: snapshot.cycle.checkTime,
      cycleIdempotencyKey: "",
    },
    demo: { enabled: false, nowIso: snapshot.serverNow },
  };
}

type PrimaryTab = "today" | "cycle" | "progress";
type AppTab = PrimaryTab | "profile";

type AppIconName = PrimaryTab | "profile";

const PRIMARY_TABS: ReadonlyArray<{ id: PrimaryTab; label: string }> = [
  { id: "today", label: "Heute" },
  { id: "cycle", label: "Zyklus" },
  { id: "progress", label: "Fortschritt" },
];

function AppIcon({ name }: { name: AppIconName }) {
  if (name === "today") {
    return (
      <svg aria-hidden="true" viewBox="0 0 24 24">
        <circle cx="12" cy="12" r="8.25" />
        <path d="M12 7.5v4.75l3.1 1.9" />
      </svg>
    );
  }

  if (name === "cycle") {
    return (
      <svg aria-hidden="true" viewBox="0 0 24 24">
        <path d="M18.8 8.1A7.7 7.7 0 0 0 5.4 6.8" />
        <path d="M5.4 6.8V3.7M5.4 6.8h3.1" />
        <path d="M5.2 15.9a7.7 7.7 0 0 0 13.4 1.3" />
        <path d="M18.6 17.2v3.1M18.6 17.2h-3.1" />
      </svg>
    );
  }

  if (name === "progress") {
    return (
      <svg aria-hidden="true" viewBox="0 0 24 24">
        <path d="M4.5 18.5h15" />
        <path d="m6.5 15 3.25-3.5 2.8 2.2 4.95-6.2" />
        <circle cx="17.5" cy="7.5" r="1" />
      </svg>
    );
  }

  return (
    <svg aria-hidden="true" viewBox="0 0 24 24">
      <circle cx="12" cy="8.25" r="3.25" />
      <path d="M5.5 19c.8-3.1 3.1-4.8 6.5-4.8s5.7 1.7 6.5 4.8" />
    </svg>
  );
}

const ONBOARDING_FOCUS_COPY: Record<FocusKind, {
  title: string;
  description: string;
  nameLabel: string;
  startLabel: string;
  goalLabel: string;
  criterionLabel: string;
  saveLabel: string;
  example: Focus;
}> = {
  main: {
    title: "Was soll sich in 30 Tagen messbar verändern?",
    description: "Wähle ein Ergebnis, das du selbst beeinflussen und eindeutig prüfen kannst.",
    nameLabel: "Mein Hauptfokus",
    startLabel: "Wo stehst du heute?",
    goalLabel: "Was ist an Tag 30 erreicht?",
    criterionLabel: "Wann zählt dieser Fokus heute als erfüllt?",
    saveLabel: "Hauptfokus festlegen",
    example: {
      id: "example-main",
      kind: "main",
      name: "30 ASAS-Verkäufe",
      startPoint: "0 Verkäufe",
      goal: "30 Verkäufe",
      dailyCriterion: "Ich kontaktiere fünf passende Creator.",
    },
  },
  stability: {
    title: "Was hält deinen Alltag stabil?",
    description: "Wähle eine Aktivität, die dir regelmäßig Struktur oder Ausgleich gibt.",
    nameLabel: "Mein Stabilitätsfokus",
    startLabel: "Wie sieht es heute aus?",
    goalLabel: "Welcher Zustand soll nach 30 Tagen normal sein?",
    criterionLabel: "Wann zählt dieser Fokus heute als erfüllt?",
    saveLabel: "Stabilitätsfokus festlegen",
    example: {
      id: "example-stability",
      kind: "stability",
      name: "Schlafrhythmus",
      startPoint: "Ich schlafe und stehe unregelmäßig auf.",
      goal: "Ich stehe an mindestens 24 Tagen bis 08:00 Uhr auf.",
      dailyCriterion: "Ich bin spätestens um 00:30 Uhr im Bett.",
    },
  },
  discipline: {
    title: "Welche klare Regel hältst du 30 Tage ein?",
    description: "Wähle eine Handlung, die vollständig in deiner Kontrolle liegt.",
    nameLabel: "Meine Disziplinregel",
    startLabel: "Wie gehst du heute damit um?",
    goalLabel: "Was soll nach 30 Tagen selbstverständlich sein?",
    criterionLabel: "Wann ist die Regel heute erfüllt?",
    saveLabel: "Disziplinfokus festlegen",
    example: {
      id: "example-discipline",
      kind: "discipline",
      name: "Beim ersten Wecker aufstehen",
      startPoint: "Ich drücke häufig auf Snooze.",
      goal: "Ich stehe ohne Diskussion beim ersten Wecker auf.",
      dailyCriterion: "Ich stehe beim ersten Klingeln auf.",
    },
  },
};

const focusIsReady = (focus: Focus) =>
  [focus.name, focus.startPoint, focus.goal, focus.dailyCriterion].every(
    (value) => value.trim().length >= 3,
  );

function OnboardingShell({
  phase,
  onBack,
  children,
}: {
  phase: number;
  onBack?: () => void;
  children: React.ReactNode;
}) {
  return (
    <main className="ob-shell">
      <header className="ob-header">
        {onBack ? (
          <button onClick={onBack} aria-label="Zurück">←</button>
        ) : (
          <span aria-hidden="true" />
        )}
        {/* Static brand asset; intrinsic size is handled by the onboarding header. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/asas-wordmark-white.png" alt="ASAS" />
        <span>{phase + 1}/7</span>
      </header>
      <div className="ob-progress" aria-label={`Phase ${phase + 1} von 7`}>
        <i style={{ width: `${((phase + 1) / 7) * 100}%` }} />
      </div>
      <section className="ob-content">{children}</section>
    </main>
  );
}

function ProgressiveFocusPhase({
  focus,
  index,
  focusStep,
  updateFocus,
  setFocusStep,
  onBackPhase,
  onComplete,
}: {
  focus: Focus;
  index: number;
  focusStep: number;
  updateFocus: (field: keyof Focus, value: string) => void;
  setFocusStep: (step: number) => void;
  onBackPhase: () => void;
  onComplete: () => void;
}) {
  const copy = ONBOARDING_FOCUS_COPY[focus.kind];
  const canContinue =
    focusStep === 0
      ? focus.name.trim().length >= 3
      : focusStep === 1
        ? focus.startPoint.trim().length >= 3 && focus.goal.trim().length >= 3
        : focus.dailyCriterion.trim().length >= 3;
  const back = () => focusStep > 0 ? setFocusStep(focusStep - 1) : onBackPhase();
  const next = () => focusStep < 3 ? setFocusStep(focusStep + 1) : onComplete();

  return (
    <OnboardingShell phase={3 + index} onBack={back}>
      <p className="ob-eyebrow">FOKUS {index + 1} VON 3</p>
      <h1>{copy.title}</h1>
      <p className="ob-lead">{copy.description}</p>
      <div className="ob-substeps" aria-label={`Teil ${focusStep + 1} von 4`}>
        {[0, 1, 2, 3].map((part) => <i className={part <= focusStep ? "active" : ""} key={part} />)}
      </div>

      <details className="ob-example">
        <summary>Beispiel anzeigen</summary>
        <dl>
          <div><dt>{copy.nameLabel}</dt><dd>{copy.example.name}</dd></div>
          <div><dt>Heute</dt><dd>{copy.example.startPoint}</dd></div>
          <div><dt>Tag 30</dt><dd>{copy.example.goal}</dd></div>
          <div><dt>Heute erfüllt, wenn</dt><dd>{copy.example.dailyCriterion}</dd></div>
        </dl>
      </details>

      {focusStep === 0 && (
        <section className="ob-fields">
          <TextField
            label={copy.nameLabel}
            placeholder={copy.example.name}
            value={focus.name}
            onChange={(value) => updateFocus("name", value)}
            maxLength={52}
          />
        </section>
      )}
      {focusStep === 1 && (
        <section className="ob-fields">
          <TextArea
            label={copy.startLabel}
            placeholder={copy.example.startPoint}
            value={focus.startPoint}
            onChange={(value) => updateFocus("startPoint", value)}
          />
          <TextArea
            label={copy.goalLabel}
            placeholder={copy.example.goal}
            value={focus.goal}
            onChange={(value) => updateFocus("goal", value)}
          />
        </section>
      )}
      {focusStep === 2 && (
        <section className="ob-fields">
          <TextArea
            label={copy.criterionLabel}
            placeholder={copy.example.dailyCriterion}
            value={focus.dailyCriterion}
            onChange={(value) => updateFocus("dailyCriterion", value)}
          />
          <p className="ob-guidance">Die Regel muss am Abend eindeutig mit Ja oder Nein beantwortbar sein.</p>
          {focus.dailyCriterion.trim().length >= 3 && (
            <div className="ob-question-preview">
              <span>AM ABEND FRAGT ASAS</span>
              <p>Hast du heute {focus.dailyCriterion.trim()} umgesetzt?</p>
            </div>
          )}
        </section>
      )}
      {focusStep === 3 && (
        <section className="ob-focus-summary">
          <div><span>FOKUS</span><strong>{focus.name}</strong></div>
          <div><span>HEUTE</span><p>{focus.startPoint}</p></div>
          <div><span>TAG 30</span><p>{focus.goal}</p></div>
          <div><span>TÄGLICHE JA/NEIN-REGEL</span><p>{focus.dailyCriterion}</p></div>
          <button onClick={() => setFocusStep(0)}>Angaben bearbeiten</button>
        </section>
      )}

      <button className="ob-primary" disabled={focusStep < 3 && !canContinue} onClick={next}>
        {focusStep < 3 ? "Weiter" : copy.saveLabel}
      </button>
    </OnboardingShell>
  );
}

function Onboarding({
  state,
  update,
  onStart,
  starting,
  startError,
}: {
  state: AppState;
  update: (recipe: (current: AppState) => AppState) => void;
  onStart: () => void | Promise<void>;
  starting: boolean;
  startError: string;
}) {
  const step = state.onboardingStep;
  const setStep = (next: number) =>
    update((current) => ({ ...current, onboardingStep: Math.max(0, Math.min(6, next)) }));
  const updateFocus = (index: number, field: keyof Focus, value: string) =>
    update((current) => ({
      ...current,
      draft: {
        ...current.draft,
        focuses: current.draft.focuses.map((focus, focusIndex) =>
          focusIndex === index ? { ...focus, [field]: value } : focus,
        ),
      },
    }));

  const setFocusStep = (index: number, next: number) =>
    update((current) => ({
      ...current,
      draft: {
        ...current.draft,
        focusSteps: current.draft.focusSteps.map((focusStep, focusIndex) =>
          focusIndex === index ? Math.max(0, Math.min(3, next)) : focusStep,
        ),
      },
    }));

  const requestNotifications = async () => {
    if (!("Notification" in window)) {
      update((current) => ({
        ...current,
        draft: { ...current.draft, notificationPermission: "unsupported" },
      }));
      return;
    }
    const permission = await Notification.requestPermission();
    update((current) => ({
      ...current,
      draft: { ...current.draft, notificationPermission: permission },
    }));
  };

  if (step === 0) {
    return (
      <OnboardingShell phase={0}>
        <p className="ob-eyebrow">DEIN ERSTER 30-TAGE-ZYKLUS</p>
        <h1>Sieh jeden Abend ehrlich, ob du wirklich vorankommst.</h1>
        <p className="ob-lead">Du legst jetzt drei klare Bereiche fest. Danach beantwortest du täglich drei Ja/Nein-Fragen. Nach 30 Tagen zeigt dir der Mirror, was funktioniert hat.</p>
        <p className="ob-time-note">Einrichtung etwa 5 Minuten · danach etwa 1 Minute täglich</p>
        <button className="ob-primary" onClick={() => setStep(1)}>Ersten Zyklus einrichten</button>
      </OnboardingShell>
    );
  }

  if (step === 1) {
    return (
      <OnboardingShell phase={1} onBack={() => setStep(0)}>
        <h1>So funktioniert ASAS</h1>
        <div className="ob-how">
          {[
            ["01", "Festlegen", "Drei Bereiche, die für 30 Tage zählen."],
            ["02", "Prüfen", "Jeden Abend drei klare Ja/Nein-Fragen."],
            ["03", "Erkennen", "Nach 30 Tagen zeigt dir der Mirror dein echtes Muster."],
          ].map(([number, title, copy]) => (
            <article key={number}><span>{number}</span><div><strong>{title}</strong><p>{copy}</p></div></article>
          ))}
        </div>
        <button className="ob-primary" onClick={() => setStep(2)}>Weiter zum Rahmen</button>
      </OnboardingShell>
    );
  }

  if (step === 2) {
    return (
      <OnboardingShell phase={2} onBack={() => setStep(1)}>
        <p className="ob-eyebrow">DEIN RAHMEN FÜR DIESE 30 TAGE</p>
        <p className="ob-category">RAHMENIMPULS</p>
        <h1>Verdichtung</h1>
        <p className="ob-frame-copy">Beginne nichts Neues. Führe konsequent weiter, was bereits zählt.</p>
        <ul className="ob-frame-points">
          <li>Bestehende Vorhaben weiterführen.</li>
          <li>Die Umsetzung erhöhen.</li>
          <li>Ergebnisse sichtbar machen.</li>
        </ul>
        <button className="ob-primary" onClick={() => setStep(3)}>Verstanden – Fokusse festlegen</button>
      </OnboardingShell>
    );
  }

  if (step >= 3 && step <= 5) {
    const index = step - 3;
    return (
      <ProgressiveFocusPhase
        focus={state.draft.focuses[index]}
        index={index}
        focusStep={state.draft.focusSteps[index] ?? 0}
        updateFocus={(field, value) => updateFocus(index, field, value)}
        setFocusStep={(next) => setFocusStep(index, next)}
        onBackPhase={() => setStep(step - 1)}
        onComplete={() => setStep(step + 1)}
      />
    );
  }

  const now = new Date();
  const today = dateKeyLocal(now);
  const checkMinutes = Number(state.draft.checkTime.slice(0, 2)) * 60 + Number(state.draft.checkTime.slice(3));
  const checkAlreadyPassed = currentMinutes(now) >= checkMinutes;
  const effectiveStartChoice = checkAlreadyPassed ? "tomorrow" : state.draft.startChoice;
  const startDay = effectiveStartChoice === "today" ? today : addDays(today, 1);
  const allFocusesReady = state.draft.focuses.every(focusIsReady);
  return (
    <OnboardingShell phase={6} onBack={() => setStep(5)}>
      <h1>Dein Zyklus ist bereit.</h1>
      <p className="ob-lead">Prüfe alles in Ruhe. Nach dem Start bleiben diese drei Fokusse 30 Tage unverändert, damit dein Ergebnis ehrlich vergleichbar bleibt.</p>
      <section className="ob-review-frame">
        <span>RAHMENIMPULS</span><strong>{FRAME_IMPULSE.title}</strong><p>Bestehendes konsequent weiterführen.</p>
      </section>
      <div className="ob-review-focuses">
        {state.draft.focuses.map((focus, index) => (
          <article key={focus.id}>
            <div><span>{FOCUS_DEFINITIONS[focus.kind].title}</span><strong>{focus.name}</strong><p>{focus.dailyCriterion}</p></div>
            <button onClick={() => { setFocusStep(index, 0); setStep(3 + index); }}>Bearbeiten</button>
          </article>
        ))}
      </div>
      <section className="ob-review-settings">
        <label>
          <span>CHECK-ZEIT · ABGABE BIS 00:00 UHR</span>
          <input
            type="time"
            min="20:00"
            max="23:00"
            step="900"
            value={state.draft.checkTime}
            onChange={(event) => {
              const value = event.target.value;
              if (value >= "20:00" && value <= "23:00") {
                update((current) => ({ ...current, draft: { ...current.draft, checkTime: value } }));
              }
            }}
          />
        </label>
        <div className="ob-start-choice" aria-label="Startdatum auswählen">
        <button
          className={effectiveStartChoice === "today" ? "selected" : ""}
          disabled={checkAlreadyPassed}
          onClick={() => update((current) => ({ ...current, draft: { ...current.draft, startChoice: "today" } }))}
        >
          <span>Heute</span><strong>{formatDay(today)}</strong>
        </button>
        <button
          className={effectiveStartChoice === "tomorrow" ? "selected" : ""}
          onClick={() => update((current) => ({ ...current, draft: { ...current.draft, startChoice: "tomorrow" } }))}
        >
          <span>Morgen</span><strong>{formatDay(addDays(today, 1))}</strong>
        </button>
        </div>
        {checkAlreadyPassed && <p className="ob-start-note">Deine Check-Zeit ist heute bereits vorbei. ASAS startet den vollständigen Zyklus deshalb automatisch morgen.</p>}
        <div className="ob-period"><span>ZEITRAUM</span><strong>{formatDay(startDay)} — {formatDay(addDays(startDay, 29))}</strong></div>
      </section>
      <section className="ob-notification">
        <div><strong>Soll ASAS dich an deinen Daily Check erinnern?</strong><p>Du kannst das später jederzeit ändern.</p></div>
        {state.draft.notificationPermission === "granted" ? (
          <span>Erinnerung aktiviert</span>
        ) : state.draft.notificationPermission === "denied" ? (
          <span>Im Browser abgelehnt · Zyklusstart bleibt möglich</span>
        ) : state.draft.notificationPermission === "unsupported" ? (
          <span>Auf diesem Gerät nicht unterstützt</span>
        ) : (
          <button onClick={requestNotifications}>Erinnerung aktivieren</button>
        )}
      </section>
      {startError && <p className="profile-error" role="alert">{startError}</p>}
      <button
        className="ob-primary"
        disabled={!allFocusesReady || starting}
        onClick={() => void onStart()}
      >
        {starting ? "Zyklus wird sicher angelegt …" : "Zyklus starten"}
      </button>
    </OnboardingShell>
  );
}

function TextField({
  label,
  placeholder,
  value,
  onChange,
  maxLength = 120,
}: {
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  maxLength?: number;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <input
        value={value}
        maxLength={maxLength}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}

function TextArea({
  label,
  placeholder,
  value,
  onChange,
}: {
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <textarea
        value={value}
        maxLength={240}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
      />
      <small>{value.length}/240</small>
    </label>
  );
}

function DailyCheckFlow({
  focuses,
  day,
  showHelp,
  onDismissHelp,
  onClose,
  onSubmit,
  submitting,
  submitError,
}: {
  focuses: Focus[];
  day: string;
  showHelp: boolean;
  onDismissHelp: () => void;
  onClose: () => void;
  onSubmit: (answers: boolean[], reflection: string) => void | Promise<void>;
  submitting: boolean;
  submitError: string;
}) {
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState<boolean[]>([]);
  const [reflection, setReflection] = useState("");
  const isSummary = step === focuses.length;
  const completed = answers.filter(Boolean).length;
  const score = scoreForCompleted(completed);

  const answer = (value: boolean) => {
    const next = [...answers];
    next[step] = value;
    setAnswers(next);
    setStep(step + 1);
  };

  return (
    <div className="modal-layer" role="dialog" aria-modal="true">
      <section className="check-modal">
        <header>
          <button onClick={step > 0 ? () => setStep(step - 1) : onClose} aria-label="Zurück">
            ←
          </button>
          <span>
            {isSummary
              ? "PRÜFUNG"
              : `${FOCUS_DEFINITIONS[focuses[step].kind].title.toUpperCase()} · ${step + 1}/3`}
          </span>
          <button onClick={onClose} aria-label="Schließen">
            ×
          </button>
        </header>
        <div className="modal-progress">
          <i style={{ width: `${((step + 1) / 4) * 100}%` }} />
        </div>
        {showHelp && step === 0 && (
          <ContextHelp
            eyebrow="DEIN ERSTER DAILY CHECK"
            title="Drei ehrliche Antworten. Etwa eine Minute."
            copy="Bewerte nur deine eigene Tagesregel. Nach dem Speichern bleibt der Check unverändert."
            onDismiss={onDismissHelp}
          />
        )}
        {!isSummary ? (
          <div className="check-question">
            <p className="eyebrow">{formatDay(day)}</p>
            <h2>Hast du „{focuses[step].name}“ heute umgesetzt?</h2>
            <div className="criterion-box">
              <span>DEIN KRITERIUM</span>
              <p>{focuses[step].dailyCriterion}</p>
            </div>
            <button className="answer-button yes" onClick={() => answer(true)}>
              <span>Ja</span>
              <small>nach meinem Kriterium umgesetzt</small>
            </button>
            <button className="answer-button no" onClick={() => answer(false)}>
              <span>Nein</span>
              <small>heute nicht umgesetzt</small>
            </button>
          </div>
        ) : (
          <div className="check-summary">
            <p className="eyebrow">DEIN ERGEBNIS</p>
            <div
              className={`score-ring score-${score}`}
              style={{ "--score": `${score}%` } as React.CSSProperties}
            >
              <strong>{completed}/3</strong>
              <span>FOKUSSE</span>
            </div>
            <h2>{resultForScore(score)}</h2>
            <p className="check-insight">{dailyNarrative(focuses, answers)}</p>
            <div className="summary-answers">
              {focuses.map((focusItem, index) => (
                <button key={focusItem.id} onClick={() => setStep(index)}>
                  <span>{focusItem.name}</span>
                  <strong className={answers[index] ? "positive" : "negative"}>
                    {answers[index] ? "Umgesetzt" : "Nicht umgesetzt"}
                  </strong>
                </button>
              ))}
            </div>
            <label className="check-reflection">
              <span>WAS WAR HEUTE ENTSCHEIDEND?</span>
              <textarea
                value={reflection}
                maxLength={160}
                placeholder="Ein Satz für deinen späteren Mirror …"
                onChange={(event) => setReflection(event.target.value)}
              />
              <small>{reflection.length}/160</small>
            </label>
            <p className="commitment-copy">
              Nach dem Speichern bleibt dieser Check unveränderlich.
            </p>
            {submitError && <p className="profile-error" role="alert">{submitError}</p>}
            <button
              className="primary-button"
              disabled={submitting}
              onClick={() => void onSubmit(answers, reflection.trim())}
            >
              {submitting ? "Wird sicher gespeichert …" : "Antworten verbindlich speichern"}
            </button>
          </div>
        )}
      </section>
    </div>
  );
}


function dailyNarrative(focuses: Focus[], answers: boolean[]) {
  const held = focuses.filter((_, index) => answers[index]).map((focus) => focus.name);
  const open = focuses.filter((_, index) => !answers[index]).map((focus) => focus.name);
  if (!open.length) {
    return `Du hast ${formatGermanList(held)} gehalten. Alle drei Fokusse wurden umgesetzt.`;
  }
  if (!held.length) {
    return `Du hast heute keinen deiner drei Fokusse umgesetzt. ${formatGermanList(open)} brauchen morgen eine klare Entscheidung.`;
  }
  return `Du hast ${formatGermanList(held)} umgesetzt, aber ${formatGermanList(open)} vernachlässigt.`;
}

/** Placeholder until persistent cycle/mirror history drives ranks. */
function unresolvedRankStatus() {
  return {
    label: "Noch ohne Rang",
    next: "Dein Rang entsteht durch abgeschlossene Zyklen und Mirrors.",
    progress: 0,
  };
}

/** Reserved for future cycle-based ranking. Keeps legacy labels for contract tests. */
function rankForChecks(checks: DailyCheck[]) {
  const submitted = checks.filter((check) => check.status === "submitted");
  if (!submitted.length) return { label: "Noch keine Auswertung", next: "Deine Einstufung beginnt mit dem ersten Check", progress: 0 };
  if (submitted.length < 3) return { label: "Noch ohne Rang", next: "3 Checks für deine Einstufung", progress: submitted.length / 3 * 100 };
  const average = checks.length
    ? checks.reduce((sum, check) => sum + (check.status === "submitted" ? check.score : 0), 0) / checks.length
    : 0;
  if (average >= 88) return { label: "Apex", next: "Höchste Stufe gehalten", progress: 100 };
  if (average >= 74) return { label: "Ascendant", next: `${Math.ceil(88 - average)} Punkte bis Apex`, progress: average / 88 * 100 };
  if (average >= 58) return { label: "Disciplined", next: `${Math.ceil(74 - average)} Punkte bis Ascendant`, progress: average / 74 * 100 };
  if (average >= 38) return { label: "Initiate", next: `${Math.ceil(58 - average)} Punkte bis Disciplined`, progress: average / 58 * 100 };
  return { label: "Unranked", next: `${Math.ceil(38 - average)} Punkte bis Initiate`, progress: average / 38 * 100 };
}
void rankForChecks;

function AmbientBackdrop() {
  return (
    <div className="ambient-canvas" aria-hidden="true">
      <svg className="ambient-svg" viewBox="0 0 390 844" preserveAspectRatio="xMidYMid slice">
        <defs>
          <radialGradient id="asasAmbientBase" cx="50%" cy="18%" r="88%">
            <stop offset="0%" stopColor="#121826" />
            <stop offset="42%" stopColor="#0a0e16" />
            <stop offset="100%" stopColor="#080b11" />
          </radialGradient>
          <radialGradient id="asasAmbientBloomA" cx="78%" cy="12%" r="46%">
            <stop offset="0%" stopColor="#8ea4ff" stopOpacity="0.42" />
            <stop offset="38%" stopColor="#4d6dff" stopOpacity="0.16" />
            <stop offset="100%" stopColor="#4d6dff" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="asasAmbientBloomB" cx="18%" cy="72%" r="52%">
            <stop offset="0%" stopColor="#5f7cff" stopOpacity="0.2" />
            <stop offset="55%" stopColor="#243055" stopOpacity="0.08" />
            <stop offset="100%" stopColor="#050608" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="asasAmbientChrome" x1="8%" y1="8%" x2="92%" y2="78%">
            <stop offset="0%" stopColor="#dce4ff" stopOpacity="0" />
            <stop offset="34%" stopColor="#c5d0ff" stopOpacity="0.08" />
            <stop offset="48%" stopColor="#f4f7ff" stopOpacity="0.34" />
            <stop offset="58%" stopColor="#8fa4ff" stopOpacity="0.12" />
            <stop offset="72%" stopColor="#b8c6ff" stopOpacity="0.05" />
            <stop offset="100%" stopColor="#dce4ff" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="asasAmbientSheen" x1="70%" y1="0%" x2="30%" y2="100%">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0" />
            <stop offset="45%" stopColor="#e8eeff" stopOpacity="0.1" />
            <stop offset="52%" stopColor="#ffffff" stopOpacity="0.22" />
            <stop offset="60%" stopColor="#9eb0ff" stopOpacity="0.08" />
            <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
          </linearGradient>
        </defs>
        <rect width="390" height="844" fill="url(#asasAmbientBase)" />
        <rect className="ambient-bloom ambient-bloom-a" width="390" height="844" fill="url(#asasAmbientBloomA)" />
        <rect className="ambient-bloom ambient-bloom-b" width="390" height="844" fill="url(#asasAmbientBloomB)" />
        <rect className="ambient-chrome" width="390" height="844" fill="url(#asasAmbientChrome)" />
        <rect className="ambient-sheen" width="390" height="844" fill="url(#asasAmbientSheen)" />
      </svg>
    </div>
  );
}

function ContextHelp({
  eyebrow,
  title,
  copy,
  action,
  onAction,
  onDismiss,
}: {
  eyebrow: string;
  title: string;
  copy: string;
  action?: string;
  onAction?: () => void;
  onDismiss: () => void;
}) {
  return (
    <aside className="context-help">
      <button className="context-help-close" aria-label="Hinweis schließen" onClick={onDismiss}>×</button>
      <span>{eyebrow}</span>
      <strong>{title}</strong>
      <p>{copy}</p>
      {action && onAction && <button className="context-help-action" onClick={onAction}>{action}</button>}
    </aside>
  );
}

const triggerChartHaptic = (pattern: number | number[] = 8) => {
  if (typeof navigator === "undefined" || typeof navigator.vibrate !== "function") return;
  try {
    navigator.vibrate(pattern);
  } catch {
    // Ignore unsupported/blocked vibration environments.
  }
};

function CyclePerformanceChart({
  daySeries,
  focuses,
  previewScores = null,
  watermark = null,
  variant = "default",
}: {
  daySeries: ChartDayPoint[];
  focuses: Focus[];
  previewScores?: readonly number[] | null;
  watermark?: number | null;
  variant?: "default" | "hero";
}) {
  const isHero = variant === "hero";
  const width = 340;
  const height = isHero ? 198 : 196;
  const padLeft = isHero ? 2 : 4;
  const padRight = isHero ? 6 : 4;
  const padTop = isHero ? 18 : 16;
  const padBottom = isHero ? 10 : 10;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;
  const shellRef = useRef<HTMLDivElement>(null);
  const pathRef = useRef<SVGPathElement>(null);
  const scrubbingRef = useRef(false);
  const pathSamplesRef = useRef<Array<{ x: number; y: number }>>([]);
  const lastHapticIndexRef = useRef<number | null>(null);
  const lastHapticXRef = useRef<number | null>(null);
  const gradientId = `asasCyclePerfArea-${useId().replace(/:/g, "")}`;
  const [scrub, setScrub] = useState<{
    x: number;
    y: number;
    value: number;
    anchorIndex: number;
  } | null>(null);

  const series = (() => {
    if (previewScores && previewScores.length > 0) {
      return previewScores.map((raw, index) => {
        const score = Math.max(0, Math.min(100, Math.round(raw)));
        return {
          dayNumber: index + 1,
          dayKey: null as string | null,
          value: score,
          gained: 0,
          status: "preview" as const,
          answers: null as boolean[] | null,
          score,
          completed: 0,
        };
      });
    }
    return daySeries.map((point) => ({
      dayNumber: point.dayNumber,
      dayKey: point.dayKey,
      value: point.score,
      gained: point.completed,
      status: point.status,
      answers: point.answers,
      score: point.score,
      completed: point.completed,
    }));
  })();

  const documentedCount = series.length;
  const maxValue = 100;
  const yMin = padTop;
  const yMax = padTop + plotH;
  const curveTension = isHero ? 0.78 : 0.85;
  const guideRatios = isHero ? [] : [0.25, 0.5, 0.75];
  const areaTopOpacity = isHero ? 0.11 : 0.24;

  const plotPoints = series.map((point, index) => {
    const x =
      series.length === 1
        ? padLeft + plotW * 0.78
        : padLeft + (index / Math.max(1, series.length - 1)) * plotW;
    const clamped = Math.max(0, Math.min(100, point.value));
    const y = padTop + plotH - (clamped / maxValue) * plotH;
    return { ...point, value: clamped, x, y };
  });

  const line = isHero
    ? premiumSmoothPath(plotPoints, yMin, yMax)
    : clampedSmoothPath(plotPoints, yMin, yMax, curveTension);
  const latest = plotPoints.at(-1);
  const area = latest && plotPoints.length > 1
    ? `${line} L${latest.x},${padTop + plotH} L${plotPoints[0].x},${padTop + plotH} Z`
    : "";

  useEffect(() => {
    const rebuildSamples = () => {
      const path = pathRef.current;
      if (!path || plotPoints.length < 2) {
        pathSamplesRef.current = plotPoints.map((point) => ({ x: point.x, y: point.y }));
        return;
      }
      const total = path.getTotalLength();
      if (!total) {
        pathSamplesRef.current = plotPoints.map((point) => ({ x: point.x, y: point.y }));
        return;
      }
      const samples: Array<{ x: number; y: number }> = [];
      const steps = Math.max(120, plotPoints.length * 32);
      for (let index = 0; index <= steps; index += 1) {
        const point = path.getPointAtLength((index / steps) * total);
        const y = Math.max(yMin, Math.min(yMax, point.y));
        samples.push({ x: point.x, y });
      }
      pathSamplesRef.current = samples;
    };
    rebuildSamples();
    const frame = window.requestAnimationFrame(rebuildSamples);
    return () => window.cancelAnimationFrame(frame);
  }, [line, documentedCount, yMin, yMax, plotPoints]);

  const resolveScrubFromClientX = (clientX: number) => {
    const shell = shellRef.current;
    if (!shell || plotPoints.length < 2) return null;
    const rect = shell.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    const svgX = padLeft + ratio * plotW;

    let samples = pathSamplesRef.current;
    if (!samples.length) {
      const path = pathRef.current;
      if (path && path.getTotalLength()) {
        const total = path.getTotalLength();
        const rebuilt: Array<{ x: number; y: number }> = [];
        const steps = 120;
        for (let index = 0; index <= steps; index += 1) {
          const point = path.getPointAtLength((index / steps) * total);
          rebuilt.push({ x: point.x, y: Math.max(yMin, Math.min(yMax, point.y)) });
        }
        pathSamplesRef.current = rebuilt;
        samples = rebuilt;
      } else {
        samples = plotPoints.map((point) => ({ x: point.x, y: point.y }));
      }
    }

    let nearestSample = samples[0] ?? { x: plotPoints[0].x, y: plotPoints[0].y };
    let best = Number.POSITIVE_INFINITY;
    samples.forEach((sample) => {
      const distance = Math.abs(sample.x - svgX);
      if (distance < best) {
        best = distance;
        nearestSample = sample;
      }
    });

    let leftIndex = 0;
    for (let index = 0; index < plotPoints.length - 1; index += 1) {
      if (svgX >= plotPoints[index].x) leftIndex = index;
    }
    const left = plotPoints[leftIndex];
    const right = plotPoints[Math.min(plotPoints.length - 1, leftIndex + 1)];
    const span = Math.max(1e-6, right.x - left.x);
    const mix = Math.max(0, Math.min(1, (svgX - left.x) / span));
    const value = Math.max(0, Math.min(100, left.value + (right.value - left.value) * mix));
    const anchorIndex = mix < 0.5 ? leftIndex : Math.min(plotPoints.length - 1, leftIndex + 1);

    return {
      x: nearestSample.x,
      y: nearestSample.y,
      value,
      anchorIndex,
    };
  };

  const applyHaptics = (next: { x: number; anchorIndex: number }) => {
    if (lastHapticIndexRef.current !== next.anchorIndex) {
      lastHapticIndexRef.current = next.anchorIndex;
      triggerChartHaptic(10);
      lastHapticXRef.current = next.x;
      return;
    }
    const previousX = lastHapticXRef.current;
    if (previousX === null || Math.abs(next.x - previousX) >= 10) {
      lastHapticXRef.current = next.x;
      triggerChartHaptic(4);
    }
  };

  const beginScrub = (clientX: number) => {
    scrubbingRef.current = true;
    lastHapticIndexRef.current = null;
    lastHapticXRef.current = null;
    const next = resolveScrubFromClientX(clientX);
    if (!next) return;
    setScrub(next);
    triggerChartHaptic([12, 8, 6]);
    lastHapticIndexRef.current = next.anchorIndex;
    lastHapticXRef.current = next.x;
  };

  const moveScrub = (clientX: number) => {
    if (!scrubbingRef.current) return;
    const next = resolveScrubFromClientX(clientX);
    if (!next) return;
    applyHaptics(next);
    setScrub(next);
  };

  const endScrub = () => {
    scrubbingRef.current = false;
    lastHapticIndexRef.current = null;
    lastHapticXRef.current = null;
    setScrub(null);
  };

  const anchor = scrub ? plotPoints[scrub.anchorIndex] ?? null : null;
  const previousAnchor =
    scrub && scrub.anchorIndex > 0 ? plotPoints[scrub.anchorIndex - 1] ?? null : null;
  const displayPoint = scrub
    ? { x: scrub.x, y: scrub.y }
    : plotPoints.at(-1) ?? null;
  const scoreDelta =
    anchor && previousAnchor ? Math.round(anchor.score - previousAnchor.score) : null;
  const deltaLabel =
    !anchor
      ? ""
      : scoreDelta === null
        ? "Erster Datenpunkt"
        : scoreDelta === 0
          ? "±0 %"
          : scoreDelta > 0
            ? `+${scoreDelta} %`
            : `${scoreDelta} %`;

  const focusLabels: Record<FocusKind, string> = {
    main: "Hauptfokus",
    stability: "Stabilitätsfokus",
    discipline: "Disziplinfokus",
  };

  const tooltipSide = scrub && scrub.x > width * 0.58 ? "left" : "right";
  const tooltipVertical = scrub && scrub.y < height * 0.42 ? "below" : "above";
  const canScrub = plotPoints.length > 1;
  const watermarkLabel =
    watermark === null || watermark === undefined ? null : String(Math.round(watermark));

  return (
    <div
      className={`cycle-chart-shell${isHero ? " is-hero" : ""}${scrub ? " is-scrubbing" : ""}${watermarkLabel !== null ? " has-watermark" : ""}`}
      ref={shellRef}
      onPointerDown={(event) => {
        if (!canScrub) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        beginScrub(event.clientX);
      }}
      onPointerMove={(event) => moveScrub(event.clientX)}
      onPointerUp={endScrub}
      onPointerCancel={endScrub}
    >
      {watermarkLabel !== null && (
        <span className="cycle-chart-watermark" aria-hidden="true">
          {watermarkLabel}
        </span>
      )}
      <svg
        className="cycle-progress-chart"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label="Tages-Performance. Ziehe horizontal entlang der Linie."
      >
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={`rgba(113,141,255,${areaTopOpacity})`} />
            <stop offset="100%" stopColor="rgba(113,141,255,0)" />
          </linearGradient>
        </defs>
        {plotPoints.length > 1 && <path className="cycle-progress-area" d={area} fill={`url(#${gradientId})`} />}
        {guideRatios.map((ratio) => {
          const y = padTop + plotH * (1 - ratio);
          return (
            <line
              className="cycle-progress-guide"
              key={ratio}
              x1={padLeft}
              x2={width - padRight}
              y1={y}
              y2={y}
            />
          );
        })}
        {plotPoints.length > 1 && <path className="cycle-progress-glow" d={line} />}
        {plotPoints.length > 1 && (
          <path className="cycle-progress-line" d={line} ref={pathRef} />
        )}
        {scrub && (
          <line
            className="cycle-progress-scrub-line"
            x1={scrub.x}
            x2={scrub.x}
            y1={padTop}
            y2={padTop + plotH}
          />
        )}
        {displayPoint && (
          <>
            <circle
              className="cycle-progress-point-glow"
              cx={displayPoint.x}
              cy={displayPoint.y}
              r={isHero ? 5.5 : 8}
            />
            <circle
              className="cycle-progress-point"
              cx={displayPoint.x}
              cy={displayPoint.y}
              r={isHero ? 3.75 : 4.5}
            />
          </>
        )}
      </svg>
      {scrub && anchor && (
        <aside
          className={`cycle-chart-tooltip is-${tooltipSide} is-${tooltipVertical}`}
          style={{
            left: `${(scrub.x / width) * 100}%`,
            top: `${(scrub.y / height) * 100}%`,
          }}
        >
          <strong>
            {`Tag ${String(anchor.dayNumber).padStart(2, "0")} · ${Math.round(scrub.value)} %`}
          </strong>
          <em className={scoreDelta !== null && scoreDelta > 0 ? "is-up" : scoreDelta !== null && scoreDelta < 0 ? "is-down" : ""}>
            {deltaLabel}
          </em>
          <p>
            {anchor.status === "missed"
              ? "Daily Check verpasst"
              : anchor.status === "preview"
                ? "Visuelle Vorschau"
                : `${anchor.score} % Umsetzung an diesem Tag`}
          </p>
          <ul>
            {anchor.status === "missed" ? (
              <li>Kein Daily Check abgegeben</li>
            ) : anchor.status === "preview" ? (
              <li>Entwicklungsvorschau</li>
            ) : (
              focuses.map((focus, index) => (
                <li key={focus.id}>
                  <span>{focusLabels[focus.kind]}</span>
                  <b className={anchor.answers?.[index] ? "is-held" : "is-open"}>
                    {anchor.answers?.[index] ? "Gehalten" : "Nicht gehalten"}
                  </b>
                </li>
              ))
            )}
          </ul>
        </aside>
      )}
    </div>
  );
}

function RevolutPerformanceChart({ checks }: { checks: DailyCheck[] }) {
  const values = [...checks]
    .sort((a, b) => a.day.localeCompare(b.day))
    .slice(-14)
    .map((check) => (check.status === "submitted" ? check.score : 0));

  const width = 420;
  const height = 170;
  const insetX = 0;
  const insetY = 20;
  const anchors = values.map((value, index) => ({
    x: values.length === 1
      ? width
      : insetX + (index / (values.length - 1)) * (width - insetX * 2),
    y: height - insetY - (value / 100) * (height - insetY * 2),
  }));
  const points = anchors.flatMap((anchor, index) => {
    if (index === 0) return [anchor];
    const previous = anchors[index - 1];
    const dx = anchor.x - previous.x;
    const dy = anchor.y - previous.y;
    const microMove = Math.min(3.2, Math.max(1.6, Math.abs(dy) * 0.08)) * (index % 2 ? -1 : 1);
    return [
      { x: previous.x + dx * 0.32, y: previous.y + dy * 0.32 + microMove },
      { x: previous.x + dx * 0.68, y: previous.y + dy * 0.68 - microMove * 0.55 },
      anchor,
    ];
  });
  const line = points.length > 1 ? smoothChartPath(points) : "";
  const area = line ? `${line} L${width},${height} L0,${height} Z` : "";
  const latest = anchors.at(-1) ?? null;

  return (
    <svg
      className="today-performance"
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="today-performance-fill" x1="0" x2="0" y1="0" y2="1">
          <stop className="today-chart-fill-start" offset="0" />
          <stop className="today-chart-fill-end" offset="1" />
        </linearGradient>
      </defs>
      {[20, 85, 150].map((y) => (
        <line className="today-chart-grid" x1="0" x2={width} y1={y} y2={y} key={y} />
      ))}
      {area && <path className="today-chart-area" d={area} />}
      {line && <path className="today-chart-line" d={line} pathLength="1" />}
      {latest && <line className="today-chart-guide" x1={latest.x} x2={latest.x} y1={latest.y} y2={height} />}
      {latest && <circle className="today-chart-halo" cx={latest.x} cy={latest.y} r="9" />}
      {latest && <circle className="today-chart-dot" cx={latest.x} cy={latest.y} r="3.5" />}
    </svg>
  );
}

function RevolutTodayView({
  state,
  now,
  onOpenCheck,
  onShare,
  onOpenProgress,
  onStartNewCycle,
  canShare,
  showCycleStartedHelp,
  onDismissCycleStartedHelp,
  showStoryHelp,
  onDismissStoryHelp,
}: {
  state: AppState;
  now: Date;
  onOpenCheck: () => void;
  onShare: () => void;
  onOpenProgress: (day?: string) => void;
  onStartNewCycle: () => void;
  canShare: boolean;
  showCycleStartedHelp: boolean;
  onDismissCycleStartedHelp: () => void;
  showStoryHelp: boolean;
  onDismissStoryHelp: () => void;
}) {
  const [openFocus, setOpenFocus] = useState<string | null>(null);
  const focusSystemRef = useRef<HTMLElement>(null);
  const cycle = state.cycle!;
  const today = dateKeyLocal(now);
  const day = Math.max(1, Math.min(CYCLE_LENGTH, cycleDayFor(cycle.startDay, today)));
  const existing = state.checks.find((check) => check.day === today) ?? null;
  const windowState = checkWindowState({
    currentDay: today,
    currentMinutes: currentMinutes(now),
    cycleStartDay: cycle.startDay,
    cycleEndDay: cycle.endDay,
    checkTime: cycle.checkTime,
    existingCheck: existing,
  });
  const streaks = calculateStreaks(state.checks);
  const progress = Math.max(0, Math.min(100, (day / CYCLE_LENGTH) * 100));
  const finalizedDays = getFinalizedCycleDays({
    checks: state.checks,
    cycleStartDay: cycle.startDay,
    cycleEndDay: cycle.endDay,
    currentDay: today,
  });
  const performance = getCyclePerformance({ days: finalizedDays });
  const performanceValue = performance.percent ?? 0;
  const hasPerformance = performance.percent !== null;
  const [animatedPerformance, setAnimatedPerformance] = useState(0);

  useEffect(() => {
    let frame = 0;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      frame = window.requestAnimationFrame(() => setAnimatedPerformance(performanceValue));
      return () => window.cancelAnimationFrame(frame);
    }

    let startedAt: number | null = null;
    const countUp = (timestamp: number) => {
      startedAt ??= timestamp;
      const elapsed = Math.min(1, (timestamp - startedAt) / 720);
      setAnimatedPerformance(Math.round(performanceValue * (1 - Math.pow(1 - elapsed, 3))));
      if (elapsed < 1) frame = window.requestAnimationFrame(countUp);
    };
    frame = window.requestAnimationFrame(countUp);
    return () => window.cancelAnimationFrame(frame);
  }, [performanceValue]);

  let buttonLabel = "Daily Check starten";
  let buttonDisabled = false;
  if (windowState === "planned") {
    buttonLabel = `Start am ${formatDay(cycle.startDay)}`;
    buttonDisabled = true;
  } else if (windowState === "locked") {
    buttonLabel = `Daily Check ab ${cycle.checkTime} Uhr`;
    buttonDisabled = true;
  } else if (windowState === "submitted") {
    buttonLabel = "Tagesauswertung ansehen";
  } else if (windowState === "missed") {
    buttonLabel = "Frist abgelaufen";
    buttonDisabled = true;
  } else if (windowState === "cycle-ended") {
    buttonLabel = "Zyklus abgeschlossen";
    buttonDisabled = true;
  }

  const latestMissed = [...state.checks]
    .reverse()
    .find((check) => check.status === "missed");
  const rank = unresolvedRankStatus();

  return (
    <div className="view-stack today-view today-view-revolut">
      {showCycleStartedHelp && (
        <ContextHelp
          eyebrow="ERSTER TAG"
          title="Dein Zyklus läuft."
          copy={`Heute zählen deine drei Fokusse. Dein Daily Check öffnet um ${cycle.checkTime} Uhr.`}
          action="Meine Fokusse ansehen"
          onAction={() => {
            setOpenFocus(cycle.focuses[0]?.id ?? null);
            onDismissCycleStartedHelp();
            window.requestAnimationFrame(() =>
              focusSystemRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }),
            );
          }}
          onDismiss={onDismissCycleStartedHelp}
        />
      )}

      <section className="today-hero" aria-label="Aktuelle Zyklus-Performance">
        <RevolutPerformanceChart checks={state.checks} />
        <header className="today-hero-header">
          <span><i /> ZYKLUS 01</span>
          <time aria-label={`Zyklustag ${day} von 30`}>
            <span>ZYKLUSTAG</span>
            <b>{String(day).padStart(2, "0")}</b>
            <small>/ 30</small>
          </time>
        </header>
        {hasPerformance ? (
          <div className="today-performance-value">
            <span>PERFORMANCE</span>
            <div><strong>{animatedPerformance}</strong><em>%</em></div>
            <p><i /> HEUTE · {existing?.status === "submitted" ? resultForScore(existing.score) : "Linie halten"}</p>
          </div>
        ) : (
          <div className="today-performance-value today-performance-empty">
            <span>PERFORMANCE</span>
            <strong>Noch keine Auswertung</strong>
            <p>Dein erster Datenpunkt entsteht mit dem Daily Check.</p>
          </div>
        )}
        <div className="today-metrics">
          <article>
            <i className="metric-flame" aria-hidden="true"><Flame /></i>
            <span>STREAK</span>
            <strong>{streaks.checkIn.current}</strong>
            <small>TAGE</small>
          </article>
          <article>
            <i className="metric-check" aria-hidden="true"><Check /></i>
            <span>CHECKS</span>
            <strong>{existing?.status === "submitted" ? `${existing.completed}/3` : "—/3"}</strong>
            <small>HEUTE</small>
          </article>
          <article>
            <i className="metric-progress" aria-hidden="true"><AppIcon name="progress" /></i>
            <span>FORTSCHRITT</span>
            <strong>{Math.round(progress)}<b>%</b></strong>
            <small>ZUM ZIEL</small>
          </article>
        </div>
      </section>

      <section className={`check-action-card state-${windowState}`}>
        <div>
          <p>DAILY CHECK</p>
          <span>Öffnet {cycle.checkTime} Uhr · Abgabe bis 00:00 Uhr</span>
        </div>
        <button
          className="primary-button"
          disabled={buttonDisabled}
          onClick={windowState === "submitted" ? () => onOpenProgress(today) : onOpenCheck}
        >
          {buttonLabel}
        </button>
      </section>

      {cycle.status === "completed" && (
        <section className="check-action-card new-cycle-card">
          <div>
            <p>NÄCHSTER ZYKLUS</p>
            <span>Dein Mirror bleibt gespeichert. Definiere jetzt drei neue Fokusse.</span>
          </div>
          <button className="primary-button" type="button" onClick={onStartNewCycle}>
            Neuen Zyklus vorbereiten
          </button>
        </section>
      )}

      <section className="today-focus-system" ref={focusSystemRef}>
        <header className="section-heading">
          <p>DEINE DREI FOKUSSE</p>
          <span>Heute</span>
        </header>
        <div className="focus-system-list">
          {cycle.focuses.map((focus, index) => {
            const result = existing?.status === "submitted" ? existing.answers[index] : null;
            return (
              <button
                className={`focus-system-row ${focus.kind} ${openFocus === focus.id ? "expanded" : ""} ${result === true ? "held" : result === false ? "open" : "pending"}`}
                key={focus.id}
                aria-expanded={openFocus === focus.id}
                onClick={() => setOpenFocus((current) => current === focus.id ? null : focus.id)}
              >
                <div className="focus-system-index">0{index + 1}</div>
                <div>
                  <span>{FOCUS_DEFINITIONS[focus.kind].shortTitle}</span>
                  <h2>{focus.name}</h2>
                  <p>{focus.dailyCriterion}</p>
                  {openFocus === focus.id && (
                    <div className="focus-quick-detail">
                      <span><b>START</b>{focus.startPoint}</span>
                      <span><b>TAG 30</b>{focus.goal}</span>
                    </div>
                  )}
                </div>
                <i aria-hidden="true">{result === true ? "✓" : result === false ? "—" : openFocus === focus.id ? "−" : "+"}</i>
              </button>
            );
          })}
        </div>
      </section>

      {existing?.status === "submitted" && (
        <section className="today-result-card">
          <div>
            <span>HEUTIGES ERGEBNIS</span>
            <strong>{resultForScore(existing.score)}</strong>
            <p>{dailyNarrative(cycle.focuses, existing.answers)}</p>
            {existing.reflection && <blockquote>„{existing.reflection}“</blockquote>}
          </div>
          <button onClick={() => onOpenProgress(today)}>Tagesauswertung öffnen</button>
        </section>
      )}

      {latestMissed?.day === addDays(today, -1) && (
        <div className="missed-notice">
          <span>Gestern nicht abgegeben</span>
          <p>Der Tag wurde mit 0 Punkten gewertet. Heute beginnt eine neue Linie.</p>
        </div>
      )}

      <section className="status-rail" aria-label="Mirror und Rang">
        <button type="button" onClick={() => onOpenProgress()}>
          <span>MIRROR</span>
          <strong>{today > cycle.endDay ? "Freigeschaltet" : `Tag ${day}/30`}</strong>
          <i aria-hidden="true">›</i>
        </button>
        <article>
          <span>RANG</span>
          <strong>{rank.label}</strong>
          <i aria-hidden="true">—</i>
        </article>
      </section>

      <section className="cockpit-actions" aria-label="Schnellaktionen">
        <button disabled={!canShare} onClick={onShare}>
          <span className="cockpit-action-icon" aria-hidden="true"><Share2 /></span>
          <span>
            <strong>Share Studio</strong>
            <small>{canShare ? "Premium Overlay erstellen" : "Nach deinem ersten Check"}</small>
          </span>
          <i aria-hidden="true">›</i>
        </button>
      </section>

      {canShare && showStoryHelp && !showCycleStartedHelp && (
        <ContextHelp
          eyebrow="SHARE STUDIO"
          title="Dein erstes Ergebnis ist bereit."
          copy="Erstelle daraus ein transparentes Premium-Overlay für deine Story."
          action="Share Studio öffnen"
          onAction={() => {
            onDismissStoryHelp();
            onShare();
          }}
          onDismiss={onDismissStoryHelp}
        />
      )}
    </div>
  );
}


function CycleView({ cycle, checks, now }: { cycle: Cycle; checks: DailyCheck[]; now: Date }) {
  const day = Math.max(1, Math.min(CYCLE_LENGTH, cycleDayFor(cycle.startDay, dateKeyLocal(now))));
  const remaining = Math.max(0, CYCLE_LENGTH - day);
  const submittedChecks = checks.filter((check) => check.status === "submitted");
  const focusRates = cycle.focuses.map((_, focusIndex) => (
    submittedChecks.length
      ? Math.round(submittedChecks.filter((check) => check.answers[focusIndex]).length / submittedChecks.length * 100)
      : null
  ));
  return (
    <div className="view-stack cycle-view">
      <section className="page-intro cycle-title-block">
        <p className="eyebrow">Zyklus 01</p>
        <div className="cycle-title-row">
          <h1>Dein Zyklus</h1>
          <strong>Tag {day} / 30</strong>
        </div>
        <div className="cycle-progress" aria-label={`Zyklustag ${day} von 30`}>
          <i style={{ width: `${(day / CYCLE_LENGTH) * 100}%` }} />
        </div>
        <p>{formatDay(cycle.startDay)} — {formatDay(cycle.endDay)}</p>
      </section>
      <section className="active-frame-card cycle-manifesto">
        <div>
          <span>Rahmenimpuls</span>
          <h2>{cycle.frameImpulse.title}</h2>
          <p>{cycle.frameImpulse.summary}</p>
        </div>
        <span className="frame-symbol" aria-hidden="true">01</span>
      </section>
      <section className="cycle-map" aria-label="Drei Fokusse des Zyklus">
        {cycle.focuses.map((focus, index) => (
          <details className={`cycle-lane ${focus.kind}`} key={focus.id}>
            <summary>
              <span className="cycle-focus-index">0{index + 1}</span>
              <div>
                <small>{FOCUS_DEFINITIONS[focus.kind].title}</small>
                <h2>{focus.name}</h2>
                <p>{focus.dailyCriterion}</p>
              </div>
              <span className="cycle-lane-meta">
                {focusRates[index] !== null && <b>{focusRates[index]}%</b>}
                <i aria-hidden="true">+</i>
              </span>
            </summary>
            <dl>
              <div><dt>Ausgangspunkt</dt><dd>{focus.startPoint}</dd></div>
              <div><dt>Ziel · Tag 30</dt><dd>{focus.goal}</dd></div>
            </dl>
          </details>
        ))}
      </section>
      <section className="cycle-milestone">
        <span>Nächster Meilenstein</span>
        <strong>{remaining === 0 ? "Mirror wird vorbereitet" : remaining === 1 ? "Noch 1 Tag bis zum Mirror" : `Noch ${remaining} Tage bis zum Mirror`}</strong>
      </section>
    </div>
  );
}

function ProgressView({
  state,
  now,
  showProgressHelp,
  onDismissProgressHelp,
  showMirrorHelp,
  onDismissMirrorHelp,
  initialSelectedDay = null,
}: {
  state: AppState;
  now: Date;
  showProgressHelp: boolean;
  onDismissProgressHelp: () => void;
  showMirrorHelp: boolean;
  onDismissMirrorHelp: () => void;
  initialSelectedDay?: string | null;
}) {
  const [selectedDay, setSelectedDay] = useState<string | null>(initialSelectedDay);
  const [syncedInitialDay, setSyncedInitialDay] = useState(initialSelectedDay);
  if (initialSelectedDay !== syncedInitialDay) {
    setSyncedInitialDay(initialSelectedDay);
    if (initialSelectedDay) setSelectedDay(initialSelectedDay);
  }
  const cycle = state.cycle!;
  const mirror = calculateMirror(state.checks);
  const checksByDay = new Map(state.checks.map((check) => [check.day, check]));
  const mirrorUnlocked = dateKeyLocal(now) > cycle.endDay;
  const strongestFocus = cycle.focuses[mirror.strongestFocus];
  const weakestFocus = cycle.focuses[mirror.weakestFocus];
  const rank = unresolvedRankStatus();

  const selectedCheck = selectedDay ? checksByDay.get(selectedDay) : null;
  const selectedDayNumber = selectedDay
    ? Math.max(1, cycleDayFor(cycle.startDay, selectedDay))
    : null;
  const submittedChecks = state.checks.filter((check) => check.status === "submitted");
  const hasSubmittedCheck = submittedChecks.length > 0;
  const streaks = calculateStreaks(state.checks);
  const currentCycleDay = Math.max(1, Math.min(CYCLE_LENGTH, cycleDayFor(cycle.startDay, dateKeyLocal(now))));
  const mirrorIsNear = !mirrorUnlocked && CYCLE_LENGTH - currentCycleDay <= 3;
  const cycleReflections = submittedChecks
    .filter((check) => check.reflection)
    .slice(-3)
    .reverse();
  const todayKey = dateKeyLocal(now);
  const finalizedDays = getFinalizedCycleDays({
    checks: state.checks,
    cycleStartDay: cycle.startDay,
    cycleEndDay: cycle.endDay,
    currentDay: todayKey,
  });
  const cyclePerformance = getCyclePerformance({ days: finalizedDays });
  const performanceValue = cyclePerformance.percent;
  const performanceSummary = cyclePerformance.dayCount === 0
    ? "Noch keine Auswertung"
    : `${cyclePerformance.completedFocuses} von ${cyclePerformance.possibleFocuses} möglichen ${
        cyclePerformance.possibleFocuses === 1 ? "Fokus" : "Fokussen"
      } umgesetzt`;
  const progressChartSeries: ChartDayPoint[] = cyclePerformance.days.map((entry) => ({
    dayNumber: cycleDayFor(cycle.startDay, entry.day),
    dayKey: entry.day,
    score: entry.score,
    completed: entry.completed,
    status: entry.status as "submitted" | "missed",
    answers: entry.answers,
  }));
  const fullDays = submittedChecks.filter((check) => check.completed === 3).length;

  return (
    <div className="view-stack progress-view">
      <section className="page-intro">
        <p className="eyebrow">Zyklus 01 · live</p>
        <h1>Fortschritt</h1>
        <p>Deine Daily Checks, verdichtet auf das Wesentliche.</p>
      </section>
      {!hasSubmittedCheck ? (
        <section className="progress-empty-state">
          <span>DEINE DATENLAGE</span>
          <h2>Noch keine Auswertung</h2>
          <p>Dein erster Datenpunkt entsteht heute Abend.</p>
        </section>
      ) : (
        <>
          {showProgressHelp && (
            <ContextHelp
              eyebrow="FORTSCHRITT"
              title="Ab jetzt wird dein Muster sichtbar."
              copy="Die Performancekurve, das 30-Tage-Raster und deine Einstufung entstehen ausschließlich aus echten Daily Checks."
              onDismiss={onDismissProgressHelp}
            />
          )}
          <section className="trajectory-card" aria-label="Zyklus-Umsetzung">
            <header>
              <div>
                <span>Zyklus 01 · Tag {String(currentCycleDay).padStart(2, "0")} / 30</span>
                <strong>Zyklus-Umsetzung</strong>
                <small>{performanceSummary}</small>
              </div>
              <b>{performanceValue === null ? "—" : `${performanceValue} %`}</b>
            </header>
            {progressChartSeries.length > 0 && (
              <CyclePerformanceChart
                daySeries={progressChartSeries}
                focuses={cycle.focuses}
              />
            )}
            <footer>
              <span>{formatFullDays(fullDays)}</span>
              <span>{formatStreakDays(streaks.implementation.current)}</span>
            </footer>
          </section>
          <section className="metric-grid">
            <article>
              <span>Check-Streak</span>
              <strong>{streaks.checkIn.current}</strong>
              <small>{streaks.checkIn.current === 1 ? "Tag" : "Tage"}</small>
            </article>
            <article>
              <span>100%-Streak</span>
              <strong>{streaks.implementation.current}</strong>
              <small>{streaks.implementation.current === 1 ? "Tag" : "Tage"}</small>
            </article>
            <article>
              <span>Checks</span>
              <strong>{submittedChecks.length}</strong>
              <small>abgegeben</small>
            </article>
          </section>
        </>
      )}
      <section className="calendar-card">
        <div className="section-heading">
          <p>30 Tage</p>
          <span>{state.checks.length} erfasst</span>
        </div>
        <div className="day-grid">
          {Array.from({ length: 30 }, (_, index) => {
            const day = addDays(cycle.startDay, index);
            const check = checksByDay.get(day);
            const level = check
              ? check.status === "missed"
                ? "missed"
                : `score-${check.score}`
              : "empty";
            return (
              <button
                className={`day-cell ${level} ${selectedDay === day ? "selected" : ""}`}
                key={day}
                title={`${formatDay(day)}: ${check ? resultForScore(check.score) : "Offen"}`}
                onClick={() => setSelectedDay((current) => current === day ? null : day)}
              >
                {index + 1}
              </button>
            );
          })}
        </div>
        {selectedDay && (
          <div className="day-summary" role="status">
            <header>
              <div><span>TAG {String(selectedDayNumber).padStart(2, "0")}</span><strong>{formatDay(selectedDay)}</strong></div>
              <b>{selectedCheck ? `${selectedCheck.score}%` : "—"}</b>
            </header>
            {selectedCheck?.status === "submitted" ? (
              <>
                <p className="day-summary-narrative">
                  {selectedCheck.completed === 3
                    ? `Du hast ${formatGermanList(cycle.focuses.map((focus) => focus.name))} konsequent umgesetzt und keinen Fokus vernachlässigt.`
                    : selectedCheck.completed === 0
                      ? `Du hast an diesem Tag keinen deiner drei Fokusse umgesetzt. ${formatGermanList(cycle.focuses.map((focus) => focus.name))} blieben offen.`
                      : `Du hast ${formatGermanList(cycle.focuses.filter((_, index) => selectedCheck.answers[index]).map((focus) => focus.name))} umgesetzt, aber ${formatGermanList(cycle.focuses.filter((_, index) => !selectedCheck.answers[index]).map((focus) => focus.name))} vernachlässigt.`}
                </p>
                <div className="day-summary-lines">
                  {cycle.focuses.map((focus, index) => (
                    <div key={focus.id}>
                      <i className={selectedCheck.answers[index] ? "done" : "open"} />
                      <span>{focus.name}</span>
                      <strong>{selectedCheck.answers[index] ? "Erfüllt" : "Vernachlässigt"}</strong>
                    </div>
                  ))}
                </div>
                {selectedCheck.reflection && (
                  <blockquote className="day-summary-reflection">„{selectedCheck.reflection}“</blockquote>
                )}
              </>
            ) : (
              <p>{selectedCheck?.status === "missed" ? "Kein Daily Check abgegeben." : "Für diesen Tag gibt es noch keine Auswertung."}</p>
            )}
          </div>
        )}
      </section>
      {hasSubmittedCheck && (
        <section className="rank-preview-card">
          <div>
            <span>RANG</span>
            <strong>{rank.label}</strong>
          </div>
          <i>—</i>
          <p>{rank.next}</p>
        </section>
      )}
      {mirrorIsNear && showMirrorHelp && (
        <ContextHelp
          eyebrow="MIRROR"
          title={currentCycleDay >= CYCLE_LENGTH
            ? "Nach deinem letzten Daily Check wird der Mirror freigeschaltet."
            : `Noch ${formatDays(CYCLE_LENGTH - currentCycleDay)} bis zu deinem vollständigen Muster.`}
          copy="Der Mirror verdichtet deinen stärksten Fokus, deinen größten Hebel und deine echte Konstanz."
          onDismiss={onDismissMirrorHelp}
        />
      )}
      {mirrorUnlocked ? (
        <section className="mirror-report">
          <header>
            <span>MIRROR · 30 TAGE</span>
            <h2>{mirror.level}</h2>
            <p>
              Du hast {formatDays(mirror.submittedDays)} bewusst ausgewertet.
              {" "}{formatDays(mirror.missedDays)} ohne Abgabe wurden mit 0 gewertet.
            </p>
          </header>
          <div className="mirror-score-row">
            <div>
              <strong>{mirror.totalPercent}%</strong>
              <span>Gesamtumsetzung</span>
            </div>
            <div>
              <strong>{mirror.consistencyPercent}%</strong>
              <span>Konstanz</span>
            </div>
          </div>
          <div className="focus-rates">
            {cycle.focuses.map((focus, index) => (
              <div key={focus.id}>
                <span>{focus.name}</span>
                <strong>{mirror.focusRates[index]}%</strong>
                <i><b style={{ width: `${mirror.focusRates[index]}%` }} /></i>
              </div>
            ))}
          </div>
          <div className="mirror-findings">
            <article>
              <span>STÄRKSTER FOKUS</span>
              <strong>{strongestFocus?.name}</strong>
              <p>Hier war deine Umsetzung über den gesamten Zyklus am stabilsten.</p>
            </article>
            <article>
              <span>GRÖSSTER HEBEL</span>
              <strong>{weakestFocus?.name}</strong>
              <p>Dieser Fokus braucht im nächsten Zyklus ein klareres Kriterium oder mehr Raum.</p>
            </article>
          </div>
          <div className="mirror-streaks">
            <span>Längster Check-Streak <strong>{formatDays(mirror.streaks.checkIn.longest)}</strong></span>
            <span>Längster Umsetzungs-Streak <strong>{formatDays(mirror.streaks.implementation.longest)}</strong></span>
            <span>Nicht abgegeben <strong>{formatDays(mirror.missedDays)}</strong></span>
          </div>
          {cycleReflections.length > 0 && (
            <section className="mirror-reflections">
              <span>NOTIZEN AUS DEM ZYKLUS</span>
              {cycleReflections.map((check) => (
                <blockquote key={check.day}>
                  <time>{formatDay(check.day)}</time>
                  <p>„{check.reflection}“</p>
                </blockquote>
              ))}
            </section>
          )}
          <div className="mirror-next-move">
            <span>NÄCHSTER ZYKLUS</span>
            <strong>Schärfe „{weakestFocus?.name}“.</strong>
            <p>Formuliere dafür ein kleineres, eindeutig prüfbares Tageskriterium und halte die beiden stabileren Fokusse unverändert.</p>
          </div>
        </section>
      ) : (
        <section className="mirror-locked">
          <div><span>MIRROR</span><strong>Tag {currentCycleDay} / 30</strong></div>
          <h2>Noch nicht freigeschaltet.</h2>
          <p>Der Mirror wird nach Tag 30 freigeschaltet.</p>
          <i aria-hidden="true"><b style={{ width: `${currentCycleDay / CYCLE_LENGTH * 100}%` }} /></i>
        </section>
      )}
    </div>
  );
}

function ProfileView({
  state,
  update,
  onClose,
  onReset,
  onRestartHelp,
}: {
  state: AppState;
  update: (recipe: (current: AppState) => AppState) => void;
  onClose: () => void;
  onReset: () => void;
  onRestartHelp: () => void;
}) {
  type ProfilePage =
    | "hub"
    | "edit"
    | "check"
    | "account"
    | "privacy"
    | "how"
    | "help"
    | "about"
    | "rank";

  const cycle = state.cycle!;
  const profile = state.profile ?? EMPTY_PROFILE;
  const rank = unresolvedRankStatus();
  const [page, setPage] = useState<ProfilePage>("hub");
  const [draft, setDraft] = useState<UserProfile>(profile);
  const [profileStatus, setProfileStatus] = useState<"idle" | "loading" | "saving" | "saved">("loading");
  const [profileError, setProfileError] = useState("");
  const [avatarPreview, setAvatarPreview] = useState("");
  const [checkTimeStatus, setCheckTimeStatus] = useState<"idle" | "saving" | "saved">("idle");
  const [checkTimeError, setCheckTimeError] = useState("");
  const [accountAction, setAccountAction] = useState<"idle" | "exporting" | "deleting">("idle");
  const [accountError, setAccountError] = useState("");
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteConfirmation, setDeleteConfirmation] = useState("");
  const [notificationStatus, setNotificationStatus] = useState<NotificationPermission | "unsupported">(
    () => typeof window !== "undefined" && "Notification" in window ? Notification.permission : "unsupported",
  );
  const showPrototypeTools = process.env.NODE_ENV === "development";

  useEffect(() => {
    let cancelled = false;
    fetch("/api/profile", { cache: "no-store" })
      .then(async (response) => {
        const data = (await response.json()) as { profile?: UserProfile | null; error?: string };
        if (!response.ok) throw new Error(data.error || "Profil konnte nicht geladen werden.");
        if (!cancelled && data.profile) {
          setDraft(data.profile);
          update((current) => ({ ...current, profile: data.profile! }));
        }
      })
      .catch((error) => {
        if (!cancelled) setProfileError(error instanceof Error ? error.message : "Profil nicht erreichbar.");
      })
      .finally(() => {
        if (!cancelled) setProfileStatus("idle");
      });
    return () => {
      cancelled = true;
    };
  }, [update]);

  useEffect(
    () => () => {
      if (avatarPreview) URL.revokeObjectURL(avatarPreview);
    },
    [avatarPreview],
  );

  const saveProfile = async () => {
    setProfileStatus("saving");
    setProfileError("");
    try {
      const response = await fetch("/api/profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: draft.username,
          displayName: draft.displayName,
          bio: draft.bio,
        }),
      });
      const data = (await response.json()) as { profile?: UserProfile; error?: string };
      if (!response.ok || !data.profile) throw new Error(data.error || "Profil konnte nicht gespeichert werden.");
      setDraft(data.profile);
      update((current) => ({ ...current, profile: data.profile! }));
      setProfileStatus("saved");
    } catch (error) {
      setProfileError(error instanceof Error ? error.message : "Profil konnte nicht gespeichert werden.");
      setProfileStatus("idle");
    }
  };

  const uploadAvatar = async (file?: File) => {
    if (!file) return;
    if (!profile.username) {
      setProfileError("Reserviere zuerst deinen Username und speichere das Profil.");
      return;
    }
    if (avatarPreview) URL.revokeObjectURL(avatarPreview);
    setAvatarPreview(URL.createObjectURL(file));
    setProfileError("");
    setProfileStatus("saving");
    try {
      const formData = new FormData();
      formData.set("avatar", file);
      const response = await fetch("/api/profile/avatar", { method: "POST", body: formData });
      const data = (response.headers.get("content-type")?.includes("application/json")
        ? await response.json()
        : {}) as { avatarUrl?: string; error?: string };
      if (!response.ok || !data.avatarUrl) {
        throw new Error(
          data.error
            || (response.status === 413
              ? "Das Profilbild darf maximal 5 MB groß sein."
              : "Profilbild konnte nicht gespeichert werden."),
        );
      }
      update((current) => ({
        ...current,
        profile: { ...(current.profile ?? EMPTY_PROFILE), avatarUrl: data.avatarUrl! },
      }));
      setAvatarPreview("");
      setProfileStatus("saved");
    } catch (error) {
      setProfileError(error instanceof Error ? error.message : "Profilbild konnte nicht gespeichert werden.");
      setProfileStatus("idle");
    }
  };

  const requestNotifications = async () => {
    if (!("Notification" in window)) {
      setNotificationStatus("unsupported");
      return;
    }
    const permission = await Notification.requestPermission();
    setNotificationStatus(permission);
    update((current) => ({
      ...current,
      draft: { ...current.draft, notificationPermission: permission },
    }));
  };

  const setDemoNow = (iso: string) =>
    update((current) => ({
      ...current,
      demo: { enabled: true, nowIso: iso },
    }));
  const updateCheckTime = async (checkTime: string) => {
    if (checkTime < "20:00" || checkTime > "23:00") return;
    setCheckTimeStatus("saving");
    setCheckTimeError("");
    try {
      const response = await fetch("/api/cycles", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cycleId: cycle.id, checkTime }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        state?: ServerSnapshot;
        error?: string;
      };
      if (!response.ok || !data.state) {
        throw new Error(data.error || "Check-Zeit konnte nicht gespeichert werden.");
      }
      update((current) => applyServerSnapshot(current, data.state!));
      setCheckTimeStatus("saved");
    } catch (error) {
      setCheckTimeError(error instanceof Error ? error.message : "Check-Zeit konnte nicht gespeichert werden.");
      setCheckTimeStatus("idle");
    }
  };
  const exportAccount = async () => {
    if (accountAction !== "idle") return;
    setAccountAction("exporting");
    setAccountError("");
    try {
      const response = await fetch("/api/account", { cache: "no-store" });
      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || "Deine Daten konnten nicht exportiert werden.");
      }
      const downloadUrl = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = downloadUrl;
      link.download = "asas-account-export.json";
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(downloadUrl);
    } catch (error) {
      setAccountError(error instanceof Error ? error.message : "Deine Daten konnten nicht exportiert werden.");
    } finally {
      setAccountAction("idle");
    }
  };
  const deleteAccount = async () => {
    if (accountAction !== "idle" || deleteConfirmation !== "ASAS ACCOUNT LÖSCHEN") return;
    setAccountAction("deleting");
    setAccountError("");
    try {
      const response = await fetch("/api/account", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmation: deleteConfirmation }),
      });
      const data = (await response.json().catch(() => ({}))) as { deleted?: boolean; error?: string };
      if (!response.ok || !data.deleted) {
        throw new Error(data.error || "Dein ASAS-Account konnte nicht gelöscht werden.");
      }
      await clearAccountState();
      window.location.assign("/");
    } catch (error) {
      setAccountError(error instanceof Error ? error.message : "Dein ASAS-Account konnte nicht gelöscht werden.");
      setAccountAction("idle");
    }
  };
  const demoDay = state.demo.enabled ? dateKeyLocal(new Date(state.demo.nowIso)) : cycle.startDay;
  const displayName = profile.displayName || draft.displayName || "Profil einrichten";
  const usernameLabel = profile.username || draft.username
    ? `@${profile.username || draft.username}`
    : "Noch ohne Username";
  const avatarSrc = avatarPreview || profile.avatarUrl;

  const menuItems: Array<{
    id: Exclude<ProfilePage, "hub" | "rank">;
    label: string;
    icon: typeof UserRound;
  }> = [
    { id: "edit", label: "Profil bearbeiten", icon: UserRound },
    { id: "check", label: "Daily Check & Erinnerung", icon: Bell },
    { id: "account", label: "Account", icon: Lock },
    { id: "privacy", label: "Daten & Privatsphäre", icon: Shield },
    { id: "how", label: "So funktioniert ASAS", icon: BookOpen },
    { id: "help", label: "Hilfe", icon: CircleHelp },
    { id: "about", label: "Über ASAS", icon: Info },
  ];

  const pageTitles: Record<Exclude<ProfilePage, "hub">, string> = {
    edit: "Profil bearbeiten",
    check: "Daily Check & Erinnerung",
    account: "Account",
    privacy: "Daten & Privatsphäre",
    how: "So funktioniert ASAS",
    help: "Hilfe",
    about: "Über ASAS",
    rank: "Dein Rang",
  };

  if (page !== "hub") {
    return (
      <div className="profile-hub profile-subpage">
        <header className="profile-subpage-header">
          <button
            type="button"
            className="profile-icon-button"
            aria-label="Zurück"
            onClick={() => setPage("hub")}
          >
            <ChevronLeft size={22} strokeWidth={1.75} />
          </button>
          <h1>{pageTitles[page]}</h1>
          <span className="profile-header-spacer" aria-hidden="true" />
        </header>

        {page === "edit" && (
          <section className="profile-editor">
            <div className="profile-edit-avatar">
              <div className="profile-avatar large">
                {avatarSrc ? (
                  // Authenticated, device-local preview or same-origin profile image.
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={avatarSrc} alt="Dein ASAS Profilbild" />
                ) : (
                  <span>{(displayName || "A").slice(0, 1).toUpperCase()}</span>
                )}
                <label className="profile-avatar-action" aria-label="Profilbild ändern">
                  <span className="profile-avatar-action-surface" aria-hidden="true">+</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(event) => {
                      const file = event.currentTarget.files?.[0];
                      event.currentTarget.value = "";
                      void uploadAvatar(file);
                    }}
                  />
                </label>
              </div>
            </div>
            <label>
              <span>Anzeigename</span>
              <input
                value={draft.displayName}
                maxLength={40}
                placeholder="Dein Name"
                onChange={(event) => setDraft((current) => ({ ...current, displayName: event.target.value }))}
              />
            </label>
            <label>
              <span>Username</span>
              <div className="username-input">
                <i>@</i>
                <input
                  value={draft.username}
                  disabled={profile.usernameLocked}
                  maxLength={20}
                  autoCapitalize="none"
                  autoCorrect="off"
                  placeholder="deinname"
                  onChange={(event) =>
                    setDraft((current) => ({
                      ...current,
                      username: event.target.value.toLowerCase().replace(/[^a-z0-9._]/g, ""),
                    }))
                  }
                />
                {profile.usernameLocked && <b>Reserviert</b>}
              </div>
              <small>
                {profile.usernameLocked
                  ? `Nächste Änderung ab ${profile.usernameChangeAvailableAt ? new Date(profile.usernameChangeAvailableAt).toLocaleDateString("de-DE") : "in 28 Tagen"}.`
                  : profile.username
                    ? "Du kannst deinen Username jetzt ändern. Danach wieder in 28 Tagen."
                    : "3–20 Zeichen. Anschließend alle 28 Tage änderbar."}
              </small>
            </label>
            <label>
              <span>Kurzbeschreibung</span>
              <textarea
                value={draft.bio}
                maxLength={120}
                rows={3}
                placeholder="Woran arbeitest du gerade?"
                onChange={(event) => setDraft((current) => ({ ...current, bio: event.target.value }))}
              />
              <small>{draft.bio.length}/120</small>
            </label>
            {profileError && <p className="profile-error" role="alert">{profileError}</p>}
            {profileStatus === "saved" && <p className="profile-saved">Gespeichert</p>}
            <button className="primary-button" disabled={profileStatus === "saving" || profileStatus === "loading"} onClick={saveProfile}>
              {profileStatus === "saving" ? "Wird gespeichert …" : profile.usernameLocked ? "Speichern" : profile.username ? "Profil und Username speichern" : "Username reservieren"}
            </button>
          </section>
        )}

        {page === "check" && (
          <section className="profile-panel">
            <label className="check-time-control profile-inline-control">
              <span>CHECK-ZEIT</span>
              <input
                aria-label="Daily Check Uhrzeit"
                type="time"
                min="20:00"
                max="23:00"
                step="300"
                value={cycle.checkTime}
                disabled={checkTimeStatus === "saving"}
                onChange={(event) => void updateCheckTime(event.target.value)}
              />
              <small>
                {checkTimeStatus === "saving"
                  ? "Wird gespeichert …"
                  : checkTimeStatus === "saved"
                    ? "Gespeichert · öffnet täglich bis 00:00"
                    : "Öffnet täglich bis 00:00"}
              </small>
              {checkTimeError && <p className="profile-error" role="alert">{checkTimeError}</p>}
            </label>
            <div className="profile-panel-row">
              <div>
                <span>Benachrichtigungen</span>
                <strong>
                  {notificationStatus === "granted"
                    ? `Aktiv · ${cycle.checkTime} Uhr`
                    : notificationStatus === "denied"
                      ? "Im Browser blockiert"
                      : notificationStatus === "unsupported"
                        ? "Nicht unterstützt"
                        : "Noch nicht aktiviert"}
                </strong>
              </div>
              {notificationStatus === "granted" ? (
                <span className="settings-status">Aktiv</span>
              ) : notificationStatus !== "denied" && notificationStatus !== "unsupported" ? (
                <button type="button" onClick={requestNotifications}>Aktivieren</button>
              ) : null}
            </div>
          </section>
        )}

        {page === "account" && (
          <>
            <section className="profile-panel account-data-panel">
              <div>
                <strong>Deine Daten</strong>
                <p>Exportiere Profil, Fokusse, Zyklen, Daily Checks und Reflexionen als JSON-Datei.</p>
              </div>
              <button
                type="button"
                className="secondary-button"
                disabled={accountAction !== "idle"}
                onClick={() => void exportAccount()}
              >
                {accountAction === "exporting" ? "Export wird erstellt …" : "Meine Daten exportieren"}
              </button>
            </section>
            <section className="profile-panel account-delete-panel">
              <div>
                <strong>ASAS-Account löschen</strong>
                <p>Entfernt deine ASAS-Daten und dein Profilbild dauerhaft. Dein externes Anmeldekonto bleibt bestehen.</p>
              </div>
              {!deleteOpen ? (
                <button type="button" className="danger-button" onClick={() => setDeleteOpen(true)}>
                  Accountlöschung öffnen
                </button>
              ) : (
                <div className="account-delete-confirmation">
                  <label>
                    <span>Zur Bestätigung eingeben</span>
                    <input
                      value={deleteConfirmation}
                      autoCapitalize="characters"
                      autoComplete="off"
                      spellCheck={false}
                      placeholder="ASAS ACCOUNT LÖSCHEN"
                      onChange={(event) => setDeleteConfirmation(event.target.value)}
                    />
                  </label>
                  <button
                    type="button"
                    className="danger-button solid"
                    disabled={deleteConfirmation !== "ASAS ACCOUNT LÖSCHEN" || accountAction !== "idle"}
                    onClick={() => void deleteAccount()}
                  >
                    {accountAction === "deleting" ? "Account wird gelöscht …" : "ASAS-Account dauerhaft löschen"}
                  </button>
                  <button
                    type="button"
                    className="text-button"
                    disabled={accountAction !== "idle"}
                    onClick={() => {
                      setDeleteOpen(false);
                      setDeleteConfirmation("");
                    }}
                  >
                    Abbrechen
                  </button>
                </div>
              )}
              {accountError && <p className="profile-error" role="alert">{accountError}</p>}
            </section>
          </>
        )}

        {page === "privacy" && (
          <section className="profile-panel profile-copy-panel">
            <article>
              <strong>Fokusse</strong>
              <p>Deine drei Fokusse werden privat und accountgebunden gespeichert.</p>
            </article>
            <article>
              <strong>Daily Checks</strong>
              <p>Tagesauswertungen und Mirror-Rohdaten sind privat und werden nicht an andere Nutzer weitergegeben.</p>
            </article>
            <article>
              <strong>Profil</strong>
              <p>Anzeigename, Username und Profilbild werden für die Reservierung synchronisiert.</p>
            </article>
            <article>
              <strong>Share-Privatsphäre</strong>
              <p>Story-Overlays entstehen erst nach deiner bewussten Freigabe im Share Studio.</p>
            </article>
          </section>
        )}

        {page === "how" && (
          <section className="profile-panel">
            <p>ASAS verdichtet deine Umsetzung über 30 Tage. Jeden Abend prüfst du ehrlich deine drei Fokusse.</p>
            <button type="button" className="primary-button" onClick={onRestartHelp}>
              Tutorial erneut starten
            </button>
          </section>
        )}

        {page === "help" && (
          <section className="profile-panel">
            <p>Hilfe und Support werden mit der Mobile-App ausgebaut. Bis dahin nutze die Kontext-Hinweise im Produkt.</p>
            <button type="button" className="secondary-button" onClick={onRestartHelp}>
              Hinweise erneut zeigen
            </button>
          </section>
        )}

        {page === "about" && (
          <section className="profile-panel profile-copy-panel">
            <article>
              <strong>Version</strong>
              <p>ASAS Prototyp · Web</p>
            </article>
            <article>
              <strong>Rechtliches</strong>
              <p>Impressum, Datenschutz und AGB folgen mit dem produktiven Release.</p>
            </article>
          </section>
        )}

        {page === "rank" && (
          <section className="profile-panel">
            <strong className="profile-rank-title">{rank.label}</strong>
            <p>{rank.next}</p>
            <p className="profile-dev-note">
              Eine echte Rangprogression erscheint erst, wenn Mirror und Ranglogik produktiv verfügbar sind.
            </p>
          </section>
        )}
      </div>
    );
  }

  return (
    <div className="profile-hub">
      <header className="profile-hub-header">
        <button
          type="button"
          className="profile-icon-button"
          aria-label="Profil schließen"
          onClick={onClose}
        >
          <X size={20} strokeWidth={1.75} />
        </button>
        <button
          type="button"
          className="profile-rank-pill"
          onClick={() => setPage("rank")}
        >
          {rank.label}
        </button>
      </header>

      <section className="profile-identity-center">
        <div className="profile-avatar hero">
          {avatarSrc ? (
            // Same-origin authenticated profile image.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={avatarSrc} alt="" />
          ) : (
            <span>{(displayName || "A").slice(0, 1).toUpperCase()}</span>
          )}
        </div>
        <h1>{displayName}</h1>
        <div className="profile-username-row">
          <span>{usernameLabel}</span>
          {(profile.username || draft.username) && (
            <button type="button" className="profile-share-icon" aria-label="Profil teilen" disabled>
              <Share2 size={16} strokeWidth={1.75} />
            </button>
          )}
        </div>
      </section>

      <button type="button" className="profile-rank-card" onClick={() => setPage("rank")}>
        <div>
          <span>Dein Rang</span>
          <strong>{rank.label}</strong>
          <p>Schließe Zyklen und Mirrors ab, um deinen Rang sichtbar zu machen.</p>
        </div>
        <div className="profile-rank-motif" aria-hidden="true">
          <i />
        </div>
        <ChevronRight size={18} strokeWidth={1.75} className="profile-rank-chevron" />
      </button>

      <section className="profile-menu-box" aria-label="Einstellungen">
        {menuItems.map(({ id, label, icon: Icon }) => (
          <button type="button" className="profile-menu-row" key={id} onClick={() => setPage(id)}>
            <span className="profile-menu-icon" aria-hidden="true">
              <Icon size={20} strokeWidth={1.75} />
            </span>
            <span className="profile-menu-label">{label}</span>
            <ChevronRight size={18} strokeWidth={1.75} />
          </button>
        ))}
      </section>

      {showPrototypeTools && (
        <details className="demo-panel profile-prototype-tools">
          <summary>
            <div>
              <span>PROTOTYP-WERKZEUGE</span>
              <strong>30-Tage-Ablauf testen</strong>
            </div>
            <i aria-hidden="true">+</i>
          </summary>
          <header>
            <div>
              <span>TESTMODUS</span>
              <p>Prüfe den 30-Tage-Ablauf, ohne wirklich zu warten.</p>
            </div>
            <button
              className={state.demo.enabled ? "switch active" : "switch"}
              onClick={() =>
                update((current) => ({
                  ...current,
                  demo: {
                    enabled: !current.demo.enabled,
                    nowIso: current.demo.enabled
                      ? new Date().toISOString()
                      : `${cycle.startDay}T${cycle.checkTime}:00`,
                  },
                }))
              }
              aria-label="Testmodus umschalten"
            >
              <i />
            </button>
          </header>
          {state.demo.enabled && (
            <div className="demo-controls">
              <p>
                Simuliert: <strong>{formatDay(demoDay)}</strong>
              </p>
              <button onClick={() => setDemoNow(`${demoDay}T${cycle.checkTime}:00`)}>
                Check öffnen
              </button>
              <button
                onClick={() =>
                  setDemoNow(`${addDays(demoDay, 1)}T${cycle.checkTime}:00`)
                }
              >
                +1 Tag
              </button>
              <button onClick={() => setDemoNow(`${cycle.endDay}T${cycle.checkTime}:00`)}>
                Tag 30
              </button>
              <button onClick={() => setDemoNow(`${addDays(cycle.endDay, 1)}T12:00:00`)}>
                Mirror öffnen
              </button>
            </div>
          )}
        </details>
      )}

      {showPrototypeTools && (
        <button className="danger-button" onClick={onReset}>
          Lokale Testdaten löschen
        </button>
      )}
    </div>
  );
}

export default function AsasApp() {
  const [state, setState] = useState<AppState>(createInitialState);
  const [hydrated, setHydrated] = useState(false);
  const [syncStatus, setSyncStatus] = useState<"loading" | "ready" | "error" | "unauthenticated">("loading");
  const [syncError, setSyncError] = useState("");
  const [cycleSaving, setCycleSaving] = useState(false);
  const [cycleError, setCycleError] = useState("");
  const [checkSaving, setCheckSaving] = useState(false);
  const [checkError, setCheckError] = useState("");
  const [realNow, setRealNow] = useState(() => new Date());
  const [tab, setTab] = useState<AppTab>("today");
  const [profileReturnTab, setProfileReturnTab] = useState<AppTab>("today");
  const [checkOpen, setCheckOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [progressFocusDay, setProgressFocusDay] = useState<string | null>(null);
  const [resetOpen, setResetOpen] = useState(false);
  const [tabMotion, setTabMotion] = useState<"forward" | "backward">("forward");
  const lastReminderDay = useRef<string | null>(null);
  const swipeStart = useRef<{ x: number; y: number } | null>(null);

  const update = useCallback(
    (recipe: (current: AppState) => AppState) => setState(recipe),
    [],
  );
  const syncFromServer = useCallback(async (cachedState: AppState) => {
    setSyncStatus("loading");
    setSyncError("");
    try {
      const response = await fetch("/api/state", { cache: "no-store" });
      const data = (await response.json().catch(() => ({}))) as {
        state?: ServerSnapshot;
        error?: string;
      };
      if (response.status === 401) {
        setSyncStatus("unauthenticated");
        setSyncError(data.error || "Anmeldung erforderlich.");
        return;
      }
      if (!response.ok || !data.state) {
        throw new Error(data.error || "Deine ASAS-Daten konnten nicht geladen werden.");
      }

      let snapshot = data.state;
      if (!snapshot.cycle && cachedState.cycle) {
        const migrationResponse = await fetch("/api/migrate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            migrationKey: `local:${cachedState.cycle.id}`,
            cycle: {
              startDay: cachedState.cycle.startDay,
              endDay: cachedState.cycle.endDay,
              timezone: cachedState.cycle.timezone,
              checkTime: cachedState.cycle.checkTime,
              focuses: cachedState.cycle.focuses.map(({ kind, name, startPoint, goal, dailyCriterion }) => ({
                kind,
                name,
                startPoint,
                goal,
                dailyCriterion,
              })),
            },
            checks: cachedState.checks.map(({ day, status, answers, reflection }) => ({
              day,
              status,
              answers,
              reflection: reflection ?? "",
            })),
          }),
        });
        const migrationData = (await migrationResponse.json().catch(() => ({}))) as {
          state?: ServerSnapshot;
          error?: string;
        };
        if (!migrationResponse.ok || !migrationData.state) {
          throw new Error(migrationData.error || "Lokale Daten konnten nicht sicher übertragen werden.");
        }
        snapshot = migrationData.state;
      }

      setState((current) => applyServerSnapshot(current, snapshot));
      setSyncStatus("ready");
    } catch (error) {
      setSyncStatus("error");
      setSyncError(error instanceof Error ? error.message : "ASAS ist gerade nicht erreichbar.");
    }
  }, []);
  const now = useMemo(
    () => (state.demo.enabled ? new Date(state.demo.nowIso) : realNow),
    [realNow, state.demo.enabled, state.demo.nowIso],
  );

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      let cached = createInitialState();
      try {
        const saved = await loadState<Record<string, unknown>>();
        cached = migrateAppState(saved, cached);
      } catch {
        // A corrupt cache must never prevent the authoritative server state from loading.
        cached = createInitialState();
      }
      if (cancelled) return;
      setState(cached);
      await syncFromServer(cached);
      if (!cancelled) setHydrated(true);
    })();
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    }
    return () => {
      cancelled = true;
    };
  }, [syncFromServer]);

  useEffect(() => {
    const timer = window.setInterval(() => setRealNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    void saveState(state).catch(() => undefined);
  }, [hydrated, state]);

  const visibleChecks = useMemo(() => {
    if (!state.cycle) return state.checks;
    return reconcileMissedChecks({
      checks: state.checks,
      startDay: state.cycle.startDay,
      endDay: state.cycle.endDay,
      currentDay: dateKeyLocal(now),
    }) as DailyCheck[];
  }, [now, state.checks, state.cycle]);

  const visibleState = useMemo(
    () => ({ ...state, checks: visibleChecks }),
    [state, visibleChecks],
  );

  useEffect(() => {
    const cycle = state.cycle;
    if (
      !hydrated ||
      !cycle ||
      state.demo.enabled ||
      !("Notification" in window) ||
      Notification.permission !== "granted"
    ) {
      return;
    }
    const day = dateKeyLocal(realNow);
    const opensAt =
      Number(cycle.checkTime.slice(0, 2)) * 60 +
      Number(cycle.checkTime.slice(3));
    const alreadySubmitted = state.checks.some(
      (check) => check.day === day && check.status === "submitted",
    );
    if (
      day < cycle.startDay ||
      day > cycle.endDay ||
      currentMinutes(realNow) < opensAt ||
      alreadySubmitted ||
      lastReminderDay.current === day
    ) {
      return;
    }
    lastReminderDay.current = day;
    void navigator.serviceWorker?.ready.then((registration) =>
      registration.showNotification("Dein Daily Check ist bereit.", {
        body: "Jetzt ehrlich auswerten · Abgabe bis 00:00 Uhr",
        icon: "/asas-icon.svg",
        tag: `asas-check-${day}`,
      }),
    );
  }, [hydrated, realNow, state.checks, state.cycle, state.demo.enabled]);

  const startCycle = async () => {
    if (cycleSaving) return;
    if (syncStatus !== "ready") {
      setCycleError("ASAS muss verbunden sein, bevor der Zyklus sicher gestartet werden kann.");
      return;
    }
    const idempotencyKey = state.draft.cycleIdempotencyKey || `cycle:${createLocalId()}`;
    setState((current) => ({
      ...current,
      draft: { ...current.draft, cycleIdempotencyKey: idempotencyKey },
    }));
    setCycleSaving(true);
    setCycleError("");
    try {
      const response = await fetch("/api/cycles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Berlin",
          checkTime: state.draft.checkTime,
          startChoice: state.draft.startChoice,
          idempotencyKey,
          focuses: state.draft.focuses.map(({ kind, name, startPoint, goal, dailyCriterion }) => ({
            kind,
            name,
            startPoint,
            goal,
            dailyCriterion,
          })),
        }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        state?: ServerSnapshot;
        error?: string;
      };
      if (!response.ok || !data.state) throw new Error(data.error || "Zyklus konnte nicht gestartet werden.");
      setState((current) => applyServerSnapshot(current, data.state!));
    } catch (error) {
      setCycleError(error instanceof Error ? error.message : "Zyklus konnte nicht gestartet werden.");
    } finally {
      setCycleSaving(false);
    }
  };

  const submitCheck = async (answers: boolean[], reflection: string) => {
    if (!state.cycle || checkSaving) return;
    if (syncStatus !== "ready") {
      setCheckError("Keine Verbindung. Deine Antworten wurden noch nicht gespeichert.");
      return;
    }
    setCheckSaving(true);
    setCheckError("");
    try {
      const response = await fetch("/api/daily-checks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cycleId: state.cycle.id,
          answers,
          reflection,
          idempotencyKey: `check:${createLocalId()}`,
        }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        check?: DailyCheck;
        error?: string;
      };
      if (!response.ok || !data.check) {
        throw new Error(data.error || "Daily Check konnte nicht gespeichert werden.");
      }
      setState((current) => ({
        ...current,
        checks: [...current.checks.filter((item) => item.day !== data.check!.day), data.check!]
          .sort((left, right) => left.day.localeCompare(right.day)),
      }));
      setCheckOpen(false);
    } catch (error) {
      setCheckError(error instanceof Error ? error.message : "Daily Check konnte nicht gespeichert werden.");
    } finally {
      setCheckSaving(false);
    }
  };

  const reset = async () => {
    await clearState();
    setState(createInitialState());
    setTab("today");
    setResetOpen(false);
  };

  const prepareNextCycle = () => {
    if (state.cycle?.status !== "completed" || syncStatus !== "ready") return;
    const fresh = createInitialState();
    setState((current) => ({
      ...fresh,
      profile: current.profile,
      help: current.help,
    }));
    setCycleError("");
    setTab("today");
    window.requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: "auto" }));
  };

  if (!hydrated) {
    return (
      <main className="loading-screen">
        <span className="wordmark">ASAS</span>
        <i />
      </main>
    );
  }

  if (syncStatus === "unauthenticated") {
    return (
      <main className="loading-screen auth-required-screen">
        <span className="wordmark">ASAS</span>
        <h1>Anmeldung erforderlich</h1>
        <p>Deine Zyklen und Daily Checks werden sicher deinem Account zugeordnet.</p>
        <a className="primary-button" href="/signin-with-chatgpt?return_to=%2F">Mit ChatGPT anmelden</a>
      </main>
    );
  }

  if (syncStatus === "error" && !state.cycle) {
    return (
      <main className="loading-screen auth-required-screen">
        <span className="wordmark">ASAS</span>
        <h1>Verbindung unterbrochen</h1>
        <p role="alert">{syncError}</p>
        <button className="primary-button" onClick={() => void syncFromServer(state)}>Erneut versuchen</button>
      </main>
    );
  }

  if (state.status === "onboarding" || !state.cycle) {
    return (
      <Onboarding
        state={state}
        update={update}
        onStart={startCycle}
        starting={cycleSaving}
        startError={cycleError}
      />
    );
  }

  const today = dateKeyLocal(now);
  const latestCheck = [...visibleChecks]
    .reverse()
    .find((check) => check.status === "submitted");
  const cycleDay = Math.max(
    1,
    Math.min(CYCLE_LENGTH, cycleDayFor(state.cycle.startDay, today)),
  );
  const streaks = calculateStreaks(visibleChecks);
  const currentRank = unresolvedRankStatus();
  const hasSubmittedCheck = visibleChecks.some((check) => check.status === "submitted");
  const dismissHelp = (key: keyof ContextHelpState) =>
    update((current) => ({ ...current, help: { ...current.help, [key]: true } }));

  const navigateToTab = (nextTab: AppTab, options?: { progressDay?: string | null }) => {
    if (nextTab === tab && !(nextTab === "progress" && options && "progressDay" in options)) return;
    if (nextTab === "profile" && tab !== "profile") {
      setProfileReturnTab(tab);
    }
    const currentIndex = PRIMARY_TABS.findIndex(({ id }) => id === tab);
    const nextIndex = PRIMARY_TABS.findIndex(({ id }) => id === nextTab);
    setTabMotion(
      currentIndex >= 0 && nextIndex >= 0 && nextIndex > currentIndex
        ? "forward"
        : "backward",
    );
    if (nextTab === "progress") {
      setProgressFocusDay(options && "progressDay" in options ? options.progressDay ?? null : null);
    } else {
      setProgressFocusDay(null);
    }
    setTab(nextTab);
    window.requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: "auto" }));
  };

  const handleSwipeStart = (event: React.TouchEvent<HTMLElement>) => {
    if (tab === "profile") return;
    const touch = event.touches[0];
    swipeStart.current = { x: touch.clientX, y: touch.clientY };
  };

  const handleSwipeEnd = (event: React.TouchEvent<HTMLElement>) => {
    const start = swipeStart.current;
    swipeStart.current = null;
    if (!start || tab === "profile") return;

    const touch = event.changedTouches[0];
    const deltaX = touch.clientX - start.x;
    const deltaY = touch.clientY - start.y;
    if (Math.abs(deltaX) < 52 || Math.abs(deltaX) <= Math.abs(deltaY) * 1.2) return;

    const currentIndex = PRIMARY_TABS.findIndex(({ id }) => id === tab);
    const nextIndex = currentIndex + (deltaX < 0 ? 1 : -1);
    const nextTab = PRIMARY_TABS[nextIndex]?.id;
    if (nextTab) navigateToTab(nextTab);
  };

  return (
    <main className={`app-shell tab-${tab}${tab === "today" ? " ambient-today" : ""}${tab === "profile" ? " profile-open" : ""}`}>
      {syncStatus === "error" && (
        <div className="sync-banner" role="alert">
          <span>{syncError} Änderungen sind bis zur Verbindung gesperrt.</span>
          <button type="button" onClick={() => void syncFromServer(state)}>Erneut versuchen</button>
        </div>
      )}
      {tab === "profile" ? (
        <ProfileView
          state={state}
          update={update}
          onClose={() => navigateToTab(profileReturnTab === "profile" ? "today" : profileReturnTab)}
          onReset={() => setResetOpen(true)}
          onRestartHelp={() => {
            update((current) => ({
              ...current,
              help: {
                cycleStarted: false,
                dailyCheck: false,
                progress: false,
                story: false,
                mirror: false,
              },
            }));
            navigateToTab("today");
          }}
        />
      ) : (
        <>
          {tab === "today" && <AmbientBackdrop />}
          <header className="app-header">
            <button className="wordmark-button" onClick={() => navigateToTab("today")}>
              {/* Static brand asset; intrinsic size is handled by the app header. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img className="header-wordmark" src="/asas-wordmark-white.png" alt="ASAS" />
            </button>
            <div className="app-header-actions">
              <span className="rank-chip"><i />{currentRank.label}</span>
              <button
                aria-label="Story Studio öffnen"
                className="story-trigger"
                disabled={!latestCheck}
                onClick={() => setShareOpen(true)}
              >
                <Share2 size={22} strokeWidth={1.75} />
              </button>
              <button
                aria-label="Profil und Einstellungen"
                className="profile-trigger"
                onClick={() => navigateToTab("profile")}
              >
                {state.profile?.avatarUrl ? (
                  // Same-origin authenticated profile image.
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={state.profile.avatarUrl} alt="" />
                ) : (
                  <AppIcon name="profile" />
                )}
              </button>
            </div>
          </header>
          <section
            className={`app-content tab-motion-${tabMotion}`}
            key={tab}
            onTouchCancel={() => { swipeStart.current = null; }}
            onTouchEnd={handleSwipeEnd}
            onTouchStart={handleSwipeStart}
          >
            {tab === "today" && (
              <RevolutTodayView
                state={visibleState}
                now={now}
                onOpenCheck={() => {
                  setCheckError("");
                  setCheckOpen(true);
                }}
                onShare={() => setShareOpen(true)}
                onOpenProgress={(day) => navigateToTab("progress", { progressDay: day ?? null })}
                onStartNewCycle={prepareNextCycle}
                canShare={Boolean(latestCheck)}
                showCycleStartedHelp={!state.help.cycleStarted}
                onDismissCycleStartedHelp={() => dismissHelp("cycleStarted")}
                showStoryHelp={Boolean(latestCheck) && !state.help.story}
                onDismissStoryHelp={() => dismissHelp("story")}
              />
            )}
            {tab === "cycle" && <CycleView cycle={state.cycle} checks={visibleChecks} now={now} />}
            {tab === "progress" && (
              <ProgressView
                state={visibleState}
                now={now}
                showProgressHelp={hasSubmittedCheck && !state.help.progress}
                onDismissProgressHelp={() => dismissHelp("progress")}
                showMirrorHelp={!state.help.mirror}
                onDismissMirrorHelp={() => dismissHelp("mirror")}
                initialSelectedDay={progressFocusDay}
              />
            )}
          </section>
          <nav
            className="bottom-nav"
            aria-label="Hauptnavigation"
            onTouchCancel={() => { swipeStart.current = null; }}
            onTouchEnd={handleSwipeEnd}
            onTouchStart={handleSwipeStart}
          >
            {PRIMARY_TABS.map(({ id, label }) => (
              <button
                className={tab === id ? "active" : ""}
                key={id}
                onClick={() => navigateToTab(id)}
              >
                <AppIcon name={id} />
                <span>{label}</span>
              </button>
            ))}
          </nav>
        </>
      )}
      {checkOpen && (
        <DailyCheckFlow
          focuses={state.cycle.focuses}
          day={dateKeyLocal(now)}
          showHelp={!state.help.dailyCheck}
          onDismissHelp={() => dismissHelp("dailyCheck")}
          onClose={() => setCheckOpen(false)}
          onSubmit={submitCheck}
          submitting={checkSaving}
          submitError={checkError}
        />
      )}
      {shareOpen && latestCheck && (
        <StoryStudio
          check={latestCheck}
          checks={visibleChecks}
          cycleDay={cycleDay}
          cycleStartDay={state.cycle.startDay}
          streak={streaks.checkIn.current}
          username={state.profile?.username}
          onClose={() => setShareOpen(false)}
        />
      )}
      {resetOpen && (
        <div className="modal-layer" role="dialog" aria-modal="true">
          <section className="confirm-dialog">
            <p className="eyebrow">TESTDATEN LÖSCHEN</p>
            <h2>Wirklich vollständig neu beginnen?</h2>
            <p>Fokusse, Checks und Fortschritt werden nur auf diesem Gerät gelöscht.</p>
            <button className="danger-button solid" onClick={reset}>
              Ja, alles löschen
            </button>
            <button className="text-button" onClick={() => setResetOpen(false)}>
              Abbrechen
            </button>
          </section>
        </div>
      )}
    </main>
  );
}
