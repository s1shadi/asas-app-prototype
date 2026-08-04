"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CYCLE_LENGTH,
  addDays,
  calculateMirror,
  calculateStreaks,
  checkWindowState,
  cycleDayFor,
  dateKeyLocal,
  reconcileMissedChecks,
  resultForScore,
  scoreForCompleted,
} from "./lib/asas-logic.mjs";
import { clearState, loadState, saveState } from "./lib/storage";
import { migrateAppState } from "./lib/onboarding-migration.mjs";
import { ChevronRight, Share2 } from "lucide-react";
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
  frameImpulse: FrameImpulse;
  focuses: Focus[];
};

type Draft = {
  focuses: Focus[];
  focusSteps: number[];
  checkTime: string;
  startChoice: "today" | "tomorrow";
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

const currentMinutes = (date: Date) => date.getHours() * 60 + date.getMinutes();

const createLocalId = () => {
  const bytes = new Uint8Array(16);
  if (globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
    return [...bytes].map((value) => value.toString(16).padStart(2, "0")).join("");
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
};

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
}: {
  state: AppState;
  update: (recipe: (current: AppState) => AppState) => void;
  onStart: () => void;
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
      <button className="ob-primary" disabled={!allFocusesReady} onClick={onStart}>Zyklus starten</button>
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
}: {
  focuses: Focus[];
  day: string;
  showHelp: boolean;
  onDismissHelp: () => void;
  onClose: () => void;
  onSubmit: (answers: boolean[], reflection: string) => void;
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
            <button className="primary-button" onClick={() => onSubmit(answers, reflection.trim())}>
              Antworten verbindlich speichern
            </button>
          </div>
        )}
      </section>
    </div>
  );
}


function TrajectoryChart({
  checks,
}: {
  checks: DailyCheck[];
}) {
  const values = checks
    .filter((check) => check.status === "submitted")
    .slice(-7)
    .map((check) => check.score);
  if (!values.length) return null;
  const width = 320;
  const height = 132;
  const inset = 12;
  const pointFor = (value: number, index: number) => {
    const x =
      values.length === 1
        ? width / 2
        : inset + (index / (values.length - 1)) * (width - inset * 2);
    const y = height - inset - (value / 100) * (height - inset * 2);
    return { x, y };
  };
  const points = values.map(pointFor);
  const line = smoothChartPath(points);
  const latest = values.at(-1) ?? 0;
  const mean = Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);

  return (
    <section className="trajectory-card" aria-label="Umsetzungsverlauf der letzten sieben Checks">
      <header>
        <div>
          <span>LETZTE CHECKS</span>
          <strong>Umsetzungsverlauf</strong>
          <small>{values.length === 1 ? "Erster echter Datenpunkt" : `${values.length} dokumentierte Ergebnisse`}</small>
        </div>
        <div className="trajectory-average"><span>Ø</span><b>{mean}%</b></div>
      </header>
      <svg className="spike-chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Letzter Wert ${latest} Prozent`}>
        {[0, 50, 100].map((value) => {
          const y = height - inset - (value / 100) * (height - inset * 2);
          return <line className="trajectory-gridline" x1={inset} x2={width - inset} y1={y} y2={y} key={value} />;
        })}
        {values.length > 1 && <path className="trajectory-line spike-line" d={line} />}
        {points.map((point, index) => (
          <circle
            className={index === points.length - 1 ? "trajectory-point latest" : "trajectory-point"}
            cx={point.x}
            cy={point.y}
            r={index === points.length - 1 ? 4.5 : 2.5}
            key={`${point.x}-${point.y}`}
          />
        ))}
      </svg>
      <footer>
        <span>{values.length === 1 ? "NOCH KEIN TREND" : "ÄLTESTER PUNKT"}</span>
        <span>LETZTER CHECK · {latest}%</span>
      </footer>
    </section>
  );
}

