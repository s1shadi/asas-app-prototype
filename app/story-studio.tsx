"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";

type DailyCheck = {
  day: string;
  status: "submitted" | "missed";
  answers: boolean[];
  completed: number;
  score: number;
  submittedAt: string | null;
};

type StoryLayout = "trajectory" | "today" | "rhythm";

type Placement = {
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

const CANVAS_WIDTH = 1080;
const CANVAS_HEIGHT = 1920;
const DEFAULT_PLACEMENT: Placement = { x: 0.5, y: 0.64, scale: 0.88 };

const LAYOUTS: Array<{
  id: StoryLayout;
  label: string;
  meta: string;
}> = [
  { id: "trajectory", label: "Daily Score", meta: "Heute" },
  { id: "today", label: "Rank Drop", meta: "Status" },
  { id: "rhythm", label: "Mirror Result", meta: "30 Tage" },
];

const resultForScore = (score: number) => {
  if (score >= 100) return "Vollständige Umsetzung";
  if (score >= 75) return "Gute Umsetzung";
  if (score >= 35) return "Schlechte Umsetzung";
  return "Stillstand";
};

const scoreColor = (score: number) => {
  if (score >= 100) return "#f2f4f7";
  if (score >= 75) return "#a7e8c6";
  if (score >= 35) return "#f2c57c";
  return "#eb8f8f";
};

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

const average = (values: number[]) =>
  values.length
    ? Math.round(values.reduce((total, value) => total + value, 0) / values.length)
    : 0;

const addDays = (day: string, amount: number) => {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
};

const roundedRect = (
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
) => {
  context.beginPath();
  context.roundRect(x, y, width, height, radius);
};

const drawCover = (
  context: CanvasRenderingContext2D,
  source?: HTMLImageElement | HTMLVideoElement | null,
) => {
  context.fillStyle = "#07080a";
  context.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
  if (!source) return;

  const sourceWidth =
    source instanceof HTMLVideoElement ? source.videoWidth : source.naturalWidth;
  const sourceHeight =
    source instanceof HTMLVideoElement ? source.videoHeight : source.naturalHeight;
  if (!sourceWidth || !sourceHeight) return;

  const scale = Math.max(CANVAS_WIDTH / sourceWidth, CANVAS_HEIGHT / sourceHeight);
  const width = sourceWidth * scale;
  const height = sourceHeight * scale;
  context.drawImage(
    source,
    (CANVAS_WIDTH - width) / 2,
    (CANVAS_HEIGHT - height) / 2,
    width,
    height,
  );

  context.fillStyle = "rgba(3, 4, 6, .28)";
  context.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
};

const overlayHeight = (layout: StoryLayout) =>
  layout === "today" ? 620 : layout === "rhythm" ? 700 : 740;

export function StoryStudio({
  check,
  checks,
  cycleDay,
  cycleStartDay,
  streak,
  username,
  onClose,
}: StoryStudioProps) {
  const [layout, setLayout] = useState<StoryLayout>("trajectory");
  const [placement, setPlacement] = useState<Placement>(DEFAULT_PLACEMENT);
  const [media, setMedia] = useState<MediaState | null>(null);
  const [rendered, setRendered] = useState<RenderedState | null>(null);
  const [overlayDownload, setOverlayDownload] = useState<{
    filename: string;
    url: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [mediaReady, setMediaReady] = useState(0);
  const [logoReady, setLogoReady] = useState(0);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imageRef = useRef<HTMLImageElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const wordmarkRef = useRef<HTMLImageElement | null>(null);
  const dragRef = useRef<{
    kind: "move" | "resize";
    pointerId: number;
    startX: number;
    startY: number;
    placement: Placement;
  } | null>(null);

  const submittedChecks = useMemo(
    () => checks.filter((item) => item.status === "submitted").slice().sort((a, b) => a.day.localeCompare(b.day)),
    [checks],
  );
  const sevenDayChecks = useMemo(() => submittedChecks.slice(-7), [submittedChecks]);
  const sevenDayScores = useMemo(
    () => sevenDayChecks.map((item) => item.score),
    [sevenDayChecks],
  );
  const checksByDay = useMemo(
    () => new Map(checks.map((item) => [item.day, item])),
    [checks],
  );
  const fullDays = useMemo(
    () => submittedChecks.filter((item) => item.score === 100).length,
    [submittedChecks],
  );
  const trend = sevenDayScores.length > 1
    ? sevenDayScores.at(-1)! - sevenDayScores[0]
    : 0;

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

  useEffect(
    () => () => {
      if (overlayDownload) URL.revokeObjectURL(overlayDownload.url);
    },
    [overlayDownload],
  );

  const drawWordmark = useCallback(
    (context: CanvasRenderingContext2D, x: number, y: number, width = 220) => {
      const wordmark = wordmarkRef.current;
      if (wordmark?.naturalWidth) {
        const height = width * (wordmark.naturalHeight / wordmark.naturalWidth);
        context.drawImage(wordmark, x, y, width, height);
        return;
      }
      context.fillStyle = "#f4f5f7";
      context.font = "800 54px Arial, sans-serif";
      context.fillText("ASAS", x, y + 52);
    },
    [],
  );

  const drawCardBase = useCallback(
    () => {
      const width = 900 * placement.scale;
      const height = overlayHeight(layout) * placement.scale;
      const rawX = placement.x * CANVAS_WIDTH - width / 2;
      const rawY = placement.y * CANVAS_HEIGHT - height / 2;
      const x = clamp(rawX, 34, CANVAS_WIDTH - width - 34);
      const y = clamp(rawY, 80, CANVAS_HEIGHT - height - 80);
      return { height, width, x, y, scale: placement.scale };
    },
    [layout, placement],
  );

  const drawHeader = useCallback(
    (
      context: CanvasRenderingContext2D,
      box: { x: number; y: number; width: number; scale: number },
      label: string,
    ) => {
      const inset = 48 * box.scale;
      drawWordmark(context, box.x + inset, box.y + 42 * box.scale, 196 * box.scale);
      context.textAlign = "right";
      context.fillStyle = "rgba(244, 248, 255, .72)";
      context.font = `${600 * box.scale} ${24 * box.scale}px Arial, sans-serif`;
      context.fillText(label, box.x + box.width - inset, box.y + 78 * box.scale);
      context.textAlign = "left";
      const lineY = box.y + 116 * box.scale;
      context.beginPath();
      context.moveTo(box.x + inset, lineY);
      context.lineTo(box.x + box.width - inset, lineY);
      context.strokeStyle = "rgba(255, 255, 255, .34)";
      context.lineWidth = 2 * box.scale;
      context.stroke();
      if (username) {
        context.fillStyle = "rgba(244, 245, 247, .45)";
        context.font = `${500 * box.scale} ${22 * box.scale}px Arial, sans-serif`;
        context.fillText(`@${username}`, box.x + inset, box.y + 154 * box.scale);
      }
    },
    [drawWordmark, username],
  );

  const drawTrajectory = useCallback(
    (context: CanvasRenderingContext2D) => {
      const box = drawCardBase();
      const scale = box.scale;
      const inset = 48 * scale;
      drawHeader(context, box, `TAG ${String(cycleDay).padStart(2, "0")} / 30`);

      context.fillStyle = "#f8faff";
      context.font = `${800 * scale} ${112 * scale}px Arial, sans-serif`;
      context.fillText(String(check.score), box.x + inset, box.y + 300 * scale);
      context.fillStyle = "rgba(230, 237, 255, .76)";
      context.font = `${700 * scale} ${28 * scale}px Arial, sans-serif`;
      context.fillText("DAILY SCORE  /  100", box.x + inset + 6 * scale, box.y + 344 * scale);
      context.textAlign = "right";
      context.font = `${700 * scale} ${28 * scale}px Arial, sans-serif`;
      context.fillText(resultForScore(check.score).toUpperCase(), box.x + box.width - inset, box.y + 342 * scale);
      context.textAlign = "left";

      const chartX = box.x + inset;
      const chartY = box.y + 420 * scale;
      const chartWidth = box.width - inset * 2;
      const chartHeight = 170 * scale;
      const scores = sevenDayScores.length ? sevenDayScores : [0];

      context.strokeStyle = "rgba(255, 255, 255, .1)";
      context.lineWidth = 2 * scale;
      [0, 50, 100].forEach((value) => {
        const y = chartY + chartHeight - (value / 100) * chartHeight;
        context.beginPath();
        context.moveTo(chartX, y);
        context.lineTo(chartX + chartWidth, y);
        context.stroke();
      });

      const points = scores.map((score, index) => ({
        x: scores.length === 1
          ? chartX
          : chartX + (index / (scores.length - 1)) * chartWidth,
        y: chartY + chartHeight - (score / 100) * chartHeight,
      }));
      context.beginPath();
      points.forEach((point, index) => {
        if (index === 0) context.moveTo(point.x, point.y);
        else context.lineTo(point.x, point.y);
      });
      context.strokeStyle = "#f3f5f7";
      context.lineCap = "round";
      context.lineJoin = "round";
      context.lineWidth = 9 * scale;
      context.stroke();
      const latestPoint = points.at(-1)!;
      context.beginPath();
      context.arc(latestPoint.x, latestPoint.y, 12 * scale, 0, Math.PI * 2);
      context.fillStyle = scoreColor(check.score);
      context.fill();

      const metricY = box.y + 660 * scale;
      const metrics = [
        ["7-TAGE-SCHNITT", `${average(sevenDayScores)}%`],
        ["TREND", `${trend >= 0 ? "+" : ""}${trend}`],
        ["STREAK", `${streak} TAGE`],
      ];
      metrics.forEach(([label, value], index) => {
        const x = box.x + inset + index * ((box.width - inset * 2) / 3);
        context.fillStyle = "rgba(244, 245, 247, .48)";
        context.font = `${700 * scale} ${19 * scale}px Arial, sans-serif`;
        context.fillText(label, x, metricY);
        context.fillStyle = "#f5f6f8";
        context.font = `${750 * scale} ${34 * scale}px Arial, sans-serif`;
        context.fillText(value, x, metricY + 48 * scale);
      });
    },
    [check.score, cycleDay, drawCardBase, drawHeader, sevenDayScores, streak, trend],
  );

  const drawToday = useCallback(
    (context: CanvasRenderingContext2D) => {
      const box = drawCardBase();
      const scale = box.scale;
      const inset = 48 * scale;
      drawHeader(context, box, `HEUTE · TAG ${String(cycleDay).padStart(2, "0")}`);

      const ringX = box.x + 164 * scale;
      const ringY = box.y + 330 * scale;
      context.beginPath();
      context.arc(ringX, ringY, 105 * scale, -Math.PI / 2, Math.PI * 1.5);
      context.strokeStyle = "rgba(255, 255, 255, .11)";
      context.lineWidth = 22 * scale;
      context.stroke();
      context.beginPath();
      context.arc(
        ringX,
        ringY,
        105 * scale,
        -Math.PI / 2,
        -Math.PI / 2 + Math.PI * 2 * (check.score / 100),
      );
      context.strokeStyle = scoreColor(check.score);
      context.lineCap = "round";
      context.stroke();
      context.textAlign = "center";
      context.fillStyle = "#f5f6f8";
      context.font = `${780 * scale} ${62 * scale}px Arial, sans-serif`;
      context.fillText(`${check.score}%`, ringX, ringY + 20 * scale);
      context.textAlign = "left";

      context.fillStyle = "#f8faff";
      context.font = `${800 * scale} ${56 * scale}px Arial, sans-serif`;
      context.fillText("RANK DROP", box.x + 320 * scale, box.y + 285 * scale);
      context.fillStyle = "rgba(244, 245, 247, .5)";
      context.font = `${550 * scale} ${25 * scale}px Arial, sans-serif`;
      context.fillText(
        `TAG ${String(cycleDay).padStart(2, "0")} · ${check.completed}/3 LINIEN`,
        box.x + 320 * scale,
        box.y + 330 * scale,
      );

      const rowY = box.y + 500 * scale;
      check.answers.slice(0, 3).forEach((answer, index) => {
        const x = box.x + inset + index * ((box.width - inset * 2) / 3);
        context.fillStyle = answer ? "#a7e8c6" : "#eb8f8f";
        context.font = `${760 * scale} ${24 * scale}px Arial, sans-serif`;
        context.fillText(`0${index + 1}  ${answer ? "GEHALTEN" : "OFFEN"}`, x + 20 * scale, rowY + 53 * scale);
      });
    },
    [check, cycleDay, drawCardBase, drawHeader],
  );

  const drawRhythm = useCallback(
    (context: CanvasRenderingContext2D) => {
      const box = drawCardBase();
      const scale = box.scale;
      const inset = 48 * scale;
      drawHeader(context, box, `ZYKLUS · TAG ${String(cycleDay).padStart(2, "0")}`);

      context.fillStyle = "#f8faff";
      context.font = `${800 * scale} ${62 * scale}px Arial, sans-serif`;
      context.fillText("MIRROR RESULT", box.x + inset, box.y + 230 * scale);
      context.fillStyle = "rgba(231, 238, 255, .62)";
      context.font = `${650 * scale} ${24 * scale}px Arial, sans-serif`;
      context.fillText(`${average(submittedChecks.map((item) => item.score))}% GESAMTUMSETZUNG`, box.x + inset, box.y + 275 * scale);

      const columns = 10;
      const gap = 12 * scale;
      const cell = (box.width - inset * 2 - gap * (columns - 1)) / columns;
      const gridY = box.y + 340 * scale;
      Array.from({ length: 30 }, (_, index) => {
        const day = addDays(cycleStartDay, index);
        const item = checksByDay.get(day);
        const x = box.x + inset + (index % columns) * (cell + gap);
        const y = gridY + Math.floor(index / columns) * (cell + gap);
        roundedRect(context, x, y, cell, cell, 13 * scale);
        context.fillStyle = item
          ? item.status === "missed"
            ? "rgba(235, 143, 143, .34)"
            : `${scoreColor(item.score)}b8`
          : "rgba(255, 255, 255, .08)";
        context.fill();
        context.fillStyle = item ? "#08090b" : "rgba(244, 245, 247, .35)";
        context.textAlign = "center";
        context.font = `${700 * scale} ${18 * scale}px Arial, sans-serif`;
        context.fillText(String(index + 1), x + cell / 2, y + cell * 0.66);
      });
      context.textAlign = "left";

      const metrics = [
        ["CHECKS", String(submittedChecks.length)],
        ["VOLLE TAGE", String(fullDays)],
        ["STREAK", String(streak)],
      ];
      const metricY = box.y + 650 * scale;
      metrics.forEach(([label, value], index) => {
        const x = box.x + inset + index * ((box.width - inset * 2) / 3);
        context.fillStyle = "#f5f6f8";
        context.font = `${760 * scale} ${37 * scale}px Arial, sans-serif`;
        context.fillText(value, x, metricY);
        context.fillStyle = "rgba(244, 245, 247, .45)";
        context.font = `${700 * scale} ${18 * scale}px Arial, sans-serif`;
        context.fillText(label, x, metricY + 34 * scale);
      });
    },
    [checksByDay, cycleDay, cycleStartDay, drawCardBase, drawHeader, fullDays, streak, submittedChecks],
  );

  const drawScene = useCallback(
    (
      context: CanvasRenderingContext2D,
      source?: HTMLImageElement | HTMLVideoElement | null,
    ) => {
      context.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
      drawCover(context, source);
      if (!media) {
        context.fillStyle = "#101216";
        context.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
      }
      if (layout === "trajectory") drawTrajectory(context);
      else if (layout === "today") drawToday(context);
      else drawRhythm(context);
    },
    [drawRhythm, drawToday, drawTrajectory, layout, media],
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;

    let frame = 0;
    const draw = () => {
      const source = media?.kind === "video" ? videoRef.current : media?.kind === "image" ? imageRef.current : null;
      drawScene(context, source);
      if (media?.kind === "video") frame = window.requestAnimationFrame(draw);
    };
    draw();
    return () => window.cancelAnimationFrame(frame);
  }, [drawScene, logoReady, media, mediaReady]);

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
    if (kind === "video" && file.size > 150 * 1024 * 1024) {
      setError("Das Video darf im Prototyp maximal 150 MB groß sein.");
      return;
    }
    if (media) URL.revokeObjectURL(media.url);
    if (rendered) URL.revokeObjectURL(rendered.url);
    setRendered(null);
    setError("");
    setMedia({ file, kind, url: URL.createObjectURL(file) });
  };

  const beginPointerAction = (
    event: ReactPointerEvent<HTMLElement>,
    kind: "move" | "resize",
  ) => {
    if (!media) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      kind,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      placement,
    };
  };

  const movePointer = (event: ReactPointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const stage = event.currentTarget.closest(".story-stage")?.getBoundingClientRect();
    if (!stage) return;
    const deltaX = event.clientX - drag.startX;
    const deltaY = event.clientY - drag.startY;
    if (drag.kind === "move") {
      setPlacement({
        ...drag.placement,
        x: clamp(drag.placement.x + deltaX / stage.width, 0.12, 0.88),
        y: clamp(drag.placement.y + deltaY / stage.height, 0.14, 0.86),
      });
    } else {
      const delta = (deltaX + deltaY * 0.4) / stage.width;
      setPlacement({
        ...drag.placement,
        scale: clamp(drag.placement.scale + delta, 0.58, 1.12),
      });
    }
  };

  const endPointerAction = (event: ReactPointerEvent<HTMLElement>) => {
    if (dragRef.current?.pointerId === event.pointerId) dragRef.current = null;
  };

  const moveWithKeyboard = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 0.03 : 0.012;
    if (!["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key)) return;
    event.preventDefault();
    setPlacement((current) => ({
      ...current,
      x: clamp(current.x + (event.key === "ArrowLeft" ? -step : event.key === "ArrowRight" ? step : 0), 0.12, 0.88),
      y: clamp(current.y + (event.key === "ArrowUp" ? -step : event.key === "ArrowDown" ? step : 0), 0.14, 0.86),
    }));
  };

  const createCanvas = () => {
    const canvas = document.createElement("canvas");
    canvas.width = CANVAS_WIDTH;
    canvas.height = CANVAS_HEIGHT;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas wird auf diesem Gerät nicht unterstützt.");
    return { canvas, context };
  };

  const storeRendered = (
    blob: Blob,
    kind: "image" | "video",
    extension: string,
    audioIncluded: boolean,
  ) => {
    if (rendered) URL.revokeObjectURL(rendered.url);
    setRendered({
      audioIncluded,
      blob,
      extension,
      kind,
      url: URL.createObjectURL(blob),
    });
  };

  const generateImage = async () => {
    const { canvas, context } = createCanvas();
    drawScene(context, imageRef.current);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/png", 0.96),
    );
    if (!blob) throw new Error("Das Story-Bild konnte nicht erstellt werden.");
    storeRendered(blob, "image", "png", false);
  };

  const generateVideo = async () => {
    if (!media || media.kind !== "video") return;
    if (!("MediaRecorder" in window)) {
      throw new Error("Dein Browser kann Videos noch nicht direkt verarbeiten.");
    }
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
    const extension = blob.type.includes("mp4") ? "mp4" : "webm";
    storeRendered(blob, "video", extension, audioTracks.length > 0);
    sourceStream?.getTracks().forEach((track) => track.stop());
    outputStream.getTracks().forEach((track) => track.stop());
  };

  const generate = async () => {
    if (!media) return;
    setBusy(true);
    setError("");
    try {
      if (media.kind === "video") await generateVideo();
      else await generateImage();
    } catch (nextError) {
      setError(nextError instanceof Error ? nextError.message : "Story konnte nicht erstellt werden.");
    } finally {
      setBusy(false);
    }
  };

  const saveTransparentOverlay = async () => {
    setBusy(true);
    setError("");
    try {
      const { canvas, context } = createCanvas();
      context.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
      if (layout === "trajectory") drawTrajectory(context);
      else if (layout === "today") drawToday(context);
      else drawRhythm(context);
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/png", 1),
      );
      if (!blob) throw new Error("Das transparente Overlay konnte nicht erstellt werden.");
      if (overlayDownload) URL.revokeObjectURL(overlayDownload.url);
      const url = URL.createObjectURL(blob);
      const filename = `asas-overlay-tag-${cycleDay}.png`;
      setOverlayDownload({ filename, url });
      const download = document.createElement("a");
      download.href = url;
      download.download = filename;
      document.body.append(download);
      download.click();
      download.remove();
    } catch (nextError) {
      setError(nextError instanceof Error ? nextError.message : "Overlay konnte nicht gespeichert werden.");
    } finally {
      setBusy(false);
    }
  };

  const share = async () => {
    if (!rendered) return;
    const file = new File(
      [rendered.blob],
      `asas-tag-${cycleDay}.${rendered.extension}`,
      { type: rendered.blob.type },
    );
    if (
      typeof navigator.share === "function" &&
      navigator.canShare?.({ files: [file] })
    ) {
      await navigator.share({ files: [file], title: `ASAS · Tag ${cycleDay}` });
    }
  };

  return (
    <div className="story-layer" role="dialog" aria-modal="true" aria-label="ASAS Story Studio">
      <section className="story-studio-v2">
        <header className="story-studio-header">
          <div>
            <span>SHARE STUDIO</span>
            <h2>Mach deinen Fortschritt sichtbar.</h2>
          </div>
          <button onClick={onClose} aria-label="Story Studio schließen">×</button>
        </header>

        <label className="story-source-button">
          <span>{media ? "Medium ändern" : "Bild oder Video wählen"}</span>
          <small>{media ? media.file.name : "Foto oder Clip bis 15 Sekunden"}</small>
          <input
            type="file"
            accept="image/*,video/*"
            onChange={(event) => loadMedia(event.target.files?.[0])}
          />
        </label>

        <div className="story-layout-picker" aria-label="Story-Layout wählen">
          {LAYOUTS.map((item) => (
            <button
              className={layout === item.id ? "active" : ""}
              key={item.id}
              onClick={() => setLayout(item.id)}
            >
              <i aria-hidden="true" />
              <strong>{item.label}</strong>
              <span>{item.meta}</span>
            </button>
          ))}
        </div>

        <div className="story-stage">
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
          <div
            className={`story-overlay-editor ${media ? "enabled" : ""}`}
            style={{
              left: `${placement.x * 100}%`,
              top: `${placement.y * 100}%`,
              width: `${78 * placement.scale}%`,
            }}
            role="group"
            aria-label="Statistik frei verschieben"
            tabIndex={media ? 0 : -1}
            onKeyDown={moveWithKeyboard}
            onPointerDown={(event) => beginPointerAction(event, "move")}
            onPointerMove={movePointer}
            onPointerUp={endPointerAction}
            onPointerCancel={endPointerAction}
          >
            <span>VERSCHIEBEN</span>
            <button
              className="story-resize-handle"
              aria-label="Statistik vergrößern oder verkleinern"
              onPointerDown={(event) => {
                event.stopPropagation();
                beginPointerAction(event, "resize");
              }}
              onPointerMove={movePointer}
              onPointerUp={endPointerAction}
              onPointerCancel={endPointerAction}
            >
              ↘
            </button>
          </div>
        </div>

        <div className="story-editor-controls">
          <label>
            <span>GRÖSSE</span>
            <input
              type="range"
              min="58"
              max="112"
              value={Math.round(placement.scale * 100)}
              onChange={(event) => setPlacement((current) => ({
                ...current,
                scale: Number(event.target.value) / 100,
              }))}
            />
          </label>
          <button onClick={() => setPlacement(DEFAULT_PLACEMENT)}>Zurücksetzen</button>
        </div>

        <div className="story-export-actions">
          <button className="story-export-button" disabled={!media || busy} onClick={generate}>
            {busy
              ? "Wird erstellt …"
              : media?.kind === "video"
                ? "Story-Video erstellen"
                : "Story-Bild erstellen"}
          </button>
          <button className="story-overlay-export-button" disabled={busy} onClick={saveTransparentOverlay}>
            Overlay als PNG speichern
          </button>
          {overlayDownload && (
            <a className="story-overlay-ready" href={overlayDownload.url} download={overlayDownload.filename}>
              Transparentes PNG erneut laden
            </a>
          )}
        </div>
        <p className="story-privacy">Transparente Overlays. Keine Boxen. Fokusnamen bleiben privat.</p>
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
