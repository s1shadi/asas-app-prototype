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
  checkTime: string;
  startChoice: "today" | "tomorrow";
  notificationPermission: NotificationPermission | "unsupported";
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
  version: 2;
  status: "onboarding" | "active";
  onboardingStep: number;
  draft: Draft;
  cycle: Cycle | null;
  checks: DailyCheck[];
  profile: UserProfile;
  appTourCompleted: boolean;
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
  version: 2,
  status: "onboarding",
  onboardingStep: 0,
  draft: {
    focuses: FOCUS_KINDS.map(focusTemplate),
    checkTime: "21:00",
    startChoice: "today",
    notificationPermission: "default",
  },
  cycle: null,
  checks: [],
  profile: { ...EMPTY_PROFILE },
  appTourCompleted: false,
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

const currentMinutes = (date: Date) => date.getHours() * 60 + date.getMinutes();

const createLocalId = () => {
  const bytes = new Uint8Array(16);
  if (globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
    return [...bytes].map((value) => value.toString(16).padStart(2, "0")).join("");
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
};

// Kept temporarily for stored V1 flow reference while V2 test data is migrated.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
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
    update((current) => ({ ...current, onboardingStep: next }));

  const updateFocus = (index: number, field: keyof Focus, value: string) =>
    update((current) => {
      const focuses = current.draft.focuses.map((focus, focusIndex) =>
        focusIndex === index ? { ...focus, [field]: value } : focus,
      );
      return { ...current, draft: { ...current.draft, focuses } };
    });

  const focusIndex = step >= 3 && step <= 5 ? step - 3 : -1;
  const focus = focusIndex >= 0 ? state.draft.focuses[focusIndex] : null;
  const focusReady =
    focus &&
    [focus.name, focus.startPoint, focus.goal, focus.dailyCriterion].every(
      (value) => value.trim().length >= 3,
    );

  if (step === 0) {
    return (
      <OnboardingFrame eyebrow="ASAS APP LAB" progress={1}>
        <div className="hero-mark" aria-hidden="true">
          <span>30</span>
          <small>TAGE</small>
        </div>
        <h1>Fortschritt bekommt eine klare Form.</h1>
        <p className="lead">
          Drei Fokusse. Jeden Abend eine ehrliche Auswertung. Nach 30 Tagen siehst
          du, was wirklich entstanden ist.
        </p>
        <button className="primary-button" onClick={() => setStep(1)}>
          Zyklus einrichten
        </button>
      </OnboardingFrame>
    );
  }

  if (step === 1) {
    return (
      <OnboardingFrame eyebrow="DEIN SYSTEM" progress={2} onBack={() => setStep(0)}>
        <h1>Ein Ablauf, der jeden Tag gleich klar bleibt.</h1>
        <div className="system-steps">
          {[
            ["01", "Verstehen", "Lies den Rahmenimpuls und lege die Richtung fest."],
            ["02", "Festlegen", "Definiere drei messbare Fokusse für 30 Tage."],
            ["03", "Umsetzen", "Erfülle täglich deine eindeutigen Kriterien."],
            ["04", "Auswerten", "Halte am Abend fest, was wirklich passiert ist."],
          ].map(([number, title, copy]) => (
            <article className="system-step" key={number}>
              <span>{number}</span>
              <div>
                <h2>{title}</h2>
                <p>{copy}</p>
              </div>
            </article>
          ))}
        </div>
        <button className="primary-button" onClick={() => setStep(2)}>
          So funktioniert ASAS
        </button>
      </OnboardingFrame>
    );
  }

  if (step === 2) {
    return (
      <OnboardingFrame eyebrow="RAHMENIMPULS" progress={3} onBack={() => setStep(1)}>
        <h1>Dein Rahmen für die nächsten 30 Tage.</h1>
        <blockquote>{FRAME_IMPULSE.summary}</blockquote>
        <div className="quiet-note">
          <span>Wichtig</span>
          <p>
            Deine Fokusse werden nach dem Start gesperrt. Formuliere sie deshalb
            so, dass du sie jeden Abend eindeutig beantworten kannst.
          </p>
        </div>
        <button className="primary-button" onClick={() => setStep(3)}>
          Gelesen und verstanden
        </button>
      </OnboardingFrame>
    );
  }

  if (focus && focusIndex >= 0) {
    return (
      <OnboardingFrame
        eyebrow={`FOKUS ${focusIndex + 1} VON 3`}
        progress={4 + focusIndex}
        onBack={() => setStep(step - 1)}
      >
        <h1>Definiere deinen Fokus eindeutig.</h1>
        <div className="form-stack">
          <TextField
            label="Fokus"
            placeholder="Woran arbeitest du?"
            value={focus.name}
            onChange={(value) => updateFocus(focusIndex, "name", value)}
            maxLength={42}
          />
          <TextArea
            label="Startpunkt"
            placeholder="Wo stehst du heute?"
            value={focus.startPoint}
            onChange={(value) => updateFocus(focusIndex, "startPoint", value)}
          />
          <TextArea
            label="Ziel an Tag 30"
            placeholder="Was soll messbar erreicht sein?"
            value={focus.goal}
            onChange={(value) => updateFocus(focusIndex, "goal", value)}
          />
          <TextArea
            label="Tägliches Kriterium"
            placeholder="Der Fokus zählt heute als umgesetzt, wenn ich …"
            value={focus.dailyCriterion}
            onChange={(value) => updateFocus(focusIndex, "dailyCriterion", value)}
          />
          <p className="field-guidance">
            Formuliere es so klar, dass du am Abend nur mit Ja oder Nein antworten
            musst.
          </p>
        </div>
        <button
          className="primary-button"
          disabled={!focusReady}
          onClick={() => setStep(step + 1)}
        >
          Fokus übernehmen
        </button>
      </OnboardingFrame>
    );
  }

  if (step === 6) {
    return (
      <OnboardingFrame eyebrow="PRÜFUNG" progress={7} onBack={() => setStep(5)}>
        <h1>Das sind deine drei Linien.</h1>
        <p className="lead compact">
          Prüfe sie jetzt. Nach dem Zyklusstart werden sie verbindlich.
        </p>
        <div className="review-list">
          {state.draft.focuses.map((item, index) => (
            <article className="review-card" key={item.id}>
              <span>0{index + 1}</span>
              <div>
                <h2>{item.name}</h2>
                <p>{item.dailyCriterion}</p>
              </div>
            </article>
          ))}
        </div>
        <button className="primary-button" onClick={() => setStep(7)}>
          Fokusse verbindlich festlegen
        </button>
      </OnboardingFrame>
    );
  }

  if (step === 7) {
    return (
      <OnboardingFrame eyebrow="DAILY CHECK" progress={8} onBack={() => setStep(6)}>
        <h1>Wann ist dein Tag abgeschlossen?</h1>
        <p className="lead compact">
          Wähle deine feste Check-Zeit zwischen 20:00 und 23:00 Uhr. Die Abgabe
          endet immer um 00:00 Uhr.
        </p>
        <label className="time-picker">
          <span>DEINE CHECK-ZEIT</span>
          <input
            type="time"
            min="20:00"
            max="23:00"
            step="900"
            value={state.draft.checkTime}
            onChange={(event) => {
              const value = event.target.value;
              if (value >= "20:00" && value <= "23:00") {
                update((current) => ({
                  ...current,
                  draft: { ...current.draft, checkTime: value },
                }));
              }
            }}
          />
        </label>
        <div className="deadline-line">
          <span>Öffnung</span>
          <strong>{state.draft.checkTime} Uhr</strong>
          <i />
          <span>Frist</span>
          <strong>00:00 Uhr</strong>
        </div>
        <button className="primary-button" onClick={() => setStep(8)}>
          Zeit festlegen
        </button>
      </OnboardingFrame>
    );
  }

  if (step === 8) {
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

    return (
      <OnboardingFrame eyebrow="ERINNERUNG" progress={9} onBack={() => setStep(7)}>
        <div className="notification-visual" aria-hidden="true">
          <span>ASAS</span>
          <strong>Dein Daily Check ist bereit.</strong>
          <small>Jetzt auswerten · bis 00:00 Uhr</small>
        </div>
        <h1>Dein Tag soll nicht unbemerkt enden.</h1>
        <p className="lead compact">
          Der Prototyp zeigt Erinnerungen zuverlässig, solange die App geöffnet
          ist. Hintergrund-Push folgt erst in der geschlossenen Alpha.
        </p>
        {state.draft.notificationPermission === "granted" ? (
          <div className="success-line">Benachrichtigungen sind aktiviert.</div>
        ) : (
          <button className="primary-button" onClick={requestNotifications}>
            Benachrichtigungen aktivieren
          </button>
        )}
        <button className="text-button" onClick={() => setStep(9)}>
          {state.draft.notificationPermission === "granted"
            ? "Weiter"
            : "Vorerst ohne Benachrichtigungen"}
        </button>
      </OnboardingFrame>
    );
  }

  const now = new Date();
  const today = dateKeyLocal(now);
  const checkAlreadyPassed =
    currentMinutes(now) >=
    Number(state.draft.checkTime.slice(0, 2)) * 60 +
      Number(state.draft.checkTime.slice(3));
  const effectiveStartChoice = checkAlreadyPassed
    ? "tomorrow"
    : state.draft.startChoice;
  const selectedStart =
    effectiveStartChoice === "today" ? today : addDays(today, 1);

  return (
    <OnboardingFrame eyebrow="ZYKLUSSTART" progress={10} onBack={() => setStep(8)}>
      <h1>Wann beginnt dein erster Zyklus?</h1>
      <div className="choice-grid">
        <button
          className={effectiveStartChoice === "today" ? "choice active" : "choice"}
          disabled={checkAlreadyPassed}
          onClick={() =>
            update((current) => ({
              ...current,
              draft: { ...current.draft, startChoice: "today" },
            }))
          }
        >
          <span>Heute</span>
          <strong>{formatDay(today)}</strong>
        </button>
        <button
          className={effectiveStartChoice === "tomorrow" ? "choice active" : "choice"}
          onClick={() =>
            update((current) => ({
              ...current,
              draft: { ...current.draft, startChoice: "tomorrow" },
            }))
          }
        >
          <span>Morgen</span>
          <strong>{formatDay(addDays(today, 1))}</strong>
        </button>
      </div>
      {checkAlreadyPassed && (
        <p className="inline-alert">
          Deine Check-Zeit ist heute bereits vorbei. Der vollständige Zyklus
          beginnt deshalb morgen.
        </p>
      )}
      <div className="cycle-preview">
        <span>DEIN ZEITRAUM</span>
        <strong>
          {formatDay(selectedStart)} — {formatDay(addDays(selectedStart, 29))}
        </strong>
      </div>
      <button className="primary-button" onClick={onStart}>
        30-Tage-Zyklus starten
      </button>
    </OnboardingFrame>
  );
}

