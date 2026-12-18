import { useEffect, useId, useRef, useState } from "react";
import { Html5Qrcode } from "html5-qrcode";
import { Camera, CameraOff, Upload, AlertCircle } from "lucide-react";

export default function QrCameraScanner({ onScan, label = "Live Camera QR Scanner" }) {
  const rawId = useId().replace(/:/g, "");
  const elementId = `qr-reader-${rawId}`;
  const scannerRef = useRef(null);
  const fileInputRef = useRef(null);

  const [isScanning, setIsScanning] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    return () => {
      stopScanner();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function startScanner() {
    setErrorMsg("");
    try {
      if (!scannerRef.current) {
        scannerRef.current = new Html5Qrcode(elementId);
      }
      await scannerRef.current.start(
        { facingMode: "environment" },
        { fps: 10, qrbox: { width: 220, height: 220 } },
        (decodedText) => {
          onScan(decodedText);
          stopScanner();
        },
        () => {}
      );
      setIsScanning(true);
    } catch (err) {
      setIsScanning(false);
      setErrorMsg(
        err?.message ||
          "Camera unavailable or permission denied. You can scan an uploaded QR image or paste a signed QR token below."
      );
    }
  }

  async function stopScanner() {
    if (scannerRef.current && isScanning) {
      try {
        await scannerRef.current.stop();
      } catch {
        // ignore cleanup error
      }
    }
    setIsScanning(false);
  }

  async function handleFileScan(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg("");
    try {
      const tempScanner = scannerRef.current || new Html5Qrcode(elementId);
      scannerRef.current = tempScanner;
      const decoded = await tempScanner.scanFile(file, true);
      onScan(decoded);
    } catch {
      setErrorMsg("Could not detect a valid QR code in that image file.");
    } finally {
      e.target.value = "";
    }
  }

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-900/95 p-3 text-white">
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="flex items-center gap-2 text-xs font-semibold tracking-wide text-slate-200 uppercase">
          <Camera className="h-4 w-4 text-emerald-400" />
          {label}
        </span>
        <div className="flex items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={handleFileScan}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
          >
            <Upload className="h-3.5 w-3.5" />
            Scan Image
          </button>
          {!isScanning ? (
            <button
              type="button"
              onClick={startScanner}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
            >
              <Camera className="h-3.5 w-3.5" />
              Start Webcam
            </button>
          ) : (
            <button
              type="button"
              onClick={stopScanner}
              className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-500"
            >
              <CameraOff className="h-3.5 w-3.5" />
              Stop Camera
            </button>
          )}
        </div>
      </div>

      <div
        id={elementId}
        className={`overflow-hidden rounded-lg bg-slate-950 ${
          isScanning ? "min-h-[220px]" : "hidden"
        }`}
      />

      {!isScanning && !errorMsg && (
        <div className="flex h-24 items-center justify-center rounded-lg border border-dashed border-slate-700 bg-slate-950/60 text-center text-xs text-slate-400">
          Click <strong className="mx-1 text-slate-200">Start Webcam</strong> for live mobile/laptop QR scanning, or upload a QR image.
        </div>
      )}

      {errorMsg && (
        <div className="mt-2 flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-2.5 text-xs text-amber-200">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <span>{errorMsg}</span>
        </div>
      )}
    </div>
  );
}
