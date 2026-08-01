import { randomInt } from "node:crypto";
import { utcDateId } from "./time.js";

const CROCKFORD = "0123456789abcdefghjkmnpqrstvwxyz";

export function mediaId(sha1: string): string {
  if (!/^[0-9a-f]{40}$/.test(sha1)) throw new Error("SHA-1 must be 40 lowercase hexadecimal characters");
  return `m_${sha1.slice(0, 16)}`;
}

export function randomRecordId(prefix: "n" | "s" | "a", date = new Date()): string {
  let suffix = "";
  for (let index = 0; index < 6; index += 1) suffix += CROCKFORD[randomInt(CROCKFORD.length)];
  return `${prefix}_${utcDateId(date)}_${suffix}`;
}
