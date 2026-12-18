const API_BASE = "";

export function getToken() {
  return localStorage.getItem("labvault_token") || "";
}

export function setToken(token) {
  if (token) {
    localStorage.setItem("labvault_token", token);
  } else {
    localStorage.removeItem("labvault_token");
  }
}

export function getWsUrl() {
  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${window.location.host}/ws`;
}

export async function apiRequest(path, options = {}) {
  const token = getToken();
  const headers = {
    ...(options.body instanceof FormData ? {} : { "Content-Type": "application/json" }),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.headers || {}),
  };

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });

  if (res.status === 204) return null;

  let data = null;
  const text = await res.text();
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { detail: text };
  }

  if (!res.ok) {
    const err = new Error(data?.detail || `Request failed (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

/**
 * Presigned-style upload flow:
 * 1. Request short-lived signed upload URL & token from POST /api/uploads/presign
 * 2. PUT binary file directly to the signed URL
 * 3. Return public_url to attach to checkout/return record
 */
export async function uploadConditionPhoto(file, folder = "conditions") {
  const contentType = file.type || "image/jpeg";
  const presign = await apiRequest("/api/uploads/presign", {
    method: "POST",
    body: JSON.stringify({ content_type: contentType, folder }),
  });

  const token = getToken();
  const putRes = await fetch(presign.upload_url, {
    method: "PUT",
    headers: {
      "Content-Type": contentType,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: file,
  });

  if (!putRes.ok) {
    const errData = await putRes.json().catch(() => ({}));
    throw new Error(errData.detail || "Condition photo upload failed");
  }
  const result = await putRes.json();
  return result.public_url;
}

export function formatDurationHours(hours) {
  if (!hours) return "0h";
  if (hours % 24 === 0 && hours >= 48) {
    return `${hours / 24} days`;
  }
  return `${hours} hrs`;
}

export function formatDateTime(iso) {
  if (!iso) return "—";
  const normalized = iso.endsWith("Z") ? iso : `${iso}Z`;
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}
