import { useState } from "react";
import {
  QrCode,
  ScanLine,
  CheckCircle2,
  AlertTriangle,
  Camera,
  UserCheck,
  PackageCheck,
  Layers,
  RotateCcw,
  ArrowRightLeft,
  ImagePlus,
} from "lucide-react";
import { apiRequest, formatDateTime, uploadConditionPhoto } from "../api";
import QrCameraScanner from "./QrCameraScanner";

export default function AssistantKiosk({ assets, loans, onRefreshAll, notify }) {
  const [kioskMode, setKioskMode] = useState("checkout");

  const [userQrToken, setUserQrToken] = useState("");
  const [assetQrToken, setAssetQrToken] = useState("");

  const [verifiedStudent, setVerifiedStudent] = useState(null);
  const [verifiedAsset, setVerifiedAsset] = useState(null);
  const [selectedLoanId, setSelectedLoanId] = useState("");

  const [checklist, setChecklist] = useState([]);
  const [hasDamage, setHasDamage] = useState(false);
  const [damageFee, setDamageFee] = useState("0");
  const [notes, setNotes] = useState("");

  const [photoUrl, setPhotoUrl] = useState("");
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  async function inspectToken(type, tokenValue) {
    const trimmed = tokenValue.trim();
    if (!trimmed) return;
    try {
      const param =
        type === "user"
          ? `user_qr_token=${encodeURIComponent(trimmed)}`
          : `asset_qr_token=${encodeURIComponent(trimmed)}`;
      const res = await apiRequest(`/api/loans/inspect-qr?${param}`, {
        method: "POST",
      });
      if (res.student) {
        setVerifiedStudent(res.student);
        notify("success", `Verified student QR: ${res.student.full_name} (${res.student.campus_id})`);
      }
      if (res.asset) {
        setVerifiedAsset(res.asset);
        const active = res.asset.active_loans || [];
        setSelectedLoanId(active.length === 1 ? String(active[0].id) : "");
        setChecklist(
          (res.asset.kit_components || []).map((kc) => ({
            component_id: kc.id,
            part_code: kc.part_code,
            name: kc.name,
            quantity: kc.quantity,
            is_critical: kc.is_critical,
            status: "OK",
            note: "",
          }))
        );
        notify("success", `Verified asset QR: ${res.asset.asset_code} — ${res.asset.name}`);
      }
    } catch (err) {
      if (type === "user") setVerifiedStudent(null);
      if (type === "asset") setVerifiedAsset(null);
      notify("error", err.message);
    }
  }

  function handleCameraScan(decoded) {
    const text = decoded.trim();
    if (text.startsWith("LV1:USER:")) {
      setUserQrToken(text);
      inspectToken("user", text);
    } else if (text.startsWith("LV1:ASSET:")) {
      setAssetQrToken(text);
      inspectToken("asset", text);
    } else {
      notify("error", "Unrecognized QR format. Expected LabVault signed QR token.");
    }
  }

  async function handlePhotoUpload(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingPhoto(true);
    try {
      const url = await uploadConditionPhoto(file, kioskMode);
      setPhotoUrl(url);
      notify("success", "Condition photo uploaded via presigned URL.");
    } catch (err) {
      notify("error", err.message);
    } finally {
      setUploadingPhoto(false);
      e.target.value = "";
    }
  }

  async function handleCheckout(e) {
    e.preventDefault();
    setSubmitting(true);
    try {
      const loan = await apiRequest("/api/loans/checkout", {
        method: "POST",
        body: JSON.stringify({
          user_qr_token: userQrToken.trim(),
          asset_qr_token: assetQrToken.trim(),
          checkout_photo_url: photoUrl || null,
          checkout_notes: notes,
        }),
      });
      notify("success", `Issued ${loan.asset_name} to ${loan.user_name}!`);
      resetForm();
      await onRefreshAll();
    } catch (err) {
      notify("error", err.message);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleReturn(e) {
    e.preventDefault();
    setSubmitting(true);
    try {
      const payload = {
        asset_qr_token: assetQrToken.trim(),
        loan_id: selectedLoanId ? Number(selectedLoanId) : null,
        user_qr_token: userQrToken.trim() || null,
        checkin_photo_url: photoUrl || null,
        return_notes: notes,
        has_damage: hasDamage,
        damage_fee: Number(damageFee) || 0,
        component_checklist: checklist.map((c) => ({
          component_id: c.component_id,
          part_code: c.part_code,
          name: c.name,
          status: c.status,
          note: c.note,
        })),
      };
      const loan = await apiRequest("/api/loans/return", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      notify(
        loan.has_damage ? "info" : "success",
        `Checked in ${loan.asset_name} (${loan.status}).`
      );
      resetForm();
      await onRefreshAll();
    } catch (err) {
      notify("error", err.message);
    } finally {
      setSubmitting(false);
    }
  }

  function resetForm() {
    setUserQrToken("");
    setAssetQrToken("");
    setVerifiedStudent(null);
    setVerifiedAsset(null);
    setSelectedLoanId("");
    setChecklist([]);
    setHasDamage(false);
    setDamageFee("0");
    setNotes("");
    setPhotoUrl("");
  }

  const activeLoansList = loans.filter((l) => l.status === "ISSUED");

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      {/* Left: Dual-QR Handshake Pipeline */}
      <div className="space-y-5 lg:col-span-7">
        <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-lg font-extrabold text-slate-900 dark:text-white">
                <ScanLine className="h-5 w-5 text-cyan-500" />
                Dual-QR Handover Kiosk
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Cryptographic two-factor custody transfer via rotating Student QR & signed Asset tag.
              </p>
            </div>
            <div className="flex rounded-2xl bg-slate-100 p-1 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => {
                  setKioskMode("checkout");
                  resetForm();
                }}
                className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
                  kioskMode === "checkout"
                    ? "bg-gradient-to-r from-cyan-500 to-blue-600 text-white shadow-xs"
                    : "text-slate-600 hover:text-slate-900 dark:text-slate-300"
                }`}
              >
                <ArrowRightLeft className="h-3.5 w-3.5" />
                Issue (Checkout)
              </button>
              <button
                type="button"
                onClick={() => {
                  setKioskMode("return");
                  resetForm();
                }}
                className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
                  kioskMode === "return"
                    ? "bg-gradient-to-r from-emerald-500 to-teal-600 text-white shadow-xs"
                    : "text-slate-600 hover:text-slate-900 dark:text-slate-300"
                }`}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Return (Check-In)
              </button>
            </div>
          </div>

          <QrCameraScanner
            onScan={handleCameraScan}
            label="Webcam / Image QR Scanner (Student or Asset)"
          />

          <form
            onSubmit={kioskMode === "checkout" ? handleCheckout : handleReturn}
            className="mt-5 space-y-4"
          >
            {/* Step 1: Student QR */}
            <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-200">
                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-cyan-500 text-[10px] font-extrabold text-white">
                    1
                  </span>
                  <UserCheck className="h-4 w-4 text-cyan-500" />
                  Student 60s Dynamic QR Token
                  {kioskMode === "return" && (
                    <span className="font-normal text-slate-400">(optional on return)</span>
                  )}
                </label>
                {verifiedStudent && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300">
                    <CheckCircle2 className="h-3 w-3" /> {verifiedStudent.full_name} (
                    {verifiedStudent.campus_id})
                  </span>
                )}
              </div>
              <div className="mt-2.5 flex gap-2">
                <input
                  type="text"
                  required={kioskMode === "checkout"}
                  value={userQrToken}
                  onChange={(e) => setUserQrToken(e.target.value)}
                  placeholder="LV1:USER:..."
                  className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-xs focus:border-cyan-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
                <button
                  type="button"
                  onClick={() => inspectToken("user", userQrToken)}
                  className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800 dark:bg-cyan-500 dark:text-slate-950"
                >
                  Verify
                </button>
              </div>
            </div>

            {/* Step 2: Asset QR */}
            <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-200">
                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-blue-600 text-[10px] font-extrabold text-white">
                    2
                  </span>
                  <QrCode className="h-4 w-4 text-blue-500" />
                  Physical Asset Signed QR Token
                </label>
                {verifiedAsset && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300">
                    <CheckCircle2 className="h-3 w-3" /> {verifiedAsset.asset_code} (
                    {verifiedAsset.available_qty}/{verifiedAsset.total_qty} avail)
                  </span>
                )}
              </div>
              <div className="mt-2.5 flex gap-2">
                <input
                  type="text"
                  required
                  value={assetQrToken}
                  onChange={(e) => setAssetQrToken(e.target.value)}
                  placeholder="LV1:ASSET:..."
                  className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-xs focus:border-cyan-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
                <button
                  type="button"
                  onClick={() => inspectToken("asset", assetQrToken)}
                  className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800 dark:bg-cyan-500 dark:text-slate-950"
                >
                  Inspect
                </button>
              </div>
            </div>

            {/* Return Mode: Loan Picker & Composite Kit Sub-Component Verification */}
            {kioskMode === "return" && verifiedAsset && (
              <div className="space-y-4 rounded-2xl border border-emerald-200 bg-emerald-50/40 p-4 dark:border-emerald-500/30 dark:bg-emerald-500/5">
                <div>
                  <label className="mb-1.5 block text-xs font-bold text-slate-800 dark:text-slate-200">
                    Active Loan Being Returned
                  </label>
                  {verifiedAsset.active_loans.length === 0 ? (
                    <p className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                      No active loans currently checked out for {verifiedAsset.asset_code}.
                    </p>
                  ) : (
                    <select
                      required
                      value={selectedLoanId}
                      onChange={(e) => setSelectedLoanId(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                    >
                      <option value="">Select borrower loan...</option>
                      {verifiedAsset.active_loans.map((l) => (
                        <option key={l.id} value={l.id}>
                          #{l.id} — {l.user_name} ({l.campus_id}) • Due {formatDateTime(l.due_at)}
                          {l.is_overdue ? ` [OVERDUE ₹${l.accrued_fine}]` : ""}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                {verifiedAsset.is_composite && checklist.length > 0 && (
                  <div>
                    <div className="mb-2 flex items-center gap-1.5 text-xs font-bold text-cyan-900 dark:text-cyan-300">
                      <Layers className="h-4 w-4 text-cyan-600 dark:text-cyan-400" />
                      Mandatory Composite Kit Sub-Component Verification
                    </div>
                    <div className="space-y-2">
                      {checklist.map((item, idx) => (
                        <div
                          key={item.component_id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3 text-xs dark:border-slate-800 dark:bg-slate-900"
                        >
                          <div>
                            <span className="font-bold text-slate-900 dark:text-white">
                              {item.quantity}x {item.name}
                            </span>
                            <span className="ml-2 font-mono text-[10px] text-slate-400">
                              {item.part_code}
                            </span>
                          </div>
                          <div className="flex gap-1">
                            {["OK", "MISSING", "DAMAGED"].map((st) => (
                              <button
                                key={st}
                                type="button"
                                onClick={() => {
                                  const next = [...checklist];
                                  next[idx] = { ...next[idx], status: st };
                                  setChecklist(next);
                                  if (st !== "OK") setHasDamage(true);
                                }}
                                className={`rounded-lg px-2.5 py-1 text-[10px] font-bold transition ${
                                  item.status === st
                                    ? st === "OK"
                                      ? "bg-emerald-600 text-white"
                                      : st === "MISSING"
                                      ? "bg-amber-600 text-white"
                                      : "bg-rose-600 text-white"
                                    : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"
                                }`}
                              >
                                {st}
                              </button>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-semibold text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200">
                    <input
                      type="checkbox"
                      checked={hasDamage}
                      onChange={(e) => setHasDamage(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-rose-600"
                    />
                    Flag Asset Damaged / Maintenance
                  </label>
                  {hasDamage && (
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-slate-600 dark:text-slate-300">
                        Damage Fee (₹):
                      </span>
                      <input
                        type="number"
                        min="0"
                        value={damageFee}
                        onChange={(e) => setDamageFee(e.target.value)}
                        className="w-28 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                      />
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Presigned Condition Photo + Notes */}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-2xl border border-slate-200 p-3.5 dark:border-slate-800">
                <label className="mb-2 flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200">
                  <Camera className="h-3.5 w-3.5 text-cyan-500" />
                  Condition Photo (Presigned)
                </label>
                <div className="flex items-center gap-2">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-slate-100 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200">
                    <ImagePlus className="h-3.5 w-3.5" />
                    {uploadingPhoto ? "Uploading..." : "Attach Photo"}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="hidden"
                      onChange={handlePhotoUpload}
                    />
                  </label>
                  {photoUrl && (
                    <a
                      href={photoUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="truncate text-xs font-bold text-emerald-600 underline dark:text-emerald-400"
                    >
                      Uploaded ✓
                    </a>
                  )}
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200 p-3.5 dark:border-slate-800">
                <label className="mb-2 block text-xs font-bold text-slate-700 dark:text-slate-200">
                  Handover / Condition Notes
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Optional inspection notes..."
                  className="w-full rounded-xl border border-slate-200 px-3 py-1.5 text-xs focus:border-cyan-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className={`flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-3.5 text-sm font-extrabold text-white shadow-lg transition hover:brightness-110 disabled:opacity-50 ${
                kioskMode === "checkout"
                  ? "bg-gradient-to-r from-cyan-500 to-blue-600 shadow-cyan-500/20"
                  : "bg-gradient-to-r from-emerald-500 to-teal-600 shadow-emerald-500/20"
              }`}
            >
              <PackageCheck className="h-4 w-4" />
              {submitting
                ? "Processing ACID Transaction..."
                : kioskMode === "checkout"
                ? "Confirm Dual-QR Issue"
                : "Complete Return & Check-In"}
            </button>
          </form>
        </div>
      </div>

      {/* Right: Asset QR Simulator & Active Loans */}
      <div className="space-y-5 lg:col-span-5">
        <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
            Physical Assets — Quick QR Simulator
          </h3>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Click an asset to simulate scanning its physical QR label.
          </p>
          <div className="mt-3 max-h-64 space-y-2 overflow-y-auto pr-1">
            {assets.map((asset) => (
              <div
                key={asset.id}
                className="flex items-center justify-between gap-2 rounded-2xl border border-slate-200 p-3 text-xs transition hover:border-cyan-400 dark:border-slate-800"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold text-cyan-600 dark:text-cyan-400">
                      {asset.asset_code}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        asset.available_qty > 0
                          ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
                          : "bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300"
                      }`}
                    >
                      {asset.available_qty}/{asset.total_qty}
                    </span>
                  </div>
                  <div className="truncate font-bold text-slate-800 dark:text-slate-100">
                    {asset.name}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setAssetQrToken(asset.asset_qr_token);
                    inspectToken("asset", asset.asset_qr_token);
                  }}
                  className="shrink-0 rounded-xl bg-cyan-50 px-3 py-1.5 text-[11px] font-bold text-cyan-700 hover:bg-cyan-100 dark:bg-cyan-500/15 dark:text-cyan-300"
                >
                  Scan QR
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
            Live Checked-Out Items ({activeLoansList.length})
          </h3>
          <div className="mt-3 max-h-80 space-y-2.5 overflow-y-auto pr-1">
            {activeLoansList.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                No items currently checked out.
              </p>
            ) : (
              activeLoansList.map((loan) => (
                <div
                  key={loan.id}
                  className={`rounded-2xl border p-3.5 text-xs ${
                    loan.is_overdue
                      ? "border-rose-200 bg-rose-50/50 dark:border-rose-500/30 dark:bg-rose-500/10"
                      : "border-slate-200 bg-slate-50/50 dark:border-slate-800 dark:bg-slate-800/40"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-900 dark:text-white">
                      {loan.asset_name}
                    </span>
                    {loan.is_overdue && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white">
                        <AlertTriangle className="h-3 w-3" /> ₹{loan.accrued_fine.toFixed(0)}
                      </span>
                    )}
                  </div>
                  <div className="mt-1 text-slate-600 dark:text-slate-300">
                    Borrower: <strong>{loan.user_name}</strong> ({loan.campus_id})
                  </div>
                  <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                    <span>Due {formatDateTime(loan.due_at)}</span>
                    <button
                      type="button"
                      onClick={() => {
                        setKioskMode("return");
                        setUserQrToken("");
                        setVerifiedStudent(null);
                        setAssetQrToken(loan.asset_qr_token);
                        inspectToken("asset", loan.asset_qr_token).then(() =>
                          setSelectedLoanId(String(loan.id))
                        );
                      }}
                      className="font-bold text-emerald-600 hover:underline dark:text-emerald-400"
                    >
                      Load Return →
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
