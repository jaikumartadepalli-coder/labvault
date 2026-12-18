import { useCallback, useEffect, useRef, useState } from "react";
import {
  QrCode,
  LogOut,
  Wifi,
  WifiOff,
  ScanLine,
  Package,
  ListOrdered,
  Receipt,
  Sliders,
  ShieldAlert,
  FileText,
  CheckCircle2,
  AlertCircle,
  Info,
  Database,
  Sun,
  Moon,
  Menu,
  X,
} from "lucide-react";
import { apiRequest, getToken, getWsUrl, setToken } from "./api";
import AuthPage from "./components/AuthPage";
import StudentDashboard from "./components/StudentDashboard";
import AssistantKiosk from "./components/AssistantKiosk";
import AdminConsole from "./components/AdminConsole";

export default function App() {
  const [user, setUser] = useState(null);
  const [booting, setBooting] = useState(true);
  const [wsConnected, setWsConnected] = useState(false);
  const [darkMode, setDarkMode] = useState(() => {
    return localStorage.getItem("labvault_theme") === "dark";
  });
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  // Shared live state synchronized via WebSockets
  const [assets, setAssets] = useState([]);
  const [categories, setCategories] = useState([]);
  const [reservations, setReservations] = useState([]);
  const [waitlist, setWaitlist] = useState([]);
  const [loans, setLoans] = useState([]);
  const [fines, setFines] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [stats, setStats] = useState(null);

  // Unified sidebar navigation section per role
  const [navSection, setNavSection] = useState("catalog");
  const [toasts, setToasts] = useState([]);
  const wsRef = useRef(null);

  useEffect(() => {
    localStorage.setItem("labvault_theme", darkMode ? "dark" : "light");
  }, [darkMode]);

  const defaultSectionForRole = (role) => {
    if (role === "admin") return "inventory";
    if (role === "lab_assistant") return "kiosk";
    return "catalog";
  };

  const notify = useCallback((type, message) => {
    const id = `${Date.now()}-${Math.random()}`;
    setToasts((prev) => [...prev.slice(-3), { id, type, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const refreshAll = useCallback(
    async (activeUser) => {
      const u = activeUser || user;
      if (!u) return;
      try {
        const includeRetired = u.role === "admin";
        const [catData, assetData, resData, wlData, loanData, fineData, statsData] =
          await Promise.all([
            apiRequest("/api/categories"),
            apiRequest(`/api/assets?include_retired=${includeRetired}`),
            apiRequest("/api/reservations"),
            apiRequest("/api/waitlist"),
            apiRequest("/api/loans"),
            apiRequest("/api/fines"),
            apiRequest("/api/dashboard/stats"),
          ]);
        setCategories(catData);
        setAssets(assetData);
        setReservations(resData);
        setWaitlist(wlData);
        setLoans(loanData);
        setFines(fineData);
        setStats(statsData);

        if (u.role === "admin" || u.role === "lab_assistant") {
          const logs = await apiRequest("/api/audit-logs?limit=100");
          setAuditLogs(logs);
        }
      } catch (err) {
        if (err.status === 401) {
          setToken("");
          setUser(null);
        }
      }
    },
    [user]
  );

  useEffect(() => {
    async function boot() {
      const token = getToken();
      if (!token) {
        setBooting(false);
        return;
      }
      try {
        const me = await apiRequest("/api/auth/me");
        setUser(me);
        setNavSection(defaultSectionForRole(me.role));
        await refreshAll(me);
      } catch {
        setToken("");
      } finally {
        setBooting(false);
      }
    }
    boot();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    let retryTimer = null;
    let pingTimer = null;

    function connect() {
      if (cancelled) return;
      const ws = new WebSocket(getWsUrl());
      wsRef.current = ws;

      ws.onopen = () => {
        setWsConnected(true);
        pingTimer = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send("ping");
          }
        }, 25000);
      };

      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(evt.data);
          if (msg.type === "PONG") return;
          refreshAll(user);
          if (msg.type === "WAITLIST_PROMOTED" && msg.payload?.user_id === user.id) {
            notify(
              "success",
              `You were promoted from the waitlist for ${msg.payload.asset_name}!`
            );
          } else if (msg.type === "LOAN_ISSUED" && msg.payload?.user_id === user.id) {
            notify("success", `Loan issued: ${msg.payload.asset_name}`);
          } else if (msg.type === "FINE_WAIVED" && msg.payload?.user_id === user.id) {
            notify("success", `Your ₹${msg.payload.amount} fine was waived by Admin!`);
          }
        } catch {
          // ignore malformed frames
        }
      };

      ws.onclose = () => {
        setWsConnected(false);
        if (pingTimer) clearInterval(pingTimer);
        if (!cancelled) {
          retryTimer = setTimeout(connect, 2500);
        }
      };

      ws.onerror = () => {
        ws.close();
      };
    }

    connect();
    return () => {
      cancelled = true;
      if (retryTimer) clearTimeout(retryTimer);
      if (pingTimer) clearInterval(pingTimer);
      if (wsRef.current) wsRef.current.close();
    };
  }, [user, refreshAll, notify]);

  function handleAuthSuccess(loggedInUser) {
    setMobileNavOpen(false);
    setUser(loggedInUser);
    setNavSection(defaultSectionForRole(loggedInUser.role));
    refreshAll(loggedInUser);
  }

  function handleLogout() {
    setMobileNavOpen(false);
    setToken("");
    setUser(null);
    setWsConnected(false);
  }

  if (booting) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 text-sm font-semibold text-cyan-300">
        Initializing LabVault Control Plane...
      </div>
    );
  }

  if (!user) {
    return <AuthPage onAuthSuccess={handleAuthSuccess} />;
  }

  const activeResCount = reservations.filter((r) => r.status === "ACTIVE").length;
  const waitingCount = waitlist.filter((w) => w.status === "WAITING").length;
  const activeLoansCount = loans.filter((l) => l.status === "ISSUED").length;
  const pendingWaiversCount = fines.filter((f) => f.status === "WAIVER_REQUESTED").length;

  const navItems =
    user.role === "admin"
      ? [
          { id: "inventory", label: "Assets & Kits", icon: Package, badge: assets.length },
          { id: "categories", label: "Loan & Fine Rules", icon: Sliders, badge: categories.length },
          { id: "fines", label: "Fine Waivers", icon: ShieldAlert, badge: pendingWaiversCount },
          { id: "audit", label: "Immutable Audit", icon: FileText, badge: auditLogs.length },
          { id: "kiosk", label: "Kiosk Scanner", icon: ScanLine },
        ]
      : user.role === "lab_assistant"
      ? [
          { id: "kiosk", label: "Dual-QR Kiosk", icon: ScanLine, badge: activeLoansCount },
          { id: "catalog", label: "Live Catalog", icon: Package, badge: assets.length },
          { id: "queue", label: "Reservations & Queue", icon: ListOrdered, badge: activeResCount + waitingCount },
          { id: "loans", label: "My Loans & Fines", icon: Receipt },
        ]
      : [
          { id: "catalog", label: "Live Catalog", icon: Package, badge: assets.length },
          { id: "queue", label: "Reservations & Queue", icon: ListOrdered, badge: activeResCount + waitingCount },
          { id: "loans", label: "Loans & Fines", icon: Receipt, badge: activeLoansCount },
        ];

  const roleBadge =
    user.role === "admin"
      ? "bg-violet-500/20 text-violet-300 border-violet-400/30"
      : user.role === "lab_assistant"
      ? "bg-emerald-500/20 text-emerald-300 border-emerald-400/30"
      : "bg-cyan-500/20 text-cyan-300 border-cyan-400/30";

  const activeNavTitle =
    navItems.find((i) => i.id === navSection)?.label || "Workspace";

  return (
    <div className={darkMode ? "dark" : ""}>
      <div className="flex min-h-screen bg-slate-100 text-slate-900 transition-colors dark:bg-slate-950 dark:text-slate-100">
        {/* Mobile Backdrop */}
        {mobileNavOpen && (
          <div
            onClick={() => setMobileNavOpen(false)}
            className="fixed inset-0 z-40 bg-slate-950/60 backdrop-blur-xs md:hidden"
          />
        )}

        {/* Obsidian Command Sidebar */}
        <aside
          className={`no-print fixed inset-y-0 left-0 z-50 flex w-64 shrink-0 flex-col justify-between border-r border-slate-800/80 bg-slate-950 px-4 py-5 text-slate-100 transition-transform md:static md:translate-x-0 ${
            mobileNavOpen ? "translate-x-0" : "-translate-x-full"
          }`}
        >
          <div>
            <div className="flex items-center justify-between px-2">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-br from-cyan-500 to-blue-600 shadow-lg shadow-cyan-500/20">
                  <QrCode className="h-5 w-5 text-white" />
                </div>
                <div>
                  <div className="text-base font-extrabold tracking-tight text-white">
                    LabVault
                  </div>
                  <div className="text-[10px] font-medium text-slate-400">
                    Asset Lifecycle OS
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 md:hidden"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-7 px-2 text-[10px] font-bold tracking-widest text-slate-500 uppercase">
              Workspace Navigation
            </div>

            <nav className="mt-2.5 space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = navSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setNavSection(item.id);
                      setMobileNavOpen(false);
                    }}
                    className={`flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-xs font-semibold transition ${
                      active
                        ? "bg-gradient-to-r from-cyan-500/20 to-blue-600/20 text-cyan-300 ring-1 ring-cyan-400/30"
                        : "text-slate-400 hover:bg-white/[0.04] hover:text-slate-100"
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className={`h-4 w-4 ${active ? "text-cyan-400" : "text-slate-500"}`} />
                      {item.label}
                    </span>
                    {typeof item.badge === "number" && (
                      <span
                        className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-bold ${
                          active
                            ? "bg-cyan-400/20 text-cyan-200"
                            : "bg-slate-800 text-slate-400"
                        }`}
                      >
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Bottom User & Telemetry Footer */}
          <div className="space-y-3 border-t border-slate-800/80 pt-4">
            <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className={`rounded-md border px-2 py-0.5 text-[10px] font-bold uppercase ${roleBadge}`}>
                  {user.role.replace("_", " ")}
                </span>
                <span className="font-mono text-[10px] text-slate-400">{user.campus_id}</span>
              </div>
              <div className="mt-2 truncate text-xs font-bold text-white">
                {user.full_name}
              </div>
              <div className="truncate text-[11px] text-slate-400">{user.department}</div>
            </div>

            <button
              type="button"
              onClick={handleLogout}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-800 bg-slate-900/60 px-3 py-2.5 text-xs font-semibold text-slate-300 transition hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-300"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign Out
            </button>
          </div>
        </aside>

        {/* Main Content Column */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Top Command Header */}
          <header className="no-print sticky top-0 z-30 border-b border-slate-200/80 bg-white/85 px-4 py-3 backdrop-blur-md sm:px-6 dark:border-slate-800 dark:bg-slate-900/85">
            <div className="mx-auto flex max-w-7xl items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setMobileNavOpen(true)}
                  className="rounded-xl border border-slate-200 p-2 text-slate-600 md:hidden dark:border-slate-700 dark:text-slate-300"
                >
                  <Menu className="h-4 w-4" />
                </button>
                <div>
                  <h1 className="text-base font-extrabold tracking-tight text-slate-900 sm:text-lg dark:text-white">
                    {activeNavTitle}
                  </h1>
                  <p className="hidden text-[11px] text-slate-500 sm:block dark:text-slate-400">
                    Real-time QR asset custody, reservations & automated policy engine
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2.5">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-bold ${
                    wsConnected
                      ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-500/30"
                      : "bg-amber-50 text-amber-700 ring-1 ring-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-500/30"
                  }`}
                >
                  {wsConnected ? (
                    <>
                      <Wifi className="h-3.5 w-3.5 animate-pulse" />
                      Live Sync
                    </>
                  ) : (
                    <>
                      <WifiOff className="h-3.5 w-3.5" />
                      Reconnecting
                    </>
                  )}
                </span>

                {stats?.db_dialect && (
                  <span className="hidden items-center gap-1.5 rounded-full border border-slate-200 bg-slate-100 px-3 py-1 font-mono text-[11px] font-semibold text-slate-600 sm:inline-flex dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                    <Database className="h-3 w-3" /> {stats.db_dialect}
                  </span>
                )}

                <button
                  type="button"
                  onClick={() => setDarkMode((d) => !d)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 shadow-2xs transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  title="Toggle Dark / Light Theme"
                >
                  {darkMode ? (
                    <>
                      <Sun className="h-3.5 w-3.5 text-amber-400" />
                      <span className="hidden sm:inline">Light</span>
                    </>
                  ) : (
                    <>
                      <Moon className="h-3.5 w-3.5 text-slate-600" />
                      <span className="hidden sm:inline">Dark</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </header>

          {/* Workspace Body */}
          <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6">
            {user.role === "student" && (
              <StudentDashboard
                user={user}
                activeTab={navSection}
                onTabChange={setNavSection}
                assets={assets}
                categories={categories}
                reservations={reservations}
                waitlist={waitlist}
                loans={loans}
                fines={fines}
                onRefreshAll={() => refreshAll(user)}
                notify={notify}
              />
            )}

            {user.role === "lab_assistant" && navSection === "kiosk" && (
              <AssistantKiosk
                assets={assets}
                loans={loans}
                onRefreshAll={() => refreshAll(user)}
                notify={notify}
              />
            )}

            {user.role === "lab_assistant" && navSection !== "kiosk" && (
              <StudentDashboard
                user={user}
                activeTab={navSection}
                onTabChange={setNavSection}
                assets={assets}
                categories={categories}
                reservations={reservations}
                waitlist={waitlist}
                loans={loans}
                fines={fines}
                onRefreshAll={() => refreshAll(user)}
                notify={notify}
              />
            )}

            {user.role === "admin" && navSection !== "kiosk" && (
              <AdminConsole
                tab={navSection}
                onTabChange={setNavSection}
                stats={stats}
                assets={assets}
                categories={categories}
                fines={fines}
                auditLogs={auditLogs}
                onRefreshAll={() => refreshAll(user)}
                notify={notify}
              />
            )}

            {user.role === "admin" && navSection === "kiosk" && (
              <AssistantKiosk
                assets={assets}
                loans={loans}
                onRefreshAll={() => refreshAll(user)}
                notify={notify}
              />
            )}
          </main>
        </div>

        {/* Toast Notifications */}
        <div className="no-print fixed right-4 bottom-4 z-50 flex max-w-sm flex-col gap-2">
          {toasts.map((t) => (
            <div
              key={t.id}
              className={`flex items-start gap-2.5 rounded-2xl border px-4 py-3 text-xs font-semibold shadow-xl backdrop-blur-md ${
                t.type === "error"
                  ? "border-rose-300 bg-rose-50/95 text-rose-800 dark:border-rose-500/40 dark:bg-rose-950/90 dark:text-rose-200"
                  : t.type === "success"
                  ? "border-emerald-300 bg-emerald-50/95 text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-950/90 dark:text-emerald-200"
                  : "border-cyan-300 bg-cyan-50/95 text-cyan-800 dark:border-cyan-500/40 dark:bg-cyan-950/90 dark:text-cyan-200"
              }`}
            >
              {t.type === "error" ? (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              ) : t.type === "success" ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              ) : (
                <Info className="mt-0.5 h-4 w-4 shrink-0" />
              )}
              <span>{t.message}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