function dailyNarrative(focuses: Focus[], answers: boolean[]) {
  const held = focuses.filter((_, index) => answers[index]).map((focus) => focus.name);
  const open = focuses.filter((_, index) => !answers[index]).map((focus) => focus.name);
  if (!open.length) {
    return `Du hast ${formatGermanList(held)} gehalten. Alle drei Linien bleiben unter Spannung.`;
  }
  if (!held.length) {
    return `Du hast heute keine Linie gehalten. ${formatGermanList(open)} brauchen morgen eine klare Entscheidung.`;
  }
  return `Du hast ${formatGermanList(held)} umgesetzt, aber ${formatGermanList(open)} vernachlässigt.`;
}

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

function CyclePerformanceChart({
  checks,
  cycleStartDay,
  cycleDay,
}: {
  checks: DailyCheck[];
  cycleStartDay: string;
  cycleDay: number;
}) {
  const width = 340;
  const height = 188;
  const padX = 8;
  const padTop = 18;
  const padBottom = 12;
  const plotW = width - padX * 2;
  const plotH = height - padTop - padBottom;

  let cumulative = 0;
  const series: Array<{ dayNumber: number; value: number }> = [];
  const elapsed = Math.max(1, Math.min(cycleDay, CYCLE_LENGTH));
  for (let index = 0; index < elapsed; index += 1) {
    const dayNumber = index + 1;
    const dayKey = addDays(cycleStartDay, index);
    const check = checks.find((item) => item.day === dayKey);
    if (check?.status === "submitted") {
      cumulative += check.completed;
      series.push({ dayNumber, value: cumulative });
    } else if (check?.status === "missed") {
      series.push({ dayNumber, value: cumulative });
    }
  }

  const maxValue = Math.max(elapsed * 3, cumulative, 1);
  const points = series.map((item, index) => {
    const x =
      series.length === 1
        ? padX + plotW
        : padX + (index / Math.max(1, series.length - 1)) * plotW;
    const y = padTop + plotH - (item.value / maxValue) * plotH;
    return { x, y, ...item };
  });

  const line = smoothChartPath(points);
  const latest = points.at(-1);
  const area = latest
    ? `${line} L${latest.x},${padTop + plotH} L${points[0]?.x ?? padX},${padTop + plotH} Z`
    : "";

  return (
    <svg
      className="cycle-progress-chart"
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label="Kumulierte Fokus-Performance im aktuellen Zyklus"
    >
      <defs>
        <linearGradient id="asasPerfArea" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="rgba(113,141,255,0.24)" />
          <stop offset="100%" stopColor="rgba(113,141,255,0)" />
        </linearGradient>
      </defs>
      {[0.25, 0.5, 0.75].map((ratio) => {
        const y = padTop + plotH * (1 - ratio);
        return (
          <line
            className="cycle-progress-guide"
            key={ratio}
            x1={padX}
            x2={width - padX}
            y1={y}
            y2={y}
          />
        );
      })}
      {points.length > 1 && <path className="cycle-progress-area" d={area} fill="url(#asasPerfArea)" />}
      {points.length > 0 && <path className="cycle-progress-glow" d={line} />}
      {points.length > 0 && <path className="cycle-progress-line" d={line} />}
      {latest && (
        <>
          <circle className="cycle-progress-point-glow" cx={latest.x} cy={latest.y} r="8" />
          <circle className="cycle-progress-point" cx={latest.x} cy={latest.y} r="4.5" />
        </>
      )}
    </svg>
  );
}

function MomentumMiniChart({ values }: { values: number[] }) {
  const width = 132;
  const height = 44;
  const pad = 2;
  const max = Math.max(...values, 1);
  const points = values.map((value, index) => ({
    x: pad + (index / Math.max(1, values.length - 1)) * (width - pad * 2),
    y: pad + (height - pad * 2) - (value / max) * (height - pad * 2),
  }));
  const line = smoothChartPath(points);
  return (
    <svg className="insight-mini-chart" viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      {points.length > 0 && <path className="insight-mini-line" d={line} />}
    </svg>
  );
}

