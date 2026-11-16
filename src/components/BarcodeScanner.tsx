import { useEffect, useRef, useState } from "react";
import { Camera, Flashlight, FlashlightOff, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type BarcodeDetectorResult = { rawValue?: string };
type BarcodeDetectorInstance = {
  detect: (source: HTMLVideoElement) => Promise<BarcodeDetectorResult[]>;
};
type BarcodeDetectorCtor = new (opts?: { formats?: string[] }) => BarcodeDetectorInstance;

function playScanBeep() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.type = "sine";
    osc.frequency.setValueAtTime(1850, ctx.currentTime);
    gain.gain.setValueAtTime(0.12, ctx.currentTime);
    osc.start();
    osc.stop(ctx.currentTime + 0.09);
  } catch {
    // Audio no disponible
  }
}

export function BarcodeScannerButton({
  onScan,
  label,
}: {
  onScan: (code: string) => void;
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [status, setStatus] = useState("Iniciando cámara…");
  const [manualCode, setManualCode] = useState("");
  const [fallbackMode, setFallbackMode] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);

  function stopCamera() {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setTorchOn(false);
    setTorchSupported(false);
  }

  useEffect(() => {
    if (!open) {
      stopCamera();
      return;
    }

    let cancelled = false;
    setFallbackMode(false);
    setStatus("Iniciando cámara…");

    async function start() {
      const DetectorCtor = (window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
      if (!navigator.mediaDevices?.getUserMedia || !DetectorCtor) {
        setFallbackMode(true);
        setStatus("Escáner de cámara no soportado en este navegador. Usa lector USB/Bluetooth o escribe el código.");
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;
        const track = stream.getVideoTracks()[0];
        if (track && typeof track.getCapabilities === "function") {
          const caps = track.getCapabilities() as MediaTrackCapabilities & { torch?: boolean; focusMode?: string[] };
          if (caps.torch) setTorchSupported(true);
          if (caps.focusMode?.includes("continuous")) {
            track.applyConstraints({ advanced: [{ focusMode: "continuous" } as MediaTrackConstraintSet] }).catch(() => {});
          }
        }

        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }

        const detector = new DetectorCtor({
          formats: ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "code_39", "code_93", "itf", "qr_code"],
        });

        setStatus("Apunta al código de barras…");

        timerRef.current = window.setInterval(async () => {
          if (cancelled || !videoRef.current || videoRef.current.readyState < 2) return;
          try {
            const barcodes = await detector.detect(videoRef.current);
            const raw = barcodes.find((b) => b.rawValue)?.rawValue?.trim();
            if (raw) {
              playScanBeep();
              navigator.vibrate?.(80);
              stopCamera();
              setOpen(false);
              onScan(raw);
            }
          } catch {
            // Reintentar en el siguiente frame
          }
        }, 150);
      } catch {
        if (!cancelled) {
          setFallbackMode(true);
          setStatus("No se pudo acceder a la cámara. Verifica permisos o captura el código manualmente.");
        }
      }
    }

    start();
    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [open, onScan]);

  async function toggleTorch() {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({ advanced: [{ torch: next } as MediaTrackConstraintSet] });
      setTorchOn(next);
    } catch {
      // Linterna no soportada en este momento
    }
  }

  function submitManual(e: React.FormEvent) {
    e.preventDefault();
    const clean = manualCode.trim();
    if (!clean) return;
    playScanBeep();
    setManualCode("");
    setOpen(false);
    onScan(clean);
  }

  return (
    <>
      <Button
        type="button"
        variant="secondary"
        onClick={() => setOpen(true)}
        aria-label="Escanear código con cámara"
        className="shrink-0 gap-1.5"
      >
        <Camera className="h-4 w-4" />
        {label ? <span>{label}</span> : null}
      </Button>

      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
          <div className="w-full max-w-md rounded-2xl bg-card p-4 shadow-card space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-extrabold text-primary flex items-center gap-2">
                <Camera className="h-5 w-5" /> Escáner óptico
              </h3>
              <div className="flex items-center gap-1.5">
                {torchSupported && (
                  <Button type="button" size="sm" variant={torchOn ? "default" : "secondary"} onClick={toggleTorch}>
                    {torchOn ? <FlashlightOff className="h-4 w-4" /> : <Flashlight className="h-4 w-4" />}
                  </Button>
                )}
                <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)} aria-label="Cerrar escáner">
                  <X className="h-4 w-4" />
                </Button>
              </div>
            </div>

            {!fallbackMode && (
              <div className="relative aspect-video w-full overflow-hidden rounded-xl bg-black">
                <video ref={videoRef} autoPlay playsInline muted className="h-full w-full object-cover" />
                <div className="pointer-events-none absolute inset-x-8 top-1/2 -translate-y-1/2 h-0.5 bg-red-500/80 shadow-[0_0_8px_rgba(239,68,68,0.9)]" />
              </div>
            )}

            <p className="text-xs text-muted-foreground text-center">{status}</p>

            <form onSubmit={submitManual} className="flex gap-2">
              <Input
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                placeholder="Lector USB/Bluetooth o código manual"
                inputMode="numeric"
                autoFocus={fallbackMode}
              />
              <Button type="submit">Usar</Button>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
