export type MediaKind = "image" | "video" | "motion_photo";

export interface MediaItem {
  id: string;
  kind: MediaKind;
  taken_at?: string;
  taken_at_local?: string;
  width?: number;
  height?: number;
}

export interface MediaResponse {
  items: MediaItem[];
  url_prefix: string;
  poll_interval_seconds: number;
}

export interface Stack {
  id: string;
  title?: string;
  cover: string;
  members: string[];
}

export interface ScanJob {
  status: string;
  progress?: number | { phase?: string; completed?: number; total?: number };
  report?: unknown;
  error?: unknown;
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  if (!response.ok) {
    const detail = await response.text();
    throw new Error(detail || `${response.status} ${response.statusText}`);
  }
  return response.json() as Promise<T>;
}

export function getMedia(signal?: AbortSignal): Promise<MediaResponse> {
  return request<MediaResponse>("/api/media", signal ? { signal } : undefined);
}

export function createStack(body: { title?: string; cover: string; members: string[] }): Promise<{ stack: Stack }> {
  return request<{ stack: Stack }>("/api/stacks", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export function startScan(): Promise<{ scan_id: string }> {
  return request<{ scan_id: string }>("/api/scans", { method: "POST" });
}

export function getScan(id: string): Promise<ScanJob> {
  return request<ScanJob>(`/api/scans/${encodeURIComponent(id)}`);
}