function TodayView({
  state,
  now,
  onOpenCheck,
  onShare,
  onOpenProgress,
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
  onOpenProgress: () => void;
  canShare: boolean;
  showCycleStartedHelp: boolean;
  onDismissCycleStartedHelp: () => void;
  showStoryHelp: boolean;
  onDismissStoryHelp: () => void;
}) {
  const focusesRef = useRef<HTMLElement>(null);
  const swipeRef = useRef<HTMLDivElement>(null);
  const [swipeIndex, setSwipeIndex] = useState(0);
  const cycle = state.cycle!;
  const today = dateKeyLocal(now);
  const rawDay = cycleDayFor(cycle.startDay, today);
  const liveDay = Math.max(1, Math.min(CYCLE_LENGTH, rawDay));
  const liveExisting = state.checks.find((check) => check.day === today) ?? null;
  const windowState = checkWindowState({
    currentDay: today,
    currentMinutes: currentMinutes(now),
    cycleStartDay: cycle.startDay,
    cycleEndDay: cycle.endDay,
    checkTime: cycle.checkTime,
    existingCheck: liveExisting,
  });

  // Static visual home preview — display only, does not mutate app state.
  const previewMode = true;
  const day = previewMode ? 2 : liveDay;
  const previewChecks: DailyCheck[] = previewMode
    ? [0, 1].map((offset) => ({
        day: addDays(cycle.startDay, offset),
        status: "submitted" as const,
        answers: [true, true, true],
        completed: 3,
        score: 100,
        reflection: "",
        submittedAt: `${addDays(cycle.startDay, offset)}T21:05:00`,
      }))
    : [];
  const checks = previewMode ? previewChecks : state.checks;
  const existing = previewMode
    ? previewChecks.find((check) => check.day === addDays(cycle.startDay, 1)) ?? null
    : liveExisting;
  const heldToday = existing?.status === "submitted" ? existing.completed : 0;
  const checkComplete = previewMode ? true : existing?.status === "submitted";
  const streaks = previewMode
    ? { checkIn: { current: 2, longest: 2 }, implementation: { current: 2, longest: 2 } }
    : calculateStreaks(state.checks);
  const mirror = previewMode
    ? { ...calculateMirror(previewChecks), strongestFocus: 1, weakestFocus: 0 }
    : calculateMirror(state.checks);
  const rank = previewMode
    ? { label: "Noch ohne Rang", next: "Noch 8 Mirrors bis zum nächsten Rang", progress: 28 }
    : rankForChecks(state.checks);

  const recordedChecks = checks.filter(
    (check) => check.status === "submitted" || check.status === "missed",
  );
  const focusClosures = recordedChecks.reduce(
    (sum, check) => sum + (check.status === "submitted" ? check.completed : 0),
    0,
  );
  const possibleClosures = recordedChecks.length * 3;
  const performanceRate = possibleClosures
    ? Math.round((focusClosures / possibleClosures) * 100)
    : null;
  const fullDays = checks.filter(
    (check) => check.status === "submitted" && check.completed === 3,
  ).length;

  const recentChecks = Array.from({ length: 7 }, (_, index) => {
    const dayKey = addDays(addDays(cycle.startDay, day - 1), index - 6);
    return checks.find((check) => check.day === dayKey) ?? null;
  });
  const recentSubmitted = recentChecks.filter((check) => check?.status === "submitted");
  const recentRate = recentSubmitted.length
    ? Math.round(
        recentSubmitted.reduce((sum, check) => sum + (check?.score ?? 0), 0) /
          recentSubmitted.length,
      )
    : null;
  const recentFullDays = recentSubmitted.filter((check) => check?.completed === 3).length;
  const momentumValues = recentChecks.map((check) =>
    check?.status === "submitted" ? check.completed : 0,
  );

  const checkMinutes = (() => {
    const [hours, minutes] = cycle.checkTime.split(":").map(Number);
    return hours * 60 + minutes;
  })();
  const minutesNow = currentMinutes(now);
  const minutesUntilOpen = Math.max(0, checkMinutes - minutesNow);
  const hoursUntil = String(Math.floor(minutesUntilOpen / 60)).padStart(2, "0");
  const minsUntil = String(minutesUntilOpen % 60).padStart(2, "0");

  const focusLabels: Record<FocusKind, string> = {
    main: "Hauptfokus",
    stability: "Stabilitätsfokus",
    discipline: "Disziplinfokus",
  };

  const strongest = cycle.focuses[mirror.strongestFocus];
  const weakest = cycle.focuses[mirror.weakestFocus];
  const mirrorInsight =
    strongest && weakest && strongest.id !== weakest.id
      ? `Dein ${focusLabels[strongest.kind]} bleibt konstant. Beim ${focusLabels[weakest.kind]} entstehen die meisten Abweichungen.`
      : "Dein Mirror verdichtet die aktuelle Balance deiner drei Fokusse.";

  const milestone =
    streaks.implementation.current >= 7
      ? { title: "7 Tage konsequent", action: "Teilen" }
      : fullDays >= 10
        ? { title: "10 vollständige Tage", action: "Teilen" }
        : day >= 15
          ? { title: "Zyklus zur Hälfte abgeschlossen", action: "Teilen" }
          : streaks.implementation.longest > 0 &&
              streaks.implementation.longest === streaks.implementation.current &&
              streaks.implementation.current >= 2
            ? { title: "Neue längste Streak", action: "Teilen" }
            : { title: `${fullDays} vollständige Tage`, action: "Teilen" };

  const insightCards = [
    {
      id: "momentum",
      title: "7-Tage-Momentum",
      body: (
        <>
          <strong>{recentRate === null ? "—" : `${recentRate} %`} Umsetzung</strong>
          <p>{recentFullDays} volle Tage</p>
          <p>{streaks.implementation.current} Tage Streak</p>
          <MomentumMiniChart values={momentumValues.some(Boolean) ? momentumValues : [2, 3, 3, 2, 3, 3, 3]} />
        </>
      ),
    },
    {
      id: "mirror",
      title: "Dein letzter Mirror",
      body: (
        <>
          <p>{mirrorInsight}</p>
          <button type="button" className="today-text-link" onClick={onOpenProgress}>
            Mirror öffnen <ChevronRight size={16} strokeWidth={1.75} />
          </button>
        </>
      ),
    },
    {
      id: "rank",
      title: "Dein Rangfortschritt",
      body: (
        <>
          <strong>{rank.label}</strong>
          <p>{rank.next}</p>
          <div className="insight-progress" aria-hidden="true">
            <i style={{ width: `${Math.max(4, Math.min(100, rank.progress))}%` }} />
          </div>
        </>
      ),
    },
    {
      id: "milestone",
      title: "Meilenstein",
      body: (
        <>
          <strong>{milestone.title}</strong>
          <button type="button" className="today-text-link" onClick={onShare} disabled={!canShare && !previewMode}>
            Teilen <ChevronRight size={16} strokeWidth={1.75} />
          </button>
        </>
      ),
    },
  ];

  const handleSwipeScroll = () => {
    const node = swipeRef.current;
    if (!node) return;
    const card = node.querySelector(".insight-card");
    const width = card instanceof HTMLElement ? card.offsetWidth + 12 : 280;
    setSwipeIndex(Math.round(node.scrollLeft / width));
  };

  return (
    <div className="view-stack today-view">
      {showCycleStartedHelp && (
        <ContextHelp
          eyebrow="Erster Tag"
          title="Dein Zyklus läuft."
          copy={`Heute zählt nur, deine drei Fokusse umzusetzen. Dein Daily Check öffnet um ${cycle.checkTime} Uhr.`}
          action="Meine Fokusse ansehen"
          onAction={() => {
            onDismissCycleStartedHelp();
            window.requestAnimationFrame(() =>
              focusesRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }),
            );
          }}
          onDismiss={onDismissCycleStartedHelp}
        />
      )}

      <section className="today-surface today-performance-card" aria-label="Zyklus-Performance">
        <header className="today-performance-header">
          <div>
            <h2>Zyklus-Performance</h2>
            <p>
              Zyklus 01 · Tag {String(day).padStart(2, "0")} / 30
            </p>
          </div>
          <strong className="today-performance-rate">
            {performanceRate === null ? "—" : `${performanceRate} %`}
          </strong>
        </header>
        <p className="today-performance-summary">
          {possibleClosures === 0
            ? "Noch keine Auswertung"
            : `${focusClosures} von ${possibleClosures} möglichen Fokus-Abschlüssen`}
        </p>
        <CyclePerformanceChart
          checks={checks}
          cycleStartDay={cycle.startDay}
          cycleDay={day}
        />
        <div className="today-performance-meta">
          <span>{fullDays} volle Tage</span>
          <span>{streaks.implementation.current} Tage Streak</span>
        </div>
      </section>

      {canShare && showStoryHelp && (
        <ContextHelp
          eyebrow="Share Studio"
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

      <section className="today-surface today-check-card" aria-label="Daily Check">
        {checkComplete && existing ? (
          <>
            <span>Daily Check</span>
            <strong>Heute abgeschlossen</strong>
            <p>{heldToday} von 3 Fokussen gehalten</p>
            <button type="button" className="today-check-button" onClick={onOpenProgress}>
              Mirror ansehen
            </button>
            {canShare && (
              <button type="button" className="today-text-link" onClick={onShare}>
                Auswertung teilen
              </button>
            )}
          </>
        ) : windowState === "open" ? (
          <>
            <span>Daily Check</span>
            <strong>Dein Daily Check ist offen</strong>
            <p>Bewerte jetzt deine drei Fokusse.</p>
            <button type="button" className="today-check-button" onClick={onOpenCheck}>
              Check starten
            </button>
          </>
        ) : (
          <>
            <span>Daily Check</span>
            <strong>
              {windowState === "planned"
                ? `Start am ${formatDay(cycle.startDay)}`
                : windowState === "missed"
                  ? "Frist abgelaufen"
                  : windowState === "cycle-ended"
                    ? "Zyklus abgeschlossen"
                    : `Öffnet heute um ${cycle.checkTime} Uhr`}
            </strong>
            {windowState === "locked" && (
              <p>Noch {hoursUntil}:{minsUntil} Stunden</p>
            )}
            {windowState !== "locked" && windowState !== "planned" && (
              <p>Dein nächster Datenpunkt entsteht im Daily Check.</p>
            )}
          </>
        )}
      </section>

      <section
        className="today-surface today-focuses-card"
        ref={focusesRef}
        aria-label="Deine drei Fokusse"
      >
        <header>
          <h2>Deine drei Fokusse</h2>
          <span>Heute</span>
        </header>
        <ul>
          {cycle.focuses.map((focus, index) => {
            const held = existing?.status === "submitted" ? existing.answers[index] : null;
            const status =
              held === true ? "held" : held === false ? "missed" : "open";
            return (
              <li className={`is-${status}`} key={focus.id}>
                <div>
                  <span>{focusLabels[focus.kind]}</span>
                  <strong>{focus.name}</strong>
                </div>
                <em>
                  <i />
                  {status === "held" ? "Gehalten" : status === "missed" ? "Nicht gehalten" : "Offen"}
                </em>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="today-insights" aria-label="Weitere Einblicke">
        <div className="insight-rail" ref={swipeRef} onScroll={handleSwipeScroll}>
          {insightCards.map((card) => (
            <article className="today-surface insight-card" key={card.id}>
              <h3>{card.title}</h3>
              <div className="insight-card-body">{card.body}</div>
            </article>
          ))}
        </div>
        <div className="insight-dots" aria-hidden="true">
          {insightCards.map((card, index) => (
            <i className={index === swipeIndex ? "is-active" : ""} key={card.id} />
          ))}
        </div>
      </section>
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
}: {
  state: AppState;
  now: Date;
  showProgressHelp: boolean;
  onDismissProgressHelp: () => void;
  showMirrorHelp: boolean;
  onDismissMirrorHelp: () => void;
}) {
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const cycle = state.cycle!;
  const mirror = calculateMirror(state.checks);
  const checksByDay = new Map(state.checks.map((check) => [check.day, check]));
  const mirrorUnlocked = dateKeyLocal(now) > cycle.endDay;
  const strongestFocus = cycle.focuses[mirror.strongestFocus];
  const weakestFocus = cycle.focuses[mirror.weakestFocus];
  const rank = rankForChecks(state.checks);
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
              copy="Die Linie, das 30-Tage-Raster und deine Einstufung entstehen ausschließlich aus echten Daily Checks."
              onDismiss={onDismissProgressHelp}
            />
          )}
          <TrajectoryChart checks={state.checks} />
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
                    ? `Du hast ${formatGermanList(cycle.focuses.map((focus) => focus.name))} konsequent umgesetzt und keine Linie vernachlässigt.`
                    : selectedCheck.completed === 0
                      ? `Du hast an diesem Tag keine deiner drei Linien gehalten. ${formatGermanList(cycle.focuses.map((focus) => focus.name))} blieben offen.`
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
          <i>{rank.label === "Noch ohne Rang" || rank.label === "Unranked" ? "—" : "↑"}</i>
          <p>{rank.next}</p>
          <div className="rank-progress"><i style={{ width: `${Math.min(100, rank.progress)}%` }} /></div>
        </section>
      )}
      {mirrorIsNear && showMirrorHelp && (
        <ContextHelp
          eyebrow="MIRROR"
          title={currentCycleDay >= CYCLE_LENGTH
            ? "Nach deinem letzten Daily Check wird der Mirror freigeschaltet."
            : `Noch ${formatDays(CYCLE_LENGTH - currentCycleDay)} bis zu deinem vollständigen Muster.`}
          copy="Der Mirror verdichtet deine stärkste Linie, deinen größten Hebel und deine echte Konstanz."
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
              <span>STÄRKSTE LINIE</span>
              <strong>{strongestFocus?.name}</strong>
              <p>Hier war deine Umsetzung über den gesamten Zyklus am stabilsten.</p>
            </article>
            <article>
              <span>GRÖSSTER HEBEL</span>
              <strong>{weakestFocus?.name}</strong>
              <p>Diese Linie braucht im nächsten Zyklus ein klareres Kriterium oder mehr Raum.</p>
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
            <p>Formuliere dafür ein kleineres, eindeutig prüfbares Tageskriterium und halte die beiden stabileren Linien unverändert.</p>
          </div>
        </section>
      ) : (
        <section className="mirror-locked">
          <div><span>MIRROR</span><strong>Tag {currentCycleDay} / 30</strong></div>
          <h2>Noch nicht freigeschaltet.</h2>
          <p>Dein vollständiger Mirror erscheint nach Abschluss von Tag 30.</p>
          <i aria-hidden="true"><b style={{ width: `${currentCycleDay / CYCLE_LENGTH * 100}%` }} /></i>
        </section>
      )}
    </div>
  );
}

