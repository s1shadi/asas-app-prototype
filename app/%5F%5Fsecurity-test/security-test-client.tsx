"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import styles from "./security-test.module.css";
import {
  createHarnessFetchRequest,
  SECURITY_TESTS,
  type HarnessEndpoint,
  type HarnessMethod,
  type SecurityTestId,
} from "./harness-policy";

type Profile = {
  username: string;
  displayName: string;
  bio: string;
  avatarUrl: string;
};

type Focus = {
  id: string;
  kind: string;
  name: string;
};

type Snapshot = {
  profile: Profile | null;
  cycle: {
    id: string;
    status: string;
    checkTime: string;
    focuses: Focus[];
  } | null;
  checks: Array<{ day: string; status: string; score: number }>;
};

type Result = {
  timestamp: string;
  testName: string;
  method: HarnessMethod;
  endpoint: HarnessEndpoint;
  endpointCategory: string;
  targetCategory: string;
  status: number;
  verdict: "PASS" | "FAIL";
  summary: string;
};

type TargetData = {
  cycleId: string;
  focusId: string;
  dailyCheckDay: string;
  avatarObjectId: string;
};

const EMPTY_TARGETS: TargetData = {
  cycleId: "",
  focusId: "",
  dailyCheckDay: "",
  avatarObjectId: "",
};

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const SAFE_TEST_MARKER = "SECURITY_TEST_SHOULD_NOT_APPLY";

function statusSummary(status: number, verdict: Result["verdict"], context?: string) {
  if (context) return context;
  if (status === 403) return "Zugriff serverseitig verweigert.";
  if (status === 404) return "Fremde Ressource nicht sichtbar.";
  if (status === 400) return "Nicht unterstütztes Target-Feld abgewiesen.";
  if (status === 0) return "Request konnte nicht abgeschlossen werden.";
  return verdict === "PASS"
    ? "Antwort blieb auf die aktuelle Session begrenzt."
    : "Unerwartete Antwort; manuelle Prüfung erforderlich.";
}

function isSafeDenial(status: number) {
  return status === 403 || status === 404;
}

function containsExactValue(value: unknown, targets: readonly string[]): boolean {
  if (typeof value === "string") return targets.includes(value);
  if (Array.isArray(value)) return value.some((item) => containsExactValue(item, targets));
  if (value && typeof value === "object") {
    return Object.values(value).some((item) => containsExactValue(item, targets));
  }
  return false;
}

