/**
 * Camera Utility module for WebRTC stream management, video frame snapshot capturing,
 * front/back camera facing mode switching, and MP4/WebM Live Photo snippet recording.
 */

export const startCameraStream = async (facingMode: "user" | "environment" = "user"): Promise<MediaStream> => {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    throw new Error("Kamera tidak didukung pada peramban ini.");
  }

  try {
    return await navigator.mediaDevices.getUserMedia({
      video: {
        width: { ideal: 1280 },
        height: { ideal: 720 },
        facingMode: facingMode,
      },
      audio: false,
    });
  } catch (err: unknown) {
    console.warn("Retrying camera stream initialization with default constraints...", err);
    try {
      return await navigator.mediaDevices.getUserMedia({
        video: { facingMode: facingMode },
        audio: false,
      });
    } catch (fallbackErr: unknown) {
      if (fallbackErr instanceof Error) {
        if (fallbackErr.name === "NotReadableError") {
          throw new Error("Kamera sedang digunakan oleh aplikasi lain (Zoom, OBS, Discord, atau tab browser lain). Silakan tutup aplikasi tersebut dan coba lagi.");
        } else if (fallbackErr.name === "NotAllowedError" || fallbackErr.name === "PermissionDeniedError") {
          throw new Error("Akses kamera ditolak. Silakan berikan izin kamera pada browser Anda.");
        } else if (fallbackErr.name === "NotFoundError" || fallbackErr.name === "DevicesNotFoundError") {
          throw new Error("Perangkat kamera tidak ditemukan pada perangkat Anda.");
        }
      }
      throw new Error("Gagal menghubungkan ke kamera hardware. Pastikan kamera terhubung.");
    }
  }
};

export const stopCameraStream = (stream: MediaStream | null): void => {
  if (stream) {
    stream.getTracks().forEach((track) => {
      track.stop();
      try {
        stream.removeTrack(track);
      } catch (e) {}
    });
  }
};

/**
 * Revoke object URL to free up browser video decoder memory (especially on iOS Safari).
 */
export const revokeBlobUrl = (url?: string): void => {
  if (url && url.startsWith("blob:")) {
    try {
      URL.revokeObjectURL(url);
    } catch (e) {}
  }
};

/**
 * Capture high-resolution un-mirrored snapshot from active WebRTC video element.
 * Text on clothing and faces read correctly non-flipped.
 */
export const captureCanvasSnapshot = (
  videoEl: HTMLVideoElement,
  mirror: boolean = false,
  arCanvasEl?: HTMLCanvasElement | null,
  filters?: { brightness?: number; contrast?: number; beautyGlow?: number; cssFilter?: string },
  remoteVideoEl?: HTMLVideoElement | null
): string => {
  const width = videoEl.videoWidth || 1280;
  const height = videoEl.videoHeight || 720;

  // STEP 1: Always capture raw HTMLVideoElement with ctx.filter = "none" into an sRGB canvas first!
  // This prevents the well-known macOS Chrome/Safari Skia bug where applying ctx.filter directly
  // on drawImage(HTMLVideoElement) double-gamma-encodes YUV frames and crushes faces to pitch black.
  const rawCanvas = document.createElement("canvas");
  rawCanvas.width = width;
  rawCanvas.height = height;
  const rawCtx = rawCanvas.getContext("2d");
  if (!rawCtx) return "";
  rawCtx.filter = "none";

  const drawCoverVideo = (
    targetCtx: CanvasRenderingContext2D,
    vid: HTMLVideoElement,
    dx: number,
    dy: number,
    dw: number,
    dh: number,
    flipX: boolean
  ) => {
    const svw = vid.videoWidth || dw;
    const svh = vid.videoHeight || dh;
    const srcRatio = svw / svh;
    const dstRatio = dw / dh;
    let sx = 0, sy = 0, sw = svw, sh = svh;
    if (srcRatio > dstRatio) {
      sw = svh * dstRatio;
      sx = (svw - sw) / 2;
    } else {
      sh = svw / dstRatio;
      sy = (svh - sh) / 2;
    }
    targetCtx.save();
    targetCtx.beginPath();
    targetCtx.rect(dx, dy, dw, dh);
    targetCtx.clip();
    if (flipX) {
      targetCtx.translate(dx + dw, dy);
      targetCtx.scale(-1, 1);
      targetCtx.drawImage(vid, sx, sy, sw, sh, 0, 0, dw, dh);
    } else {
      targetCtx.drawImage(vid, sx, sy, sw, sh, dx, dy, dw, dh);
    }
    targetCtx.restore();
  };

  if (remoteVideoEl && remoteVideoEl.readyState >= 2) {
    // LDR SPLIT-SCREEN COMPOSITE: Left Half = Local, Right Half = Remote (aspect-preserved cover crop)
    const halfW = width / 2;
    drawCoverVideo(rawCtx, videoEl, 0, 0, halfW, height, mirror);
    drawCoverVideo(rawCtx, remoteVideoEl, halfW, 0, halfW, height, false);

    // Subtle pink divider line
    rawCtx.save();
    rawCtx.strokeStyle = "rgba(232, 77, 145, 0.85)";
    rawCtx.lineWidth = 3;
    rawCtx.beginPath();
    rawCtx.moveTo(halfW, 0);
    rawCtx.lineTo(halfW, height);
    rawCtx.stroke();
    rawCtx.restore();
  } else {
    // Standard Single Camera Stream
    rawCtx.save();
    if (mirror) {
      rawCtx.translate(width, 0);
      rawCtx.scale(-1, 1);
    }
    rawCtx.drawImage(videoEl, 0, 0, width, height);
    rawCtx.restore();
  }

  // STEP 2: Only apply CSS filters on the already-converted sRGB canvas when actually non-neutral
  const b = filters?.brightness ?? 100;
  const c = filters?.contrast ?? 100;
  const extra = filters?.cssFilter?.trim() || "";
  const needsFilter = b !== 100 || c !== 100 || extra.length > 0;

  let finalCanvas = rawCanvas;
  if (needsFilter) {
    const filteredCanvas = document.createElement("canvas");
    filteredCanvas.width = width;
    filteredCanvas.height = height;
    const fCtx = filteredCanvas.getContext("2d");
    if (fCtx) {
      const parts: string[] = [];
      if (b !== 100) parts.push(`brightness(${b}%)`);
      if (c !== 100) parts.push(`contrast(${c}%)`);
      if (extra) parts.push(extra);
      fCtx.filter = parts.join(" ");
      fCtx.drawImage(rawCanvas, 0, 0, width, height);
      fCtx.filter = "none";
      finalCanvas = filteredCanvas;
    }
  }

  if (arCanvasEl) {
    const outCtx = finalCanvas.getContext("2d");
    if (outCtx) {
      outCtx.filter = "none";
      outCtx.drawImage(arCanvasEl, 0, 0, width, height);
    }
  }

  // Compress snapshot as JPEG 88% to preserve clean skin tones while keeping RAM low on mobile
  return finalCanvas.toDataURL("image/jpeg", 0.88);
};