function ProfileView({
  state,
  update,
  onReset,
  onRestartHelp,
}: {
  state: AppState;
  update: (recipe: (current: AppState) => AppState) => void;
  onReset: () => void;
  onRestartHelp: () => void;
}) {
  const cycle = state.cycle!;
  const profile = state.profile ?? EMPTY_PROFILE;
  const [draft, setDraft] = useState<UserProfile>(profile);
  const [profileStatus, setProfileStatus] = useState<"idle" | "loading" | "saving" | "saved">("loading");
  const [profileError, setProfileError] = useState("");
  const [avatarPreview, setAvatarPreview] = useState("");
  const [notificationStatus, setNotificationStatus] = useState<NotificationPermission | "unsupported">(
    () => typeof window !== "undefined" && "Notification" in window ? Notification.permission : "unsupported",
  );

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
    if (!profile.usernameLocked) {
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
      const data = (await response.json()) as { avatarUrl?: string; error?: string };
      if (!response.ok || !data.avatarUrl) throw new Error(data.error || "Profilbild konnte nicht gespeichert werden.");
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
  const updateCheckTime = (checkTime: string) => {
    if (checkTime < "20:00" || checkTime > "23:00") return;
    update((current) => current.cycle ? ({
      ...current,
      cycle: { ...current.cycle, checkTime },
      draft: { ...current.draft, checkTime },
    }) : current);
  };
  const demoDay = state.demo.enabled ? dateKeyLocal(new Date(state.demo.nowIso)) : cycle.startDay;

  return (
    <div className="view-stack profile-view">
      <section className="profile-identity-card">
        <div className="profile-avatar large">
          {avatarPreview || profile.avatarUrl ? (
            // Authenticated, device-local preview or same-origin profile image.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={avatarPreview || profile.avatarUrl} alt="Dein ASAS Profilbild" />
          ) : (
            <span>{(draft.displayName || draft.username || "A").slice(0, 1).toUpperCase()}</span>
          )}
          <label aria-label="Profilbild ändern">
            <span>+</span>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(event) => uploadAvatar(event.target.files?.[0])}
            />
          </label>
        </div>
        <div>
          <p className="eyebrow">DEIN PROFIL</p>
          <h1>{profile.displayName || "Profil einrichten"}</h1>
          <span>{profile.username ? `@${profile.username}` : "Noch ohne Username"}</span>
        </div>
      </section>

      <section className="profile-editor">
        <header>
          <div>
            <span>IDENTITÄT</span>
            <strong>So erscheinst du in ASAS</strong>
          </div>
          {profileStatus === "saved" && <i>Gespeichert</i>}
        </header>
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
        <button className="primary-button" disabled={profileStatus === "saving" || profileStatus === "loading"} onClick={saveProfile}>
          {profileStatus === "saving" ? "Wird gespeichert …" : profile.usernameLocked ? "Profil aktualisieren" : profile.username ? "Profil und Username speichern" : "Username reservieren"}
        </button>
      </section>

      <section className="profile-control-grid">
        <label className="check-time-control">
          <span>DAILY CHECK</span>
          <input
            aria-label="Daily Check Uhrzeit"
            type="time"
            min="20:00"
            max="23:00"
            step="300"
            value={cycle.checkTime}
            onChange={(event) => updateCheckTime(event.target.value)}
          />
          <small>bis 00:00</small>
        </label>
        <article>
          <span>ZYKLUS</span>
          <strong>30</strong>
          <small>Tage</small>
        </article>
      </section>

      <section className="settings-card tutorial-replay-card">
        <div>
          <span>SO FUNKTIONIERT ASAS</span>
          <strong>Kontext-Hinweise erneut zeigen</strong>
        </div>
        <button onClick={onRestartHelp}>Aktivieren</button>
      </section>

      <section className="settings-card notification-settings-card">
        <div>
          <span>DAILY-CHECK-ERINNERUNG</span>
          <strong>{notificationStatus === "granted" ? `Aktiv · ${cycle.checkTime} Uhr` : "Auf diesem Gerät verwalten"}</strong>
          <small>ASAS fragt nur nach deiner ausdrücklichen Zustimmung.</small>
        </div>
        {notificationStatus === "granted" ? (
          <span className="settings-status">Aktiv</span>
        ) : notificationStatus === "denied" ? (
          <span className="settings-status">Im Browser blockiert</span>
        ) : notificationStatus === "unsupported" ? (
          <span className="settings-status">Nicht unterstützt</span>
        ) : (
          <button onClick={requestNotifications}>Aktivieren</button>
        )}
      </section>

      <details className="demo-panel">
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
      <section className="profile-privacy-note">
        <span>PRIVAT</span>
        <p>Fokusse, Daily Checks und Mirror-Daten bleiben in diesem Prototyp auf deinem Gerät. Nur Profil und reservierter Username werden synchronisiert.</p>
      </section>
      <button className="danger-button" onClick={onReset}>
        Testdaten vollständig löschen
      </button>
    </div>
  );
}

