import { useState } from "react";
import {
  ShieldCheck,
  QrCode,
  UserPlus,
  LogIn,
  Radio,
  UserCheck,
  Sparkles,
  AlertCircle,
  ArrowRight,
  Lock,
  Cpu,
} from "lucide-react";
import { apiRequest, setToken } from "../api";

const DEMO_ACCOUNTS = [
  {
    role: "Student",
    email: "student@campus.edu",
    password: "Student@123",
    accent: "from-cyan-500 to-blue-600",
    pill: "bg-cyan-500/15 text-cyan-300 border-cyan-400/30",
    desc: "Live catalog, 60s anti-spoof QR pass, reservations & FIFO waitlist",
  },
  {
    role: "Lab Assistant",
    email: "assistant@campus.edu",
    password: "Assist@123",
    accent: "from-emerald-500 to-teal-600",
    pill: "bg-emerald-500/15 text-emerald-300 border-emerald-400/30",
    desc: "Dual-QR Kiosk checkout, composite kit inspection & condition photos",
  },
  {
    role: "Admin",
    email: "admin@campus.edu",
    password: "Admin@123",
    accent: "from-violet-500 to-indigo-600",
    pill: "bg-violet-500/15 text-violet-300 border-violet-400/30",
    desc: "Asset & kit CRUD, printable QR labels, policy rules, waivers & audit log",
  },
];