function OnboardingFrame({
  eyebrow,
  progress,
  onBack,
  children,
}: {
  eyebrow: string;
  progress: number;
  onBack?: () => void;
  children: React.ReactNode;
}) {
  return (
    <main className="onboarding-shell">
      <header className="onboarding-header">
        {onBack ? (
          <button className="back-button" onClick={onBack} aria-label="Zurück">
            ←
          </button>
        ) : (
          <span className="wordmark">ASAS</span>
        )}
        <span className="demo-badge">DEMO</span>
      </header>
      <div className="step-track" aria-label={`Schritt ${progress} von 10`}>
        <i style={{ width: `${progress * 10}%` }} />
      </div>
      <section className="onboarding-content">
        <p className="eyebrow">{eyebrow}</p>
        {children}
      </section>
    </main>
  );
}

type PrimaryTab = "today" | "cycle" | "progress";
type AppTab = PrimaryTab | "profile";

type AppIconName = PrimaryTab | "profile";
type ThemeName = "blue" | "bronze" | "chrome";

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

const APP_THEMES: Array<{ id: ThemeName; label: string; meta: string }> = [
  { id: "blue", label: "Cobalt Blue", meta: "Tiefblau · klar · fokussiert" },
  { id: "bronze", label: "Bronze Brown", meta: "Warm · massiv · erwachsen" },
  { id: "chrome", label: "White Chrome", meta: "Silber · clean · futuristisch" },
];

function storedTheme(): ThemeName {
  if (typeof window === "undefined") return "blue";
  const stored = window.localStorage.getItem("asas-theme");
  return stored === "bronze" || stored === "chrome" ? stored : "blue";
}

function ThemeSwitcher() {
  const [theme, setTheme] = useState<ThemeName>(storedTheme);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    document.documentElement.dataset.asasTheme = theme;
    window.localStorage.setItem("asas-theme", theme);
  }, [theme]);

  const selectTheme = (next: ThemeName) => {
    setTheme(next);
    setOpen(false);
  };

  return (
    <>
      <button className={`theme-trigger ${theme}`} aria-label="App-Design ändern" onClick={() => setOpen(true)}>
        <i /><i /><i />
      </button>
      {open && (
        <div className="theme-layer" role="dialog" aria-modal="true" aria-label="ASAS Design auswählen" onClick={() => setOpen(false)}>
          <section className="theme-sheet" onClick={(event) => event.stopPropagation()}>
            <header><div><span>APP DESIGN</span><h2>Wähle deinen Look.</h2></div><button onClick={() => setOpen(false)}>×</button></header>
            <div className="theme-options">
              {APP_THEMES.map((option) => (
                <button className={`${option.id} ${theme === option.id ? "active" : ""}`} key={option.id} onClick={() => selectTheme(option.id)}>
                  <i className="theme-preview"><b /><b /><b /></i>
                  <span><strong>{option.label}</strong><small>{option.meta}</small></span>
                  <em>{theme === option.id ? "✓" : "›"}</em>
                </button>
              ))}
            </div>
          </section>
        </div>
      )}
    </>
  );
}

function NativeTabBar({ active }: { active: PrimaryTab }) {
  const tabs: { id: PrimaryTab; label: string }[] = [
    { id: "today", label: "Heute" },
    { id: "cycle", label: "Zyklus" },
    { id: "progress", label: "Fortschritt" },
  ];
  return (
    <nav className="native-tabbar" aria-label="App-Bereiche">
      {tabs.map((tab) => (
        <div className={active === tab.id ? `active ${tab.id}` : tab.id} key={tab.id}>
          <AppIcon name={tab.id} />
          <span>{tab.label}</span>
        </div>
      ))}
    </nav>
  );
}

