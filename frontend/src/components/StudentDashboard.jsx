import { useMemo, useState } from "react";
import {
  Search,
  Package,
  Clock,
  AlertTriangle,
  CheckCircle2,
  ListOrdered,
  Layers,
  MapPin,
  IndianRupee,
  XCircle,
  MessageSquarePlus,
} from "lucide-react";
import { apiRequest, formatDateTime, formatDurationHours } from "../api";
import DynamicUserQrPass from "./DynamicUserQrPass";

export default function StudentDashboard({
  user,
  activeTab = "catalog",
  onTabChange,
  assets,
  categories,
  reservations,
  waitlist,
  loans,
  fines,
  onRefreshAll,
  notify,
}) {
  const [search, setSearch] = useState("");
  const [selectedCat, setSelectedCat] = useState("all");
  const [busyId, setBusyId] = useState(null);
  const [waiverModalFine, setWaiverModalFine] = useState(null);
  const [waiverReason, setWaiverReason] = useState("");

  const filteredAssets = useMemo(() => {
    return assets.filter((a) => {
      if (selectedCat !== "all" && String(a.category_id) !== selectedCat) return false;
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      return (
        a.name.toLowerCase().includes(q) ||
        a.asset_code.toLowerCase().includes(q) ||
        a.location.toLowerCase().includes(q)
      );
    });
  }, [assets, selectedCat, search]);

  const activeReservations = reservations.filter((r) => r.status === "ACTIVE");
  const activeWaitlist = waitlist.filter((w) => w.status === "WAITING");
  const activeLoans = loans.filter((l) => l.status === "ISSUED");
  const pastLoans = loans.filter((l) => l.status !== "ISSUED");

  const unpaidFineSum = fines
    .filter((f) => f.status === "UNPAID" || f.status === "WAIVER_REQUESTED")
    .reduce((acc, f) => acc + f.amount, 0);

  async function handleReserve(asset) {
    setBusyId(`res-${asset.id}`);
    try {
      await apiRequest("/api/reservations", {
        method: "POST",
        body: JSON.stringify({ asset_id: asset.id }),
      });
      notify("success", `Reserved ${asset.name}. Present your QR pass at the lab desk within 24h.`);
      await onRefreshAll();
    } catch (err) {
      notify("error", err.message);
    } finally {
      setBusyId(null);
    }
  }

  async function handleJoinWaitlist(asset) {
    setBusyId(`wl-${asset.id}`);
    try {
      const entry = await apiRequest("/api/waitlist", {
        method: "POST",
        body: JSON.stringify({ asset_id: asset.id }),
      });
      notify("info", `Joined FIFO waitlist for ${asset.name} (Position #${entry.position}).`);
      await onRefreshAll();
    } catch (err) {
      notify("error", err.message);
    } finally {
      setBusyId(null);
    }
  }

  async function handleCancelReservation(resId) {
    setBusyId(`cancel-res-${resId}`);
    try {
      await apiRequest(`/api/reservations/${resId}/cancel`, { method: "POST" });
      notify("info", "Reservation cancelled and stock updated.");
      await onRefreshAll();
    } catch (err) {
      notify("error", err.message);
    } finally {
      setBusyId(null);
    }
  }

  async function handleLeaveWaitlist(entryId) {
    setBusyId(`leave-wl-${entryId}`);
    try {
      await apiRequest(`/api/waitlist/${entryId}`, { method: "DELETE" });
      notify("info", "Removed from waitlist.");
      await onRefreshAll();
    } catch (err) {
      notify("error", err.message);
    } finally {
      setBusyId(null);
    }
  }

  async function submitWaiverRequest(e) {
    e.preventDefault();
    if (!waiverModalFine) return;
    setBusyId(`waiver-${waiverModalFine.id}`);
    try {
      await apiRequest(`/api/fines/${waiverModalFine.id}/request-waiver`, {
        method: "POST",
        body: JSON.stringify({ reason: waiverReason }),
      });
      notify("success", "Fine waiver request submitted to Admin.");
      setWaiverModalFine(null);
      setWaiverReason("");
      await onRefreshAll();
    } catch (err) {
      notify("error", err.message);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      {/* Top Bento Hero Row: Dynamic QR Pass + Live KPI Tiles */}
      <div className="grid gap-5 lg:grid-cols-12">
        <div className="lg:col-span-5 xl:col-span-4">
          <DynamicUserQrPass user={user} />
        </div>

        <div className="flex flex-col justify-between gap-4 lg:col-span-7 xl:col-span-8">
          <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-4">
            <button
              type="button"
              onClick={() => onTabChange?.("loans")}
              className="rounded-3xl border border-slate-200 bg-white p-4 text-left shadow-xs transition hover:border-cyan-400 dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="text-[11px] font-bold tracking-wide text-slate-500 uppercase dark:text-slate-400">
                Active Loans
              </div>
              <div className="mt-2 text-3xl font-extrabold text-slate-900 dark:text-white">
                {activeLoans.length}
              </div>
              <div className="mt-1 text-[11px] text-cyan-600 dark:text-cyan-400">
                Checked out →
              </div>
            </button>

            <button
              type="button"
              onClick={() => onTabChange?.("queue")}
              className="rounded-3xl border border-slate-200 bg-white p-4 text-left shadow-xs transition hover:border-cyan-400 dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="text-[11px] font-bold tracking-wide text-slate-500 uppercase dark:text-slate-400">
                Reserved
              </div>
              <div className="mt-2 text-3xl font-extrabold text-blue-600 dark:text-blue-400">
                {activeReservations.length}
              </div>
              <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                24h desk hold
              </div>
            </button>

            <button
              type="button"
              onClick={() => onTabChange?.("queue")}
              className="rounded-3xl border border-slate-200 bg-white p-4 text-left shadow-xs transition hover:border-amber-400 dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="text-[11px] font-bold tracking-wide text-slate-500 uppercase dark:text-slate-400">
                FIFO Queue
              </div>
              <div className="mt-2 text-3xl font-extrabold text-amber-600 dark:text-amber-400">
                {activeWaitlist.length}
              </div>
              <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                Auto-promotes
              </div>
            </button>

            <button
              type="button"
              onClick={() => onTabChange?.("loans")}
              className="rounded-3xl border border-slate-200 bg-white p-4 text-left shadow-xs transition hover:border-rose-400 dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="text-[11px] font-bold tracking-wide text-slate-500 uppercase dark:text-slate-400">
                Pending Fines
              </div>
              <div className="mt-2 text-3xl font-extrabold text-rose-600 dark:text-rose-400">
                ₹{unpaidFineSum.toFixed(0)}
              </div>
              <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                {fines.length} total record(s)
              </div>
            </button>
          </div>

          {/* Inline Sub-tab Switcher Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-slate-200 bg-white p-3 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap gap-1.5">
              {[
                { id: "catalog", label: `Live Catalog (${assets.length})` },
                {
                  id: "queue",
                  label: `Reservations & Waitlist (${activeReservations.length + activeWaitlist.length})`,
                },
                { id: "loans", label: `Loans & Fines (${activeLoans.length})` },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onTabChange?.(t.id)}
                  className={`rounded-2xl px-4 py-2 text-xs font-bold transition ${
                    activeTab === t.id
                      ? "bg-gradient-to-r from-cyan-500 to-blue-600 text-white shadow-sm"
                      : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
            <span className="px-2 text-[11px] font-medium text-slate-400">
              Show your QR pass at the lab desk for instant checkout
            </span>
          </div>
        </div>
      </div>

      {/* CATALOG TAB */}
      {activeTab === "catalog" && (
        <div className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search className="absolute top-1/2 left-4 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search oscilloscopes, kits, textbooks, or asset code..."
                className="w-full rounded-2xl border border-slate-200 bg-white py-3 pr-4 pl-11 text-sm shadow-2xs focus:border-cyan-500 focus:ring-2 focus:ring-cyan-500/20 focus:outline-none dark:border-slate-800 dark:bg-slate-900 dark:text-white"
              />
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setSelectedCat("all")}
                className={`rounded-2xl px-3.5 py-2.5 text-xs font-bold transition ${
                  selectedCat === "all"
                    ? "bg-slate-900 text-white dark:bg-cyan-500 dark:text-slate-950"
                    : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300"
                }`}
              >
                All Assets
              </button>
              {categories.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSelectedCat(String(cat.id))}
                  className={`rounded-2xl px-3.5 py-2.5 text-xs font-bold transition ${
                    selectedCat === String(cat.id)
                      ? "bg-slate-900 text-white dark:bg-cyan-500 dark:text-slate-950"
                      : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300"
                  }`}
                >
                  {cat.name}
                </button>
              ))}
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {filteredAssets.map((asset) => {
              const alreadyReserved = activeReservations.some((r) => r.asset_id === asset.id);
              const alreadyWaitlisted = activeWaitlist.find((w) => w.asset_id === asset.id);
              const inStock = asset.available_qty > 0;
              const stockPct =
                asset.total_qty > 0
                  ? Math.round((asset.available_qty / asset.total_qty) * 100)
                  : 0;

              return (
                <div
                  key={asset.id}
                  className="group flex flex-col justify-between rounded-3xl border border-slate-200 bg-white p-5 shadow-xs transition hover:-translate-y-0.5 hover:border-cyan-400/70 hover:shadow-md dark:border-slate-800 dark:bg-slate-900"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="inline-block rounded-lg bg-cyan-50 px-2 py-0.5 font-mono text-[11px] font-bold text-cyan-700 dark:bg-cyan-500/15 dark:text-cyan-300">
                          {asset.asset_code}
                        </span>
                        <h3 className="mt-1.5 text-base font-extrabold text-slate-900 dark:text-white">
                          {asset.name}
                        </h3>
                      </div>
                      <span
                        className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold ${
                          inStock
                            ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-500/30"
                            : "bg-rose-50 text-rose-700 ring-1 ring-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:ring-rose-500/30"
                        }`}
                      >
                        {asset.available_qty} / {asset.total_qty} Available
                      </span>
                    </div>

                    {/* Stock Gauge */}
                    <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${
                          inStock ? "bg-emerald-500" : "bg-rose-500"
                        }`}
                        style={{ width: `${stockPct}%` }}
                      />
                    </div>

                    <p className="mt-3 line-clamp-2 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                      {asset.description}
                    </p>

                    <div className="mt-3 flex flex-wrap gap-1.5 text-[11px] text-slate-600 dark:text-slate-300">
                      <span className="inline-flex items-center gap-1 rounded-xl bg-slate-100 px-2.5 py-1 dark:bg-slate-800">
                        <MapPin className="h-3 w-3 text-cyan-600 dark:text-cyan-400" />
                        {asset.location}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-xl bg-slate-100 px-2.5 py-1 dark:bg-slate-800">
                        <Clock className="h-3 w-3 text-slate-400" />
                        {formatDurationHours(asset.loan_duration_hours)}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-xl bg-slate-100 px-2.5 py-1 dark:bg-slate-800">
                        <IndianRupee className="h-3 w-3 text-slate-400" />
                        ₹{asset.daily_fine_rate}/day
                      </span>
                    </div>

                    {asset.is_composite && asset.kit_components?.length > 0 && (
                      <div className="mt-3 rounded-2xl border border-cyan-100 bg-cyan-50/50 p-3 dark:border-cyan-500/20 dark:bg-cyan-500/5">
                        <div className="flex items-center gap-1.5 text-[11px] font-bold text-cyan-800 dark:text-cyan-300">
                          <Layers className="h-3.5 w-3.5" />
                          Composite Kit ({asset.kit_components.length} sub-components)
                        </div>
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          {asset.kit_components.map((kc) => (
                            <span
                              key={kc.id}
                              className="rounded-md bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-600 ring-1 ring-cyan-200/70 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700"
                            >
                              {kc.quantity}x {kc.name}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="mt-4 flex items-center justify-between gap-2 border-t border-slate-100 pt-3.5 dark:border-slate-800">
                    <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      {asset.waitlist_count > 0
                        ? `${asset.waitlist_count} in FIFO waitlist`
                        : asset.category_name}
                    </span>

                    {alreadyReserved ? (
                      <span className="inline-flex items-center gap-1 rounded-xl bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                        <CheckCircle2 className="h-3.5 w-3.5" /> Reserved for You
                      </span>
                    ) : alreadyWaitlisted ? (
                      <span className="inline-flex items-center gap-1 rounded-xl bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-700 dark:bg-amber-500/15 dark:text-amber-300">
                        <ListOrdered className="h-3.5 w-3.5" /> Waitlist #{alreadyWaitlisted.position}
                      </span>
                    ) : inStock ? (
                      <button
                        type="button"
                        disabled={busyId === `res-${asset.id}`}
                        onClick={() => handleReserve(asset)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 px-3.5 py-2 text-xs font-bold text-white shadow-xs transition hover:brightness-110 disabled:opacity-50"
                      >
                        <Package className="h-3.5 w-3.5" />
                        {busyId === `res-${asset.id}` ? "Reserving..." : "Reserve Now"}
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={busyId === `wl-${asset.id}`}
                        onClick={() => handleJoinWaitlist(asset)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-amber-600 disabled:opacity-50"
                      >
                        <ListOrdered className="h-3.5 w-3.5" />
                        {busyId === `wl-${asset.id}` ? "Joining..." : "Join FIFO Waitlist"}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* RESERVATIONS & WAITLIST TAB */}
      {activeTab === "queue" && (
        <div className="grid gap-5 md:grid-cols-2">
          <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
              Active Reservations
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Present your dynamic QR pass at the lab desk to convert a reservation into a loan.
            </p>
            <div className="mt-4 space-y-3">
              {activeReservations.length === 0 ? (
                <p className="rounded-2xl bg-slate-50 p-5 text-center text-xs text-slate-500 dark:bg-slate-800/50 dark:text-slate-400">
                  No active reservations.
                </p>
              ) : (
                activeReservations.map((r) => (
                  <div
                    key={r.id}
                    className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 p-4 dark:border-slate-800"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-bold text-cyan-600 dark:text-cyan-400">
                          {r.asset_code}
                        </span>
                        {r.source === "WAITLIST_PROMOTED" && (
                          <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300">
                            Waitlist Promoted!
                          </span>
                        )}
                      </div>
                      <div className="text-sm font-bold text-slate-900 dark:text-white">
                        {r.asset_name}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        {r.asset_location} • Expires {formatDateTime(r.expires_at)}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={busyId === `cancel-res-${r.id}`}
                      onClick={() => handleCancelReservation(r.id)}
                      className="rounded-xl border border-rose-200 px-3 py-1.5 text-xs font-bold text-rose-600 hover:bg-rose-50 dark:border-rose-500/30 dark:text-rose-400 dark:hover:bg-rose-500/10"
                    >
                      Cancel
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
              FIFO Waitlist Queue
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              When an item is returned intact, #1 in queue is automatically promoted to a reservation.
            </p>
            <div className="mt-4 space-y-3">
              {activeWaitlist.length === 0 ? (
                <p className="rounded-2xl bg-slate-50 p-5 text-center text-xs text-slate-500 dark:bg-slate-800/50 dark:text-slate-400">
                  Not waiting on any out-of-stock assets.
                </p>
              ) : (
                activeWaitlist.map((w) => (
                  <div
                    key={w.id}
                    className="flex items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50/40 p-4 dark:border-amber-500/30 dark:bg-amber-500/10"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="rounded-lg bg-amber-500 px-2 py-0.5 text-[11px] font-bold text-white">
                          #{w.position} in FIFO
                        </span>
                        <span className="font-mono text-xs text-slate-600 dark:text-slate-300">
                          {w.asset_code}
                        </span>
                      </div>
                      <div className="mt-1 text-sm font-bold text-slate-900 dark:text-white">
                        {w.asset_name}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        Joined {formatDateTime(w.created_at)}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={busyId === `leave-wl-${w.id}`}
                      onClick={() => handleLeaveWaitlist(w.id)}
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      <XCircle className="h-3.5 w-3.5" /> Leave
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* LOANS & FINES TAB */}
      {activeTab === "loans" && (
        <div className="space-y-5">
          <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
              Active Loans
            </h3>
            <div className="mt-3 space-y-3">
              {activeLoans.length === 0 ? (
                <p className="rounded-2xl bg-slate-50 p-5 text-center text-xs text-slate-500 dark:bg-slate-800/50 dark:text-slate-400">
                  No active checked-out equipment or books.
                </p>
              ) : (
                activeLoans.map((loan) => (
                  <div
                    key={loan.id}
                    className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4 ${
                      loan.is_overdue
                        ? "border-rose-200 bg-rose-50/50 dark:border-rose-500/30 dark:bg-rose-500/10"
                        : "border-slate-200 dark:border-slate-800"
                    }`}
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-bold text-cyan-600 dark:text-cyan-400">
                          {loan.asset_code}
                        </span>
                        {loan.is_overdue ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-rose-600 px-2.5 py-0.5 text-[11px] font-bold text-white">
                            <AlertTriangle className="h-3 w-3" />
                            Overdue {loan.overdue_days}d (₹{loan.accrued_fine.toFixed(0)} accrued)
                          </span>
                        ) : (
                          <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300">
                            On Time
                          </span>
                        )}
                      </div>
                      <div className="mt-1 text-sm font-bold text-slate-900 dark:text-white">
                        {loan.asset_name}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        Issued {formatDateTime(loan.issued_at)} • Due {formatDateTime(loan.due_at)}
                      </div>
                    </div>
                    <div className="text-right text-xs text-slate-500 dark:text-slate-400">
                      <div>Rate: ₹{loan.daily_fine_rate}/day</div>
                      <div>Issued by {loan.issued_by_name}</div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
              Assessed Fines & Waiver Requests
            </h3>
            <div className="mt-3 space-y-3">
              {fines.length === 0 ? (
                <p className="rounded-2xl bg-slate-50 p-5 text-center text-xs text-slate-500 dark:bg-slate-800/50 dark:text-slate-400">
                  Clean record — no assessed fines.
                </p>
              ) : (
                fines.map((fine) => (
                  <div
                    key={fine.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 p-4 dark:border-slate-800"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-base font-extrabold text-slate-900 dark:text-white">
                          ₹{fine.amount.toFixed(2)}
                        </span>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                            fine.status === "WAIVED"
                              ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300"
                              : fine.status === "PAID"
                              ? "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                              : fine.status === "WAIVER_REQUESTED"
                              ? "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300"
                              : "bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300"
                          }`}
                        >
                          {fine.status}
                        </span>
                      </div>
                      <div className="mt-1 text-xs font-medium text-slate-700 dark:text-slate-300">
                        {fine.reason}
                      </div>
                      {fine.waiver_request_reason && (
                        <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                          Your note: “{fine.waiver_request_reason}”
                        </div>
                      )}
                      {fine.waiver_decision_note && (
                        <div className="mt-1 text-xs text-cyan-600 dark:text-cyan-400">
                          Admin decision: {fine.waiver_decision_note}
                        </div>
                      )}
                    </div>
                    {fine.status === "UNPAID" && (
                      <button
                        type="button"
                        onClick={() => {
                          setWaiverModalFine(fine);
                          setWaiverReason("");
                        }}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-200 bg-cyan-50 px-3 py-2 text-xs font-bold text-cyan-700 hover:bg-cyan-100 dark:border-cyan-500/30 dark:bg-cyan-500/15 dark:text-cyan-300"
                      >
                        <MessageSquarePlus className="h-3.5 w-3.5" />
                        Request Waiver
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>

          {pastLoans.length > 0 && (
            <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                Loan History
              </h3>
              <div className="mt-3 space-y-2">
                {pastLoans.map((l) => (
                  <div
                    key={l.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-100 bg-slate-50 px-4 py-3 text-xs dark:border-slate-800 dark:bg-slate-800/50"
                  >
                    <div>
                      <span className="font-bold text-slate-900 dark:text-white">
                        {l.asset_name}
                      </span>{" "}
                      <span className="font-mono text-slate-500 dark:text-slate-400">
                        ({l.asset_code})
                      </span>
                      <div className="text-slate-500 dark:text-slate-400">
                        Returned {formatDateTime(l.returned_at)} • {l.return_notes || "No notes"}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {l.checkin_photo_url && (
                        <a
                          href={l.checkin_photo_url}
                          target="_blank"
                          rel="noreferrer"
                          className="rounded-lg bg-white px-2.5 py-1 font-semibold text-cyan-600 ring-1 ring-slate-200 hover:bg-cyan-50 dark:bg-slate-900 dark:text-cyan-400 dark:ring-slate-700"
                        >
                          View Photo
                        </a>
                      )}
                      <span
                        className={`rounded-full px-2.5 py-0.5 font-bold ${
                          l.status === "DAMAGED"
                            ? "bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300"
                            : "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300"
                        }`}
                      >
                        {l.status}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Waiver Request Modal */}
      {waiverModalFine && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-xs">
          <form
            onSubmit={submitWaiverRequest}
            className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900"
          >
            <h3 className="text-lg font-extrabold text-slate-900 dark:text-white">
              Request Fine Waiver
            </h3>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Fine: ₹{waiverModalFine.amount.toFixed(2)} — {waiverModalFine.reason}
            </p>
            <textarea
              required
              minLength={5}
              rows={3}
              value={waiverReason}
              onChange={(e) => setWaiverReason(e.target.value)}
              placeholder="Explain why this fine should be waived..."
              className="mt-4 w-full rounded-2xl border border-slate-300 p-3 text-sm focus:border-cyan-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setWaiverModalFine(null)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold text-slate-700 dark:border-slate-700 dark:text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyId === `waiver-${waiverModalFine.id}`}
                className="rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 px-4 py-2 text-xs font-bold text-white"
              >
                Submit Request
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
