import { useRef, useState } from "react";
import { QRCodeCanvas } from "qrcode.react";
import { Download, Printer, X, ShieldCheck, Copy, Check } from "lucide-react";

export default function QrLabelModal({ asset, onClose }) {
  const canvasWrapRef = useRef(null);
  const [copied, setCopied] = useState(false);

  if (!asset) return null;

  function downloadPng() {
    const canvas = canvasWrapRef.current?.querySelector("canvas");
    if (!canvas) return;

    const labelCanvas = document.createElement("canvas");
    labelCanvas.width = 420;
    labelCanvas.height = 500;
    const ctx = labelCanvas.getContext("2d");

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, labelCanvas.width, labelCanvas.height);

    ctx.strokeStyle = "#0f172a";
    ctx.lineWidth = 4;
    ctx.strokeRect(10, 10, labelCanvas.width - 20, labelCanvas.height - 20);

    ctx.fillStyle = "#0f172a";
    ctx.font = "bold 20px sans-serif";
    ctx.fillText("LABVAULT ASSET LABEL", 28, 46);

    ctx.fillStyle = "#0891b2";
    ctx.font = "bold 16px monospace";
    ctx.fillText(asset.asset_code, 28, 72);

    ctx.drawImage(canvas, 85, 92, 250, 250);

    ctx.fillStyle = "#0f172a";
    ctx.font = "bold 16px sans-serif";
    const nameText = asset.name.length > 36 ? `${asset.name.slice(0, 35)}…` : asset.name;
    ctx.fillText(nameText, 28, 376);

    ctx.fillStyle = "#475569";
    ctx.font = "14px sans-serif";
    ctx.fillText(`Location: ${asset.location}`, 28, 404);
    ctx.fillText(`Category: ${asset.category_name}`, 28, 428);

    ctx.fillStyle = "#64748b";
    ctx.font = "11px monospace";
    ctx.fillText(asset.asset_qr_token, 28, 466);

    const url = labelCanvas.toDataURL("image/png");
    const a = document.createElement("a");
    a.href = url;
    a.download = `${asset.asset_code}-QR-Label.png`;
    a.click();
  }

  function copyToken() {
    navigator.clipboard.writeText(asset.asset_qr_token);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-xs">
      <div className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="no-print mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-cyan-500" />
            <h3 className="text-lg font-extrabold text-slate-900 dark:text-white">
              Physical Asset QR Label
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex flex-col items-center rounded-2xl border-2 border-slate-900 bg-white p-5 text-center">
          <div className="text-xs font-bold tracking-widest text-slate-500 uppercase">
            LabVault Cryptographic Asset Tag
          </div>
          <div className="mt-1 font-mono text-sm font-bold text-cyan-700">
            {asset.asset_code}
          </div>

          <div ref={canvasWrapRef} className="my-4 rounded-xl border border-slate-200 bg-white p-3">
            <QRCodeCanvas
              value={asset.asset_qr_token}
              size={200}
              level="M"
              includeMargin={false}
            />
          </div>

          <div className="text-base font-bold text-slate-900">{asset.name}</div>
          <div className="mt-1 text-xs text-slate-500">
            {asset.location} • {asset.category_name}
          </div>

          <div className="mt-3 flex w-full items-center justify-between gap-2 rounded-lg bg-slate-100 px-2.5 py-1.5 font-mono text-[11px] text-slate-600">
            <span className="truncate">{asset.asset_qr_token}</span>
            <button
              type="button"
              onClick={copyToken}
              className="no-print shrink-0 rounded p-1 text-slate-500 hover:bg-white hover:text-cyan-600"
              title="Copy signed QR token"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>

        <div className="no-print mt-5 flex gap-3">
          <button
            type="button"
            onClick={downloadPng}
            className="flex flex-1 items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-cyan-500 to-blue-600 px-4 py-2.5 text-sm font-bold text-white shadow-md"
          >
            <Download className="h-4 w-4" />
            Download PNG
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="flex items-center justify-center gap-2 rounded-2xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <Printer className="h-4 w-4" />
            Print
          </button>
        </div>
      </div>
    </div>
  );
}