function TutorialShell({
  title,
  step,
  activeTab,
  onBack,
  children,
  footer,
}: {
  title: string;
  step: number;
  activeTab?: PrimaryTab;
  onBack?: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  return (
    <main className="tutorial-app">
      <header className="native-app-bar">
        {onBack ? (
          <button onClick={onBack} aria-label="Zurück">
            ‹
          </button>
        ) : (
          <span className="native-mark">A</span>
        )}
        <div>
          <strong>{title}</strong>
          <small>ASAS</small>
        </div>
        <span className="tutorial-count">{step}/12</span>
      </header>
      <div className="native-progress" aria-label={`Schritt ${step} von 12`}>
        <i style={{ width: `${(step / 12) * 100}%` }} />
      </div>
      <section className="tutorial-scroll">{children}</section>
      {footer && <footer className="tutorial-footer">{footer}</footer>}
      {activeTab && <NativeTabBar active={activeTab} />}
    </main>
  );
}

function CoachCard({
  label,
  title,
  copy,
  action,
  onAction,
}: {
  label: string;
  title: string;
  copy: string;
  action: string;
  onAction: () => void;
}) {
  return (
    <aside className="coach-card">
      <div className="coach-step">
        <i aria-hidden="true" />
        <span>{label}</span>
      </div>
      <div className="coach-copy">
        <h2>{title}</h2>
        <p>{copy}</p>
      </div>
      <button className="native-primary coach-action" onClick={onAction}>
        <span>{action}</span>
        <i aria-hidden="true">→</i>
      </button>
    </aside>
  );
}

function FocusSetupScreen({
  focus,
  index,
  updateFocus,
  onBack,
  onSave,
}: {
  focus: Focus;
  index: number;
  updateFocus: (field: keyof Focus, value: string) => void;
  onBack: () => void;
  onSave: () => void;
}) {
  const definition = FOCUS_DEFINITIONS[focus.kind];
  const ready = [focus.name, focus.startPoint, focus.goal, focus.dailyCriterion].every(
    (value) => value.trim().length >= 3,
  );
  return (
    <TutorialShell
      title={definition.title}
      step={4 + index}
      onBack={onBack}
      footer={
        <button className="native-primary" disabled={!ready} onClick={onSave}>
          {definition.title} festlegen
        </button>
      }
    >
      <section className={`focus-definition ${focus.kind}`}>
        <div className="focus-definition-icon" aria-hidden="true">
          0{index + 1}
        </div>
        <div>
          <span>{definition.role}</span>
          <h1>{definition.shortTitle}</h1>
          <p>{definition.description}</p>
        </div>
        <div className="requirements-sheet">
          <strong>Das muss passen</strong>
          <ul className="requirement-chips">
            {definition.requirements.map((requirement) => (
              <li key={requirement}>{requirement}</li>
            ))}
          </ul>
          <details className="focus-purpose">
            <summary>Warum dieser Fokus?</summary>
            <p>{definition.purpose}</p>
          </details>
        </div>
      </section>
      <section className="native-form">
        <p className="native-section-label">DEINE DEFINITION</p>
        <TextField
          label={definition.nameLabel}
          placeholder={definition.namePlaceholder}
          value={focus.name}
          onChange={(value) => updateFocus("name", value)}
          maxLength={42}
        />
        <TextArea
          label={definition.startLabel}
          placeholder={definition.startPlaceholder}
          value={focus.startPoint}
          onChange={(value) => updateFocus("startPoint", value)}
        />
        <TextArea
          label={definition.goalLabel}
          placeholder={definition.goalPlaceholder}
          value={focus.goal}
          onChange={(value) => updateFocus("goal", value)}
        />
        <TextArea
          label={definition.criterionLabel}
          placeholder={definition.criterionPlaceholder}
          value={focus.dailyCriterion}
          onChange={(value) => updateFocus("dailyCriterion", value)}
        />
      </section>
    </TutorialShell>
  );
}

function TutorialFocusHub({ focuses }: { focuses: Focus[] }) {
  return (
    <div className="tutorial-focus-list">
      {focuses.map((focus, index) => {
        const definition = FOCUS_DEFINITIONS[focus.kind];
        const complete = Boolean(focus.name.trim());
        return (
          <article className={complete ? "complete" : ""} key={focus.id}>
            <div className={`focus-orb ${focus.kind}`}>0{index + 1}</div>
            <div>
              <span>{definition.title}</span>
              <strong>{complete ? focus.name : definition.role}</strong>
            </div>
            <i>{complete ? "✓" : "›"}</i>
          </article>
        );
      })}
    </div>
  );
}

function OnboardingV2({
  state,
  update,
  onStart,
}: {
  state: AppState;
  update: (recipe: (current: AppState) => AppState) => void;
  onStart: () => void;
}) {
  const step = state.onboardingStep;
  const [tutorialAnswers, setTutorialAnswers] = useState<boolean[]>([]);
  const setStep = (next: number) =>
    update((current) => ({ ...current, onboardingStep: next }));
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

  if (step === 0) {
    return (
      <main className="native-welcome">
        <header>
          <span className="native-mark large">A</span>
          <span>ASAS</span>
        </header>
        <section>
          <div className="welcome-cycle" aria-hidden="true">
            <i />
            <strong>30</strong>
            <span>TAGE</span>
          </div>
          <p>DEIN ERSTER ZYKLUS</p>
          <h1>Dein System.<br />In 30 Tagen sichtbar.</h1>
          <span className="welcome-copy">
            Fokus, Check und Fortschritt – direkt in der App eingerichtet.
          </span>
        </section>
        <button className="native-primary" onClick={() => setStep(1)}>
          App kennenlernen
        </button>
      </main>
    );
  }

  if (step === 1) {
    return (
      <TutorialShell title="Heute" step={1} activeTab="today" onBack={() => setStep(0)}>
        <section className="native-today-preview">
          <div className="native-day-ring">
            <strong>01</strong>
            <span>VON 30</span>
          </div>
          <div>
            <span>DEIN ZYKLUS</span>
            <h1>Noch nicht gestartet</h1>
            <p>Hier zählt nur der heutige Schritt.</p>
          </div>
        </section>
        <section className="native-group muted-preview">
          <article><span>Rahmenimpuls</span><strong>Wird im Zyklus festgelegt</strong></article>
          <article><span>Daily Check</span><strong>Öffnet zu deiner Check-Zeit</strong></article>
        </section>
        <CoachCard
          label="1 · HEUTE"
          title="Ein Blick. Klare Richtung."
          copy="Drei Fokusse, dein Streak und der nächste Check."
          action="Zum Zyklus"
          onAction={() => setStep(2)}
        />
      </TutorialShell>
    );
  }

  if (step === 2 || step === 4 || step === 8) {
    const frameDone = step > 2;
    const action = step === 2 ? () => setStep(3) : step === 4 ? () => setStep(5) : () => setStep(9);
    return (
      <TutorialShell title="Zyklus" step={step} activeTab="cycle" onBack={() => setStep(step - 1)}>
        <section className="cycle-native-header">
          <span>DEIN 30-TAGE-RAHMEN</span>
          <h1>{step === 8 ? "Dein Zyklus steht." : "Eine Richtung. Drei Aufgaben."}</h1>
        </section>
        <button className={frameDone ? "frame-row complete" : "frame-row highlighted"} onClick={() => setStep(3)}>
          <div className="frame-symbol">◇</div>
          <div>
            <span>RAHMENIMPULS</span>
            <strong>{FRAME_IMPULSE.title}</strong>
            <small>{FRAME_IMPULSE.summary}</small>
          </div>
          <i>{frameDone ? "✓" : "›"}</i>
        </button>
        <p className="native-section-label">DEINE DREI FOKUSSE</p>
        <TutorialFocusHub focuses={state.draft.focuses} />
        <CoachCard
          label={step === 2 ? "2 · RAHMEN" : step === 4 ? "4 · FOKUSSE" : "8 · FERTIG"}
          title={
            step === 2
              ? "Erst der Rahmen."
              : step === 4
                ? "Drei Fokusse. Drei Aufgaben."
                : "Dein Zyklus steht."
          }
          copy={
            step === 2
              ? "Er bestimmt, wie du die 30 Tage angehst."
              : step === 4
                ? "Verändern. Stabilisieren. Kontrollieren."
                : "Teste jetzt die tägliche Auswertung."
          }
          action={step === 2 ? "Rahmenimpuls öffnen" : step === 4 ? "Hauptfokus festlegen" : "Daily Check testen"}
          onAction={action}
        />
      </TutorialShell>
    );
  }

  if (step === 3) {
    return (
      <TutorialShell
        title="Rahmenimpuls"
        step={3}
        onBack={() => setStep(2)}
        footer={<button className="native-primary" onClick={() => setStep(4)}>Verstanden und übernommen</button>}
      >
        <section className="frame-detail">
          <div className="frame-detail-mark">◇</div>
          <span>RAHMENIMPULS · ZYKLUS 01</span>
          <h1>{FRAME_IMPULSE.title}</h1>
          <div className="frame-formula" aria-label="Bestehendes verdichten und sichtbar machen">
            <span>BESTEHENDES</span>
            <i>→</i>
            <strong>VERDICHTEN</strong>
            <i>→</i>
            <span>SICHTBAR</span>
          </div>
          <p className="emphasis">{FRAME_IMPULSE.summary}</p>
          <details className="frame-full-copy">
            <summary>Impuls vollständig lesen</summary>
            {FRAME_IMPULSE.lines.map((line) => <p key={line}>{line}</p>)}
          </details>
        </section>
        <p className="frame-anchor">Bleibt 30 Tage in deiner Zyklusansicht.</p>
      </TutorialShell>
    );
  }

  if (step >= 5 && step <= 7) {
    const index = step - 5;
    return (
      <FocusSetupScreen
        focus={state.draft.focuses[index]}
        index={index}
        updateFocus={(field, value) => updateFocus(index, field, value)}
        onBack={() => setStep(step === 5 ? 4 : step - 1)}
        onSave={() => setStep(step + 1)}
      />
    );
  }

  if (step === 9) {
    const answerIndex = tutorialAnswers.length;
    const complete = answerIndex === 3;
    const completed = tutorialAnswers.filter(Boolean).length;
    const score = scoreForCompleted(completed);
    return (
      <TutorialShell
        title="Daily Check"
        step={9}
        onBack={() => {
          if (tutorialAnswers.length) setTutorialAnswers((answers) => answers.slice(0, -1));
          else setStep(8);
        }}
      >
        {!complete ? (
          <section className="tutorial-check">
            <span>FOKUS {answerIndex + 1} VON 3</span>
            <div className={`focus-orb ${state.draft.focuses[answerIndex].kind}`}>
              0{answerIndex + 1}
            </div>
            <h1>Heute umgesetzt?</h1>
            <strong>{state.draft.focuses[answerIndex].name}</strong>
            <p>{state.draft.focuses[answerIndex].dailyCriterion}</p>
            <div className="tutorial-answer-row">
              <button onClick={() => setTutorialAnswers((answers) => [...answers, false])}>Nein</button>
              <button className="yes" onClick={() => setTutorialAnswers((answers) => [...answers, true])}>Ja</button>
            </div>
          </section>
        ) : (
          <section className="tutorial-result">
            <span>DEIN TESTERGEBNIS</span>
            <div className={`result-orbit score-${score}`}>
              <strong>{completed}/3</strong>
              <small>{score} PUNKTE</small>
            </div>
            <h1>{resultForScore(score)}</h1>
            <p>Ein ehrlicher Datenpunkt. Jeden Abend.</p>
            <div className="score-scale">
              {[0, 35, 75, 100].map((value) => <i className={score === value ? "active" : ""} key={value}>{value}</i>)}
            </div>
            <button className="native-primary" onClick={() => setStep(10)}>Fortschritt ansehen</button>
          </section>
        )}
      </TutorialShell>
    );
  }

  if (step === 10) {
    return (
      <TutorialShell title="Fortschritt" step={10} activeTab="progress" onBack={() => setStep(9)}>
        <section className="progress-native-header">
          <div><span>CHECK-STREAK</span><strong>7</strong><small>TAGE</small></div>
          <div><span>UMSETZUNG</span><strong>75</strong><small>%</small></div>
        </section>
        <TrajectoryChart preview />
        <section className="native-raster">
          <header><strong>30 Tage</strong><span>Zyklus 01</span></header>
          <div>{Array.from({ length: 30 }, (_, index) => <i className={index < 7 ? `done d${index}` : ""} key={index}>{index + 1}</i>)}</div>
        </section>
        <section className="native-group progress-functions">
          <article><span>Mirror</span><strong>Öffnet nach Tag 30</strong><i>›</i></article>
          <article><span>Rang</span><strong>Noch ohne Einstufung</strong><i>—</i></article>
        </section>
        <CoachCard
          label="10 · FORTSCHRITT"
          title="Deine Strecke wird sichtbar."
          copy="Linie, Streak und 30-Tage-Mirror statt Bauchgefühl."
          action="Check-Zeit festlegen"
          onAction={() => setStep(11)}
        />
      </TutorialShell>
    );
  }

  if (step === 11) {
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
    return (
      <TutorialShell title="Einstellungen" step={11} onBack={() => setStep(10)}>
        <section className="settings-native-header">
          <span>DEIN RHYTHMUS</span>
          <h1>Wann endet dein Tag?</h1>
          <p>Du wählst den Start. 00:00 Uhr bleibt die Grenze.</p>
        </section>
        <section className="native-group settings-native-list">
          <label>
            <div><span>Daily Check</span><small>20:00 bis 23:00 Uhr</small></div>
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
          <button onClick={requestNotifications}>
            <div><span>Erinnerung</span><small>Nur bei geöffneter App im Prototyp</small></div>
            <strong>{state.draft.notificationPermission === "granted" ? "Aktiv" : "Einrichten"}</strong>
          </button>
          <article><div><span>Abgabefrist</span><small>Unveränderlich</small></div><strong>00:00</strong></article>
        </section>
        <CoachCard
          label="11 · PROFIL"
          title="Dein Rhythmus steht."
          copy="Im nächsten Zyklus kannst du die Zeit neu wählen."
          action="Zyklus abschließen"
          onAction={() => setStep(12)}
        />
      </TutorialShell>
    );
  }

  const now = new Date();
  const today = dateKeyLocal(now);
  const checkMinutes = Number(state.draft.checkTime.slice(0, 2)) * 60 + Number(state.draft.checkTime.slice(3));
  const checkAlreadyPassed = currentMinutes(now) >= checkMinutes;
  const effectiveStartChoice = checkAlreadyPassed ? "tomorrow" : state.draft.startChoice;
  const startDay = effectiveStartChoice === "today" ? today : addDays(today, 1);
  return (
    <TutorialShell
      title="Zyklus starten"
      step={12}
      onBack={() => setStep(11)}
      footer={<button className="native-primary" onClick={onStart}>Zyklus verbindlich starten</button>}
    >
      <section className="lock-sheet">
        <div className="lock-symbol">⌁</div>
        <span>LETZTE PRÜFUNG</span>
        <h1>Ab Start bleibt dein Fokus unverändert.</h1>
        <p>Neue Definitionen sind erst mit Beginn des nächsten Zyklus möglich.</p>
        <strong>ASAS greift nicht ein. Der Mirror reicht aus.</strong>
      </section>
      <section className="native-group start-choice-native">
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
      </section>
      {checkAlreadyPassed && <p className="native-warning">Deine Check-Zeit ist heute bereits vorbei. Der Zyklus beginnt morgen.</p>}
      <section className="cycle-period-native">
        <span>ZYKLUS 01</span>
        <strong>{formatDay(startDay)} — {formatDay(addDays(startDay, 29))}</strong>
        <small>Rahmenimpuls: {FRAME_IMPULSE.title}</small>
      </section>
    </TutorialShell>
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
  onClose,
  onSubmit,
}: {
  focuses: Focus[];
  day: string;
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

// Kept temporarily so stored V6 prototype sessions remain source-compatible.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
function ShareCard({
  check,
  cycleDay,
  streak,
  username,
  onClose,
}: {
  check: DailyCheck;
  cycleDay: number;
  streak: number;
  username?: string;
  onClose: () => void;
}) {
  const [media, setMedia] = useState<{
    file: File;
    url: string;
    kind: "image" | "video";
  } | null>(null);
  const [rendered, setRendered] = useState<{
    url: string;
    blob: Blob;
    kind: "image" | "video";
    extension: string;
    audioIncluded: boolean;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(
    () => () => {
      if (rendered) URL.revokeObjectURL(rendered.url);
    },
    [rendered],
  );

  useEffect(
    () => () => {
      if (media) URL.revokeObjectURL(media.url);
    },
    [media],
  );

  const loadMedia = (file?: File) => {
    if (!file) return;
    const kind = file.type.startsWith("video/") ? "video" : file.type.startsWith("image/") ? "image" : null;
    if (!kind) {
      setError("Bitte wähle ein Bild oder Video aus.");
      return;
    }
    if (kind === "video" && file.size > 150 * 1024 * 1024) {
      setError("Das Video darf für den Prototyp maximal 150 MB groß sein.");
      return;
    }
    if (media) URL.revokeObjectURL(media.url);
    if (rendered) URL.revokeObjectURL(rendered.url);
    setRendered(null);
    setError("");
    setMedia({ file, kind, url: URL.createObjectURL(file) });
  };

  const createCanvas = () => {
    const canvas = document.createElement("canvas");
    canvas.width = 1080;
    canvas.height = 1920;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas wird auf diesem Gerät nicht unterstützt.");
    return { canvas, context };
  };

  const drawStory = (
    context: CanvasRenderingContext2D,
    source?: HTMLImageElement | HTMLVideoElement,
  ) => {
    const canvas = context.canvas;
    const background = context.createLinearGradient(0, 0, 0, canvas.height);
    background.addColorStop(0, "#123a99");
    background.addColorStop(1, "#05070d");
    context.fillStyle = background;
    context.fillRect(0, 0, canvas.width, canvas.height);

    if (source) {
      const sourceWidth = source instanceof HTMLVideoElement ? source.videoWidth : source.naturalWidth;
      const sourceHeight = source instanceof HTMLVideoElement ? source.videoHeight : source.naturalHeight;
      const scale = Math.max(canvas.width / sourceWidth, canvas.height / sourceHeight);
      const width = sourceWidth * scale;
      const height = sourceHeight * scale;
      context.drawImage(
        source,
        (canvas.width - width) / 2,
        (canvas.height - height) / 2,
        width,
        height,
      );
      const overlay = context.createLinearGradient(0, 0, 0, canvas.height);
      overlay.addColorStop(0, "rgba(4, 6, 9, .28)");
      overlay.addColorStop(0.5, "rgba(4, 6, 9, .38)");
      overlay.addColorStop(1, "rgba(4, 6, 9, .94)");
      context.fillStyle = overlay;
      context.fillRect(0, 0, canvas.width, canvas.height);
    }

    context.fillStyle = "#2f6bff";
    context.fillRect(72, 104, 84, 8);
    context.fillStyle = "#f4f6f8";
    context.font = "700 54px Arial, sans-serif";
    context.fillText("ASAS", 72, 184);
    if (username) {
      context.fillStyle = "rgba(244, 246, 248, .62)";
      context.font = "600 28px Arial, sans-serif";
      context.textAlign = "right";
      context.fillText(`@${username}`, canvas.width - 72, 184);
      context.textAlign = "left";
    }

    context.fillStyle = "rgba(244, 246, 248, .7)";
    context.font = "600 34px Arial, sans-serif";
    context.fillText(`TAG ${String(cycleDay).padStart(2, "0")} / 30`, 72, 1280);
    context.fillStyle = "#f4f6f8";
    context.font = "700 122px Arial, sans-serif";
    context.fillText(`${check.completed}/3`, 72, 1440);
    context.font = "700 58px Arial, sans-serif";
    context.fillText(resultForScore(check.score), 72, 1530);

    context.fillStyle = "rgba(244, 246, 248, .62)";
    context.font = "500 30px Arial, sans-serif";
    context.fillText(
      streak > 0 ? `${formatDays(streak)} Check-Streak` : "30 Tage. Ehrlich festgehalten.",
      72,
      1610,
    );
    context.fillStyle = "rgba(244, 246, 248, .4)";
    context.font = "500 26px Arial, sans-serif";
    context.fillText("Fortschritt sichtbar machen.", 72, 1800);
  };

  const setRenderedBlob = (
    blob: Blob,
    kind: "image" | "video",
    extension: string,
    audioIncluded: boolean,
  ) => {
    if (rendered) URL.revokeObjectURL(rendered.url);
    setRendered({ blob, kind, extension, audioIncluded, url: URL.createObjectURL(blob) });
  };

  const generateImage = async () => {
    const { canvas, context } = createCanvas();
    let image: HTMLImageElement | undefined;
    if (media?.kind === "image") {
      image = await new Promise<HTMLImageElement>((resolve, reject) => {
        const nextImage = new Image();
        nextImage.onload = () => resolve(nextImage);
        nextImage.onerror = reject;
        nextImage.src = media.url;
      });
    }
    drawStory(context, image);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/png", 0.94),
    );
    if (!blob) throw new Error("Die Story-Karte konnte nicht erstellt werden.");
    setRenderedBlob(blob, "image", "png", false);
  };

  const generateVideo = async () => {
    if (!media || media.kind !== "video") return;
    if (!("MediaRecorder" in window)) {
      throw new Error("Dein Browser kann Videos noch nicht direkt verarbeiten.");
    }

    const { canvas, context } = createCanvas();
    const video = document.createElement("video");
    video.src = media.url;
    video.preload = "auto";
    video.playsInline = true;
    video.muted = true;
    await new Promise<void>((resolve, reject) => {
      video.onloadeddata = () => resolve();
      video.onerror = () => reject(new Error("Das Video konnte nicht geladen werden."));
    });

    const canvasStream = canvas.captureStream(30);
    const capturable = video as HTMLVideoElement & {
      captureStream?: () => MediaStream;
      webkitCaptureStream?: () => MediaStream;
    };
    const sourceStream = capturable.captureStream?.() ?? capturable.webkitCaptureStream?.();
    const audioTracks = sourceStream?.getAudioTracks() ?? [];
    audioTracks.forEach((track) => canvasStream.addTrack(track));

    const mimeType = [
      "video/mp4;codecs=avc1.42E01E",
      "video/mp4",
      "video/webm;codecs=vp9",
      "video/webm",
    ].find((type) => MediaRecorder.isTypeSupported(type));
    const recorder = new MediaRecorder(canvasStream, {
      ...(mimeType ? { mimeType } : {}),
      videoBitsPerSecond: 8_000_000,
    });
    const chunks: Blob[] = [];
    const stopped = new Promise<Blob>((resolve, reject) => {
      recorder.ondataavailable = (event) => {
        if (event.data.size) chunks.push(event.data);
      };
      recorder.onerror = () => reject(new Error("Die Video-Verarbeitung wurde abgebrochen."));
      recorder.onstop = () => resolve(new Blob(chunks, { type: recorder.mimeType || "video/webm" }));
    });

    video.currentTime = 0;
    drawStory(context, video);
    recorder.start(250);
    await video.play();
    const maxDuration = Math.min(Number.isFinite(video.duration) ? video.duration : 15, 15);
    await new Promise<void>((resolve) => {
      const drawFrame = () => {
        drawStory(context, video);
        if (video.ended || video.currentTime >= maxDuration) {
          video.pause();
          if (recorder.state !== "inactive") recorder.stop();
          resolve();
          return;
        }
        requestAnimationFrame(drawFrame);
      };
      requestAnimationFrame(drawFrame);
    });
    const blob = await stopped;
    const extension = blob.type.includes("mp4") ? "mp4" : "webm";
    setRenderedBlob(blob, "video", extension, audioTracks.length > 0);
    sourceStream?.getTracks().forEach((track) => track.stop());
    canvasStream.getTracks().forEach((track) => track.stop());
  };

  const generate = async () => {
    setBusy(true);
    setError("");
    try {
      if (media?.kind === "video") await generateVideo();
      else await generateImage();
    } catch (nextError) {
      setError(nextError instanceof Error ? nextError.message : "Story konnte nicht erstellt werden.");
    } finally {
      setBusy(false);
    }
  };

  const share = async () => {
    if (!rendered) return;
    const file = new File([rendered.blob], `asas-tag-${cycleDay}.${rendered.extension}`, {
      type: rendered.blob.type,
    });
    if (navigator.share && navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: `ASAS · Tag ${cycleDay}` });
    }
  };

  return (
    <div className="modal-layer" role="dialog" aria-modal="true">
      <section className="share-modal">
        <header>
          <div>
            <p className="eyebrow">STORY STUDIO</p>
            <h2>Fortschritt auf deinem Content.</h2>
          </div>
          <button onClick={onClose} aria-label="Schließen">
            ×
          </button>
        </header>
        <p className="share-privacy">
          Bild und Video werden nur auf deinem Gerät verarbeitet. Fokusnamen und
          Ziele bleiben privat.
        </p>
        <label className="photo-input">
          <span>{media ? "Medium ändern" : "Bild oder Video wählen"}</span>
          <small>Video-Clips werden auf 15 Sekunden begrenzt.</small>
          <input
            type="file"
            accept="image/*,video/*"
            onChange={(event) => loadMedia(event.target.files?.[0])}
          />
        </label>
        {media && (
          <div className="story-media-preview">
            {media.kind === "video" ? (
              <video src={media.url} controls playsInline muted loop aria-label="Gewähltes Story-Video" />
            ) : (
              // Blob URLs stay local and cannot use the Next image optimizer.
              // eslint-disable-next-line @next/next/no-img-element
              <img src={media.url} alt="Gewählter Story-Hintergrund" />
            )}
            <div className="story-preview-overlay">
              <span>ASAS</span>
              <div>
                <small>TAG {String(cycleDay).padStart(2, "0")} / 30</small>
                <strong>{check.completed}/3</strong>
                <p>{resultForScore(check.score)}</p>
              </div>
            </div>
          </div>
        )}
        <button className="primary-button" disabled={busy} onClick={generate}>
          {busy ? "Story wird verarbeitet …" : media?.kind === "video" ? "Story-Video erstellen" : "Story-Bild erstellen"}
        </button>
        {error && <p className="share-error" role="alert">{error}</p>}
        {rendered && (
          <div className="rendered-share">
            {rendered.kind === "video" ? (
              <video src={rendered.url} controls playsInline aria-label="Fertiges ASAS Story-Video" />
            ) : (
              // Canvas output is a temporary local Blob URL.
              // eslint-disable-next-line @next/next/no-img-element
              <img src={rendered.url} alt="Fertiges ASAS Story-Bild" />
            )}
            {rendered.kind === "video" && !rendered.audioIncluded && (
              <p>Dein Browser hat den Clip ohne Ton erstellt. Das Original bleibt unverändert.</p>
            )}
            <div>
              <a download={`asas-tag-${cycleDay}.${rendered.extension}`} href={rendered.url}>
                {rendered.kind === "video" ? "Video speichern" : "Bild speichern"}
              </a>
              {typeof navigator !== "undefined" && navigator.share && (
                <button onClick={share}>Direkt teilen</button>
              )}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

function TrajectoryChart({
  checks = [],
  preview = false,
}: {
  checks?: DailyCheck[];
  preview?: boolean;
}) {
  const values = preview
    ? [35, 75, 75, 100, 75, 100, 100]
    : checks
        .filter((check) => check.status === "submitted")
        .slice(-7)
        .map((check) => check.score);
  const sourceValues = values.length ? values : [0];
  const plotValues = sourceValues.length < 2
    ? sourceValues
    : sourceValues.flatMap((value, index) => {
        if (index === sourceValues.length - 1) return [value];
        const next = sourceValues[index + 1];
        const direction = index % 2 === 0 ? 1 : -1;
        const clampPoint = (point: number) => Math.max(0, Math.min(100, point));
        return [
          value,
          clampPoint(value + (next - value) * .24 + direction * 9),
          clampPoint(value + (next - value) * .52 - direction * 7),
          clampPoint(value + (next - value) * .78 + direction * 6),
        ];
      });
  const width = 320;
  const height = 118;
  const inset = 10;
  const pointFor = (value: number, index: number) => {
    const x =
      plotValues.length === 1
        ? inset
        : inset + (index / (plotValues.length - 1)) * (width - inset * 2);
    const y = height - inset - (value / 100) * (height - inset * 2);
    return { x, y };
  };
  const points = plotValues.map(pointFor);
  const line = points
    .map((point, index) => `${index === 0 ? "M" : "L"}${point.x},${point.y}`)
    .join(" ");
  const area = `${line} L${points.at(-1)!.x},${height - inset} L${points[0].x},${height - inset} Z`;
  const latest = values.at(-1) ?? 0;

  return (
    <section className="trajectory-card" aria-label="Umsetzungsverlauf der letzten sieben Checks">
      <header>
        <div>
          <span>7-TAGE-LINIE</span>
          <strong>{values.length ? "Umsetzung" : "Noch keine Checks"}</strong>
        </div>
        <b>{latest}%</b>
      </header>
      <svg className="spike-chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Letzter Wert ${latest} Prozent`}>
        <defs>
          <linearGradient id="trajectory-area" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="currentColor" stopOpacity=".34" />
            <stop offset="1" stopColor="currentColor" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[25, 50, 75, 100].map((value) => {
          const y = height - inset - (value / 100) * (height - inset * 2);
          return <line className="trajectory-gridline" x1={inset} x2={width - inset} y1={y} y2={y} key={value} />;
        })}
        {values.length > 0 && <path className="trajectory-area" d={area} />}
        {values.length > 0 && <path className="trajectory-line spike-line" d={line} />}
        {values.length > 0 && <circle className="latest" cx={points.at(-1)!.x} cy={points.at(-1)!.y} r="4.5" />}
        {!values.length && <path className="trajectory-empty" d={`M${inset},${height - inset} L${width - inset},${height - inset}`} />}
      </svg>
      <footer>
        <span>VOR 7 CHECKS</span>
        <span>HEUTE</span>
      </footer>
    </section>
  );
}

function CyclePerformanceBackdrop({ checks }: { checks: DailyCheck[] }) {
  const values = checks
    .filter((check) => check.status === "submitted")
    .slice(-14)
    .map((check) => check.score);
  const display = values.length > 1
    ? values
    : values.length === 1
      ? [values[0], values[0]]
      : [58, 67, 61, 74, 70, 82, 78, 88];
  const width = 380;
  const height = 170;
  const anchors = display.map((value, index) => ({
    x: (index / Math.max(1, display.length - 1)) * width,
    y: 126 - (value / 100) * 54,
  }));
  const points = anchors.flatMap((anchor, index) => {
    if (index === 0) return [anchor];
    const previous = anchors[index - 1];
    const dx = anchor.x - previous.x;
    const dy = anchor.y - previous.y;
    const microMove = index % 2 === 0 ? 3.2 : -3.2;
    return [
      { x: previous.x + dx * .32, y: previous.y + dy * .32 + microMove },
      { x: previous.x + dx * .68, y: previous.y + dy * .68 - microMove * .55 },
      anchor,
    ];
  });
  const firstPoint = points[0];
  const lastPoint = points.at(-1)!;
  const line = points.slice(1, -1).reduce((path, point, index) => {
    const previous = points[index];
    const next = points[index + 2];
    const cornerRadius = .2;
    const before = {
      x: point.x + (previous.x - point.x) * cornerRadius,
      y: point.y + (previous.y - point.y) * cornerRadius,
    };
    const after = {
      x: point.x + (next.x - point.x) * cornerRadius,
      y: point.y + (next.y - point.y) * cornerRadius,
    };
    return `${path} L${before.x},${before.y} Q${point.x},${point.y} ${after.x},${after.y}`;
  }, `M${firstPoint.x},${firstPoint.y}`) + ` L${lastPoint.x},${lastPoint.y}`;
  const area = `${line} L${width},${height} L0,${height} Z`;
  const latest = anchors.at(-1)!;
  return (
    <svg className="today-performance" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id="today-chart-fill" x1="0" x2="0" y1="0" y2="1">
          <stop className="today-chart-fill-start" offset="0" />
          <stop className="today-chart-fill-end" offset="1" />
        </linearGradient>
      </defs>
      <line className="today-chart-grid" x1="0" x2={width} y1="42" y2="42" />
      <line className="today-chart-grid" x1="0" x2={width} y1="86" y2="86" />
      <line className="today-chart-grid" x1="0" x2={width} y1="130" y2="130" />
      <path className="today-chart-area" d={area} />
      <path className="today-chart-line" d={line} pathLength="1" />
      <line className="today-chart-guide" x1={latest.x} x2={latest.x} y1={latest.y} y2={height} />
      <circle className="today-chart-halo" cx={latest.x} cy={latest.y} r="9" />
      <circle className="today-chart-dot" cx={latest.x} cy={latest.y} r="3.5" />
    </svg>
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
  if (submitted.length < 3) return { label: "Unranked", next: "3 Checks für deine Einstufung", progress: submitted.length / 3 * 100 };
  const average = checks.length
    ? checks.reduce((sum, check) => sum + (check.status === "submitted" ? check.score : 0), 0) / checks.length
    : 0;
  if (average >= 88) return { label: "Apex", next: "Höchste Stufe gehalten", progress: 100 };
  if (average >= 74) return { label: "Ascendant", next: `${Math.ceil(88 - average)} Punkte bis Apex`, progress: average / 88 * 100 };
  if (average >= 58) return { label: "Disciplined", next: `${Math.ceil(74 - average)} Punkte bis Ascendant`, progress: average / 74 * 100 };
  if (average >= 38) return { label: "Initiate", next: `${Math.ceil(58 - average)} Punkte bis Disciplined`, progress: average / 58 * 100 };
  return { label: "Unranked", next: `${Math.ceil(38 - average)} Punkte bis Initiate`, progress: average / 38 * 100 };
}

function sevenDayTrend(checks: DailyCheck[]) {
  const scores = checks.map((check) => check.status === "submitted" ? check.score : 0);
  const latest = scores.slice(-7);
  const previous = scores.slice(-14, -7);
  if (!latest.length || !previous.length) return null;
  const average = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
  return Math.round(average(latest) - average(previous));
}

const APP_TOUR_STEPS: Array<{
  target: string;
  tab: AppTab;
  title: string;
  copy: string;
}> = [
  {
    target: "today-hero",
    tab: "today",
    title: "Dein Tagesstatus",
    copy: "Tag, verbleibende Strecke und deine aktuellen Streaks auf einen Blick.",
  },
  {
    target: "focus-deck",
    tab: "today",
    title: "Deine drei Linien",
    copy: "Wische durch deine Fokusse. Jede Karte zeigt, was heute eindeutig zählt.",
  },
  {
    target: "daily-check",
    tab: "today",
    title: "Dein Daily Check",
    copy: "Er öffnet zu deiner Uhrzeit und schließt um 00:00 Uhr.",
  },
  {
    target: "story-studio",
    tab: "today",
    title: "Story Studio",
    copy: "Lege deinen Fortschritt auf ein eigenes Bild oder einen Video-Clip.",
  },
  {
    target: "tab-progress",
    tab: "today",
    title: "Deine Fortschrittszentrale",
    copy: "Chart, 30-Tage-Raster, Mirror und später dein Rang leben hier.",
  },
  {
    target: "profile",
    tab: "today",
    title: "Dein Profil",
    copy: "Reserviere deinen Username, setze dein Bild und verwalte deinen Rhythmus.",
  },
];

function AppTour({
  active,
  onComplete,
  onTabChange,
}: {
  active: boolean;
  onComplete: () => void;
  onTabChange: (tab: AppTab) => void;
}) {
  const [stepIndex, setStepIndex] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const step = APP_TOUR_STEPS[stepIndex];

  useEffect(() => {
    if (!active) return;
    onTabChange(step.tab);
    let frame = 0;
    const timer = window.setTimeout(() => {
      const target = document.querySelector<HTMLElement>(`[data-tour="${step.target}"]`);
      if (!target) return;
      target.scrollIntoView({ behavior: "smooth", block: "center" });
      frame = window.requestAnimationFrame(() => {
        frame = window.requestAnimationFrame(() => setRect(target.getBoundingClientRect()));
      });
    }, 90);
    const updateRect = () => {
      const target = document.querySelector<HTMLElement>(`[data-tour="${step.target}"]`);
      if (target) setRect(target.getBoundingClientRect());
    };
    window.addEventListener("resize", updateRect);
    window.addEventListener("scroll", updateRect, true);
    return () => {
      window.clearTimeout(timer);
      window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", updateRect);
      window.removeEventListener("scroll", updateRect, true);
    };
  }, [active, onTabChange, step]);

  if (!active || !rect) return null;
  const cardHeight = 205;
  const cardTop =
    rect.bottom + cardHeight + 18 < window.innerHeight
      ? rect.bottom + 12
      : Math.max(14, rect.top - cardHeight - 12);

  const next = () => {
    if (stepIndex === APP_TOUR_STEPS.length - 1) onComplete();
    else {
      setRect(null);
      setStepIndex((current) => current + 1);
    }
  };

  return (
    <div className="app-tour" role="dialog" aria-modal="true" aria-label="ASAS App-Tutorial">
      <div className="tour-shield" />
      <div
        className="tour-spotlight"
        style={{
          height: rect.height + 12,
          left: Math.max(8, rect.left - 6),
          top: rect.top - 6,
          width: Math.min(window.innerWidth - 16, rect.width + 12),
        }}
      />
      <section className="tour-card" style={{ top: cardTop }}>
        <header>
          <span>{stepIndex + 1} / {APP_TOUR_STEPS.length}</span>
          <button onClick={onComplete}>Überspringen</button>
        </header>
        <h2>{step.title}</h2>
        <p>{step.copy}</p>
        <button className="tour-next" onClick={next}>
          {stepIndex === APP_TOUR_STEPS.length - 1 ? "App öffnen" : "Weiter"}
          <i aria-hidden="true">→</i>
        </button>
      </section>
    </div>
  );
}

function TodayView({
  state,
  now,
  onOpenCheck,
  onShare,
  canShare,
}: {
  state: AppState;
  now: Date;
  onOpenCheck: () => void;
  onShare: () => void;
  canShare: boolean;
}) {
  const [openFocus, setOpenFocus] = useState<string | null>(null);
  const cycle = state.cycle!;
  const today = dateKeyLocal(now);
  const rawDay = cycleDayFor(cycle.startDay, today);
  const day = Math.max(1, Math.min(CYCLE_LENGTH, rawDay));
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
  const submittedScores = state.checks
    .filter((check) => check.status === "submitted")
    .map((check) => check.score);
  const cycleAverage = submittedScores.length
    ? Math.round(submittedScores.reduce((sum, score) => sum + score, 0) / submittedScores.length)
    : 0;
  const [animatedPerformance, setAnimatedPerformance] = useState(0);

  useEffect(() => {
    let frame = 0;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      frame = window.requestAnimationFrame(() => setAnimatedPerformance(cycleAverage));
      return () => window.cancelAnimationFrame(frame);
    }

    let startedAt: number | null = null;
    const duration = 760;

    const countUp = (timestamp: number) => {
      startedAt ??= timestamp;
      const elapsed = Math.min(1, (timestamp - startedAt) / duration);
      const eased = 1 - Math.pow(1 - elapsed, 3);
      setAnimatedPerformance(Math.round(cycleAverage * eased));
      if (elapsed < 1) frame = window.requestAnimationFrame(countUp);
    };

    frame = window.requestAnimationFrame(countUp);
    return () => window.cancelAnimationFrame(frame);
  }, [cycleAverage]);

  const rank = rankForChecks(state.checks);

  let buttonLabel = "Daily Check starten";
  let buttonDisabled = false;
  if (windowState === "planned") {
    buttonLabel = `Start am ${formatDay(cycle.startDay)}`;
    buttonDisabled = true;
  } else if (windowState === "locked") {
    buttonLabel = `Daily Check ab ${cycle.checkTime} Uhr`;
    buttonDisabled = true;
  } else if (windowState === "submitted") {
    buttonLabel = "Heute ausgewertet";
    buttonDisabled = true;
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

  return (
    <div className="view-stack">
      <section className="today-hero" data-tour="today-hero">
        <CyclePerformanceBackdrop checks={state.checks} />
        <header className="today-hero-header">
          <span><i /> ZYKLUS 01</span>
          <time aria-label={`Zyklustag ${day} von 30`}>
            <span>ZYKLUSTAG</span>
            <b>{String(day).padStart(2, "0")}</b>
            <small>/ 30</small>
          </time>
        </header>
        <div className="today-performance-value">
          <span>PERFORMANCE</span>
          <div><strong>{animatedPerformance}</strong><em>%</em></div>
          <p><i /> HEUTE · {existing?.status === "submitted" ? resultForScore(existing.score) : "Linie halten"}</p>
        </div>
        <div className="today-metrics">
          <article>
            <i className="metric-flame" aria-hidden="true"><b /></i>
            <span>STREAK</span>
            <strong>{streaks.checkIn.current}</strong>
            <small>TAGE</small>
          </article>
          <article>
            <i className="metric-check" aria-hidden="true">&#10004;&#65038;</i>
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

      <section className="today-focus-system" data-tour="focus-deck">
        <header className="section-heading">
          <p>DEINE DREI LINIEN</p>
          <span>Heute</span>
        </header>
        <div className="focus-system-list">
          {cycle.focuses.map((focus, index) => (
            <button
              className={`focus-system-row ${focus.kind} ${openFocus === focus.id ? "expanded" : ""}`}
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
              <i aria-hidden="true">{openFocus === focus.id ? "−" : "+"}</i>
            </button>
          ))}
        </div>
      </section>

      <section className="status-rail" aria-label="Mirror und Rang">
        <article>
          <span>MIRROR</span>
          <strong>{day >= CYCLE_LENGTH ? "Bereit" : `Tag ${day}/30`}</strong>
          <i aria-hidden="true">◌</i>
        </article>
        <article>
          <span>RANG</span>
          <strong>{rank.label}</strong>
          <i aria-hidden="true">↑</i>
        </article>
      </section>

      <section className="cockpit-actions" aria-label="Schnellaktionen">
        <button data-tour="story-studio" disabled={!canShare} onClick={onShare}>
          <span className="cockpit-action-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24">
              <rect x="3.5" y="5" width="12.5" height="14" rx="3" />
              <path d="m16 10 4.5-2.5v9L16 14" />
              <path d="M7 9.5h5M9.5 7v5" />
            </svg>
          </span>
          <span>
            <strong>Share Studio</strong>
            <small>{canShare ? "Premium Overlay erstellen" : "Nach deinem ersten Check"}</small>
          </span>
          <i aria-hidden="true">›</i>
        </button>
      </section>

      {latestMissed && latestMissed.day === addDays(today, -1) && (
        <div className="missed-notice">
          <span>Gestern nicht abgegeben</span>
          <p>Der Tag wurde mit 0 Punkten gewertet. Heute beginnt eine neue Linie.</p>
        </div>
      )}

      {existing?.status === "submitted" && (
        <section className="today-result-card">
          <div>
            <span>HEUTIGES ERGEBNIS</span>
            <strong>{resultForScore(existing.score)}</strong>
            <p>{dailyNarrative(cycle.focuses, existing.answers)}</p>
            {existing.reflection && <blockquote>„{existing.reflection}“</blockquote>}
          </div>
          <button onClick={onShare}>Als Story teilen</button>
        </section>
      )}

      <section className="check-action-card" data-tour="daily-check">
        <div>
          <p>DAILY CHECK</p>
          <span>
            Öffnet {cycle.checkTime} Uhr · Abgabe bis 00:00 Uhr
          </span>
        </div>
        <button
          className="primary-button"
          disabled={buttonDisabled}
          onClick={onOpenCheck}
        >
          {buttonLabel}
        </button>
      </section>
    </div>
  );
}

function CycleView({ cycle }: { cycle: Cycle }) {
  return (
    <div className="view-stack cycle-view-v2">
      <section className="page-intro cycle-title-block">
        <p className="eyebrow">DEIN 30-TAGE-ZYKLUS</p>
        <h1>Ein System.<br />Drei Kräfte.</h1>
        <p>
          {formatDay(cycle.startDay)} — {formatDay(cycle.endDay)}
        </p>
      </section>
      <section className="active-frame-card cycle-manifesto">
        <div className="frame-symbol">◇</div>
        <div>
          <span>RAHMENIMPULS</span>
          <h2>{cycle.frameImpulse.title}</h2>
          <p>{cycle.frameImpulse.summary}</p>
        </div>
      </section>
      <section className="cycle-map" aria-label="Drei Fokusse des Zyklus">
        <div className="cycle-spine" aria-hidden="true"><i /><i /><i /></div>
        {cycle.focuses.map((focus, index) => (
          <details className={`cycle-lane ${focus.kind}`} key={focus.id}>
            <summary>
              <span className="cycle-focus-index">0{index + 1}</span>
              <div>
                <small>{FOCUS_DEFINITIONS[focus.kind].title}</small>
                <h2>{focus.name}</h2>
                <p>{focus.dailyCriterion}</p>
              </div>
              <i aria-hidden="true">＋</i>
            </summary>
            <dl>
              <div><dt>Ausgangspunkt</dt><dd>{focus.startPoint}</dd></div>
              <div><dt>Ziel · Tag 30</dt><dd>{focus.goal}</dd></div>
            </dl>
          </details>
        ))}
      </section>
    </div>
  );
}

function ProgressView({ state, now }: { state: AppState; now: Date }) {
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const cycle = state.cycle!;
  const mirror = calculateMirror(state.checks);
  const checksByDay = new Map(state.checks.map((check) => [check.day, check]));
  const mirrorUnlocked = dateKeyLocal(now) > cycle.endDay;
  const strongestFocus = cycle.focuses[mirror.strongestFocus];
  const weakestFocus = cycle.focuses[mirror.weakestFocus];
  const rank = rankForChecks(state.checks);
  const trend = sevenDayTrend(state.checks);
  const selectedCheck = selectedDay ? checksByDay.get(selectedDay) : null;
  const selectedDayNumber = selectedDay
    ? Math.max(1, cycleDayFor(cycle.startDay, selectedDay))
    : null;

  return (
    <div className="view-stack">
      <section className="page-intro">
        <p className="eyebrow">ZYKLUS · LIVE</p>
        <h1>Fortschrittszentrale.</h1>
        <p>Deine Umsetzung als klare Datenlage.</p>
      </section>
      <TrajectoryChart checks={state.checks} />
      <section className="metric-grid">
        <article>
          <span>GESAMTUMSETZUNG</span>
          <strong>{mirror.totalPercent}%</strong>
        </article>
        <article>
          <span>KONSTANZ</span>
          <strong>{mirror.consistencyPercent}%</strong>
        </article>
        <article className="trend-metric">
          <span>7-TAGE-TREND</span>
          <strong>{trend === null ? "—" : `${trend > 0 ? "+" : ""}${trend}%`}</strong>
          <small>{trend === null ? "Nach 8 Tagen verfügbar" : trend >= 0 ? "Linie wird stärker" : "Linie unter Druck"}</small>
        </article>
      </section>
      <section className="calendar-card">
        <div className="section-heading">
          <p>30-TAGE-RASTER</p>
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
              </>
            ) : (
              <p>{selectedCheck?.status === "missed" ? "Kein Daily Check abgegeben." : "Für diesen Tag gibt es noch keine Auswertung."}</p>
            )}
          </div>
        )}
      </section>
      <section className="rank-preview-card">
        <div>
          <span>RANG</span>
          <strong>{rank.label}</strong>
        </div>
        <i>{rank.label === "Unranked" ? "—" : "↑"}</i>
        <p>{rank.next}</p>
        <div className="rank-progress"><i style={{ width: `${Math.min(100, rank.progress)}%` }} /></div>
      </section>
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
          <div className="mirror-next-move">
            <span>NÄCHSTER ZYKLUS</span>
            <strong>Schärfe „{weakestFocus?.name}“.</strong>
            <p>Formuliere dafür ein kleineres, eindeutig prüfbares Tageskriterium und halte die beiden stabileren Linien unverändert.</p>
          </div>
        </section>
      ) : (
        <section className="mirror-locked">
          <span>MIRROR</span>
          <h2>Noch nicht freigeschaltet.</h2>
          <p>Dein vollständiger Mirror erscheint nach Abschluss von Tag 30.</p>
        </section>
      )}
    </div>
  );
}

