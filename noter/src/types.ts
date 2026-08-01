export const MEDIA_ID_PATTERN = /^m_[0-9a-f]{16}$/;
export const NOTE_ID_PATTERN = /^n_\d{6}_[0-9a-hjkmnp-tv-z]{6}$/;
export const STACK_ID_PATTERN = /^s_\d{6}_[0-9a-hjkmnp-tv-z]{6}$/;
export const ALBUM_ID_PATTERN = /^a_\d{6}_[0-9a-hjkmnp-tv-z]{6}$/;

export type MediaKind = "image" | "video" | "motion_photo";

export interface MediaRecord {
  id: string;
  kind: MediaKind;
  sha1: string;
  sha256: string;
  byte_size: number;
  mime: string;
  original_filename: string;
  taken_at?: string;
  taken_at_local?: string;
  width?: number;
  height?: number;
  camera?: { make?: string; model?: string };
  gps?: { lat: number; lon: number };
  phash?: string;
  duration_ms?: number;
  codec?: string;
  fps?: number;
  motion?: Record<string, unknown>;
  siblings?: string[];
  source: "local_scan";
  first_seen_at: string;
}

export interface StackRecord {
  id: string;
  title: string;
  created_at: string;
  cover: string;
  members: string[];
}

export interface Issue {
  level: "error" | "warning";
  code: string;
  subject?: string;
  path?: string;
  message: string;
}
