"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { CYCLE_LENGTH } from "./lib/asas-logic.mjs";

type DailyCheck = {
  day: string;
  status: "submitted" | "missed";
  answers: boolean[];
  completed: number;
  score: number;
  submittedAt: string | null;
};

type StoryLayout = "today" | "trajectory" | "rhythm";
type BackgroundMode = "dark" | "photo";

type MediaPlacement = {
  x: number;
  y: number;
  scale: number;
};

type MediaState = {
  file: File;
  kind: "image" | "video";
  url: string;
};

type RenderedState = {
  audioIncluded: boolean;
  blob: Blob;
  extension: string;
  kind: "image" | "video";
  url: string;
};

type StoryStudioProps = {
  check: DailyCheck;
  checks: DailyCheck[];
  cycleDay: number;
  cycleStartDay: string;
  streak: number;
  username?: string;
  onClose: () => void;
};

type ShareOptions = {
  showFocusDetails: boolean;
  showStreak: boolean;
  showUsername: boolean;
  background: BackgroundMode;
};

const CANVAS_WIDTH = 1080;
const CANVAS_HEIGHT = 1920;
const SAFE = { top: 220, right: 72, bottom: 280, left: 72 };
const DEFAULT_MEDIA: MediaPlacement = { x: 0.5, y: 0.5, scale: 1 };

const FONT_SANS = "Geist, Inter, Helvetica Neue, Arial, sans-serif";
const FONT_MONO = "Geist Mono, ui-monospace, SFMono-Regular, monospace";

const COLOR = {
  bg: "#080a0e",
  text: "#F3F5F7",
  muted: "#8B929D",
  accent: "#6B83FF",
  markOff: "rgba(243, 245, 247, 0.16)",
  markDim: "rgba(139, 146, 157, 0.35)",
  broken: "rgba(235, 143, 143, 0.55)",
};

const LAYOUTS: Array<{ id: StoryLayout; label: string; meta: string }> = [
  { id: "today", label: "Heute", meta: "Tagesnachweis" },
  { id: "trajectory", label: "Momentum", meta: "7 Tage" },
  { id: "rhythm", label: "Zyklus", meta: "30 Tage" },
];

const FOCUS_CATEGORIES = ["HAUPTFOKUS", "STABILITÄT", "DISZIPLIN"] as const;

const DEFAULT_OPTIONS: ShareOptions = {
  showFocusDetails: false,
  showStreak: true,
  showUsername: false,
  background: "dark",
};

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

const addDays = (day: string, amount: number) => {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
};

const waitForFonts = async () => {
  if (typeof document !== "undefined" && document.fonts?.ready) {
    await document.fonts.ready;
  }
};

const prepareStoryContext = (context: CanvasRenderingContext2D) => {
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  context.filter = "none";
  context.globalAlpha = 1;
  context.globalCompositeOperation = "source-over";
};

const getStoryContext = (canvas: HTMLCanvasElement) => {
  const preferred =
    canvas.getContext("2d", { alpha: true, willReadFrequently: false }) ??
    canvas.getContext("2d", { alpha: true });
  if (!preferred) return null;
  prepareStoryContext(preferred);
  return preferred;
};

/** Readable dark bands without gradients — solid stacked fills only. */
const drawPhotoVeil = (context: CanvasRenderingContext2D) => {
  const bands = [
    { y: 0.22, h: 0.18, a: 0.28 },
    { y: 0.36, h: 0.28, a: 0.55 },
    { y: 0.58, h: 0.42, a: 0.72 },
  ];
  bands.forEach((band) => {
    context.fillStyle = `rgba(8, 10, 14, ${band.a})`;
    context.fillRect(0, CANVAS_HEIGHT * band.y, CANVAS_WIDTH, CANVAS_HEIGHT * band.h);
  });
};

const drawCover = (
  context: CanvasRenderingContext2D,
  source: HTMLImageElement | HTMLVideoElement | null | undefined,
  mediaPlacement: MediaPlacement,
) => {
  if (!source) return;
  const sourceWidth =
    source instanceof HTMLVideoElement ? source.videoWidth : source.naturalWidth;
  const sourceHeight =
    source instanceof HTMLVideoElement ? source.videoHeight : source.naturalHeight;
  if (!sourceWidth || !sourceHeight) return;
  const coverScale = Math.max(CANVAS_WIDTH / sourceWidth, CANVAS_HEIGHT / sourceHeight);
  const scale = coverScale * mediaPlacement.scale;
  const width = Math.round(sourceWidth * scale);
  const height = Math.round(sourceHeight * scale);
  const x = Math.round(CANVAS_WIDTH * mediaPlacement.x - width / 2);
  const y = Math.round(CANVAS_HEIGHT * mediaPlacement.y - height / 2);
  context.drawImage(source, x, y, width, height);
};