function ProfileView({
  state,
  update,
  onReset,
  onRestartTour,
}: {
  state: AppState;
  update: (recipe: (current: AppState) => AppState) => void;
  onReset: () => void;
  onRestartTour: () => void;
}) {
  const cycle = state.cycle!;
  const profile = state.profile ?? EMPTY_PROFILE;
  const [draft, setDraft] = useState<UserProfile>(profile);
  const [profileStatus, setProfileStatus] = useState<"idle" | "loading" | "saving" | "saved">("loading");
  const [profileError, setProfileError] = useState("");
  const [avatarPreview, setAvatarPreview] = useState("");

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

  const setDemoNow = (iso: string) =>
    update((current) => ({
      ...current,
      demo: { enabled: true, nowIso: iso },
    }));
  const demoDay = state.demo.enabled ? dateKeyLocal(new Date(state.demo.nowIso)) : cycle.startDay;

  return (
    <div className="view-stack">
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
        <article>
          <span>CHECK</span>
          <strong>{cycle.checkTime}</strong>
          <small>bis 00:00</small>
        </article>
        <article>
          <span>ZYKLUS</span>
          <strong>30</strong>
          <small>Tage</small>
        </article>
      </section>

      <section className="settings-card tutorial-replay-card theme-settings-card">
        <div>
          <span>APP-DESIGN</span>
          <strong>Farbe und Material wählen</strong>
        </div>
        <ThemeSwitcher />
      </section>

      <section className="settings-card tutorial-replay-card">
        <div>
          <span>APP-TUTORIAL</span>
          <strong>Funktionen erneut zeigen</strong>
        </div>
        <button onClick={onRestartTour}>Starten</button>
      </section>

      <section className="demo-panel">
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
      </section>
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
    document.documentElement.dataset.asasTheme = storedTheme();
  }, []);

  useEffect(() => {
    loadState<Partial<AppState>>()
      .then((saved) => {
        if (saved?.version === 2) {
          setState((current) => ({
            ...current,
            ...saved,
            profile: saved.profile ?? current.profile,
            appTourCompleted: saved.appTourCompleted ?? false,
            checks: saved.checks ?? current.checks,
            draft: saved.draft ?? current.draft,
            cycle: saved.cycle ?? current.cycle,
          }));
        }
      })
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
      appTourCompleted: false,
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
    return <OnboardingV2 state={state} update={update} onStart={startCycle} />;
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
    <main className={`app-shell tab-${tab}`}>
      <header className="app-header">
        <button className="wordmark-button" onClick={() => navigateToTab("today")}>
          {/* Static brand asset; intrinsic size is handled by the app header. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="header-wordmark" src="/asas-wordmark-white.png" alt="ASAS" />
        </button>
        <div className="app-header-actions">
          <span className="rank-chip">{currentRank.label}</span>
          <button
            aria-label="Story Studio öffnen"
            className="story-trigger"
            disabled={!latestCheck}
            onClick={() => setShareOpen(true)}
          >
            <svg aria-hidden="true" viewBox="0 0 24 24">
              <rect x="3.5" y="5" width="12.5" height="14" rx="3" />
              <path d="m16 10 4.5-2.5v9L16 14" />
            </svg>
          </button>
          <button
            aria-label="Profil und Einstellungen"
            className={tab === "profile" ? "profile-trigger active" : "profile-trigger"}
            data-tour="profile"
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
            canShare={Boolean(latestCheck)}
          />
        )}
        {tab === "cycle" && <CycleView cycle={state.cycle} />}
        {tab === "progress" && <ProgressView state={visibleState} now={now} />}
        {tab === "profile" && (
          <ProfileView
            state={state}
            update={update}
            onReset={() => setResetOpen(true)}
            onRestartTour={() => {
              update((current) => ({ ...current, appTourCompleted: false }));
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
        <span
          aria-hidden="true"
          className={`nav-glider ${tab === "profile" ? "hidden" : ""}`}
          style={{
            "--nav-index": Math.max(0, PRIMARY_TABS.findIndex(({ id }) => id === tab)),
          } as React.CSSProperties}
        />
        {PRIMARY_TABS.map(({ id, label }) => (
          <button
            className={tab === id ? "active" : ""}
            data-tour={`tab-${id}`}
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
      <AppTour
        active={!state.appTourCompleted && !checkOpen && !shareOpen && !resetOpen}
        onComplete={() => update((current) => ({ ...current, appTourCompleted: true }))}
        onTabChange={setTab}
      />
    </main>
  );
}
