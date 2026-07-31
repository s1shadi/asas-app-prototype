"use client";

import { useEffect, useMemo, useRef, useState } from "react";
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

type Focus = {
  id: string;
  name: string;
  startPoint: string;
  goal: string;
  dailyCriterion: string;
};

type DailyCheck = {
  day: string;
  status: "submitted" | "missed";
  answers: boolean[];
  completed: number;
  score: number;
  submittedAt: string | null;
};

type Cycle = {
  id: string;
  startDay: string;
  endDay: string;
  timezone: string;
  checkTime: string;
  focuses: Focus[];
};

type Draft = {
  focuses: Focus[];
  checkTime: string;
  startChoice: "today" | "tomorrow";
  notificationPermission: NotificationPermission | "unsupported";
};

type AppState = {
  version: 1;
  status: "onboarding" | "active";
  onboardingStep: number;
  draft: Draft;
  cycle: Cycle | null;
  checks: DailyCheck[];
  demo: { enabled: boolean; nowIso: string };
};

const focusTemplate = (index: number): Focus => ({
  id: `focus-${index + 1}`,
  name: "",
  startPoint: "",
  goal: "",
  dailyCriterion: "",
});

const createInitialState = (): AppState => ({
  version: 1,
  status: "onboarding",
  onboardingStep: 0,
  draft: {
    focuses: [0, 1, 2].map(focusTemplate),
    checkTime: "21:00",
    startChoice: "today",
    notificationPermission: "default",
  },
  cycle: null,
  checks: [],
  demo: { enabled: false, nowIso: new Date().toISOString() },
});

const FRAME_IMPULSE =
  "Dieser Zyklus ist kein Versuch, alles gleichzeitig zu verändern. Du legst drei klare Linien fest, denen du 30 Tage folgst. Entscheidend ist nicht, wie produktiv sich ein Tag anfühlt, sondern ob du deine eigenen Kriterien erfüllt hast.";

