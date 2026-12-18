import { useCallback, useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { RefreshCw, ShieldCheck, Copy, Check, Clock } from "lucide-react";
import { apiRequest } from "../api";

export default function DynamicUserQrPass({ user, onTokenChange }) {
  const [passData, setPassData] = useState(null);
  const [secondsLeft, setSecondsLeft] = useState(60);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);

  const fetchPass = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiRequest("/api/auth/qr-pass");
      setPassData(data);
      const nowSec = Math.floor(Date.now() / 1000);
      setSecondsLeft(Math.max(1, data.expires_at - nowSec));
      if (onTokenChange) onTokenChange(data.user_qr_token);
    } catch {
      // handled gracefully
    } finally {
      setLoading(false);
    }
  }, [onTokenChange]);

  useEffect(() => {
    fetchPass();
  }, [fetchPass]);

  useEffect(() => {
    const timer = setInterval(() => {
      if (!passData) return;
      const nowSec = Math.floor(Date.now() / 1000);
      const rem = passData.expires_at - nowSec;
      if (rem <= 0) {
        fetchPass();
      } else {
        setSecondsLeft(rem);
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [passData, fetchPass]);

  const ttl = passData?.ttl_seconds || 60;
  const pct = Math.max(0, Math.min(100, (secondsLeft / ttl) * 100));
  const radius = 20;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - pct / 100);
  const isExpiring = secondsLeft <= 12;

  function handleCopy() {
    if (!passData?.user_qr_token) return;
    navigator.clipboard.writeText(passData.user_qr_token);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  return (
    <div className="relative overflow-hidden rounded-3xl border border-cyan-500/30 bg-gradient-to-br from-slate-950 via-slate-900 to-cyan-950 p-5 text-white shadow-xl">
      <div className="pointer-events-none absolute -top-12 -right-12 h-36 w-36 rounded-full bg-cyan-500/20 blur-2xl" />

      <div className="relative flex items-center justify-between gap-3">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-cyan-400/30 bg-cyan-500/15 px-2.5 py-0.5 text-[10px] font-bold tracking-wide text-cyan-300 uppercase">
            <ShieldCheck className="h-3 w-3" />
            60s Anti-Spoof Pass
          </span>
          <h3 className="mt-2 text-base font-extrabold tracking-tight">{user.full_name}</h3>
          <p className="font-mono text-xs text-cyan-200/80">{user.campus_id}</p>
        </div>

        {/* Circular SVG Countdown Ring */}
        <div className="flex items-center gap-2">
          <div className="relative flex h-12 w-12 items-center justify-center">
            <svg className="h-12 w-12 -rotate-90" viewBox="0 0 48 48">
              <circle
                cx="24"
                cy="24"
                r={radius}
                stroke="rgba(255,255,255,0.12)"
                strokeWidth="4"
                fill="none"
              />
              <circle
                cx="24"
                cy="24"
                r={radius}
                stroke={isExpiring ? "#fbbf24" : "#22d3ee"}
                strokeWidth="4"
                strokeLinecap="round"
                fill="none"
                strokeDasharray={circumference}
                strokeDashoffset={dashOffset}
                className="transition-all duration-500"
              />
            </svg>
            <span
              className={`absolute font-mono text-xs font-extrabold ${
                isExpiring ? "text-amber-300" : "text-cyan-300"
              }`}
            >
              {secondsLeft}s
            </span>
          </div>

          <button
            type="button"
            onClick={fetchPass}
            disabled={loading}
            className="rounded-xl border border-white/10 bg-white/10 p-2 text-slate-200 transition hover:bg-white/20 disabled:opacity-50"
            title="Refresh Now"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      <div className="relative my-4 flex flex-col items-center">
        <div className="rounded-2xl bg-white p-3.5 shadow-lg ring-4 ring-cyan-400/20">
          {passData?.user_qr_token ? (
            <QRCodeSVG
              value={passData.user_qr_token}
              size={162}
              level="M"
              includeMargin={false}
            />
          ) : (
            <div className="flex h-[162px] w-[162px] items-center justify-center text-xs text-slate-400">
              Signing QR...
            </div>
          )}
        </div>
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between text-[11px] text-slate-300">
          <span className="flex items-center gap-1.5">
            <Clock className="h-3.5 w-3.5 text-cyan-400" />
            HMAC-SHA256 Live Window
          </span>
          <span className="font-mono font-bold text-cyan-300">
            {secondsLeft}s / {ttl}s
          </span>
        </div>

        {passData?.user_qr_token && (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-black/35 px-3 py-2 font-mono text-[11px] text-cyan-200">
            <span className="truncate">{passData.user_qr_token}</span>
            <button
              type="button"
              onClick={handleCopy}
              className="shrink-0 rounded-lg bg-white/10 px-2.5 py-1 text-[10px] font-bold text-white transition hover:bg-white/20"
            >
              {copied ? (
                <span className="flex items-center gap-1 text-emerald-300">
                  <Check className="h-3 w-3" /> Copied
                </span>
              ) : (
                <span className="flex items-center gap-1">
                  <Copy className="h-3 w-3" /> Copy
                </span>
              )}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