export default function AuthPage({ onAuthSuccess }) {
  const [mode, setMode] = useState("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [campusId, setCampusId] = useState("");
  const [department, setDepartment] = useState("Computer Science & Engineering");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function submitAuth(targetEmail, targetPassword) {
    setError("");
    setLoading(true);
    try {
      const endpoint = mode === "login" ? "/api/auth/login" : "/api/auth/register";
      const body =
        mode === "login"
          ? { email: targetEmail, password: targetPassword }
          : {
              email: targetEmail,
              password: targetPassword,
              full_name: fullName,
              campus_id: campusId,
              department,
            };
      const data = await apiRequest(endpoint, {
        method: "POST",
        body: JSON.stringify(body),
      });
      setToken(data.access_token);
      onAuthSuccess(data.user);
    } catch (err) {
      setError(err.message || "Authentication failed");
    } finally {
      setLoading(false);
    }
  }

  function handleFormSubmit(e) {
    e.preventDefault();
    submitAuth(email, password);
  }

  async function quickDemoLogin(acc) {
    setMode("login");
    setEmail(acc.email);
    setPassword(acc.password);
    setError("");
    setLoading(true);
    try {
      const data = await apiRequest("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ email: acc.email, password: acc.password }),
      });
      setToken(data.access_token);
      onAuthSuccess(data.user);
    } catch (err) {
      setError(err.message || "Demo login failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-slate-950 px-4 py-10 text-slate-100">
      {/* Ambient Radial Highlights */}
      <div className="pointer-events-none absolute -top-40 -left-32 h-96 w-96 rounded-full bg-cyan-500/20 blur-3xl" />
      <div className="pointer-events-none absolute -right-32 -bottom-40 h-96 w-96 rounded-full bg-violet-600/20 blur-3xl" />
      <div className="bg-lab-grid pointer-events-none absolute inset-0 opacity-60" />

      <div className="relative z-10 grid w-full max-w-5xl overflow-hidden rounded-3xl border border-white/10 bg-slate-900/80 shadow-2xl backdrop-blur-xl lg:grid-cols-12">
        {/* Left Command Brand Panel */}
        <div className="flex flex-col justify-between border-b border-white/10 bg-gradient-to-b from-slate-900 via-slate-900/95 to-slate-950 p-8 lg:col-span-6 lg:border-r lg:border-b-0">
          <div>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-cyan-500 to-blue-600 shadow-lg shadow-cyan-500/25">
                  <QrCode className="h-6 w-6 text-white" />
                </div>
                <div>
                  <h1 className="text-xl font-extrabold tracking-tight text-white">
                    LabVault
                  </h1>
                  <p className="text-xs text-slate-400">
                    Campus Equipment & Library Control Plane
                  </p>
                </div>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-semibold text-emerald-300">
                <Radio className="h-3 w-3 animate-pulse" />
                WS Live Sync
              </span>
            </div>

            <div className="mt-7 grid grid-cols-2 gap-3">
              <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-3.5">
                <ShieldCheck className="h-5 w-5 text-cyan-400" />
                <div className="mt-2 text-xs font-bold text-white">Dual-QR Handshake</div>
                <p className="mt-0.5 text-[11px] leading-relaxed text-slate-400">
                  60s HMAC student pass + signed asset tags in ACID locks.
                </p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-3.5">
                <Cpu className="h-5 w-5 text-violet-400" />
                <div className="mt-2 text-xs font-bold text-white">Composite Kit BOM</div>
                <p className="mt-0.5 text-[11px] leading-relaxed text-slate-400">
                  Part-by-part check-in, FIFO waitlists & immutable audit trail.
                </p>
              </div>
            </div>
          </div>

          <div className="mt-8">
            <div className="mb-3 flex items-center gap-2 text-[11px] font-bold tracking-widest text-cyan-400 uppercase">
              <Sparkles className="h-3.5 w-3.5" />
              Instant Role Switcher (Demo)
            </div>
            <div className="space-y-2.5">
              {DEMO_ACCOUNTS.map((acc) => (
                <button
                  key={acc.email}
                  type="button"
                  disabled={loading}
                  onClick={() => quickDemoLogin(acc)}
                  className="group flex w-full items-center justify-between gap-3 rounded-2xl border border-white/10 bg-white/[0.03] p-3.5 text-left transition hover:border-cyan-400/50 hover:bg-white/[0.07] disabled:opacity-50"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className={`rounded-md border px-2 py-0.5 text-[10px] font-bold uppercase ${acc.pill}`}
                      >
                        {acc.role}
                      </span>
                      <span className="truncate font-mono text-xs text-slate-200">
                        {acc.email}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-400">{acc.desc}</p>
                  </div>
                  <span
                    className={`inline-flex shrink-0 items-center gap-1 rounded-xl bg-gradient-to-r ${acc.accent} px-3 py-1.5 text-xs font-bold text-white shadow-sm transition group-hover:scale-[1.03]`}
                  >
                    Enter <ArrowRight className="h-3.5 w-3.5" />
                  </span>
                </button>
              ))}
            </div>
            <p className="mt-3 text-[11px] text-slate-500">
              Extra student account: <code className="text-slate-300">ananya@campus.edu</code> /{" "}
              <code className="text-slate-300">Student@123</code>
            </p>
          </div>
        </div>

        {/* Right Credentials Form */}
        <div className="flex flex-col justify-center bg-slate-900/40 p-8 lg:col-span-6">
          <div className="mb-6 flex rounded-2xl border border-white/10 bg-slate-950/70 p-1">
            <button
              type="button"
              onClick={() => {
                setMode("login");
                setError("");
              }}
              className={`flex flex-1 items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-bold transition ${
                mode === "login"
                  ? "bg-gradient-to-r from-cyan-500 to-blue-600 text-white shadow-sm"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              <LogIn className="h-4 w-4" />
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("register");
                setError("");
              }}
              className={`flex flex-1 items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-bold transition ${
                mode === "register"
                  ? "bg-gradient-to-r from-cyan-500 to-blue-600 text-white shadow-sm"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              <UserPlus className="h-4 w-4" />
              Register Student
            </button>
          </div>

          <div className="flex items-center gap-2">
            <Lock className="h-4 w-4 text-cyan-400" />
            <h2 className="text-xl font-extrabold text-white">
              {mode === "login" ? "Authenticate Session" : "Provision Student Account"}
            </h2>
          </div>
          <p className="mt-1 text-xs text-slate-400">
            {mode === "login"
              ? "Sign in with campus credentials or click a demo role on the left."
              : "Self-registration provisions a strict Student RBAC account."}
          </p>

          {error && (
            <div className="mt-4 flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleFormSubmit} className="mt-5 space-y-4">
            {mode === "register" && (
              <>
                <div>
                  <label className="mb-1.5 block text-[11px] font-bold tracking-wide text-slate-300 uppercase">
                    Full Name
                  </label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="e.g., Rohan Verma"
                    className="w-full rounded-xl border border-white/15 bg-slate-950/70 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-cyan-400 focus:ring-2 focus:ring-cyan-500/20 focus:outline-none"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1.5 block text-[11px] font-bold tracking-wide text-slate-300 uppercase">
                      Campus ID
                    </label>
                    <input
                      type="text"
                      required
                      value={campusId}
                      onChange={(e) => setCampusId(e.target.value)}
                      placeholder="STU-2026-112"
                      className="w-full rounded-xl border border-white/15 bg-slate-950/70 px-3.5 py-2.5 font-mono text-sm text-white placeholder-slate-500 focus:border-cyan-400 focus:ring-2 focus:ring-cyan-500/20 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-[11px] font-bold tracking-wide text-slate-300 uppercase">
                      Department
                    </label>
                    <input
                      type="text"
                      required
                      value={department}
                      onChange={(e) => setDepartment(e.target.value)}
                      className="w-full rounded-xl border border-white/15 bg-slate-950/70 px-3.5 py-2.5 text-sm text-white focus:border-cyan-400 focus:ring-2 focus:ring-cyan-500/20 focus:outline-none"
                    />
                  </div>
                </div>
              </>
            )}

            <div>
              <label className="mb-1.5 block text-[11px] font-bold tracking-wide text-slate-300 uppercase">
                Campus Email
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@campus.edu"
                className="w-full rounded-xl border border-white/15 bg-slate-950/70 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-cyan-400 focus:ring-2 focus:ring-cyan-500/20 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-[11px] font-bold tracking-wide text-slate-300 uppercase">
                Password
              </label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-xl border border-white/15 bg-slate-950/70 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-cyan-400 focus:ring-2 focus:ring-cyan-500/20 focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 px-4 py-3 text-sm font-bold text-white shadow-lg shadow-cyan-500/20 transition hover:brightness-110 disabled:opacity-60"
            >
              <UserCheck className="h-4 w-4" />
              {loading
                ? "Verifying..."
                : mode === "login"
                ? "Sign In to Workspace"
                : "Create Student Account"}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