const drawSlantMark = (
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  fill: string | null,
  stroke: string | null,
) => {
  const slant = Math.max(3, height * 0.28);
  context.beginPath();
  context.moveTo(x + slant, y);
  context.lineTo(x + width + slant, y);
  context.lineTo(x + width - slant, y + height);
  context.lineTo(x - slant, y + height);
  context.closePath();
  if (fill) {
    context.fillStyle = fill;
    context.fill();
  }
  if (stroke) {
    context.strokeStyle = stroke;
    context.lineWidth = 1.5;
    context.stroke();
  }
};

export function StoryStudio({
  check,
  checks,
  cycleDay,
  cycleStartDay,
  streak,
  username,
  onClose,
}: StoryStudioProps) {
  const [layout, setLayout] = useState<StoryLayout>("today");
  const [options, setOptions] = useState<ShareOptions>(DEFAULT_OPTIONS);
  const [mediaPlacement, setMediaPlacement] = useState<MediaPlacement>(DEFAULT_MEDIA);
  const [media, setMedia] = useState<MediaState | null>(null);
  const [rendered, setRendered] = useState<RenderedState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [mediaReady, setMediaReady] = useState(0);
  const [logoReady, setLogoReady] = useState(0);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imageRef = useRef<HTMLImageElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const wordmarkRef = useRef<HTMLImageElement | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    mediaPlacement: MediaPlacement;
  } | null>(null);

  const canShareFiles =
    typeof navigator !== "undefined" &&
    typeof navigator.share === "function" &&
    typeof navigator.canShare === "function";

  const cycleChecks = useMemo(
    () =>
      checks
        .filter((item) => item.day >= cycleStartDay && item.day <= addDays(cycleStartDay, CYCLE_LENGTH - 1))
        .slice()
        .sort((a, b) => a.day.localeCompare(b.day)),
    [checks, cycleStartDay],
  );
  const submittedChecks = useMemo(
    () => cycleChecks.filter((item) => item.status === "submitted"),
    [cycleChecks],
  );
  const fullDays = useMemo(
    () => submittedChecks.filter((item) => item.score === 100).length,
    [submittedChecks],
  );
  const cycleAverage = submittedChecks.length
    ? Math.round(submittedChecks.reduce((sum, item) => sum + item.score, 0) / submittedChecks.length)
    : check.score;
  const unbroken = submittedChecks.length > 0 && submittedChecks.every((item) => item.completed === 3);

  const sevenDayStates = useMemo(() => {
    const start = Math.max(0, cycleDay - 7);
    return Array.from({ length: 7 }, (_, index) => {
      const dayNumber = start + index + 1;
      if (dayNumber > cycleDay) return "future" as const;
      const day = addDays(cycleStartDay, dayNumber - 1);
      const item = cycleChecks.find((entry) => entry.day === day);
      if (!item) return dayNumber === cycleDay ? ("current" as const) : ("future" as const);
      if (item.status === "missed" || item.score === 0) return "missed" as const;
      return dayNumber === cycleDay ? ("current" as const) : ("done" as const);
    });
  }, [cycleChecks, cycleDay, cycleStartDay]);

  const sevenComplete = sevenDayStates.filter((state) => state === "done" || state === "current").length;

  useEffect(() => {
    const image = new Image();
    image.onload = () => {
      wordmarkRef.current = image;
      setLogoReady((value) => value + 1);
    };
    image.src = "/asas-wordmark-white.png";
  }, []);

  useEffect(
    () => () => {
      if (media) URL.revokeObjectURL(media.url);
    },
    [media],
  );
  useEffect(
    () => () => {
      if (rendered) URL.revokeObjectURL(rendered.url);
    },
    [rendered],
  );

  const clearRendered = () => {
    setRendered((current) => {
      if (!current) return current;
      URL.revokeObjectURL(current.url);
      return null;
    });
  };

  const drawWordmark = useCallback((context: CanvasRenderingContext2D, x: number, y: number) => {
    const wordmark = wordmarkRef.current;
    if (wordmark?.naturalWidth) {
      const width = 132;
      const height = width * (wordmark.naturalHeight / wordmark.naturalWidth);
      context.drawImage(wordmark, x, y, width, height);
      return height;
    }
    context.fillStyle = COLOR.text;
    context.font = `700 34px ${FONT_SANS}`;
    context.fillText("ASAS", x, y + 28);
    return 34;
  }, []);

  const drawHeader = useCallback((
    context: CanvasRenderingContext2D,
    rightLabel: string,
    leftSub?: string,
  ) => {
    const markHeight = drawWordmark(context, SAFE.left, SAFE.top);
    let cursor = SAFE.top + markHeight + 16;
    if (leftSub) {
      context.fillStyle = COLOR.muted;
      context.font = `600 18px ${FONT_MONO}`;
      context.fillText(leftSub, SAFE.left, cursor);
      cursor += 28;
    }
    if (options.showUsername && username) {
      context.fillStyle = "rgba(243, 245, 247, 0.4)";
      context.font = `500 20px ${FONT_SANS}`;
      context.fillText(`@${username}`, SAFE.left, cursor);
    }
    context.textAlign = "right";
    context.fillStyle = COLOR.muted;
    context.font = `600 22px ${FONT_MONO}`;
    context.fillText(rightLabel, CANVAS_WIDTH - SAFE.right, SAFE.top + 32);
    context.textAlign = "left";
  }, [drawWordmark, options.showUsername, username]);

  const drawHero = useCallback((
    context: CanvasRenderingContext2D,
    primary: string,
    label: string,
  ) => {
    context.fillStyle = COLOR.text;
    context.font = `700 188px ${FONT_SANS}`;
    context.fillText(primary, SAFE.left, 820);
    context.fillStyle = COLOR.muted;
    context.font = `650 30px ${FONT_SANS}`;
    context.fillText(label, SAFE.left, 888);
  }, []);

  const drawFoot = useCallback((context: CanvasRenderingContext2D, lines: string[]) => {
    lines.filter(Boolean).slice(0, 2).forEach((line, index) => {
      context.fillStyle = index === 0 ? COLOR.text : COLOR.muted;
      context.font = `600 24px ${FONT_MONO}`;
      context.fillText(line, SAFE.left, 1280 + index * 48);
    });
  }, []);

  const markFill = (state: "done" | "current" | "future" | "missed" | "broken") => {
    if (state === "done") return COLOR.text;
    if (state === "current") return COLOR.accent;
    if (state === "broken") return COLOR.broken;
    if (state === "missed") return COLOR.markDim;
    return null;
  };

  const drawHeute = useCallback((context: CanvasRenderingContext2D) => {
    drawHeader(context, `TAG ${String(cycleDay).padStart(2, "0")} / 30`);
    drawHero(context, `${check.completed} / 3`, "HEUTE GEHALTEN");

    const width = CANVAS_WIDTH - SAFE.left - SAFE.right;
    const gap = 14;
    const segmentWidth = (width - gap * 2) / 3;
    const y = 980;
    const height = 10;

    [0, 1, 2].forEach((index) => {
      const held = Boolean(check.answers[index]);
      const state = held
        ? index === check.completed - 1
          ? "current"
          : "done"
        : options.showFocusDetails
          ? "broken"
          : "missed";
      const fill = markFill(state);
      drawSlantMark(
        context,
        SAFE.left + index * (segmentWidth + gap),
        y,
        segmentWidth,
        height,
        fill,
        fill ? null : COLOR.markOff,
      );
      if (options.showFocusDetails) {
        context.fillStyle = COLOR.muted;
        context.font = `600 15px ${FONT_MONO}`;
        context.fillText(
          FOCUS_CATEGORIES[index],
          SAFE.left + index * (segmentWidth + gap),
          y + 42,
        );
      }
    });

    const foot: string[] = [`${check.score} % UMSETZUNG`];
    drawFoot(context, foot);
  }, [check, cycleDay, drawFoot, drawHeader, drawHero, options.showFocusDetails]);

  const drawMomentum = useCallback((context: CanvasRenderingContext2D) => {
    drawHeader(context, "7-TAGE-MOMENTUM");
    drawHero(context, String(sevenComplete), "TAGE KONSEQUENT");

    const width = CANVAS_WIDTH - SAFE.left - SAFE.right;
    const gap = 12;
    const markWidth = (width - gap * 6) / 7;
    const y = 980;
    const height = 56;

    sevenDayStates.forEach((state, index) => {
      const visual =
        options.showFocusDetails && state === "missed" ? "broken" : state;
      const fill = markFill(visual);
      drawSlantMark(
        context,
        SAFE.left + index * (markWidth + gap),
        y,
        markWidth,
        height,
        fill,
        fill ? null : COLOR.markOff,
      );
    });

    const quote = Math.round((sevenComplete / 7) * 100);
    const foot: string[] = [`${quote} % QUOTE`];
    if (options.showStreak) {
      foot.push(streak >= 3 || sevenComplete >= 7 ? "OHNE AUSLASSER" : "MOMENTUM AUFGEBAUT");
    }
    drawFoot(context, foot);
  }, [drawFoot, drawHeader, drawHero, options.showFocusDetails, options.showStreak, sevenComplete, sevenDayStates, streak]);

  const drawZyklus = useCallback((context: CanvasRenderingContext2D) => {
    drawHeader(context, `TAG ${String(cycleDay).padStart(2, "0")} / 30`, "ZYKLUS 01");
    drawHero(context, `${cycleAverage} %`, "BISHERIGE UMSETZUNG");

    const foot: string[] = [`${fullDays} VOLLE TAGE`];
    if (options.showStreak && streak >= 3) foot.push(`${streak} TAGE STREAK`);
    else if (unbroken) foot.push("KEIN FOKUS GEBROCHEN");
    drawFoot(context, foot);

    const width = CANVAS_WIDTH - SAFE.left - SAFE.right;
    const gap = 4;
    const markWidth = (width - gap * 29) / 30;
    const y = CANVAS_HEIGHT - SAFE.bottom - 18;
    const height = 14;

    Array.from({ length: 30 }, (_, index) => {
      const dayNumber = index + 1;
      let state: "done" | "current" | "future" | "missed" | "broken" = "future";
      if (dayNumber <= cycleDay) {
        const day = addDays(cycleStartDay, index);
        const item = cycleChecks.find((entry) => entry.day === day);
        if (!item) state = dayNumber === cycleDay ? "current" : "future";
        else if (item.status === "missed" || item.score === 0) {
          state = options.showFocusDetails ? "broken" : "missed";
        } else {
          state = dayNumber === cycleDay ? "current" : "done";
        }
      }
      const fill = markFill(state);
      drawSlantMark(
        context,
        SAFE.left + index * (markWidth + gap),
        y,
        Math.max(4, markWidth),
        height,
        fill,
        fill ? null : COLOR.markOff,
      );
    });
  }, [
    cycleAverage,
    cycleChecks,
    cycleDay,
    cycleStartDay,
    drawFoot,
    drawHeader,
    drawHero,
    fullDays,
    options.showFocusDetails,
    options.showStreak,
    streak,
    unbroken,
  ]);

  const drawScene = useCallback((
    context: CanvasRenderingContext2D,
    source?: HTMLImageElement | HTMLVideoElement | null,
  ) => {
    context.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    prepareStoryContext(context);

    if (options.background === "photo" && (source || media)) {
      drawCover(context, source, mediaPlacement);
      drawPhotoVeil(context);
    } else if (options.background === "photo" && !media) {
      context.fillStyle = COLOR.bg;
      context.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
      context.fillStyle = COLOR.muted;
      context.font = `600 26px ${FONT_MONO}`;
      context.fillText("FOTO WÄHLEN", SAFE.left, CANVAS_HEIGHT * 0.48);
      return;
    } else {
      context.fillStyle = COLOR.bg;
      context.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    }

    if (layout === "today") drawHeute(context);
    else if (layout === "trajectory") drawMomentum(context);
    else drawZyklus(context);
  }, [
    drawHeute,
    drawMomentum,
    drawZyklus,
    layout,
    media,
    mediaPlacement,
    options.background,
  ]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas ? getStoryContext(canvas) : null;
    if (!canvas || !context) return;
    let frame = 0;
    const draw = () => {
      const source =
        media?.kind === "video"
          ? videoRef.current
          : media?.kind === "image"
            ? imageRef.current
            : null;
      drawScene(context, source);
      if (media?.kind === "video" && options.background === "photo") {
        frame = window.requestAnimationFrame(draw);
      }
    };
    draw();
    return () => window.cancelAnimationFrame(frame);
  }, [drawScene, logoReady, media, mediaReady, options.background]);

  const openMediaPicker = () => fileInputRef.current?.click();

  const loadMedia = (file?: File) => {
    if (!file) return;
    const kind = file.type.startsWith("video/")
      ? "video"
      : file.type.startsWith("image/")
        ? "image"
        : null;
    if (!kind) {
      setError("Bitte wähle ein Bild oder Video aus.");
      return;
    }
    if (media) URL.revokeObjectURL(media.url);
    clearRendered();
    setError("");
    setMediaPlacement(DEFAULT_MEDIA);
    setOptions((current) => ({ ...current, background: "photo" }));
    setMedia({ file, kind, url: URL.createObjectURL(file) });
  };

  const setBackground = (background: BackgroundMode) => {
    clearRendered();
    setOptions((current) => ({ ...current, background }));
    setError("");
    if (background === "photo" && !media) openMediaPicker();
  };

  const selectLayout = (next: StoryLayout) => {
    clearRendered();
    setLayout(next);
  };

  const toggle = <K extends keyof ShareOptions>(key: K, value: ShareOptions[K]) => {
    clearRendered();
    setOptions((current) => ({ ...current, [key]: value }));
  };

  const beginMediaDrag = (event: ReactPointerEvent<HTMLElement>) => {
    if (options.background !== "photo" || !media) return;
    clearRendered();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      mediaPlacement,
    };
  };

  const moveMediaDrag = (event: ReactPointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const stage = event.currentTarget.getBoundingClientRect();
    setMediaPlacement({
      ...drag.mediaPlacement,
      x: clamp(drag.mediaPlacement.x + (event.clientX - drag.startX) / stage.width, 0.2, 0.8),
      y: clamp(drag.mediaPlacement.y + (event.clientY - drag.startY) / stage.height, 0.2, 0.8),
    });
  };

  const endMediaDrag = (event: ReactPointerEvent<HTMLElement>) => {
    if (dragRef.current?.pointerId === event.pointerId) dragRef.current = null;
  };

  const createCanvas = () => {
    const canvas = document.createElement("canvas");
    canvas.width = CANVAS_WIDTH;
    canvas.height = CANVAS_HEIGHT;
    const context = getStoryContext(canvas);
    if (!context) throw new Error("Canvas wird auf diesem Gerät nicht unterstützt.");
    return { canvas, context };
  };

  const storeRendered = (
    blob: Blob,
    kind: "image" | "video",
    extension: string,
    audioIncluded: boolean,
  ): RenderedState => {
    const next = { audioIncluded, blob, extension, kind, url: URL.createObjectURL(blob) };
    setRendered((current) => {
      if (current) URL.revokeObjectURL(current.url);
      return next;
    });
    return next;
  };

  const generateImage = async () => {
    await waitForFonts();
    const { canvas, context } = createCanvas();
    drawScene(context, imageRef.current);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!blob) throw new Error("Das Story-Bild konnte nicht erstellt werden.");
    return storeRendered(blob, "image", "png", false);
  };

  const saveTransparentOverlay = async () => {
    setBusy(true);
    setError("");
    try {
      await waitForFonts();
      const { canvas, context } = createCanvas();
      context.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
      prepareStoryContext(context);
      if (layout === "today") drawHeute(context);
      else if (layout === "trajectory") drawMomentum(context);
      else drawZyklus(context);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
      if (!blob) throw new Error("Das transparente Overlay konnte nicht erstellt werden.");
      const url = URL.createObjectURL(blob);
      const download = document.createElement("a");
      download.href = url;
      download.download = `asas-overlay-tag-${cycleDay}.png`;
      document.body.append(download);
      download.click();
      download.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
    } catch (nextError) {
      setError(nextError instanceof Error ? nextError.message : "Overlay konnte nicht gespeichert werden.");
    } finally {
      setBusy(false);
    }
  };

  const generateVideo = async () => {
    if (!media || media.kind !== "video" || options.background !== "photo") {
      return generateImage();
    }
    if (!("MediaRecorder" in window)) {
      throw new Error("Dein Browser kann Videos noch nicht direkt verarbeiten.");
    }
    await waitForFonts();
    const { canvas, context } = createCanvas();
    const source = document.createElement("video");
    source.src = media.url;
    source.preload = "auto";
    source.playsInline = true;
    source.muted = true;
    await new Promise<void>((resolve, reject) => {
      source.onloadeddata = () => resolve();
      source.onerror = () => reject(new Error("Das Video konnte nicht geladen werden."));
    });
    const outputStream = canvas.captureStream(30);
    const capturable = source as HTMLVideoElement & {
      captureStream?: () => MediaStream;
      webkitCaptureStream?: () => MediaStream;
    };
    const sourceStream = capturable.captureStream?.() ?? capturable.webkitCaptureStream?.();
    const audioTracks = sourceStream?.getAudioTracks() ?? [];
    audioTracks.forEach((track) => outputStream.addTrack(track));
    const mimeType = [
      "video/mp4;codecs=avc1.42E01E",
      "video/mp4",
      "video/webm;codecs=vp9",
      "video/webm",
    ].find((type) => MediaRecorder.isTypeSupported(type));
    const recorder = new MediaRecorder(outputStream, {
      ...(mimeType ? { mimeType } : {}),
      videoBitsPerSecond: 24_000_000,
      audioBitsPerSecond: 256_000,
    });
    const chunks: Blob[] = [];
    const stopped = new Promise<Blob>((resolve, reject) => {
      recorder.ondataavailable = (event) => {
        if (event.data.size) chunks.push(event.data);
      };
      recorder.onerror = () => reject(new Error("Die Video-Verarbeitung wurde abgebrochen."));
      recorder.onstop = () => resolve(new Blob(chunks, { type: recorder.mimeType || "video/webm" }));
    });
    source.currentTime = 0;
    drawScene(context, source);
    recorder.start(250);
    await source.play();
    const maxDuration = Math.min(Number.isFinite(source.duration) ? source.duration : 15, 15);
    await new Promise<void>((resolve) => {
      const drawFrame = () => {
        drawScene(context, source);
        if (source.ended || source.currentTime >= maxDuration) {
          source.pause();
          if (recorder.state !== "inactive") recorder.stop();
          resolve();
          return;
        }
        window.requestAnimationFrame(drawFrame);
      };
      window.requestAnimationFrame(drawFrame);
    });
    const blob = await stopped;
    const next = storeRendered(blob, "video", blob.type.includes("mp4") ? "mp4" : "webm", audioTracks.length > 0);
    sourceStream?.getTracks().forEach((track) => track.stop());
    outputStream.getTracks().forEach((track) => track.stop());
    return next;
  };

  const generate = async () => {
    if (options.background === "photo" && !media) {
      setError("Für den Foto-Hintergrund bitte zuerst ein Bild wählen.");
      openMediaPicker();
      return null;
    }
    setBusy(true);
    setError("");
    try {
      if (options.background === "photo" && media?.kind === "video") return await generateVideo();
      return await generateImage();
    } catch (nextError) {
      setError(nextError instanceof Error ? nextError.message : "Story konnte nicht erstellt werden.");
      return null;
    } finally {
      setBusy(false);
    }
  };

  const share = async () => {
    const current = rendered ?? (await generate());
    if (!current) return;
    const file = new File(
      [current.blob],
      `asas-tag-${cycleDay}.${current.extension}`,
      { type: current.blob.type },
    );
    if (typeof navigator.share === "function" && navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: `ASAS · Tag ${cycleDay}` });
      return;
    }
    const download = document.createElement("a");
    download.href = current.url;
    download.download = `asas-tag-${cycleDay}.${current.extension}`;
    document.body.append(download);
    download.click();
    download.remove();
  };

  return (
    <div className="story-layer" role="dialog" aria-modal="true" aria-label="ASAS Story Studio">
      <section className="story-studio-v2">
        <header className="story-studio-header">
          <div>
            <span>SHARE</span>
            <h2>Performance-Poster</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Story Studio schließen">×</button>
        </header>

        <div className="story-layout-picker" aria-label="Share-Design wählen">
          {LAYOUTS.map((item) => (
            <button
              type="button"
              className={layout === item.id ? "active" : ""}
              key={item.id}
              onClick={() => selectLayout(item.id)}
            >
              <strong>{item.label}</strong>
              <span>{item.meta}</span>
            </button>
          ))}
        </div>

        <div
          className={[
            "story-stage",
            options.background === "photo" && !media ? "is-photo-empty" : "",
          ].filter(Boolean).join(" ")}
          onClick={() => {
            if (options.background === "photo" && !media) openMediaPicker();
          }}
        >
          <canvas ref={canvasRef} width={CANVAS_WIDTH} height={CANVAS_HEIGHT} />
          {media?.kind === "image" && (
            // Local object URL selected by the user; Next image optimization is not applicable.
            // eslint-disable-next-line @next/next/no-img-element
            <img
              className="story-hidden-media"
              ref={imageRef}
              src={media.url}
              alt=""
              onLoad={() => setMediaReady((value) => value + 1)}
            />
          )}
          {media?.kind === "video" && (
            <video
              className="story-hidden-media"
              ref={videoRef}
              src={media.url}
              autoPlay
              loop
              muted
              playsInline
              onLoadedData={() => setMediaReady((value) => value + 1)}
            />
          )}
          {options.background === "photo" && media && (
            <div
              className="story-overlay-editor enabled"
              style={{ left: "50%", top: "50%", width: "88%" }}
              role="group"
              aria-label="Bild verschieben"
              onPointerDown={beginMediaDrag}
              onPointerMove={moveMediaDrag}
              onPointerUp={endMediaDrag}
              onPointerCancel={endMediaDrag}
            >
              <span>BILD</span>
            </div>
          )}
        </div>

        <div className="story-controls-panel">
          <div className="story-toggle-grid">
            <button
              type="button"
              className={!options.showFocusDetails ? "active" : ""}
              onClick={() => toggle("showFocusDetails", false)}
            >
              Fokusdetails aus
            </button>
            <button
              type="button"
              className={options.showFocusDetails ? "active" : ""}
              onClick={() => toggle("showFocusDetails", true)}
            >
              Fokusdetails anzeigen
            </button>
          </div>

          <div className="story-toggle-grid four">
            <button
              type="button"
              className={options.showStreak ? "active" : ""}
              onClick={() => toggle("showStreak", !options.showStreak)}
            >
              Streak
            </button>
            <button
              type="button"
              className={options.showUsername ? "active" : ""}
              disabled={!username}
              title={username ? undefined : "Kein Benutzername hinterlegt"}
              onClick={() => toggle("showUsername", !options.showUsername)}
            >
              Benutzername
            </button>
            <button
              type="button"
              className={options.background === "dark" ? "active" : ""}
              onClick={() => setBackground("dark")}
            >
              ASAS Schwarz
            </button>
            <button
              type="button"
              className={options.background === "photo" ? "active" : ""}
              onClick={() => setBackground("photo")}
            >
              Eigenes Foto
            </button>
          </div>

          <label className="story-source-button compact">
            <span>{media ? "Foto oder Video ändern" : "Foto oder Video laden"}</span>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,video/*"
              onChange={(event) => {
                loadMedia(event.target.files?.[0]);
                event.target.value = "";
              }}
            />
          </label>
        </div>

        <div className="story-export-actions">
          <button
            type="button"
            className="story-export-button"
            disabled={busy || (options.background === "photo" && !media)}
            onClick={() => void generate()}
          >
            {busy
              ? "Wird erstellt …"
              : media?.kind === "video" && options.background === "photo"
                ? "Story-Video erstellen"
                : "Exportieren"}
          </button>
          <button
            type="button"
            className="story-overlay-export-button"
            disabled={busy}
            onClick={() => void saveTransparentOverlay()}
          >
            Nur Overlay als transparente PNG speichern
          </button>
          {canShareFiles && (
            <button
              type="button"
              className="story-overlay-export-button"
              disabled={busy || (options.background === "photo" && !media)}
              onClick={() => void share()}
            >
              Teilen
            </button>
          )}
        </div>

        <p className="story-privacy">
          Standard: keine Fokusnamen. Eigenständige Performance-Poster, kein Dashboard-Screenshot.
        </p>
        {error && <p className="share-error" role="alert">{error}</p>}

        {rendered && (
          <div className="rendered-share story-rendered-result">
            {rendered.kind === "video" ? (
              <video src={rendered.url} controls playsInline aria-label="Fertiges ASAS Story-Video" />
            ) : (
              // Canvas output is a temporary local Blob URL.
              // eslint-disable-next-line @next/next/no-img-element
              <img src={rendered.url} alt="Fertiges ASAS Story-Bild" />
            )}
            <div>
              <a download={`asas-tag-${cycleDay}.${rendered.extension}`} href={rendered.url}>
                Auf Gerät speichern
              </a>
              {canShareFiles && (
                <button type="button" onClick={() => void share()}>
                  Teilen
                </button>
              )}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