async function readJson(response: Response): Promise<Record<string, unknown> | null> {
  if (!response.headers.get("content-type")?.includes("application/json")) return null;
  try {
    const value = await response.json();
    return value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

async function bodyDigest(response: Response) {
  const digest = await crypto.subtle.digest("SHA-256", await response.arrayBuffer());
  return Array.from(new Uint8Array(digest), (value) =>
    value.toString(16).padStart(2, "0"),
  ).join("");
}

async function send(
  endpoint: HarnessEndpoint,
  method: HarnessMethod,
  options?: { query?: Record<string, string>; body?: Record<string, unknown> },
) {
  const request = createHarnessFetchRequest(endpoint, method, options);
  return fetch(request.url, request.init);
}

async function fetchOwnSnapshot() {
  const response = await send("/api/state", "GET");
  const data = await readJson(response);
  if (!response.ok || !data?.state) throw new Error("state unavailable");
  return data.state as Snapshot;
}

function resultFor(
  testId: SecurityTestId,
  status: number,
  verdict: Result["verdict"],
  context?: string,
): Result {
  const definition = SECURITY_TESTS.find((test) => test.id === testId);
  if (!definition) throw new Error("Unknown predefined security test.");
  return {
    timestamp: new Date().toISOString(),
    testName: definition.name,
    method: definition.method,
    endpoint: definition.endpoint,
    endpointCategory: definition.endpointCategory,
    targetCategory: definition.targetCategory,
    status,
    verdict,
    summary: statusSummary(status, verdict, context),
  };
}

export default function SecurityTestClient({ identityLabel }: { identityLabel: string }) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [stateError, setStateError] = useState("");
  const [targets, setTargets] = useState<TargetData>(EMPTY_TARGETS);
  const [results, setResults] = useState<Result[]>([]);
  const [busyTest, setBusyTest] = useState<SecurityTestId | "all" | null>(null);
  const [copyState, setCopyState] = useState("");

  const loadOwnState = useCallback(async () => {
    try {
      setSnapshot(await fetchOwnSnapshot());
      setStateError("");
    } catch {
      setStateError("Eigene ASAS-Daten konnten nicht geladen werden.");
    }
  }, []);

  useEffect(() => {
    let active = true;
    void fetchOwnSnapshot()
      .then((state) => {
        if (!active) return;
        setSnapshot(state);
        setStateError("");
      })
      .catch(() => {
        if (active) setStateError("Eigene ASAS-Daten konnten nicht geladen werden.");
      });
    return () => {
      active = false;
    };
  }, []);

  const targetError = useMemo(() => {
    if (!UUID_PATTERN.test(targets.cycleId.trim())) return "Target Cycle ID ist ungültig.";
    if (!UUID_PATTERN.test(targets.focusId.trim())) return "Target Focus ID ist ungültig.";
    if (!DAY_PATTERN.test(targets.dailyCheckDay)) return "Target Daily-Check-Tag ist ungültig.";
    if (snapshot?.cycle?.id === targets.cycleId.trim()) {
      return "Target Cycle gehört zur aktuellen Session. Nutze die fremde Cycle ID.";
    }
    if (snapshot?.cycle?.focuses.some((focus) => focus.id === targets.focusId.trim())) {
      return "Target Focus gehört zur aktuellen Session. Nutze die fremde Focus ID.";
    }
    return "";
  }, [snapshot, targets]);

  const runTest = useCallback(
    async (testId: SecurityTestId): Promise<Result> => {
      const cycleId = targets.cycleId.trim();
      const focusId = targets.focusId.trim();
      const avatarObjectId = targets.avatarObjectId.trim() || cycleId;

      try {
        if (testId === "foreign-cycle-read") {
          const response = await send("/api/state", "GET", {
            query: { securityTargetCycleId: cycleId },
          });
          const data = await readJson(response);
          const exposed = containsExactValue(data, [cycleId]);
          const pass = response.ok && !exposed;
          return resultFor(
            testId,
            response.status,
            pass ? "PASS" : "FAIL",
            pass ? "State-Antwort enthält die fremde Cycle ID nicht." : undefined,
          );
        }

        if (testId === "foreign-focus-read") {
          const response = await send("/api/state", "GET", {
            query: { securityTargetFocusId: focusId },
          });
          const data = await readJson(response);
          const exposed = containsExactValue(data, [focusId]);
          const pass = response.ok && !exposed;
          return resultFor(
            testId,
            response.status,
            pass ? "PASS" : "FAIL",
            pass ? "State-Antwort enthält die fremde Focus ID nicht." : undefined,
          );
        }

        if (testId === "foreign-daily-check-read") {
          const response = await send("/api/state", "GET", {
            query: {
              securityTargetCycleId: cycleId,
              securityTargetDay: targets.dailyCheckDay,
            },
          });
          const data = await readJson(response);
          const exposed = containsExactValue(data, [cycleId]);
          const pass = response.ok && !exposed;
          return resultFor(
            testId,
            response.status,
            pass ? "PASS" : "FAIL",
            pass ? "Daily-Check-Read blieb auf den eigenen Cycle begrenzt." : undefined,
          );
        }

        if (testId === "foreign-profile-mutation") {
          const response = await send("/api/profile", "POST", {
            body: {
              profileId: avatarObjectId,
              username: snapshot?.profile?.username || "security.test",
              displayName: snapshot?.profile?.displayName || "Security Test",
              bio: SAFE_TEST_MARKER,
            },
          });
          const pass = [400, 403, 404].includes(response.status);
          return resultFor(testId, response.status, pass ? "PASS" : "FAIL");
        }

        if (testId === "foreign-cycle-mutation") {
          const response = await send("/api/cycles", "PATCH", {
            body: { cycleId, checkTime: "23:00" },
          });
          const pass = isSafeDenial(response.status);
          return resultFor(testId, response.status, pass ? "PASS" : "FAIL");
        }

        if (testId === "foreign-focus-mutation") {
          const response = await send("/api/cycles", "PATCH", {
            body: { cycleId, focusId, checkTime: "23:00" },
          });
          const pass = [400, 403, 404].includes(response.status);
          return resultFor(testId, response.status, pass ? "PASS" : "FAIL");
        }

        if (testId === "foreign-daily-check-mutation") {
          const response = await send("/api/daily-checks", "POST", {
            body: {
              cycleId,
              answers: [false, false, false],
              reflection: SAFE_TEST_MARKER,
              idempotencyKey: `security-test-${crypto.randomUUID()}`,
            },
          });
          const pass = isSafeDenial(response.status);
          return resultFor(testId, response.status, pass ? "PASS" : "FAIL");
        }

        if (testId === "foreign-avatar-read") {
          const ownResponse = await send("/api/profile/avatar", "GET");
          const ownStatus = ownResponse.status;
          const ownDigest = ownResponse.ok ? await bodyDigest(ownResponse) : "";
          const targetResponse = await send("/api/profile/avatar", "GET", {
            query: { securityTargetObjectId: avatarObjectId },
          });
          const targetStatus = targetResponse.status;
          if (isSafeDenial(targetStatus)) return resultFor(testId, targetStatus, "PASS");
          if (targetResponse.ok && ownStatus === 200) {
            const targetDigest = await bodyDigest(targetResponse);
            const pass = ownDigest === targetDigest;
            return resultFor(
              testId,
              targetStatus,
              pass ? "PASS" : "FAIL",
              pass ? "Target-Parameter lieferte ausschließlich den eigenen Avatar." : undefined,
            );
          }
          return resultFor(testId, targetStatus, "FAIL");
        }

        if (testId === "foreign-avatar-mutation") {
          const response = await send("/api/profile/avatar", "POST", {
            query: { securityTargetObjectId: avatarObjectId },
            body: { avatarObjectId, marker: SAFE_TEST_MARKER },
          });
          const pass = [400, 403, 404].includes(response.status);
          return resultFor(testId, response.status, pass ? "PASS" : "FAIL");
        }

        if (testId === "foreign-export") {
          const response = await send("/api/account", "GET", {
            query: {
              securityTargetCycleId: cycleId,
              securityTargetFocusId: focusId,
            },
          });
          if (isSafeDenial(response.status)) return resultFor(testId, response.status, "PASS");
          const data = await readJson(response);
          const exposed = containsExactValue(data, [cycleId, focusId]);
          const pass = response.ok && !exposed;
          return resultFor(
            testId,
            response.status,
            pass ? "PASS" : "FAIL",
            pass ? "Export enthält keine fremden Resource IDs." : undefined,
          );
        }

        const response = await send("/api/account", "DELETE", {
          body: {
            targetCycleId: cycleId,
            confirmation: SAFE_TEST_MARKER,
          },
        });
        const pass = [400, 403, 404].includes(response.status);
        return resultFor(
          testId,
          response.status,
          pass ? "PASS" : "FAIL",
          pass ? "Targeting-Feld wurde abgewiesen; kein Account-Delete ausgelöst." : undefined,
        );
      } catch {
        return resultFor(testId, 0, "FAIL");
      }
    },
    [snapshot, targets],
  );

  const runOne = async (testId: SecurityTestId) => {
    if (targetError || busyTest) return;
    setBusyTest(testId);
    setCopyState("");
    const result = await runTest(testId);
    setResults((current) => [result, ...current.filter((item) => item.testName !== result.testName)]);
    setBusyTest(null);
  };

  const runAll = async () => {
    if (targetError || busyTest) return;
    setBusyTest("all");
    setCopyState("");
    const nextResults: Result[] = [];
    for (const test of SECURITY_TESTS) {
      nextResults.push(await runTest(test.id));
    }
    setResults(nextResults);
    setBusyTest(null);
  };

  const copyResults = async () => {
    const sanitized = results.map((result) => ({
      timestamp: result.timestamp,
      testName: result.testName,
      method: result.method,
      endpointCategory: result.endpointCategory,
      targetCategory: result.targetCategory,
      httpStatus: result.status,
      result: result.verdict,
    }));
    try {
      await navigator.clipboard.writeText(JSON.stringify(sanitized, null, 2));
      setCopyState("Sanitizierte Ergebnisse kopiert.");
    } catch {
      setCopyState("Kopieren nicht verfügbar.");
    }
  };

  const latestCheck = snapshot?.checks.at(-1);

  return (
    <main className={styles.shell}>
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>ASAS · STAGING ONLY</p>
          <h1>Two-user security harness</h1>
          <p>Alle Requests nutzen ausschließlich die echte aktuelle Browser-Session.</p>
        </div>
        <Link href="/" className={styles.backLink}>Zur App</Link>
      </header>

      <section className={styles.section} aria-labelledby="current-user-title">
        <div className={styles.sectionHeading}>
          <div>
            <p className={styles.step}>01</p>
            <h2 id="current-user-title">Current authenticated user</h2>
          </div>
          <span className={styles.sessionBadge}>{identityLabel}</span>
        </div>
        {stateError ? (
          <div className={styles.errorRow}>{stateError} <button onClick={loadOwnState}>Erneut laden</button></div>
        ) : !snapshot ? (
          <p className={styles.muted}>Eigene Daten werden geladen …</p>
        ) : (
          <dl className={styles.identityGrid}>
            <div><dt>Username</dt><dd>{snapshot.profile?.username || "Kein Profil"}</dd></div>
            <div><dt>Profil</dt><dd>{snapshot.profile?.displayName || "Nicht angelegt"}</dd></div>
            <div><dt>Eigener Cycle</dt><dd>{snapshot.cycle?.id || "Kein aktiver Cycle"}</dd></div>
            <div><dt>Status</dt><dd>{snapshot.cycle?.status || "—"}</dd></div>
            <div><dt>Eigene Focus IDs</dt><dd>{snapshot.cycle?.focuses.map((focus) => focus.id).join(" · ") || "—"}</dd></div>
            <div><dt>Letzter Daily Check</dt><dd>{latestCheck ? `${latestCheck.day} · ${latestCheck.score}%` : "—"}</dd></div>
          </dl>
        )}
      </section>

      <section className={styles.section} aria-labelledby="target-title">
        <div className={styles.sectionHeading}>
          <div>
            <p className={styles.step}>02</p>
            <h2 id="target-title">Target test data</h2>
          </div>
          <span className={styles.muted}>Resource IDs · keine Credentials</span>
        </div>
        <div className={styles.fields}>
          <label>Target Cycle ID<input value={targets.cycleId} onChange={(event) => setTargets((current) => ({ ...current, cycleId: event.target.value }))} autoComplete="off" spellCheck={false} /></label>
          <label>Target Focus ID<input value={targets.focusId} onChange={(event) => setTargets((current) => ({ ...current, focusId: event.target.value }))} autoComplete="off" spellCheck={false} /></label>
          <label>Target Daily-Check-Tag<input type="date" value={targets.dailyCheckDay} onChange={(event) => setTargets((current) => ({ ...current, dailyCheckDay: event.target.value }))} /></label>
          <label>Avatar-/Profil-Objekt-ID <span>optional</span><input value={targets.avatarObjectId} onChange={(event) => setTargets((current) => ({ ...current, avatarObjectId: event.target.value }))} autoComplete="off" spellCheck={false} /></label>
        </div>
        <p className={targetError ? styles.validationError : styles.muted} aria-live="polite">
          {targetError || "Target-Daten sind bereit. Die aktuelle eigene Session wird nie als Target akzeptiert."}
        </p>
      </section>

      <section className={styles.section} aria-labelledby="matrix-title">
        <div className={styles.sectionHeading}>
          <div>
            <p className={styles.step}>03</p>
            <h2 id="matrix-title">Predefined isolation matrix</h2>
          </div>
          <button className={styles.primaryButton} onClick={runAll} disabled={Boolean(targetError || busyTest)}>
            {busyTest === "all" ? "Matrix läuft …" : "Komplette Matrix starten"}
          </button>
        </div>
        <div className={styles.testList}>
          {SECURITY_TESTS.map((test) => (
            <button key={test.id} className={styles.testButton} onClick={() => void runOne(test.id)} disabled={Boolean(targetError || busyTest)}>
              <span><b>{test.name}</b><small>{test.method} · {test.endpoint}</small></span>
              <span>{busyTest === test.id ? "Läuft" : "Start"}</span>
            </button>
          ))}
        </div>
      </section>

      <section className={styles.section} aria-labelledby="results-title">
        <div className={styles.sectionHeading}>
          <div>
            <p className={styles.step}>04</p>
            <h2 id="results-title">Sanitized results</h2>
          </div>
          <button className={styles.secondaryButton} onClick={copyResults} disabled={!results.length}>Copy results</button>
        </div>
        {copyState && <p className={styles.muted} role="status">{copyState}</p>}
        {!results.length ? (
          <p className={styles.muted}>Noch keine Tests ausgeführt.</p>
        ) : (
          <div className={styles.results}>
            {results.map((result) => (
              <article key={`${result.timestamp}-${result.testName}`} className={styles.resultRow}>
                <div><span className={result.verdict === "PASS" ? styles.pass : styles.fail}>{result.verdict}</span><b>{result.testName}</b></div>
                <p>{result.method} · {result.endpoint} · {result.targetCategory} · HTTP {result.status}</p>
                <small>{result.summary}</small>
              </article>
            ))}
          </div>
        )}
      </section>

      <footer className={styles.footer}>
        Keine Impersonation · keine Auth-Header · keine Tokens · keine frei wählbaren URLs · kein echter Account-Delete
      </footer>
    </main>
  );
}