/**
 * Record 1.5-second short live video snippet (MP4 preferred, WebM fallback).
 * Supports MediaStream or composite HTMLCanvasElement stream.
 */
export const recordLiveVideoSnippet = (
  stream: MediaStream | HTMLCanvasElement,
  durationMs: number = 1500
): Promise<string> => {
  return new Promise((resolve) => {
    try {
      if (typeof window === "undefined" || typeof MediaRecorder === "undefined") {
        return resolve("");
      }

      let mediaStream: MediaStream;
      if (stream instanceof HTMLCanvasElement) {
        const captureFn =
          stream.captureStream ||
          (stream as unknown as { webkitCaptureStream?: (fps?: number) => MediaStream }).webkitCaptureStream;
        if (!captureFn) {
          return resolve("");
        }
        mediaStream = captureFn.call(stream, 30);
      } else {
        mediaStream = stream;
      }

      let options: MediaRecorderOptions | undefined = undefined;
      let effectiveMime = "video/mp4";

      if (typeof MediaRecorder.isTypeSupported === "function") {
        if (MediaRecorder.isTypeSupported("video/mp4;codecs=avc1")) {
          options = { mimeType: "video/mp4;codecs=avc1" };
          effectiveMime = "video/mp4";
        } else if (MediaRecorder.isTypeSupported("video/mp4")) {
          options = { mimeType: "video/mp4" };
          effectiveMime = "video/mp4";
        } else if (MediaRecorder.isTypeSupported("video/webm;codecs=vp9")) {
          options = { mimeType: "video/webm;codecs=vp9" };
          effectiveMime = "video/webm";
        } else if (MediaRecorder.isTypeSupported("video/webm")) {
          options = { mimeType: "video/webm" };
          effectiveMime = "video/webm";
        }
      }

      let recorder: MediaRecorder;
      try {
        recorder = options ? new MediaRecorder(mediaStream, options) : new MediaRecorder(mediaStream);
      } catch (optErr) {
        // iOS Safari fallback: initialize without mimeType option
        recorder = new MediaRecorder(mediaStream);
      }

      const chunks: Blob[] = [];

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunks.push(e.data);
      };

      recorder.onstop = () => {
        try {
          const blobType = recorder.mimeType || effectiveMime;
          const blob = new Blob(chunks, { type: blobType });
          const videoUrl = URL.createObjectURL(blob);
          resolve(videoUrl);
        } catch (blobErr) {
          console.warn("Failed to create live video blob:", blobErr);
          resolve("");
        }
      };

      recorder.start();
      setTimeout(() => {
        try {
          if (recorder.state !== "inactive") {
            recorder.stop();
          }
        } catch (stopErr) {
          resolve("");
        }
      }, durationMs);
    } catch (err) {
      console.warn("Live photo snippet recording failed fallback:", err);
      resolve("");
    }
  });
};