export default function AsasApp() {
  const [state, setState] = useState<AppState>(createInitialState);
  const [hydrated, setHydrated] = useState(false);
  const [realNow, setRealNow] = useState(() => new Date());
  const [tab, setTab] = useState<AppTab>("today");
  const [checkOpen, setCheckOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [tabMotion, setTabMotion] = useState<"forward" | "backward">("forward");
  const lastReminderDay = useRef<string | null>(null);
  const swipeStart = useRef<{ x: number; y: number } | null>(null);

  const update = useCallback(
    (recipe: (current: AppState) => AppState) => setState(recipe),
    [],
  );
  const now = useMemo(
    () => (state.demo.enabled ? new Date(state.demo.nowIso) : realNow),
    [realNow, state.demo.enabled, state.demo.nowIso],
  );

  useEffect(() => {
    loadState<Record<string, unknown>>()
      .then((saved) => setState((current) => migrateAppState(saved, current)))
      .finally(() => setHydrated(true));

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    }
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setRealNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    void saveState(state);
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

  const startCycle = () => {
    const realNow = new Date();
    const realToday = dateKeyLocal(realNow);
    const checkMinutes =
      Number(state.draft.checkTime.slice(0, 2)) * 60 +
      Number(state.draft.checkTime.slice(3));
    const passed = currentMinutes(realNow) >= checkMinutes;
    const startChoice = passed ? "tomorrow" : state.draft.startChoice;
    const startDay = startChoice === "today" ? realToday : addDays(realToday, 1);
    const cycle: Cycle = {
      id: createLocalId(),
      startDay,
      endDay: addDays(startDay, CYCLE_LENGTH - 1),
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Berlin",
      checkTime: state.draft.checkTime,
      frameImpulse: { ...FRAME_IMPULSE, lines: [...FRAME_IMPULSE.lines] },
      focuses: state.draft.focuses.map((focus) => ({ ...focus })),
    };
    setState((current) => ({
      ...current,
      status: "active",
      cycle,
      checks: [],
      help: {
        cycleStarted: false,
        dailyCheck: false,
        progress: false,
        story: false,
        mirror: false,
      },
      demo: { enabled: false, nowIso: new Date().toISOString() },
    }));
  };

  const submitCheck = (answers: boolean[], reflection: string) => {
    if (!state.cycle) return;
    const day = dateKeyLocal(now);
    const completed = answers.filter(Boolean).length;
    const check: DailyCheck = {
      day,
      status: "submitted",
      answers,
      completed,
      score: scoreForCompleted(completed),
      submittedAt: now.toISOString(),
      reflection: reflection || undefined,
    };
    setState((current) => ({
      ...current,
      checks: [...current.checks.filter((item) => item.day !== day), check].sort(
        (a, b) => a.day.localeCompare(b.day),
      ),
    }));
    setCheckOpen(false);
  };

  const reset = async () => {
    await clearState();
    setState(createInitialState());
    setTab("today");
    setResetOpen(false);
  };

  if (!hydrated) {
    return (
      <main className="loading-screen">
        <span className="wordmark">ASAS</span>
        <i />
      </main>
    );
  }

  if (state.status === "onboarding" || !state.cycle) {
    return <Onboarding state={state} update={update} onStart={startCycle} />;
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
  const currentRank = rankForChecks(visibleChecks);
  const hasSubmittedCheck = visibleChecks.some((check) => check.status === "submitted");
  const dismissHelp = (key: keyof ContextHelpState) =>
    update((current) => ({ ...current, help: { ...current.help, [key]: true } }));

  const navigateToTab = (nextTab: AppTab) => {
    if (nextTab === tab) return;
    const currentIndex = PRIMARY_TABS.findIndex(({ id }) => id === tab);
    const nextIndex = PRIMARY_TABS.findIndex(({ id }) => id === nextTab);
    setTabMotion(
      currentIndex >= 0 && nextIndex >= 0 && nextIndex > currentIndex
        ? "forward"
        : "backward",
    );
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
    <main className={`app-shell tab-${tab}${tab === "today" ? " ambient-today" : ""}`}>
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
            className={tab === "profile" ? "profile-trigger active" : "profile-trigger"}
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
          <TodayView
            state={visibleState}
            now={now}
            onOpenCheck={() => setCheckOpen(true)}
            onShare={() => setShareOpen(true)}
            onOpenProgress={() => navigateToTab("progress")}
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
          />
        )}
        {tab === "profile" && (
          <ProfileView
            state={state}
            update={update}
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
      {checkOpen && (
        <DailyCheckFlow
          focuses={state.cycle.focuses}
          day={dateKeyLocal(now)}
          showHelp={!state.help.dailyCheck}
          onDismissHelp={() => dismissHelp("dailyCheck")}
          onClose={() => setCheckOpen(false)}
          onSubmit={submitCheck}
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
