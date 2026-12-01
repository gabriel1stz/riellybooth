"use client";

import React, { useState, useRef, useEffect, useCallback } from "react";
import dynamic from "next/dynamic";
import confetti from "canvas-confetti";
import { Instagram, Mail, Music, Heart, Sparkles, X, Coffee, ShieldCheck, Camera, Video, Wand2, Share2, Download, Copy, Check, MessageCircle, Twitter } from "lucide-react";
import Navbar from "@/components/Navbar";
import LandingStep from "@/components/Steps/LandingStep";
import InAppBrowserBanner from "@/components/InAppBrowserBanner";
import { createGifFromCanvas } from "@/lib/gifUtils";
import { startCameraStream, stopCameraStream, captureCanvasSnapshot, recordLiveVideoSnippet, revokeBlobUrl } from "@/lib/cameraUtils";
import { drawPhotoStrip, drawBackdropComposite, loadBackdropImage, loadCanvasImages, LayoutMode, FilterState, FramePreset, CuteFilter, FontFamily, PlacedSticker, PhotoShape, FramePattern, ExportBackdrop, BackdropRatio } from "@/lib/canvasUtils";
import { playShutterSound } from "@/lib/audioUtils";
import QRCode from "qrcode";
import { LDRPeerManager, LDRSessionState, LDRMessage, normalizeRoomCode } from "@/lib/ldrPeerManager";
import { P2PStripSender, P2PStripReceiver } from "@/lib/p2pStripTransfer";

// Lazy-load heavy studio steps & modals so initial landing page opens instantly without parsing MediaPipe/Editor
const CaptureStep = dynamic(() => import("@/components/Steps/CaptureStep"), { ssr: false });
const ReviewStep = dynamic(() => import("@/components/Steps/ReviewStep"), { ssr: false });
const EditorStep = dynamic(() => import("@/components/Steps/EditorStep"), { ssr: false });
const LDRRemoteModal = dynamic(() => import("@/components/LDRRemoteModal"), { ssr: false });
const LDRAmissionModal = dynamic(() => import("@/components/LDRAmissionModal"), { ssr: false });
const P2PTransferReceiverModal = dynamic(() => import("@/components/P2PTransferReceiverModal"), { ssr: false });
const PrivacyModal = dynamic(() => import("@/components/PrivacyModal"), { ssr: false });
const WhatsNewModal = dynamic(() => import("@/components/WhatsNewModal"), { ssr: false });

type Step = "landing" | "capture" | "review" | "editor";
type Shot = { id: number; dataUrl: string; videoBlobUrl?: string };

function TikTokIcon({ className = "w-3.5 h-3.5" }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="currentColor"
      xmlns="http://www.w3.org/2000/svg"
    >
      <path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 1 1-5.2-1.74 2.89 2.89 0 0 1 2.31-1.39V9.08a6.34 6.34 0 0 0-5.18 6.22 6.34 6.34 0 0 0 10.86 4.43 6.3 6.3 0 0 0 1.77-4.48V8.71a8.27 8.27 0 0 0 4.66 1.43V6.69z" />
    </svg>
  );
}

const VIRAL_CAPTION = `Baru aja foto estetik di RiellyBooth ♡ Cobain bikin photo strip & Live Photo gratis tanpa watermark di sini 👉 https://riellybooth.my.id ✨`;