const formatDay = (day: string) =>
  new Intl.DateTimeFormat("de-DE", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${day}T12:00:00Z`));

const formatDays = (value: number) => `${value} ${value === 1 ? "Tag" : "Tage"}`;

const currentMinutes = (date: Date) => date.getHours() * 60 + date.getMinutes();

const createLocalId = () => {
  const bytes = new Uint8Array(16);
  if (globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
    return [...bytes].map((value) => value.toString(16).padStart(2, "0")).join("");
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
};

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
        <blockquote>{FRAME_IMPULSE}</blockquote>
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
  onSubmit: (answers: boolean[]) => void;
}) {
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState<boolean[]>([]);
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
          <span>{isSummary ? "PRÜFUNG" : `FOKUS ${step + 1} / 3`}</span>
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
            <div className="score-ring" style={{ "--score": `${score}%` } as React.CSSProperties}>
              <strong>{completed}/3</strong>
              <span>FOKUSSE</span>
            </div>
            <h2>{resultForScore(score)}</h2>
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
            <p className="commitment-copy">
              Nach dem Speichern bleibt dieser Check unveränderlich.
            </p>
            <button className="primary-button" onClick={() => onSubmit(answers)}>
              Antworten verbindlich speichern
            </button>
          </div>
        )}
      </section>
    </div>
  );
}

function ShareCard({
  check,
  cycleDay,
  streak,
  onClose,
}: {
  check: DailyCheck;
  cycleDay: number;
  streak: number;
  onClose: () => void;
}) {
  const [photo, setPhoto] = useState<string | null>(null);
  const [rendered, setRendered] = useState<{ url: string; blob: Blob } | null>(
    null,
  );
  const [busy, setBusy] = useState(false);

  useEffect(
    () => () => {
      if (rendered) URL.revokeObjectURL(rendered.url);
    },
    [rendered],
  );

  const loadPhoto = (file?: File) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setPhoto(String(reader.result));
    reader.readAsDataURL(file);
  };

  const generate = async () => {
    setBusy(true);
    const canvas = document.createElement("canvas");
    canvas.width = 1080;
    canvas.height = 1920;
    const context = canvas.getContext("2d");
    if (!context) {
      setBusy(false);
      return;
    }

    const background = context.createLinearGradient(0, 0, 0, canvas.height);
    background.addColorStop(0, "#151b25");
    background.addColorStop(1, "#050608");
    context.fillStyle = background;
    context.fillRect(0, 0, canvas.width, canvas.height);

    if (photo) {
      const image = await new Promise<HTMLImageElement>((resolve, reject) => {
        const nextImage = new Image();
        nextImage.onload = () => resolve(nextImage);
        nextImage.onerror = reject;
        nextImage.src = photo;
      });
      const scale = Math.max(canvas.width / image.width, canvas.height / image.height);
      const width = image.width * scale;
      const height = image.height * scale;
      context.drawImage(
        image,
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

    context.fillStyle = "#2563eb";
    context.fillRect(72, 104, 84, 8);
    context.fillStyle = "#f4f6f8";
    context.font = "700 54px Arial, sans-serif";
    context.fillText("ASAS", 72, 184);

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

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/png", 0.94),
    );
    if (blob) {
      if (rendered) URL.revokeObjectURL(rendered.url);
      setRendered({ blob, url: URL.createObjectURL(blob) });
    }
    setBusy(false);
  };

  const share = async () => {
    if (!rendered) return;
    const file = new File([rendered.blob], `asas-tag-${cycleDay}.png`, {
      type: "image/png",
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
            <p className="eyebrow">SHARE-KARTE</p>
            <h2>Dein Fortschritt als Story.</h2>
          </div>
          <button onClick={onClose} aria-label="Schließen">
            ×
          </button>
        </header>
        <p className="share-privacy">
          Das Bild wird nur auf deinem Gerät verarbeitet. Fokusnamen und Ziele
          erscheinen nicht auf der Karte.
        </p>
        <label className="photo-input">
          <span>{photo ? "Eigenes Bild ändern" : "Eigenes Bild wählen"}</span>
          <input
            type="file"
            accept="image/*"
            onChange={(event) => loadPhoto(event.target.files?.[0])}
          />
        </label>
        {photo && (
          // Blob/Data URLs stay local and cannot use the Next image optimizer.
          // eslint-disable-next-line @next/next/no-img-element
          <img className="photo-preview" src={photo} alt="Gewählter Hintergrund" />
        )}
        <button className="primary-button" disabled={busy} onClick={generate}>
          {busy ? "Karte wird erstellt …" : "Story-Karte erstellen"}
        </button>
        {rendered && (
          <div className="rendered-share">
            {/* Canvas output is a temporary local Blob URL. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={rendered.url} alt="Fertige ASAS Story-Karte" />
            <div>
              <a download={`asas-tag-${cycleDay}.png`} href={rendered.url}>
                Bild speichern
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

function TodayView({
  state,
  now,
  onOpenCheck,
  onShare,
}: {
  state: AppState;
  now: Date;
  onOpenCheck: () => void;
  onShare: () => void;
}) {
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
      <section className="today-hero">
        <div className="day-line">
          <div>
            <p>TAG</p>
            <strong>{String(day).padStart(2, "0")}</strong>
            <span>/ {CYCLE_LENGTH}</span>
          </div>
          <time>{formatDay(today)}</time>
        </div>
        <div className="progress-track">
          <i style={{ width: `${progress}%` }} />
        </div>
        <div className="streak-row">
          <div>
            <span>CHECK-STREAK</span>
            <strong>{formatDays(streaks.checkIn.current)}</strong>
          </div>
          <div>
            <span>UMSETZUNGS-STREAK</span>
            <strong>{formatDays(streaks.implementation.current)}</strong>
          </div>
        </div>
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
            <p>{existing.completed} von 3 Fokussen umgesetzt</p>
          </div>
          <button onClick={onShare}>Als Story teilen</button>
        </section>
      )}

      <section className="focus-section">
        <div className="section-heading">
          <p>HEUTE ENTSCHEIDEND</p>
          <span>3 Fokusse</span>
        </div>
        {cycle.focuses.map((focus, index) => (
          <article className="today-focus" key={focus.id}>
            <span>0{index + 1}</span>
            <div>
              <h2>{focus.name}</h2>
              <p>{focus.dailyCriterion}</p>
            </div>
          </article>
        ))}
      </section>

      <section className="check-action-card">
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
    <div className="view-stack">
      <section className="page-intro">
        <p className="eyebrow">DEIN 30-TAGE-ZYKLUS</p>
        <h1>Eine Richtung, drei klare Linien.</h1>
        <p>
          {formatDay(cycle.startDay)} — {formatDay(cycle.endDay)}
        </p>
      </section>
      {cycle.focuses.map((focus, index) => (
        <article className="cycle-focus-card" key={focus.id}>
          <header>
            <span>FOKUS 0{index + 1}</span>
            <i>GESPERRT</i>
          </header>
          <h2>{focus.name}</h2>
          <dl>
            <div>
              <dt>Startpunkt</dt>
              <dd>{focus.startPoint}</dd>
            </div>
            <div>
              <dt>Ziel an Tag 30</dt>
              <dd>{focus.goal}</dd>
            </div>
            <div>
              <dt>Tägliches Kriterium</dt>
              <dd>{focus.dailyCriterion}</dd>
            </div>
          </dl>
        </article>
      ))}
    </div>
  );
}

function ProgressView({ state, now }: { state: AppState; now: Date }) {
  const cycle = state.cycle!;
  const mirror = calculateMirror(state.checks);
  const checksByDay = new Map(state.checks.map((check) => [check.day, check]));
  const mirrorUnlocked = dateKeyLocal(now) > cycle.endDay;
  const strongestFocus = cycle.focuses[mirror.strongestFocus];
  const weakestFocus = cycle.focuses[mirror.weakestFocus];

  return (
    <div className="view-stack">
      <section className="page-intro">
        <p className="eyebrow">FORTSCHRITT</p>
        <h1>Deine bisherige Strecke.</h1>
        <p>Nicht das Gefühl zählt. Sondern das, was du festgehalten hast.</p>
      </section>
      <section className="metric-grid">
        <article>
          <span>GESAMTUMSETZUNG</span>
          <strong>{mirror.totalPercent}%</strong>
        </article>
        <article>
          <span>KONSTANZ</span>
          <strong>{mirror.consistencyPercent}%</strong>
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
              <div className={`day-cell ${level}`} key={day} title={`${formatDay(day)}: ${check ? resultForScore(check.score) : "Offen"}`}>
                {index + 1}
              </div>
            );
          })}
        </div>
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
}: {
  state: AppState;
  update: (recipe: (current: AppState) => AppState) => void;
  onReset: () => void;
}) {
  const cycle = state.cycle!;
  const setDemoNow = (iso: string) =>
    update((current) => ({
      ...current,
      demo: { enabled: true, nowIso: iso },
    }));
  const demoDay = state.demo.enabled ? dateKeyLocal(new Date(state.demo.nowIso)) : cycle.startDay;

  return (
    <div className="view-stack">
      <section className="page-intro">
        <p className="eyebrow">PROFIL & EINSTELLUNGEN</p>
        <h1>Dein System bleibt bei dir.</h1>
        <p>Alle Testdaten liegen ausschließlich auf diesem Gerät.</p>
      </section>
      <section className="settings-card">
        <div>
          <span>CHECK-ZEIT</span>
          <strong>{cycle.checkTime} Uhr</strong>
        </div>
        <small>Für diesen Zyklus festgelegt</small>
      </section>
      <section className="settings-card">
        <div>
          <span>ZEITZONE</span>
          <strong>{cycle.timezone}</strong>
        </div>
        <small>Bleibt 30 Tage unverändert</small>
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
  const [tab, setTab] = useState<"today" | "cycle" | "progress" | "profile">("today");
  const [checkOpen, setCheckOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const lastReminderDay = useRef<string | null>(null);

  const update = (recipe: (current: AppState) => AppState) => setState(recipe);
  const now = useMemo(
    () => (state.demo.enabled ? new Date(state.demo.nowIso) : realNow),
    [realNow, state.demo.enabled, state.demo.nowIso],
  );

  useEffect(() => {
    loadState<AppState>()
      .then((saved) => {
        if (saved?.version === 1) setState(saved);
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
      focuses: state.draft.focuses.map((focus) => ({ ...focus })),
    };
    setState((current) => ({
      ...current,
      status: "active",
      cycle,
      checks: [],
      demo: { enabled: false, nowIso: new Date().toISOString() },
    }));
  };

  const submitCheck = (answers: boolean[]) => {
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
  const todayCheck = visibleChecks.find(
    (check) => check.day === today && check.status === "submitted",
  );
  const cycleDay = Math.max(
    1,
    Math.min(CYCLE_LENGTH, cycleDayFor(state.cycle.startDay, today)),
  );
  const streaks = calculateStreaks(visibleChecks);

  return (
    <main className="app-shell">
      <header className="app-header">
        <span className="wordmark">ASAS</span>
        <span className="demo-badge">APP LAB</span>
      </header>
      <section className="app-content">
        {tab === "today" && (
          <TodayView
            state={visibleState}
            now={now}
            onOpenCheck={() => setCheckOpen(true)}
            onShare={() => setShareOpen(true)}
          />
        )}
        {tab === "cycle" && <CycleView cycle={state.cycle} />}
        {tab === "progress" && <ProgressView state={visibleState} now={now} />}
        {tab === "profile" && (
          <ProfileView
            state={state}
            update={update}
            onReset={() => setResetOpen(true)}
          />
        )}
      </section>
      <nav className="bottom-nav" aria-label="Hauptnavigation">
        {[
          ["today", "Heute"],
          ["cycle", "Zyklus"],
          ["progress", "Fortschritt"],
          ["profile", "Profil"],
        ].map(([id, label]) => (
          <button
            className={tab === id ? "active" : ""}
            key={id}
            onClick={() => setTab(id as typeof tab)}
          >
            <i />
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
      {shareOpen && todayCheck && (
        <ShareCard
          check={todayCheck}
          cycleDay={cycleDay}
          streak={streaks.checkIn.current}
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
