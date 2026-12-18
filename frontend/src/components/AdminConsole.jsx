import { useState } from "react";
import {
  Plus,
  QrCode,
  Sliders,
  ShieldAlert,
  FileText,
  Layers,
  Check,
  X,
  Archive,
  RefreshCw,
  Edit3,
  Trash2,
} from "lucide-react";
import { apiRequest, formatDateTime, formatDurationHours } from "../api";
import QrLabelModal from "./QrLabelModal";

export default function AdminConsole({
  tab = "inventory",
  onTabChange,
  stats,
  assets,
  categories,
  fines,
  auditLogs,
  onRefreshAll,
  notify,
}) {
  const [qrModalAsset, setQrModalAsset] = useState(null);
  const [showAssetForm, setShowAssetForm] = useState(false);
  const [editingAsset, setEditingAsset] = useState(null);

  const [assetCode, setAssetCode] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [location, setLocation] = useState("");
  const [totalQty, setTotalQty] = useState("1");
  const [isComposite, setIsComposite] = useState(false);
  const [components, setComponents] = useState([]);

  const [editingCat, setEditingCat] = useState(null);
  const [catDuration, setCatDuration] = useState("");
  const [catFineRate, setCatFineRate] = useState("");

  const [auditFilter, setAuditFilter] = useState("");

  function openCreateAsset() {
    setEditingAsset(null);
    setAssetCode("");
    setName("");
    setDescription("");
    setCategoryId(categories[0] ? String(categories[0].id) : "");
    setLocation("");
    setTotalQty("1");
    setIsComposite(false);
    setComponents([]);
    setShowAssetForm(true);
  }

  function openEditAsset(asset) {
    setEditingAsset(asset);
    setAssetCode(asset.asset_code);
    setName(asset.name);
    setDescription(asset.description);
    setCategoryId(String(asset.category_id));
    setLocation(asset.location);
    setTotalQty(String(asset.total_qty));
    setIsComposite(asset.is_composite);
    setComponents(
      (asset.kit_components || []).map((c) => ({
        name: c.name,
        part_code: c.part_code,
        quantity: c.quantity,
        is_critical: c.is_critical,
      }))
    );
    setShowAssetForm(true);
  }

  async function submitAssetForm(e) {
    e.preventDefault();
    try {
      const payload = {
        asset_code: assetCode,
        name,
        description,
        category_id: Number(categoryId),
        location,
        total_qty: Number(totalQty),
        is_composite: isComposite || components.length > 0,
        kit_components: (isComposite ? components : []).filter(
          (c) => c.name.trim() && c.part_code.trim()
        ),
      };
      if (editingAsset) {
        await apiRequest(`/api/assets/${editingAsset.id}`, {
          method: "PATCH",
          body: JSON.stringify(payload),
        });
        notify("success", `Updated ${name}`);
      } else {
        await apiRequest("/api/assets", {
          method: "POST",
          body: JSON.stringify(payload),
        });
        notify("success", `Created ${name} with signed QR label!`);
      }
      setShowAssetForm(false);
      await onRefreshAll();
    } catch (err) {
      notify("error", err.message);
    }
  }

  async function toggleRetire(asset) {
    try {
      await apiRequest(`/api/assets/${asset.id}`, {
        method: "PATCH",
        body: JSON.stringify({ is_retired: !asset.is_retired }),
      });
      notify("info", `${asset.asset_code} ${asset.is_retired ? "restored" : "retired"}.`);
      await onRefreshAll();
    } catch (err) {
      notify("error", err.message);
    }
  }

  async function restoreFromMaintenance(asset) {
    if (asset.maintenance_qty <= 0) return;
    try {
      await apiRequest(`/api/assets/${asset.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          maintenance_qty: asset.maintenance_qty - 1,
          available_qty: asset.available_qty + 1,
        }),
      });
      notify("success", `Restored 1 unit of ${asset.asset_code} from maintenance.`);
      await onRefreshAll();
    } catch (err) {
      notify("error", err.message);
    }
  }

  async function saveCategoryRule(cat) {
    try {
      await apiRequest(`/api/categories/${cat.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          loan_duration_hours: Number(catDuration),
          daily_fine_rate: Number(catFineRate),
        }),
      });
      notify("success", `Updated policy rules for ${cat.name}.`);
      setEditingCat(null);
      await onRefreshAll();
    } catch (err) {
      notify("error", err.message);
    }
  }

  async function handleFineAction(fineId, action) {
    const note =
      action === "waive"
        ? "Approved by Lab Admin"
        : action === "reject-waiver"
        ? "Waiver declined after review"
        : "";
    try {
      await apiRequest(`/api/fines/${fineId}/${action}`, {
        method: "POST",
        body: action === "pay" ? undefined : JSON.stringify({ note }),
      });
      notify("success", `Fine #${fineId} updated.`);
      await onRefreshAll();
    } catch (err) {
      notify("error", err.message);
    }
  }

  const visibleLogs = auditLogs.filter((log) =>
    auditFilter ? log.action === auditFilter : true
  );

  return (
    <div className="space-y-6">
      {/* KPI Telemetry Strip */}
      {stats && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
          {[
            { label: "Total Units", val: stats.total_units, bar: "bg-slate-400", cls: "text-slate-900 dark:text-white" },
            { label: "Available", val: stats.available_units, bar: "bg-emerald-500", cls: "text-emerald-600 dark:text-emerald-400" },
            { label: "Active Loans", val: stats.active_loans, bar: "bg-cyan-500", cls: "text-cyan-600 dark:text-cyan-400" },
            { label: "Reserved", val: stats.active_reservations, bar: "bg-blue-500", cls: "text-blue-600 dark:text-blue-400" },
            { label: "Waitlist", val: stats.waiting_count, bar: "bg-amber-500", cls: "text-amber-600 dark:text-amber-400" },
            { label: "Maintenance", val: stats.maintenance_units, bar: "bg-rose-500", cls: "text-rose-600 dark:text-rose-400" },
            { label: "Pending Waivers", val: stats.pending_waivers, bar: "bg-violet-500", cls: "text-violet-600 dark:text-violet-400" },
          ].map((s) => (
            <div
              key={s.label}
              className="relative overflow-hidden rounded-3xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900"
            >
              <div className={`absolute top-0 right-0 left-0 h-1 ${s.bar}`} />
              <div className={`mt-1 text-2xl font-extrabold ${s.cls}`}>{s.val}</div>
              <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                {s.label}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Action Sub-Nav Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-slate-200 bg-white p-2.5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap gap-1.5">
          {[
            { id: "inventory", label: `Assets & Kits (${assets.length})`, icon: QrCode },
            { id: "categories", label: "Loan & Fine Rules", icon: Sliders },
            { id: "fines", label: `Fines & Waivers (${fines.length})`, icon: ShieldAlert },
            { id: "audit", label: `Immutable Audit Log (${auditLogs.length})`, icon: FileText },
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => onTabChange?.(t.id)}
                className={`inline-flex items-center gap-1.5 rounded-2xl px-4 py-2 text-xs font-bold transition ${
                  tab === t.id
                    ? "bg-gradient-to-r from-cyan-500 to-blue-600 text-white shadow-xs"
                    : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>

        {tab === "inventory" && (
          <button
            type="button"
            onClick={openCreateAsset}
            className="inline-flex items-center gap-1.5 rounded-2xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800 dark:bg-cyan-500 dark:text-slate-950"
          >
            <Plus className="h-4 w-4" />
            Add Asset / Kit
          </button>
        )}
      </div>

      {/* INVENTORY TAB */}
      {tab === "inventory" && (
        <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold tracking-wider text-slate-500 uppercase dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                <tr>
                  <th className="px-5 py-3.5">Asset</th>
                  <th className="px-5 py-3.5">Category & Policy</th>
                  <th className="px-5 py-3.5">Stock</th>
                  <th className="px-5 py-3.5">Status</th>
                  <th className="px-5 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {assets.map((a) => (
                  <tr
                    key={a.id}
                    className={`transition hover:bg-slate-50/70 dark:hover:bg-slate-800/30 ${
                      a.is_retired ? "opacity-60" : ""
                    }`}
                  >
                    <td className="px-5 py-4">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-cyan-600 dark:text-cyan-400">
                          {a.asset_code}
                        </span>
                        {a.is_composite && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-cyan-50 px-2 py-0.5 text-[10px] font-bold text-cyan-700 dark:bg-cyan-500/15 dark:text-cyan-300">
                            <Layers className="h-3 w-3" /> {a.kit_components.length} parts
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 font-bold text-slate-900 dark:text-white">
                        {a.name}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {a.location}
                      </div>
                    </td>
                    <td className="px-5 py-4">
                      <div className="font-semibold text-slate-800 dark:text-slate-200">
                        {a.category_name}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {formatDurationHours(a.loan_duration_hours)} • ₹{a.daily_fine_rate}/day
                      </div>
                    </td>
                    <td className="px-5 py-4 font-mono">
                      <span className="font-bold text-emerald-600 dark:text-emerald-400">
                        {a.available_qty}
                      </span>{" "}
                      / {a.total_qty} avail
                      {a.maintenance_qty > 0 && (
                        <div className="mt-1 flex items-center gap-1.5 text-[11px] text-rose-600 dark:text-rose-400">
                          <span>{a.maintenance_qty} maint</span>
                          <button
                            type="button"
                            onClick={() => restoreFromMaintenance(a)}
                            className="rounded-md bg-emerald-50 px-1.5 py-0.5 font-sans text-[10px] font-bold text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-500/20 dark:text-emerald-300"
                          >
                            Repair +1
                          </button>
                        </div>
                      )}
                    </td>
                    <td className="px-5 py-4">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                          a.is_retired
                            ? "bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400"
                            : "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300"
                        }`}
                      >
                        {a.is_retired ? "RETIRED" : "ACTIVE"}
                      </span>
                    </td>
                    <td className="px-5 py-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setQrModalAsset(a)}
                          className="inline-flex items-center gap-1 rounded-xl bg-cyan-50 px-3 py-1.5 font-bold text-cyan-700 hover:bg-cyan-100 dark:bg-cyan-500/15 dark:text-cyan-300"
                        >
                          <QrCode className="h-3.5 w-3.5" />
                          QR Label
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditAsset(a)}
                          className="rounded-xl border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                          title="Edit asset"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleRetire(a)}
                          className="rounded-xl border border-slate-200 p-1.5 text-slate-600 hover:bg-rose-50 hover:text-rose-600 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-rose-500/15"
                          title={a.is_retired ? "Restore asset" : "Retire asset"}
                        >
                          {a.is_retired ? (
                            <RefreshCw className="h-3.5 w-3.5" />
                          ) : (
                            <Archive className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* CATEGORIES TAB */}
      {tab === "categories" && (
        <div className="grid gap-4 md:grid-cols-3">
          {categories.map((cat) => {
            const isEditing = editingCat === cat.id;
            return (
              <div
                key={cat.id}
                className="rounded-3xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900"
              >
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                  {cat.name}
                </h3>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  {cat.description}
                </p>

                {isEditing ? (
                  <div className="mt-4 space-y-3">
                    <div>
                      <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                        Loan Duration (Hours)
                      </label>
                      <input
                        type="number"
                        min="1"
                        value={catDuration}
                        onChange={(e) => setCatDuration(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                        Daily Fine Rate (₹/day)
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.5"
                        value={catFineRate}
                        onChange={(e) => setCatFineRate(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                      />
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => saveCategoryRule(cat)}
                        className="flex-1 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 py-2 text-xs font-bold text-white"
                      >
                        Save Policy
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingCat(null)}
                        className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold dark:border-slate-700 dark:text-slate-300"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="mt-4 space-y-2 border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
                    <div className="flex justify-between">
                      <span className="text-slate-500 dark:text-slate-400">Loan Duration:</span>
                      <span className="font-bold text-slate-900 dark:text-white">
                        {formatDurationHours(cat.loan_duration_hours)} ({cat.loan_duration_hours}h)
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500 dark:text-slate-400">Overdue Fine Rate:</span>
                      <span className="font-bold text-rose-600 dark:text-rose-400">
                        ₹{cat.daily_fine_rate} / day
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingCat(cat.id);
                        setCatDuration(String(cat.loan_duration_hours));
                        setCatFineRate(String(cat.daily_fine_rate));
                      }}
                      className="mt-2 w-full rounded-xl border border-slate-200 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      Edit Duration & Fine Rate
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* FINES TAB */}
      {tab === "fines" && (
        <div className="space-y-3 rounded-3xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
            Student Fines & Waiver Queue
          </h3>
          {fines.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">No fines recorded.</p>
          ) : (
            fines.map((fine) => (
              <div
                key={fine.id}
                className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 p-4 dark:border-slate-800"
              >
                <div className="max-w-2xl">
                  <div className="flex items-center gap-2">
                    <span className="text-base font-extrabold text-slate-900 dark:text-white">
                      ₹{fine.amount.toFixed(2)}
                    </span>
                    <span className="font-bold text-slate-800 dark:text-slate-200">
                      {fine.user_name} ({fine.campus_id})
                    </span>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                        fine.status === "WAIVER_REQUESTED"
                          ? "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300"
                          : fine.status === "WAIVED"
                          ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300"
                          : fine.status === "PAID"
                          ? "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                          : "bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300"
                      }`}
                    >
                      {fine.status}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">{fine.reason}</p>
                  {fine.waiver_request_reason && (
                    <p className="mt-1.5 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
                      <strong>Student Waiver Reason:</strong> {fine.waiver_request_reason}
                    </p>
                  )}
                </div>

                {(fine.status === "UNPAID" || fine.status === "WAIVER_REQUESTED") && (
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => handleFineAction(fine.id, "waive")}
                      className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700"
                    >
                      <Check className="h-3.5 w-3.5" />
                      Approve Waiver
                    </button>
                    {fine.status === "WAIVER_REQUESTED" && (
                      <button
                        type="button"
                        onClick={() => handleFineAction(fine.id, "reject-waiver")}
                        className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300"
                      >
                        <X className="h-3.5 w-3.5" />
                        Reject
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleFineAction(fine.id, "pay")}
                      className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      Mark Paid
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* AUDIT LOG TAB */}
      {tab === "audit" && (
        <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                Append-Only Immutable Audit Log
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Every state transition records actor identity, role, timestamp, and before/after JSON snapshots.
              </p>
            </div>
            <select
              value={auditFilter}
              onChange={(e) => setAuditFilter(e.target.value)}
              className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            >
              <option value="">All Actions</option>
              {[
                "RESERVED",
                "ISSUED",
                "RETURNED",
                "DAMAGED",
                "WAITLIST_JOINED",
                "WAITLIST_PROMOTED",
                "FINE_ASSESSED",
                "FINE_WAIVED",
                "ASSET_CREATED",
                "ASSET_UPDATED",
              ].map((act) => (
                <option key={act} value={act}>
                  {act}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-2.5">
            {visibleLogs.map((log) => (
              <div
                key={log.id}
                className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 text-xs dark:border-slate-800 dark:bg-slate-950/60"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="rounded-lg bg-slate-900 px-2.5 py-0.5 font-mono text-[10px] font-bold text-white dark:bg-cyan-500 dark:text-slate-950">
                      {log.action}
                    </span>
                    <span className="font-bold text-slate-800 dark:text-slate-200">
                      {log.entity_type} #{log.entity_id}
                    </span>
                    <span className="text-slate-500 dark:text-slate-400">
                      by <strong>{log.actor_name}</strong> ({log.actor_role})
                    </span>
                  </div>
                  <span className="font-mono text-[11px] text-slate-400">
                    {formatDateTime(log.created_at)}
                  </span>
                </div>
                <div className="mt-2.5 grid gap-2 md:grid-cols-2">
                  {log.before_snapshot && (
                    <pre className="whitespace-pre-wrap break-all rounded-xl bg-white p-2.5 font-mono text-[10px] text-slate-600 ring-1 ring-slate-200 dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-800">
                      BEFORE: {JSON.stringify(log.before_snapshot)}
                    </pre>
                  )}
                  {log.after_snapshot && (
                    <pre className="whitespace-pre-wrap break-all rounded-xl bg-white p-2.5 font-mono text-[10px] text-cyan-700 ring-1 ring-cyan-200/70 dark:bg-slate-900 dark:text-cyan-300 dark:ring-cyan-500/30">
                      AFTER: {JSON.stringify(log.after_snapshot)}
                    </pre>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {qrModalAsset && (
        <QrLabelModal asset={qrModalAsset} onClose={() => setQrModalAsset(null)} />
      )}

      {showAssetForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-xs">
          <form
            onSubmit={submitAssetForm}
            className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-lg font-extrabold text-slate-900 dark:text-white">
                {editingAsset ? `Edit ${editingAsset.asset_code}` : "Add New Asset / Composite Kit"}
              </h3>
              <button
                type="button"
                onClick={() => setShowAssetForm(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  Asset Code
                </label>
                <input
                  type="text"
                  required
                  disabled={Boolean(editingAsset)}
                  value={assetCode}
                  onChange={(e) => setAssetCode(e.target.value)}
                  placeholder="KIT-DRONE-009"
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs disabled:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  Category
                </label>
                <select
                  required
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="mt-3">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                Asset / Kit Name
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="STM32 Nucleo Robotics Kit"
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>

            <div className="mt-3">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                Description
              </label>
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>

            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  Lab / Shelf Location
                </label>
                <input
                  type="text"
                  required
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="Robotics Lab Rack C-01"
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  Total Quantity
                </label>
                <input
                  type="number"
                  min="1"
                  required
                  value={totalQty}
                  onChange={(e) => setTotalQty(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>
            </div>

            <div className="mt-4 rounded-2xl border border-cyan-200 bg-cyan-50/40 p-4 dark:border-cyan-500/30 dark:bg-cyan-500/5">
              <label className="flex items-center gap-2 text-xs font-bold text-cyan-950 dark:text-cyan-200">
                <input
                  type="checkbox"
                  checked={isComposite}
                  onChange={(e) => setIsComposite(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-cyan-600"
                />
                Composite Hardware Kit (requires sub-component check-off on return)
              </label>

              {isComposite && (
                <div className="mt-3 space-y-2">
                  {components.map((c, idx) => (
                    <div key={idx} className="grid grid-cols-12 gap-2">
                      <input
                        type="text"
                        placeholder="Part name (e.g. ESP32)"
                        value={c.name}
                        onChange={(e) => {
                          const next = [...components];
                          next[idx].name = e.target.value;
                          setComponents(next);
                        }}
                        className="col-span-5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                      />
                      <input
                        type="text"
                        placeholder="PART-CODE"
                        value={c.part_code}
                        onChange={(e) => {
                          const next = [...components];
                          next[idx].part_code = e.target.value;
                          setComponents(next);
                        }}
                        className="col-span-4 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                      />
                      <input
                        type="number"
                        min="1"
                        value={c.quantity}
                        onChange={(e) => {
                          const next = [...components];
                          next[idx].quantity = Number(e.target.value) || 1;
                          setComponents(next);
                        }}
                        className="col-span-2 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                      />
                      <button
                        type="button"
                        onClick={() => setComponents(components.filter((_, i) => i !== idx))}
                        className="col-span-1 flex items-center justify-center rounded-lg text-rose-500 hover:bg-rose-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() =>
                      setComponents([
                        ...components,
                        { name: "", part_code: "", quantity: 1, is_critical: true },
                      ])
                    }
                    className="inline-flex items-center gap-1 rounded-xl bg-white px-3 py-1.5 text-xs font-bold text-cyan-700 ring-1 ring-cyan-200 hover:bg-cyan-50 dark:bg-slate-900 dark:text-cyan-300 dark:ring-cyan-500/30"
                  >
                    <Plus className="h-3.5 w-3.5" /> Add Sub-Component
                  </button>
                </div>
              )}
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAssetForm(false)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold text-slate-700 dark:border-slate-700 dark:text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 px-4 py-2 text-xs font-bold text-white"
              >
                {editingAsset ? "Save Changes" : "Create & Sign QR"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