export default function RiellyBooth() {
  const [step, setStep] = useState<Step>("landing");
  const [lang, setLang] = useState<"id" | "en">("id");

  // Camera & Facing Mode State
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const [facingMode, setFacingMode] = useState<"user" | "environment">("user");
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [isCapturing, setIsCapturing] = useState(false);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [currentShotIndex, setCurrentShotIndex] = useState(1);
  const [shots, setShots] = useState<Shot[]>([]);
  const [retakeIndex, setRetakeIndex] = useState<number | null>(null);

  // FX & Audio State (Flash OFF by default so laptop webcams don't drop auto-exposure in normal lighting)
  const [flashFx, setFlashFx] = useState(false);
  const [isFlashOn, setIsFlashOn] = useState(false);
  const [isAudioOn, setIsAudioOn] = useState(true);

  // Modals State
  const [showAboutModal, setShowAboutModal] = useState(false);
  const [showSupportModal, setShowSupportModal] = useState(false);
  const [showPrivacyModal, setShowPrivacyModal] = useState(false);
  const [showWhatsNewModal, setShowWhatsNewModal] = useState(false);
  const [showShareModal, setShowShareModal] = useState(false);
  const [downloadedDataUrl, setDownloadedDataUrl] = useState<string | null>(null);
  const [downloadedVideoUrl, setDownloadedVideoUrl] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedCaption, setCopiedCaption] = useState(false);

  // Live Photo (ON by default with lightweight 640x360 recording & hybrid fallback so all 4 shots always show)
  const [isLivePhotoOn, setIsLivePhotoOn] = useState(true);
  const [isFlipped, setIsFlipped] = useState(false);
  const [customLogoUrl, setCustomLogoUrl] = useState<string | null>(null);
  const [customLogoImg, setCustomLogoImg] = useState<HTMLImageElement | null>(null);
  const [layout, setLayout] = useState<LayoutMode>("strip_1x4");
  const [preset, setPreset] = useState<FramePreset>("polkadot");
  const [cuteFilter, setCuteFilter] = useState<CuteFilter>("none");
  const [customText, setCustomText] = useState("riellybooth ♡");
  const [fontFamily, setFontFamily] = useState<FontFamily>("sans");
  const [subtitleText, setSubtitleText] = useState("");
  const [placedStickers, setPlacedStickers] = useState<PlacedSticker[]>([]);
  const [selectedForSwap, setSelectedForSwap] = useState<number | null>(null);
  const [frameColor, setFrameColor] = useState("#fce7f3");
  const [textColor, setTextColor] = useState("#db2777");
  const [photoShape, setPhotoShape] = useState<PhotoShape>("rounded");
  const [framePattern, setFramePattern] = useState<FramePattern>("none");
  const [filter, setFilter] = useState<FilterState>({
    brightness: 100,
    contrast: 100,
    saturation: 100,
    grayscale: 0,
    grain: 0,
    beautyGlow: 0,
  });
  const [isExportingPng, setIsExportingPng] = useState(false);
  const [isExportingVideo, setIsExportingVideo] = useState(false);
  const [isExportingGif, setIsExportingGif] = useState(false);

  // Session Mode: 2 Pose, 3 Pose, 4 Pose, or Korean 6-Take-Pick-4
  const [sessionMode, setSessionMode] = useState<"duo_2" | "trio_3" | "standard_4" | "korean_6">("standard_4");
  const sessionModeRef = useRef<"duo_2" | "trio_3" | "standard_4" | "korean_6">("standard_4");
  useEffect(() => {
    sessionModeRef.current = sessionMode;
  }, [sessionMode]);

  const getMaxShotsForMode = (mode: "duo_2" | "trio_3" | "standard_4" | "korean_6") => {
    if (mode === "duo_2") return 2;
    if (mode === "trio_3") return 3;
    if (mode === "korean_6") return 6;
    return 4;
  };

  // Singleton camera initialization promise to prevent double getUserMedia race conditions in LDR mode
  const cameraInitPromiseRef = useRef<Promise<MediaStream> | null>(null);

  const ensureCameraStream = useCallback(async (mode: "user" | "environment"): Promise<MediaStream> => {
    if (
      mediaStreamRef.current &&
      mediaStreamRef.current.active &&
      mediaStreamRef.current.getVideoTracks().length > 0
    ) {
      return mediaStreamRef.current;
    }
    if (cameraInitPromiseRef.current) {
      return cameraInitPromiseRef.current;
    }
    const p = startCameraStream(mode)
      .then((s) => {
        mediaStreamRef.current = s;
        if (videoRef.current && videoRef.current.srcObject !== s) {
          videoRef.current.srcObject = s;
        }
        return s;
      })
      .finally(() => {
        cameraInitPromiseRef.current = null;
      });
    cameraInitPromiseRef.current = p;
    return p;
  }, []);

  // Remote LDR Photobooth Mode State
  const [showLDRModal, setShowLDRModal] = useState(false);
  const [ldrRoomId, setLdrRoomId] = useState<string | null>(null);
  const [isLDRHost, setIsLDRHost] = useState(true);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const [ldrStatusMessage, setLdrStatusMessage] = useState<string | null>(null);
  const [pendingGuestRequest, setPendingGuestRequest] = useState<{
    guestName: string;
    roomCode: string;
    accept: () => void;
    reject: () => void;
  } | null>(null);
  const ldrManagerRef = useRef<LDRPeerManager | null>(null);

  // Desktop-to-Mobile P2P Strip Transfer State (Zero server storage)
  const [qrCodeDataUrl, setQrCodeDataUrl] = useState<string | null>(null);
  const [transferStatus, setTransferStatus] = useState<string>("");
  const p2pSenderRef = useRef<P2PStripSender | null>(null);
  const [showReceiverModal, setShowReceiverModal] = useState(false);
  const [receiverStatus, setReceiverStatus] = useState("");
  const [receivedStripUrl, setReceivedStripUrl] = useState<string | null>(null);
  const [receivedFilename, setReceivedFilename] = useState("riellybooth-strip.png");

  // Custom Full Frame Overlay (User PNG Transparency)
  const [customFrameOverlayUrl, setCustomFrameOverlayUrl] = useState<string | null>(null);
  const [customFrameOverlayImg, setCustomFrameOverlayImg] = useState<HTMLImageElement | null>(null);

  // Aesthetic Outer Backdrop (Preview Stage + Optional Export Composite)
  const [exportBackdrop, setExportBackdrop] = useState<ExportBackdrop>("pastel_stars");
  const [backdropRatio, setBackdropRatio] = useState<BackdropRatio>("feed");
  const [customBackdropUrl, setCustomBackdropUrl] = useState<string | null>(null);
  const [customBackdropImg, setCustomBackdropImg] = useState<HTMLImageElement | null>(null);
  const [canvasMountTick, setCanvasMountTick] = useState(0);

  const handleUploadCustomBackdrop = (file: File) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      if (e.target?.result) {
        const url = e.target.result as string;
        setCustomBackdropUrl(url);
        const img = new Image();
        img.onload = () => {
          setCustomBackdropImg(img);
          setExportBackdrop("custom");
        };
        img.src = url;
      }
    };
    reader.readAsDataURL(file);
  };

  const handleClearCustomBackdrop = () => {
    setCustomBackdropUrl(null);
    setCustomBackdropImg(null);
    if (exportBackdrop === "custom") {
      setExportBackdrop("pastel_stars");
    }
  };

  // Preload selected HD backdrop image so PNG/MP4/GIF export is instant
  useEffect(() => {
    if (exportBackdrop !== "none") {
      loadBackdropImage(exportBackdrop);
    }
  }, [exportBackdrop]);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const arCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Image cache map for instant flicker-free canvas redraws
  const loadedImgMapRef = useRef<Map<string, HTMLImageElement>>(new Map());

  // Set default subtitle date
  useEffect(() => {
    const today = new Date().toLocaleDateString("id-ID", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
    setSubtitleText(`✨ ${today} ✨`);
  }, []);

  // Preload captured/uploaded shot images into image map cache for instant drawing
  useEffect(() => {
    shots.forEach((s) => {
      if (s.dataUrl && !loadedImgMapRef.current.has(s.dataUrl)) {
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.src = s.dataUrl;
        img.onload = () => {
          loadedImgMapRef.current.set(s.dataUrl, img);
        };
      }
    });
  }, [shots]);

  // Direct Click Handler to Start Photobooth Session
  const handleStartCapture = (initialPreset?: string) => {
    if (initialPreset) {
      setPreset(initialPreset as FramePreset);
      if (initialPreset === "newspaper") {
        setLayout("newspaper_grid");
      } else {
        setLayout("strip_1x4");
      }
    }
    shots.forEach((s) => revokeBlobUrl(s.videoBlobUrl));
    setShots([]);
    shotsRef.current = [];
    try {
      sessionStorage.removeItem("riellybooth_shots_backup");
    } catch (e) {}
    setCurrentShotIndex(1);
    setRetakeIndex(null);
    setStep("capture");
  };

  // Custom Brand Logo Upload Handler
  const handleUploadCustomLogo = (file: File) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      if (e.target?.result) {
        const url = e.target.result as string;
        setCustomLogoUrl(url);

        const img = new Image();
        img.src = url;
        img.onload = () => {
          setCustomLogoImg(img);
        };
      }
    };
    reader.readAsDataURL(file);
  };

  const handleClearCustomLogo = () => {
    setCustomLogoUrl(null);
    setCustomLogoImg(null);
  };

  // Custom Frame Overlay (PNG Transparency) Handlers
  const handleUploadCustomFrameOverlay = (file: File) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      if (e.target?.result) {
        const url = e.target.result as string;
        setCustomFrameOverlayUrl(url);

        const img = new Image();
        img.src = url;
        img.onload = () => {
          setCustomFrameOverlayImg(img);
        };
      }
    };
    reader.readAsDataURL(file);
  };

  const handleClearCustomFrameOverlay = () => {
    setCustomFrameOverlayUrl(null);
    setCustomFrameOverlayImg(null);
  };

  // Remote LDR Photobooth Session Trigger with real WebRTC P2P
  const handleStartLDRSession = async (roomId: string, isHost: boolean) => {
    const cleanRoomCode = normalizeRoomCode(roomId);
    setLdrRoomId(cleanRoomCode);
    setIsLDRHost(isHost);
    handleStartCapture();

    // Pastikan camera stream siap (via singleton lock agar tidak bentrok dengan useEffect)
    let stream: MediaStream | null = null;
    try {
      stream = await ensureCameraStream(facingMode);
      if (videoRef.current && videoRef.current.srcObject !== stream) {
        videoRef.current.srcObject = stream;
      }
    } catch (err: any) {
      console.warn("LDR Camera start error:", err);
      setCameraError(err.message || "Gagal mengoneksikan kamera.");
      setLdrStatusMessage("Kamera belum aktif. Berikan izin kamera di browser kamu lalu coba lagi.");
      return;
    }

    if (!stream) return;

    if (ldrManagerRef.current) {
      ldrManagerRef.current.cleanup();
    }

    const manager = new LDRPeerManager(
      (state: Partial<LDRSessionState>) => {
        if (state.remoteStream !== undefined) setRemoteStream(state.remoteStream);
        if (state.statusMessage) setLdrStatusMessage(state.statusMessage);
        if (state.guestRequest !== undefined) {
          if (state.guestRequest) {
            setPendingGuestRequest({
              guestName: state.guestRequest.guestName,
              roomCode: cleanRoomCode,
              accept: state.guestRequest.accept,
              reject: state.guestRequest.reject,
            });
          } else {
            setPendingGuestRequest(null);
          }
        }
      },
      (msg: LDRMessage) => {
        if (msg.type === "START_COUNTDOWN") {
          // Lock local shutter while remote partner's countdown is running to prevent double-capture
          setIsCapturing(true);
          runCountdown(msg.seconds).then(() => {
            triggerSnapshotFx();
            setTimeout(() => setIsCapturing(false), 1200);
          });
        } else if (msg.type === "SYNC_SHOT") {
          // Deduplicate by shotIndex (1-based) so duplicate packets or simultaneous clicks NEVER double-count shots
          const maxShots = getMaxShotsForMode(sessionModeRef.current);
          const targetIdx = Math.max(0, Math.min((msg.shotIndex || shotsRef.current.length + 1) - 1, maxShots - 1));
          const newShot: Shot = {
            id: Date.now() + Math.random(),
            dataUrl: msg.dataUrl,
            videoBlobUrl: undefined,
          };

          const current = Array.from(shotsRef.current);
          current[targetIdx] = newShot;
          const cleanUpdated = current.filter(Boolean).slice(0, maxShots);
          syncShots(cleanUpdated);
          setShots(cleanUpdated);
          setIsCapturing(false);

          if (cleanUpdated.length < maxShots) {
            setCurrentShotIndex(cleanUpdated.length + 1);
          } else {
            setStep("review");
          }
        } else if (msg.type === "SESSION_ENDED") {
          setLdrStatusMessage("Sesi LDR telah berakhir.");
          setRemoteStream(null);
          setIsCapturing(false);
        }
      }
    );

    ldrManagerRef.current = manager;

    if (isHost) {
      await manager.initHostRoom(cleanRoomCode, stream);
    } else {
      await manager.joinRoom(cleanRoomCode, stream);
    }
  };

  const handleDisconnectLDR = () => {
    if (ldrManagerRef.current) {
      ldrManagerRef.current.cleanup();
      ldrManagerRef.current = null;
    }
    setRemoteStream(null);
    setLdrRoomId(null);
    setLdrStatusMessage(null);
    setPendingGuestRequest(null);
  };

  // Check URL query parameters for LDR room link (?ldr=...) OR P2P Strip Transfer link (?transfer=...)
  useEffect(() => {
    if (typeof window !== "undefined") {
      const urlParams = new URLSearchParams(window.location.search);
      const transferParam = urlParams.get("transfer");
      const ldrParam = urlParams.get("ldr") || urlParams.get("room");

      if (transferParam) {
        // P2P Strip Transfer Receiver mode on mobile phone
        setShowReceiverModal(true);
        setReceiverStatus("Menghubungkan ke laptop via WebRTC P2P...");

        const receiver = new P2PStripReceiver();
        receiver.receiveStrip(
          transferParam,
          (dataUrl, filename) => {
            setReceivedStripUrl(dataUrl);
            setReceivedFilename(filename);
            setReceiverStatus("Photo Strip berhasil diterima! 🎉");
          },
          (status) => {
            setReceiverStatus(status);
          }
        );
      } else if (ldrParam) {
        const cleanCode = normalizeRoomCode(ldrParam);
        setLdrRoomId(cleanCode);
        setIsLDRHost(false);
        setTimeout(() => {
          handleStartLDRSession(cleanCode, false);
        }, 300);
      }
    }
  }, []);

  // Client-side QR Code Generation for Desktop-to-Mobile Transfer
  useEffect(() => {
    if (showShareModal && downloadedDataUrl) {
      if (p2pSenderRef.current) {
        p2pSenderRef.current.cleanup();
      }

      const sender = new P2PStripSender(downloadedDataUrl, (status) => {
        setTransferStatus(status);
      });
      p2pSenderRef.current = sender;

      sender.startSender().then((code) => {
        const origin = typeof window !== "undefined" ? window.location.origin : "https://riellybooth.my.id";
        const transferUrl = `${origin}/?transfer=${code}`;

        QRCode.toDataURL(transferUrl, {
          width: 240,
          margin: 1,
          color: {
            dark: "#3c2a2a",
            light: "#ffffff",
          },
        })
          .then((qrUrl) => {
            setQrCodeDataUrl(qrUrl);
          })
          .catch((err) => {
            console.warn("Client-side QR generation error:", err);
          });
      });
    }

    return () => {
      if (!showShareModal && p2pSenderRef.current) {
        p2pSenderRef.current.cleanup();
        p2pSenderRef.current = null;
      }
    };
  }, [showShareModal, downloadedDataUrl]);

  // Toggle Camera Facing Mode (Front / Back)
  const handleToggleFacingMode = async () => {
    stopCameraStream(mediaStreamRef.current);
    mediaStreamRef.current = null;
    const nextMode = facingMode === "user" ? "environment" : "user";
    setFacingMode(nextMode);
    try {
      const newStream = await startCameraStream(nextMode);
      mediaStreamRef.current = newStream;
      if (videoRef.current) videoRef.current.srcObject = newStream;
      if (ldrManagerRef.current) {
        ldrManagerRef.current.updateLocalStream(newStream);
      }
    } catch (e: any) {
      console.warn("Camera switch error:", e);
    }
  };

  // WebRTC Stream Lifecycle Management
  useEffect(() => {
    let isActive = true;

    if (step === "capture") {
      setCameraError(null);

      ensureCameraStream(facingMode)
        .then((stream) => {
          if (!isActive) return;
          if (videoRef.current && videoRef.current.srcObject !== stream) {
            videoRef.current.srcObject = stream;
          }
          if (ldrManagerRef.current) {
            ldrManagerRef.current.updateLocalStream(stream);
          }
        })
        .catch((err: Error) => {
          if (isActive) {
            console.error("WebRTC Camera Error:", err);
            setCameraError(err.message || "Gagal mengoneksikan kamera.");
          }
        });
    } else {
      // Delay camera track shutdown slightly when moving from capture -> review so Shot #4 finishes its Live Photo clip
      const streamToStop = mediaStreamRef.current;
      mediaStreamRef.current = null;
      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }
      if (streamToStop) {
        if (step === "review" && isLivePhotoOn) {
          setTimeout(() => stopCameraStream(streamToStop), 1700);
        } else {
          stopCameraStream(streamToStop);
        }
      }
    }

    return () => {
      isActive = false;
    };
  }, [step, facingMode, ensureCameraStream]);

  // Handle Upload 4 Photos from Device
  const handleUploadPhotos = (files: FileList) => {
    shots.forEach((s) => revokeBlobUrl(s.videoBlobUrl));
    const fileArray = Array.from(files).slice(0, 4);
    if (fileArray.length === 0) return;

    const loadedShots: { index: number; shot: Shot }[] = [];
    let loadedCount = 0;

    fileArray.forEach((file, index) => {
      const reader = new FileReader();
      reader.onload = (e) => {
        if (e.target?.result) {
          const dataUrl = e.target.result as string;
          loadedShots.push({
            index,
            shot: { id: Date.now() + index + Math.random(), dataUrl },
          });

          // Preload into cache
          const img = new Image();
          img.crossOrigin = "anonymous";
          img.src = dataUrl;
          img.onload = () => {
            loadedImgMapRef.current.set(dataUrl, img);
          };

          loadedCount++;

          if (loadedCount === fileArray.length) {
            loadedShots.sort((a, b) => a.index - b.index);
            const finalShots = loadedShots.map((item) => item.shot);

            while (finalShots.length < 4) {
              finalShots.push(finalShots[finalShots.length - 1]);
            }

            setShots(finalShots);
            setStep("review");
          }
        }
      };
      reader.readAsDataURL(file);
    });
  };

  // Helper for 3-2-1 Countdown Timer
  const runCountdown = (seconds: number) => {
    return new Promise<void>((resolve) => {
      let count = seconds;
      setCountdown(count);
      const timer = setInterval(() => {
        count -= 1;
        if (count > 0) {
          setCountdown(count);
        } else {
          clearInterval(timer);
          setCountdown(null);
          resolve();
        }
      }, 1000);
    });
  };

  // Trigger Flash FX & Camera Shutter Sound
  const triggerSnapshotFx = () => {
    if (isAudioOn) {
      playShutterSound();
    }
    if (isFlashOn) {
      setFlashFx(true);
      setTimeout(() => setFlashFx(false), 300);
    }
  };

  const shotsRef = useRef<Shot[]>([]);

  // Synchronize shots to ref and sessionStorage for RAM pressure fail-safe recovery
  const syncShots = useCallback((newShots: Shot[]) => {
    shotsRef.current = newShots;
    try {
      sessionStorage.setItem(
        "riellybooth_shots_backup",
        JSON.stringify(newShots.map((s) => ({ id: s.id, dataUrl: s.dataUrl })))
      );
    } catch (e) { }
  }, []);

  // Restore shots from sessionStorage backup on component mount if React state dropped
  useEffect(() => {
    try {
      const saved = sessionStorage.getItem("riellybooth_shots_backup");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0 && shots.length === 0) {
          setShots(parsed);
          shotsRef.current = parsed;
        }
      }
    } catch (e) { }
  }, []);

  // Single Shot Capture Trigger with flexible timer & camera tuning filters & LDR sync
  const handleTakeSingleShot = async (
    customTimer?: number,
    filters?: { brightness?: number; contrast?: number; beautyGlow?: number; cssFilter?: string; mirror?: boolean },
    remoteVideoEl?: HTMLVideoElement | null
  ) => {
    if (isCapturing) return;
    setIsCapturing(true);

    const countdownSec = customTimer !== undefined ? customTimer : 3;

    // Broadcast synchronized countdown to LDR remote partner via WebRTC data channel
    if (ldrManagerRef.current && remoteStream) {
      ldrManagerRef.current.triggerCountdown(countdownSec);
    }

    if (countdownSec > 0) {
      await runCountdown(countdownSec);
    }

    if (videoRef.current) {
      // If Flash ON: illuminate screen (Retina Flash) & optional rear torch briefly BEFORE snapshot so face is lit
      let torchTrack: MediaStreamTrack | null = null;
      if (isFlashOn) {
        setFlashFx(true);
        const vTrack = mediaStreamRef.current?.getVideoTracks()?.[0];
        if (vTrack && typeof vTrack.getCapabilities === "function") {
          const caps = vTrack.getCapabilities() as MediaTrackCapabilities & { torch?: boolean };
          if (caps.torch) {
            torchTrack = vTrack;
            try {
              await vTrack.applyConstraints({ advanced: [{ torch: true } as MediaTrackConstraintSet] });
            } catch (e) {}
          }
        }
        await new Promise((r) => setTimeout(r, 160));
      }

      if (isAudioOn) {
        playShutterSound();
      }

      const activeRemoteEl =
        remoteVideoEl ||
        (remoteStream && remoteVideoRef.current && remoteVideoRef.current.readyState >= 2
          ? remoteVideoRef.current
          : null);

      const dataUrl = captureCanvasSnapshot(
        videoRef.current,
        filters?.mirror ?? false,
        arCanvasRef.current,
        filters,
        activeRemoteEl
      );

      if (isFlashOn) {
        setTimeout(() => setFlashFx(false), 180);
        if (torchTrack) {
          try {
            await torchTrack.applyConstraints({ advanced: [{ torch: false } as MediaTrackConstraintSet] });
          } catch (e) {}
        }
      }
      const shotId = Date.now() + Math.random();
      const streamToRecord = mediaStreamRef.current;
      const maxShots = getMaxShotsForMode(sessionMode);

      // Record Live Photo directly from MediaStream (immune to CaptureStep unmounting on Shot #4 & 100% native aspect ratio!)
      // Use composite canvas only when LDR split-screen is active
      let livePhotoSource: MediaStream | HTMLCanvasElement | null = null;
      if (isLivePhotoOn) {
        if (activeRemoteEl && videoRef.current) {
          const vw = videoRef.current.videoWidth || 640;
          const vh = videoRef.current.videoHeight || 480;
          const scale = Math.min(1, 640 / Math.max(vw, vh));
          const compCanvas = document.createElement("canvas");
          compCanvas.width = Math.max(2, Math.round((vw * scale) / 2) * 2);
          compCanvas.height = Math.max(2, Math.round((vh * scale) / 2) * 2);
          const compCtx = compCanvas.getContext("2d");
          if (compCtx) {
            let recActive = true;
            let lastDraw = 0;
            const drawCoverToHalf = (
              vid: HTMLVideoElement,
              dx: number,
              dy: number,
              dw: number,
              dh: number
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
              compCtx.drawImage(vid, sx, sy, sw, sh, dx, dy, dw, dh);
            };

            const drawFrame = () => {
              if (!recActive || !videoRef.current) return;
              const now = performance.now();
              if (now - lastDraw >= 50) {
                lastDraw = now;
                const halfW = compCanvas.width / 2;
                drawCoverToHalf(videoRef.current, 0, 0, halfW, compCanvas.height);
                drawCoverToHalf(activeRemoteEl, halfW, 0, halfW, compCanvas.height);
              }
              requestAnimationFrame(drawFrame);
            };
            drawFrame();
            setTimeout(() => {
              recActive = false;
            }, 1800);
            livePhotoSource = compCanvas;
          } else {
            livePhotoSource = streamToRecord;
          }
        } else {
          livePhotoSource = streamToRecord;
        }
      }

      // Preload captured snapshot into image map cache
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.src = dataUrl;
      img.onload = () => {
        loadedImgMapRef.current.set(dataUrl, img);
      };

      if (retakeIndex !== null) {
        const targetIdx = retakeIndex;
        const newShot: Shot = { id: shotId, dataUrl, videoBlobUrl: undefined };

        setShots((prevShots) => {
          const nextShots = Array.from(prevShots);
          if (nextShots[targetIdx]?.videoBlobUrl) {
            revokeBlobUrl(nextShots[targetIdx].videoBlobUrl);
          }
          nextShots[targetIdx] = newShot; // Replace ONLY the targeted index cleanly
          const sliced = nextShots.slice(0, maxShots);
          syncShots(sliced);
          return sliced;
        });

        setRetakeIndex(null);
        setStep("review");

        // Non-blocking background video snippet compilation
        if (livePhotoSource && isLivePhotoOn) {
          recordLiveVideoSnippet(livePhotoSource, 1500).then((blobUrl) => {
            if (blobUrl) {
              setShots((prev) => {
                const updated = prev.map((s, i) => (i === targetIdx ? { ...s, videoBlobUrl: blobUrl } : s));
                syncShots(updated);
                return updated;
              });
            }
          });
        }
      } else {
        const newShot: Shot = {
          id: shotId,
          dataUrl,
          videoBlobUrl: undefined,
        };

        // Pure state update outside updater (immune to React StrictMode double-invocation)
        const updatedShots = [...shotsRef.current, newShot].slice(0, maxShots);
        const capturedShotNumber = updatedShots.length;
        syncShots(updatedShots);
        setShots(updatedShots);

        if (capturedShotNumber < maxShots) {
          setCurrentShotIndex(capturedShotNumber + 1);
        } else {
          setStep("review");
        }

        // Broadcast captured snapshot with exact 1-based shot number to LDR partner
        if (ldrManagerRef.current && remoteStream) {
          ldrManagerRef.current.syncShot(capturedShotNumber, dataUrl);
        }

        // Non-blocking background video snippet compilation
        if (livePhotoSource && isLivePhotoOn) {
          recordLiveVideoSnippet(livePhotoSource, 1500).then((blobUrl) => {
            if (blobUrl) {
              setShots((prev) => {
                const updated = prev.map((s) => (s.id === shotId ? { ...s, videoBlobUrl: blobUrl } : s));
                syncShots(updated);
                return updated;
              });
            }
          });
        }
      }
    }

    setIsCapturing(false);
  };

  // Single Photo Retake Trigger
  const handleRetakeSingle = (index: number) => {
    if (shots[index]?.videoBlobUrl) {
      revokeBlobUrl(shots[index].videoBlobUrl);
    }
    setRetakeIndex(index);
    setCurrentShotIndex(index + 1);
    setStep("capture");
  };

  // Retake All Shots
  const handleRetakeAll = () => {
    shots.forEach((s) => revokeBlobUrl(s.videoBlobUrl));
    setShots([]);
    shotsRef.current = [];
    try {
      sessionStorage.removeItem("riellybooth_shots_backup");
    } catch (e) {}
    setCurrentShotIndex(1);
    setRetakeIndex(null);
    setStep("capture");
  };

  // Swap 2 Photos in Editor
  const handleSwapPhotos = (index: number) => {
    if (selectedForSwap === null) {
      setSelectedForSwap(index);
    } else {
      if (selectedForSwap !== index) {
        const updated = [...shots];
        const temp = updated[selectedForSwap];
        updated[selectedForSwap] = updated[index];
        updated[index] = temp;
        setShots(updated);
      }
      setSelectedForSwap(null);
    }
  };

  // Handle Adding, Moving, Transforming, and Deleting Stickers on Canvas
  const handleAddSticker = (emoji: string) => {
    const cw = canvasRef.current?.width || 600;
    const ch = canvasRef.current?.height || 1800;
    const newSticker: PlacedSticker = {
      id: Date.now().toString() + Math.random().toString(),
      emoji,
      x: Math.round(cw * 0.5),
      y: Math.round(ch * 0.42 + (Math.random() - 0.5) * ch * 0.14),
      scale: cw >= 1000 ? 1.2 : 1,
      rotation: 0,
    };
    setPlacedStickers((prev) => [...prev, newSticker]);
  };

  const handleUpdateStickerPos = (id: string, x: number, y: number) => {
    setPlacedStickers((prev) =>
      prev.map((st) => (st.id === id ? { ...st, x, y } : st))
    );
  };

  const handleUpdateStickerTransform = (id: string, scale: number, rotation: number) => {
    setPlacedStickers((prev) =>
      prev.map((st) => (st.id === id ? { ...st, scale, rotation } : st))
    );
  };

  const handleDeleteSticker = (id: string) => {
    setPlacedStickers((prev) => prev.filter((st) => st.id !== id));
  };

  const handleClearStickers = () => {
    setPlacedStickers([]);
  };

  const handleApplyStickerPack = (packStickers: PlacedSticker[]) => {
    setPlacedStickers(packStickers);
  };

  // Render HTML5 Canvas Output (Instant Flicker-Free Sync Render via Image Cache)
  const renderCanvas = useCallback(
    (mediaElements?: (HTMLImageElement | HTMLVideoElement)[]) => {
      if (!canvasRef.current || shots.length === 0) return;

      if (isLivePhotoOn && mediaElements && mediaElements.length > 0) {
        drawPhotoStrip(
          canvasRef.current,
          mediaElements,
          layout,
          frameColor,
          textColor,
          filter,
          preset,
          cuteFilter,
          customText,
          fontFamily,
          subtitleText,
          placedStickers,
          isFlipped,
          customLogoImg,
          customFrameOverlayImg,
          photoShape,
          framePattern
        );
        return;
      }

      // Async Promise.all Image Render (Guarantees 100% photo loading including retakes)
      const targetCount = layout === "strip_2" ? 2 : layout === "strip_3" || layout === "strip_3cut" ? 3 : 4;
      const targetShots = shots.slice(0, targetCount);

      loadCanvasImages(targetShots).then((loadedImages) => {
        if (!canvasRef.current) return;
        drawPhotoStrip(
          canvasRef.current,
          loadedImages,
          layout,
          frameColor,
          textColor,
          filter,
          preset,
          cuteFilter,
          customText,
          fontFamily,
          subtitleText,
          placedStickers,
          isFlipped,
          customLogoImg,
          customFrameOverlayImg,
          photoShape,
          framePattern
        );
      });
    },
    [shots, layout, frameColor, textColor, filter, preset, cuteFilter, customText, fontFamily, subtitleText, isLivePhotoOn, placedStickers, isFlipped, customLogoImg, customFrameOverlayImg, photoShape, framePattern]
  );

  const renderCanvasRef = useRef(renderCanvas);
  renderCanvasRef.current = renderCanvas;

  // Trigger re-render once when Google Web Fonts finish loading
  useEffect(() => {
    if (typeof document !== "undefined" && document.fonts) {
      document.fonts.ready.then(() => {
        if (step === "editor" && !isLivePhotoOn) {
          renderCanvasRef.current();
        }
      });
    }
  }, [step, isLivePhotoOn]);

  // Static redraw when frame/filter/text/stickers change OR when lazy-loaded EditorStep mounts its <canvas>
  useEffect(() => {
    if (step === "editor" && (!isLivePhotoOn || !shots.some((s) => s.videoBlobUrl))) {
      renderCanvas();
    }
  }, [step, isLivePhotoOn, shots, renderCanvas, canvasMountTick]);

  // Persistent Video Animation Loop for Live Photo (NEVER destroys <video> elements when switching frames or filters!)
  useEffect(() => {
    let animId: number;
    let cancelled = false;
    const videoElements: (HTMLVideoElement | null)[] = [];

    if (step === "editor" && isLivePhotoOn && !showShareModal && !isExportingPng && shots.some((s) => s.videoBlobUrl)) {
      const targetCount = layout === "strip_2" ? 2 : layout === "strip_3" || layout === "strip_3cut" ? 3 : 4;
      const targetShots = shots.slice(0, targetCount);

      loadCanvasImages(targetShots).then((fallbackImages) => {
        if (cancelled) return;

        targetShots.forEach((shot, i) => {
          if (shot.videoBlobUrl) {
            const vid = document.createElement("video");
            vid.src = shot.videoBlobUrl;
            vid.autoplay = true;
            vid.loop = true;
            vid.muted = true;
            vid.playsInline = true;
            vid.play().catch(() => { });
            videoElements[i] = vid;
          } else {
            videoElements[i] = null;
          }
        });

        let lastFrameTime = 0;
        const loop = () => {
          if (cancelled) return;
          const now = performance.now();
          if (now - lastFrameTime >= 50) {
            lastFrameTime = now;
            const hybridMedia = targetShots.map((_, i) => {
              const vid = videoElements[i];
              if (vid && vid.readyState >= 2 && vid.videoWidth > 0) {
                return vid;
              }
              return fallbackImages[i];
            }).filter(Boolean) as (HTMLImageElement | HTMLVideoElement)[];

            if (hybridMedia.length > 0) {
              renderCanvasRef.current(hybridMedia);
            }
          }
          animId = requestAnimationFrame(loop);
        };
        loop();
      });
    }

    return () => {
      cancelled = true;
      if (animId) cancelAnimationFrame(animId);
      videoElements.forEach((v) => {
        if (v) {
          v.pause();
          v.removeAttribute("src");
          v.load();
        }
      });
    };
  }, [step, isLivePhotoOn, shots, layout, showShareModal, isExportingPng]);

  // Helper for Mobile Device Detection
  const isMobileDevice = useCallback(() => {
    if (typeof window === "undefined") return false;
    return window.innerWidth < 768 || navigator.maxTouchPoints > 0;
  }, []);

  // Helper: Async off-main-thread PNG Blob builder (eliminates synchronous toDataURL freeze!)
  const buildExportPngBlob = useCallback(async (): Promise<Blob | null> => {
    if (!canvasRef.current) return null;
    let targetCanvas: HTMLCanvasElement = canvasRef.current;

    if (exportBackdrop !== "none") {
      const bgImg = exportBackdrop === "custom" ? customBackdropImg : await loadBackdropImage(exportBackdrop);
      const outCanvas = document.createElement("canvas");
      drawBackdropComposite(canvasRef.current, outCanvas, exportBackdrop, backdropRatio, 1, bgImg);
      targetCanvas = outCanvas;
    }

    return new Promise((resolve) => {
      targetCanvas.toBlob((blob) => resolve(blob), "image/png");
    });
  }, [exportBackdrop, backdropRatio, customBackdropImg]);

  // Direct PNG Download Trigger (Non-blocking async toBlob + ObjectURL)
  const handleDownloadPng = async () => {
    if (isExportingPng) return;
    setIsExportingPng(true);

    // Yield 1 animation frame so button loading state renders immediately without perceived freeze
    await new Promise((r) => requestAnimationFrame(r));

    try {
      const blob = await buildExportPngBlob();
      if (!blob) {
        setIsExportingPng(false);
        return;
      }

      const randomHash = Math.random().toString(36).substring(2, 8);
      const filename = `riellybooth-${randomHash}.png`;

      // Lazily populate dataUrl in background for P2P QR Share Modal (non-blocking)
      const reader = new FileReader();
      reader.onloadend = () => {
        if (typeof reader.result === "string") {
          setDownloadedDataUrl(reader.result);
        }
      };
      reader.readAsDataURL(blob);

      // Native Web Share API for Mobile Devices (uses Blob directly — zero base64 decode!)
      if (isMobileDevice() && navigator.share) {
        try {
          const file = new File([blob], filename, { type: "image/png" });
          if (navigator.canShare && navigator.canShare({ files: [file] })) {
            await navigator.share({
              files: [file],
              title: "riellybooth ♡ Virtual Photobooth",
              text: "Baru aja foto estetik di riellybooth ♡ Bikin photo strip & Live Photo gratis di sini! ✨",
              url: "https://riellybooth.my.id",
            });

            setIsExportingPng(false);
            try {
              confetti({
                particleCount: 55,
                spread: 65,
                origin: { y: 0.6 },
                colors: ["#f472b6", "#fb7185", "#c084fc", "#ffffff"],
              });
            } catch (e) { }
            setTimeout(() => setShowShareModal(true), 300);
            return;
          }
        } catch (shareErr) {
          console.warn("Web Share API cancelled or unsupported:", shareErr);
        }
      }

      // Direct Browser Download via instant ObjectURL (zero 5MB base64 string!)
      const blobUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.download = filename;
      link.href = blobUrl;
      link.click();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);

      setIsExportingPng(false);

      try {
        confetti({
          particleCount: 55,
          spread: 65,
          origin: { y: 0.6 },
          colors: ["#f472b6", "#fb7185", "#c084fc", "#ffffff"],
        });
      } catch (e) { }

      setTimeout(() => setShowShareModal(true), 300);
    } catch (err) {
      console.warn("PNG export failed:", err);
      setIsExportingPng(false);
    }
  };

  // Live Photo Video Export (MP4 preferred, WebM fallback)
  const handleDownloadVideo = async () => {
    if (!canvasRef.current || isExportingVideo) return;
    setIsExportingVideo(true);

    let compRafId: number | null = null;
    try {
      let recordTarget: HTMLCanvasElement = canvasRef.current;

      if (exportBackdrop !== "none") {
        const bgImg = exportBackdrop === "custom" ? customBackdropImg : await loadBackdropImage(exportBackdrop);
        const compCanvas = document.createElement("canvas");
        const scaleFactor = 0.67; // Crisp 720x900 or 720x1280 for smooth 30fps mobile MediaRecorder
        drawBackdropComposite(canvasRef.current, compCanvas, exportBackdrop, backdropRatio, scaleFactor, bgImg);
        const syncFrame = () => {
          if (canvasRef.current) {
            drawBackdropComposite(canvasRef.current, compCanvas, exportBackdrop, backdropRatio, scaleFactor, bgImg);
          }
          compRafId = requestAnimationFrame(syncFrame);
        };
        compRafId = requestAnimationFrame(syncFrame);
        recordTarget = compCanvas;
      }

      const canvasStream = recordTarget.captureStream(30);
      let mimeType = "video/mp4;codecs=avc1";
      let extension = "mp4";

      if (!MediaRecorder.isTypeSupported(mimeType)) {
        mimeType = "video/mp4";
      }
      if (!MediaRecorder.isTypeSupported(mimeType)) {
        mimeType = "video/webm;codecs=vp9";
        extension = "webm";
      }
      if (!MediaRecorder.isTypeSupported(mimeType)) {
        mimeType = "video/webm";
        extension = "webm";
      }

      const recorder = new MediaRecorder(canvasStream, { mimeType });
      const chunks: Blob[] = [];

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunks.push(e.data);
      };

      recorder.onstop = async () => {
        if (compRafId !== null) {
          cancelAnimationFrame(compRafId);
          compRafId = null;
        }
        const blob = new Blob(chunks, { type: mimeType });
        const url = URL.createObjectURL(blob);
        setDownloadedVideoUrl(url);

        const randomHash = Math.random().toString(36).substring(2, 8);
        const filename = `riellybooth-live-${randomHash}.${extension}`;

        if (isMobileDevice() && navigator.share) {
          try {
            const file = new File([blob], filename, { type: mimeType });
            if (navigator.canShare && navigator.canShare({ files: [file] })) {
              await navigator.share({
                files: [file],
                title: "riellybooth live photo",
                text: "Live photo boomerang video created with riellybooth ♡ ✨",
              });
              setIsExportingVideo(false);
              setTimeout(() => setShowShareModal(true), 400);
              return;
            }
          } catch (shareErr) {
            console.warn("Web Share API video cancelled:", shareErr);
          }
        }

        const link = document.createElement("a");
        link.download = filename;
        link.href = url;
        link.click();
        setIsExportingVideo(false);

        try {
          confetti({ particleCount: 100, spread: 70, origin: { y: 0.6 } });
        } catch (e) { }

        setTimeout(() => setShowShareModal(true), 400);
      };

      recorder.start();
      setTimeout(() => {
        if (recorder.state !== "inactive") {
          recorder.stop();
        }
      }, 3500);
    } catch (err) {
      if (compRafId !== null) cancelAnimationFrame(compRafId);
      console.warn("Live video export failed:", err);
      setIsExportingVideo(false);
    }
  };

  // Animated GIF Export (GIF Animasi 🎞️)
  const handleDownloadGif = async () => {
    if (!canvasRef.current || isExportingGif) return;
    setIsExportingGif(true);

    let compRafId: number | null = null;
    try {
      let gifSource: HTMLCanvasElement = canvasRef.current;

      if (exportBackdrop !== "none") {
        const bgImg = exportBackdrop === "custom" ? customBackdropImg : await loadBackdropImage(exportBackdrop);
        const compCanvas = document.createElement("canvas");
        const scaleFactor = 0.45;
        drawBackdropComposite(canvasRef.current, compCanvas, exportBackdrop, backdropRatio, scaleFactor, bgImg);
        const syncFrame = () => {
          if (canvasRef.current) {
            drawBackdropComposite(canvasRef.current, compCanvas, exportBackdrop, backdropRatio, scaleFactor, bgImg);
          }
          compRafId = requestAnimationFrame(syncFrame);
        };
        compRafId = requestAnimationFrame(syncFrame);
        gifSource = compCanvas;
      }

      const gifBlob = await createGifFromCanvas(gifSource, {
        frameCount: 8,
        delay: 200,
        maxWidth: 380,
      });

      const randomHash = Math.random().toString(36).substring(2, 8);
      const filename = `riellybooth-animated-${randomHash}.gif`;
      const url = URL.createObjectURL(gifBlob);

      if (isMobileDevice() && navigator.share) {
        try {
          const file = new File([gifBlob], filename, { type: "image/gif" });
          if (navigator.canShare && navigator.canShare({ files: [file] })) {
            await navigator.share({
              files: [file],
              title: "riellybooth Animated GIF",
              text: "Animated GIF photostrip created with riellybooth ♡ ✨",
            });
            URL.revokeObjectURL(url);
            setIsExportingGif(false);
            setTimeout(() => setShowShareModal(true), 400);
            return;
          }
        } catch (shareErr) {
          console.warn("Web Share API gif cancelled:", shareErr);
        }
      }

      const link = document.createElement("a");
      link.download = filename;
      link.href = url;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      setIsExportingGif(false);

      try {
        confetti({ particleCount: 110, spread: 75, origin: { y: 0.6 } });
      } catch (e) { }

      setTimeout(() => setShowShareModal(true), 400);
    } catch (err) {
      console.warn("GIF export failed:", err);
      setIsExportingGif(false);
    } finally {
      if (compRafId !== null) cancelAnimationFrame(compRafId);
    }
  };

  // NATIVE MULTI-APP SHARE HANDLER
  const handleNativeMultiAppShare = async () => {
    const blob = await buildExportPngBlob();
    if (!blob) return;

    try {
      const randomHash = Math.random().toString(36).substring(2, 8);
      const file = new File([blob], `riellybooth-${randomHash}.png`, { type: "image/png" });

      if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: "riellybooth ♡ Virtual Photobooth",
          text: "Baru aja foto estetik di riellybooth ♡ Bikin photo strip & Live Photo gratis di sini! ✨",
          url: "https://riellybooth.my.id",
        });
      } else {
        alert("Browser Anda belum mendukung Web Share API file. Silakan gunakan tombol Simpan PNG HD!");
      }
    } catch (err) {
      console.warn("Native file share cancelled:", err);
    }
  };

  const handleCopyShareLink = () => {
    if (typeof window !== "undefined") {
      navigator.clipboard.writeText(window.location.href);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    }
  };

  const handleCopyCaption = () => {
    if (typeof window !== "undefined") {
      navigator.clipboard.writeText(VIRAL_CAPTION);
      setCopiedCaption(true);
      setTimeout(() => setCopiedCaption(false), 2000);
    }
  };

  return (
    <main className="min-h-screen bg-[#FFF0F4] text-[#392633] flex flex-col justify-between font-sans selection:bg-[#F48FB1] selection:text-white overflow-x-hidden">
      <InAppBrowserBanner />

      <Navbar
        isAudioOn={isAudioOn}
        onToggleAudio={() => setIsAudioOn((v) => !v)}
        onGoHome={() => setStep("landing")}
        onStartStudio={() => handleStartCapture()}
        onOpenAbout={() => setShowAboutModal(true)}
        onOpenSupport={() => setShowSupportModal(true)}
        onOpenPrivacy={() => setShowPrivacyModal(true)}
        lang={lang}
        onToggleLang={() => setLang((l) => (l === "id" ? "en" : "id"))}
      />

      <div className="flex-1 flex flex-col justify-center items-center py-8">
        {step === "landing" && (
          <LandingStep
            onStart={handleStartCapture}
            onUploadPhotos={handleUploadPhotos}
            onOpenLDR={() => setShowLDRModal(true)}
            onOpenPrivacy={() => setShowPrivacyModal(true)}
            onOpenWhatsNew={() => setShowWhatsNewModal(true)}
            lang={lang}
          />
        )}

        {step === "capture" && (
          <CaptureStep
            videoRef={videoRef}
            arCanvasRef={arCanvasRef}
            remoteStream={remoteStream}
            remoteVideoRef={remoteVideoRef}
            ldrStatusMessage={ldrStatusMessage}
            onDisconnectLDR={handleDisconnectLDR}
            isCapturing={isCapturing}
            countdown={countdown}
            currentShotIndex={currentShotIndex}
            shotsCount={shots.length}
            shots={shots}
            onTakeSingleShot={handleTakeSingleShot}
            onUploadPhotos={handleUploadPhotos}
            cameraError={cameraError}
            flashFx={flashFx}
            isFlashOn={isFlashOn}
            onToggleFlash={() => setIsFlashOn((v) => !v)}
            isAudioOn={isAudioOn}
            onToggleAudio={() => setIsAudioOn((v) => !v)}
            facingMode={facingMode}
            onToggleFacingMode={handleToggleFacingMode}
            retakeIndex={retakeIndex}
            maxShots={getMaxShotsForMode(sessionMode)}
            onToggleSessionMode={(mode) => {
              setSessionMode(mode);
              if (mode === "duo_2") setLayout("strip_2");
              else if (mode === "trio_3") setLayout("strip_3cut");
              else setLayout("strip_1x4");
            }}
          />
        )}

        {step === "review" && (
          <ReviewStep
            shots={shots}
            countdown={countdown}
            retakeIndex={retakeIndex}
            onRetakeSingle={handleRetakeSingle}
            onRetakeAll={handleRetakeAll}
            onNextToEditor={(chosen) => {
              if (chosen && chosen.length > 0) {
                setShots(chosen);
              }
              setStep("editor");
            }}
          />
        )}

        {step === "editor" && (
          <EditorStep
            canvasRef={canvasRef}
            shots={shots}
            layout={layout}
            setLayout={setLayout}
            preset={preset}
            setPreset={setPreset}
            cuteFilter={cuteFilter}
            setCuteFilter={setCuteFilter}
            customText={customText}
            setCustomText={setCustomText}
            fontFamily={fontFamily}
            setFontFamily={setFontFamily}
            subtitleText={subtitleText}
            setSubtitleText={setSubtitleText}
            isLivePhotoOn={isLivePhotoOn}
            setIsLivePhotoOn={setIsLivePhotoOn}
            placedStickers={placedStickers}
            onAddSticker={handleAddSticker}
            onApplyStickerPack={handleApplyStickerPack}
            onUpdateStickerPos={handleUpdateStickerPos}
            onUpdateStickerTransform={handleUpdateStickerTransform}
            onDeleteSticker={handleDeleteSticker}
            onClearStickers={handleClearStickers}
            photoShape={photoShape}
            setPhotoShape={setPhotoShape}
            framePattern={framePattern}
            setFramePattern={setFramePattern}
            customLogoUrl={customLogoUrl}
            onUploadCustomLogo={handleUploadCustomLogo}
            onClearCustomLogo={handleClearCustomLogo}
            customFrameOverlayUrl={customFrameOverlayUrl}
            onUploadCustomFrameOverlay={handleUploadCustomFrameOverlay}
            onClearCustomFrameOverlay={handleClearCustomFrameOverlay}
            selectedForSwap={selectedForSwap}
            onSwapPhotos={handleSwapPhotos}
            frameColor={frameColor}
            setFrameColor={setFrameColor}
            textColor={textColor}
            setTextColor={setTextColor}
            filter={filter}
            setFilter={setFilter}
            isFlipped={isFlipped}
            setIsFlipped={setIsFlipped}
            exportBackdrop={exportBackdrop}
            setExportBackdrop={setExportBackdrop}
            backdropRatio={backdropRatio}
            setBackdropRatio={setBackdropRatio}
            customBackdropUrl={customBackdropUrl}
            onUploadCustomBackdrop={handleUploadCustomBackdrop}
            onClearCustomBackdrop={handleClearCustomBackdrop}
            onCanvasMount={() => setCanvasMountTick((t) => t + 1)}
            onBack={() => setStep("review")}
            onDownloadPng={handleDownloadPng}
            onDownloadVideo={handleDownloadVideo}
            onDownloadGif={handleDownloadGif}
            onOpenShareModal={() => setShowShareModal(true)}
            isExportingPng={isExportingPng}
            isExportingVideo={isExportingVideo}
            isExportingGif={isExportingGif}
          />
        )}
      </div>

      {/* ABOUT MODAL */}
      {showAboutModal && (
        <div className="fixed inset-0 bg-stone-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="scrapbook-paper bg-[#FFF9F0] border-4 border-[#E9B8CA] p-6 max-w-md w-full shadow-paper-lg space-y-4 relative animate-in fade-in zoom-in-95 duration-200">
            <button
              onClick={() => setShowAboutModal(false)}
              className="absolute top-4 right-4 p-1.5 rounded-full bg-[#FFF0F4] text-[#E84D91] hover:bg-[#F8D8E3] border border-[#E9B8CA] transition cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-2 text-[#E84D91]">
              <Sparkles className="w-5 h-5 animate-pulse" />
              <h3 className="text-2xl font-heading font-bold">Tentang RiellyBooth</h3>
            </div>

            <p className="text-xs text-[#8B7180] leading-relaxed font-sans font-medium">
              <strong className="text-[#E84D91] font-heading">RiellyBooth</strong> adalah aplikasi Virtual Photobooth gratis bergaya Korea & Y2K Aesthetic yang dirancang untuk mengabadikan momen serumu di mana saja tanpa watermark.
            </p>

            {/* Creator Backstory */}
            <div className="bg-[#FFF0F4] border-2 border-[#E9B8CA] p-3.5 rounded-2xl space-y-1.5 text-left text-xs shadow-xs">
              <span className="font-heading font-bold text-[#E84D91] flex items-center gap-1.5">
                <Heart className="w-4 h-4 text-[#E84D91] fill-[#E84D91]" />
                <span>Kenapa RiellyBooth dibuat?</span>
              </span>
              <p className="text-[#8B7180] leading-relaxed font-sans font-medium">
                Berawal dari sering pengen foto photobooth bareng temen &amp; orang tersayang, tapi studio mall antrenya panjang banget dan mahal (40–50rb sekali foto). Akhirnya RiellyBooth hadir sebagai studio photobooth online gratis yang bisa diakses langsung dari HP atau laptop — biar siapa pun, di mana pun, bisa dapat hasil photo strip estetik tanpa bayar dan tanpa watermark.
              </p>
            </div>

            <div className="space-y-2 bg-white border-2 border-[#E9B8CA] p-3.5 rounded-2xl text-xs font-heading font-semibold text-[#392633] shadow-xs">
              <div className="flex items-center gap-2">
                <Camera className="w-4 h-4 text-[#E84D91]" /> Auto-take gesture V-sign (✌️)
              </div>
              <div className="flex items-center gap-2">
                <Video className="w-4 h-4 text-purple-600" /> Live Photo 🎥 moving video
              </div>
              <div className="flex items-center gap-2">
                <Wand2 className="w-4 h-4 text-sky-600" /> Retro & Webcam Toy Filters
              </div>
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-600" /> 100% Bebas Watermark & Aman
              </div>
            </div>

            <div className="text-center pt-2">
              <button
                onClick={() => setShowAboutModal(false)}
                className="w-full py-3 scrapbook-btn text-xs sm:text-sm flex items-center justify-center cursor-pointer"
              >
                Tutup Info ✨
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SUPPORT / DONATE MODAL */}
      {showSupportModal && (
        <div className="fixed inset-0 bg-stone-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="scrapbook-paper bg-[#FFF9F0] border-4 border-[#E9B8CA] p-6 max-w-md w-full shadow-paper-lg space-y-5 relative animate-in fade-in zoom-in-95 duration-200">
            <button
              onClick={() => setShowSupportModal(false)}
              className="absolute top-4 right-4 p-1.5 rounded-full bg-[#FFF0F4] text-[#E84D91] hover:bg-[#F8D8E3] border border-[#E9B8CA] transition cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="text-center space-y-1">
              <div className="inline-flex p-3 bg-[#FFF0F4] rounded-full border border-[#E9B8CA] text-[#E84D91]">
                <Coffee className="w-6 h-6 animate-bounce" />
              </div>
              <h3 className="text-2xl font-heading font-bold text-[#392633]">Support / Traktir Kopi 💖</h3>
              <p className="text-xs text-[#8B7180] font-sans font-medium">
                Dukung server RiellyBooth tetap gratis & update berkala!
              </p>
            </div>

            <div className="space-y-2.5">
              <a
                href="https://teer.id/eveexyz"
                target="_blank"
                rel="noopener noreferrer"
                className="w-full p-4 scrapbook-btn text-xs sm:text-sm flex items-center justify-between transition cursor-pointer"
              >
                <span>💖 Traktir Kopi via Trakteer</span>
                <span className="text-[10px] bg-white/20 px-2 py-1 rounded-md font-mono font-bold">Trakteer.id</span>
              </a>
            </div>

            <div className="text-center pt-1">
              <button
                onClick={() => setShowSupportModal(false)}
                className="w-full py-2.5 scrapbook-btn-secondary text-xs flex items-center justify-center cursor-pointer"
              >
                Kembali
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ENHANCED SOCIAL MEDIA SHARE & VIRAL CAPTION MODAL */}
      {showShareModal && (
        <div className="fixed inset-0 bg-stone-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="scrapbook-paper bg-[#FFF9F0] border-4 border-[#E9B8CA] p-6 max-w-md w-full shadow-paper-lg space-y-4 text-center relative animate-in fade-in zoom-in-95 duration-200 max-h-[92vh] overflow-y-auto">
            <button
              onClick={() => setShowShareModal(false)}
              className="absolute top-4 right-4 p-1.5 rounded-full bg-[#FFF0F4] text-[#E84D91] hover:bg-[#F8D8E3] border border-[#E9B8CA] transition cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="inline-flex p-3 bg-[#FFF0F4] rounded-full border border-[#E9B8CA] text-[#E84D91]">
              <Share2 className="w-6 h-6 animate-bounce" />
            </div>

            <h3 className="text-2xl font-heading font-bold text-[#392633]">Photo Strip Selesai! 🎉</h3>
            <p className="text-xs text-[#8B7180] font-sans font-medium">
              Bagikan photo strip kamu ke Instagram Story, WhatsApp, TikTok & Twitter!
            </p>

            {/* Native Multi-App File Share Action */}
            <button
              type="button"
              onClick={handleNativeMultiAppShare}
              className="w-full py-3.5 px-4 scrapbook-btn text-xs sm:text-sm flex items-center justify-center gap-2 cursor-pointer"
            >
              <Share2 className="w-5 h-5" /> Bagikan Langsung + Foto 📲
            </button>

            {/* QR CODE FOR DESKTOP TO MOBILE P2P TRANSFER (Zero Server Storage) */}
            <div className="bg-white border-2 border-[#E9B8CA] p-3.5 rounded-2xl flex flex-col items-center gap-2 shadow-xs">
              <span className="text-xs font-heading font-bold text-[#392633] flex items-center gap-1.5">
                <span>📱 Buka & Simpan di HP (P2P WebRTC)</span>
              </span>
              <div className="p-2 bg-white rounded-xl shadow-xs border border-[#E9B8CA]">
                {qrCodeDataUrl ? (
                  <img
                    src={qrCodeDataUrl}
                    alt="QR Code Transfer RiellyBooth"
                    className="w-28 h-28 object-contain"
                  />
                ) : (
                  <div className="w-28 h-28 flex flex-col items-center justify-center bg-[#FFF0F4] rounded-lg text-[10px] text-[#E84D91] font-heading font-bold animate-pulse p-2 text-center">
                    <span>Membuat QR Client-side... 🎀</span>
                  </div>
                )}
              </div>
              <p className="text-[10px] text-[#8B7180] font-sans font-medium">
                {transferStatus || "Scan pakai kamera smartphone kamu untuk kirim strip langsung ke HP via WebRTC terenkripsi!"}
              </p>
            </div>

            {/* VIRAL CAPTION BOX */}
            <div className="bg-[#FFF0F4] border-2 border-[#E9B8CA] p-3.5 rounded-2xl text-left space-y-2">
              <div className="flex justify-between items-center">
                <span className="text-xs font-heading font-bold text-[#E84D91]">Caption Viral:</span>
                <button
                  type="button"
                  onClick={handleCopyCaption}
                  className="px-2.5 py-1 bg-white hover:bg-[#F8D8E3] text-[#E84D91] text-[11px] font-heading font-bold rounded-lg border border-[#E9B8CA] flex items-center gap-1 transition shadow-xs cursor-pointer"
                >
                  {copiedCaption ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5 text-[#E84D91]" />}
                  <span>{copiedCaption ? "Tersalin!" : "Salin Caption"}</span>
                </button>
              </div>
              <p className="text-[11px] font-sans font-medium text-[#392633] bg-white p-2.5 rounded-xl border border-[#E9B8CA] leading-relaxed italic">
                {VIRAL_CAPTION}
              </p>
            </div>

            {/* QUICK SOCIAL SHORTCUTS GRID */}
            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <a
                href={`https://api.whatsapp.com/send?text=${encodeURIComponent(VIRAL_CAPTION)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="py-2.5 px-3 bg-emerald-500 hover:bg-emerald-600 text-white font-heading font-bold text-xs rounded-xl flex items-center justify-center gap-2 transition shadow-xs"
              >
                <MessageCircle className="w-4 h-4" /> WhatsApp
              </a>

              <a
                href={`https://twitter.com/intent/tweet?text=${encodeURIComponent(VIRAL_CAPTION)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="py-2.5 px-3 bg-stone-900 hover:bg-stone-800 text-white font-heading font-bold text-xs rounded-xl flex items-center justify-center gap-2 transition shadow-xs"
              >
                <Twitter className="w-4 h-4" /> Twitter / X
              </a>
            </div>

            {/* TRAKTIR KOPI DEVELOPER CALL-TO-ACTION */}
            <div className="bg-amber-50 border-2 border-amber-300 p-3.5 rounded-2xl flex flex-col items-center gap-2 text-center">
              <div className="flex items-center gap-1.5 text-amber-900 font-heading font-bold text-xs">
                <Coffee className="w-4 h-4 text-amber-600" />
                <span>Suka hasilnya? Traktir Kopi Developer ☕💖</span>
              </div>
              <p className="text-[11px] text-amber-800 font-sans font-medium leading-relaxed">
                Dukungan seikhlasnya dari kamu ngebantu bayar server dan update frame musiman!
              </p>
              <a
                href="https://teer.id/eveexyz"
                target="_blank"
                rel="noopener noreferrer"
                className="w-full py-2 px-3 bg-amber-500 hover:bg-amber-600 text-white font-heading font-bold text-xs rounded-xl shadow-xs flex items-center justify-center gap-2 transition cursor-pointer"
              >
                <Coffee className="w-4 h-4" /> Traktir Kopi di Trakteer ☕
              </a>
            </div>

            {/* 9:16 Aspect Story Preview Card */}
            <div className="space-y-1.5 pt-1">
              <span className="text-xs font-heading font-bold text-[#392633]">Pratinjau Hasil:</span>
              <div className="w-full aspect-[9/16] max-h-56 bg-stone-950 rounded-2xl overflow-hidden border-2 border-[#E9B8CA] shadow-paper flex items-center justify-center p-2 mx-auto">
                {downloadedDataUrl ? (
                  <img src={downloadedDataUrl} alt="Story Preview" className="h-full w-auto object-contain rounded-lg" />
                ) : (
                  <div className="text-white text-xs font-heading font-bold space-y-2">
                    <Sparkles className="w-6 h-6 text-[#F48FB1] mx-auto animate-bounce" />
                    <p>Photo Strip Ready!</p>
                  </div>
                )}
              </div>
            </div>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={handleCopyShareLink}
                className="flex-1 py-2.5 bg-[#FFF0F4] hover:bg-[#F8D8E3] text-[#E84D91] font-heading font-bold text-xs rounded-xl border border-[#E9B8CA] transition flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {copiedLink ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4 text-[#E84D91]" />}
                <span>{copiedLink ? "Link Tersalin!" : "Salin Link Web"}</span>
              </button>

              <button
                type="button"
                onClick={() => setShowShareModal(false)}
                className="py-2.5 px-4 scrapbook-btn-secondary text-xs flex items-center justify-center cursor-pointer"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CONDITIONAL NON-LANDING FOOTER */}
      {step !== "landing" && (
        <footer className="w-full border-t-2 border-[#E9B8CA] py-6 text-center text-xs text-[#8B7180] bg-[#FFF9F0]/90 backdrop-blur-md flex flex-col items-center justify-center gap-2.5 px-4 shadow-paper">
          <div className="flex items-center gap-1.5 font-heading font-bold text-[#392633]">
            <span>© 2026 RiellyBooth</span>
            <span className="text-[#E84D91]">♡</span>
            <span className="font-handwriting text-sm text-[#8B7180]">Little Moments, Big Memories.</span>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3 text-xs font-semibold">
            <a
              href="mailto:riellybooth@gmail.com"
              className="hover:text-[#E84D91] transition inline-flex items-center gap-1.5"
            >
              <Mail className="w-3.5 h-3.5 text-[#E84D91]" />
              <span>riellybooth@gmail.com</span>
            </a>
            <span className="text-[#E9B8CA]">·</span>
            <a
              href="https://instagram.com/riellybooth"
              target="_blank"
              rel="noopener noreferrer"
              className="text-[#E84D91] hover:underline transition inline-flex items-center gap-1.5"
            >
              <Instagram className="w-3.5 h-3.5 text-[#E84D91]" />
              <span>@riellybooth</span>
            </a>
            <span className="text-[#E9B8CA]">·</span>
            <a
              href="https://tiktok.com/@riellybooth_"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-[#E84D91] transition inline-flex items-center gap-1.5"
            >
              <TikTokIcon className="w-3.5 h-3.5 text-[#E84D91]" />
              <span>@riellybooth_</span>
            </a>
          </div>
        </footer>
      )}

      <LDRRemoteModal
        isOpen={showLDRModal}
        onClose={() => setShowLDRModal(false)}
        onStartLDRSession={handleStartLDRSession}
      />

      <LDRAmissionModal
        isOpen={!!pendingGuestRequest}
        guestName={pendingGuestRequest?.guestName || "Ayang / Bestie"}
        roomCode={pendingGuestRequest?.roomCode || ""}
        onApprove={() => {
          pendingGuestRequest?.accept();
          setPendingGuestRequest(null);
        }}
        onReject={() => {
          pendingGuestRequest?.reject();
          setPendingGuestRequest(null);
        }}
      />

      <P2PTransferReceiverModal
        isOpen={showReceiverModal}
        status={receiverStatus}
        receivedDataUrl={receivedStripUrl}
        filename={receivedFilename}
        onClose={() => setShowReceiverModal(false)}
      />

      <PrivacyModal
        isOpen={showPrivacyModal}
        onClose={() => setShowPrivacyModal(false)}
      />

      <WhatsNewModal
        isOpen={showWhatsNewModal}
        onClose={() => setShowWhatsNewModal(false)}
        onStartSession={handleStartCapture}
      />
    </main>
  );
}