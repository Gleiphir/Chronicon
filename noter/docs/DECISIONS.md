# Noter Decisions

This file records the confirmed product and schema choices for Noter. It is
normative where it says **Decision** and advisory where it says
**Recommended contract**.

## Scope and stack

### TypeScript full stack

**Decision:** The CLI, scanner, web server, and web UI use TypeScript. Shared
types and validation should be reused across the CLI and HTTP boundary rather
than maintained as parallel contracts.

### No Immich

**Decision:** Immich integration is not part of Noter. The MVP has no Immich
client, UUID binding, import, synchronization, or Immich-specific export.

### Preserve the original schema

**Decision:** `claude-schemas/SCHEMA.md` remains unchanged as the historical
source. Corrections are published separately as `noter/schema/SCHEMA-2.1.md`,
marked Version 2.1.

## Storage

### Durable vault versus cache

**Decision:** Durable, human-readable records belong in the vault. Computed
hashes and the source-file index belong under `/cache`, not in the vault's
authoritative source tree. Cache data may be deleted and rebuilt without
changing vault identity or meaning.

The source index maps source paths and file observations to media IDs so an
unchanged source does not need to be rehashed on every scan. It is an
optimization, not evidence of identity; content hashes remain authoritative.

### Immutability of unchanged data

**Decision:** A scan must leave an existing record byte-for-byte unchanged
when its meaning has not changed. It must not rewrite YAML merely to normalize
formatting, reorder keys, refresh observation times, or adopt a newer
serializer. Source media files are read-only to Noter and are never modified,
moved, or deleted by a scan.

### Existing YAML during scans

**Decision:** Before discovering source files, a scan reads existing media
YAML from the vault and treats valid identity fields as authoritative. Existing
IDs and hash assignments are reused. A scan adds missing records and may add a
newly established `siblings` or `motion` relation, but does not otherwise
repair, replace, or normalize an existing record. Invalid records and full-ID
conflicts are reported for manual resolution.

### Duplicate sources

**Decision:** Different source paths with identical content resolve to one
media ID and one media record. The selected source association is stable-first:
an association already stored in the source index wins; otherwise the first
path in deterministic normalized-path order wins. Later duplicates are
reported/indexed as aliases and do not replace the stable first source.

### Unknown dates

**Decision:** Scan results that cannot establish a capture date are placed in
an explicit `unknown` date group. File modification time must not be presented
as a capture date. The record may omit both `taken_at` and `taken_at_local`.

### Metadata extraction failure

**Decision:** Failure, absence, timeout, or partial output from ExifTool does
not prevent identity ingestion. Once bytes can be read and hashed, the scan
creates a safe minimum media record containing `id`, extension/MIME-derived
`kind`, `sha1`, `sha256`, `byte_size`, `mime`, `original_filename`, `source`,
and `first_seen_at`. It does not invent capture time, dimensions, camera, or
location. Extraction diagnostics are scan output. A failed read or hash does
not create a record.

## Identity and time

### UTC IDs and timestamps

**Decision:** Noter-generated timestamps are RFC 3339 timestamps in UTC with
an explicit `+00:00` offset, for example
`2026-07-31T08:15:00+00:00`. The six-digit date embedded in generated note,
stack, and album IDs is also the UTC creation date.

This is an explicit deviation from the original local-date behavior. It avoids
host-time-zone-dependent IDs and generated data. `taken_at_local` is the sole
timestamp-shaped exception: it deliberately has no offset because the source
metadata did not establish one. It is a local wall-clock value, not an instant.
When source EXIF does contain a real offset, `taken_at` preserves that recorded
offset; the UTC decision does not rewrite source capture metadata.

### Entry IDs

**Decision:** Entry IDs are local to a note. `e_001` can appear in every note;
it is only uniquely identified together with its note ID. Entries within one
note start at `e_001` and increase monotonically.

## Stacks

**Decision:** A stack contains at least two distinct media IDs. Member order is
significant, duplicate members are invalid, and `cover` is required and must be
a member. A stack title is optional.

## Vault schema installation

**Decision:** The first non-dry-run scan writes the current schema document to
`vault/SCHEMA.md` if that file is absent. Dry runs never write it. No scan
overwrites an existing `vault/SCHEMA.md`, even when the bundled schema is
newer; upgrades are explicit user actions.

## CLI and Web API

The following is the **recommended contract**. It fixes naming and observable
semantics for CLI and web clients while leaving internal module boundaries
open.

### CLI

```text
pn scan [--config <path>] [--dry-run] [--json] [-v]
pn check [--config <path>] [--fix] [--dry-run] [--json]
pn stack create [--cover <media-id>] [--member <media-id...>] [--title <text>] [--input <path|->] [--json]
pn serve [--config <path>]
```

Contract details:

- `scan` is read-only with `--dry-run`; without it, additions are applied
  atomically per record and the schema installation rule above applies.
- `--json` writes one machine-readable result object to stdout. Human progress
  and diagnostics go to stderr. Without `--json`, stdout is human-readable.
- Exit code `0` means no issue, `1` means an internal/operational failure, `2`
  means invalid arguments or configuration, `3` means check errors, and `4`
  means a partially successful scan. Exit code `5` is reserved for future
  network/authentication failures and is unused in the MVP.
- Paths and Web settings come from the read-only configuration file.

Recommended scan result shape:

```json
{
  "command": "scan",
  "scan_id": "string",
  "dry_run": false,
  "summary": {"discovered": 1, "added": 1, "existing": 0, "duplicates": 0, "failed": 0, "warnings": 0},
  "added": ["m_0123456789abcdef"],
  "issues": []
}
```

### Web API

The JSON API is deliberately limited to the MVP picker and orchestration operations.

```text
GET  /api/health
GET  /api/media
POST /api/scans
GET  /api/scans/:scanId
POST /api/stacks
GET  /media/:mediaId[?size=preview|full]
```

Contract details:

- `POST /api/scans` returns `202` plus `{ "scan_id": string }` and exposes
  progress at the returned ID. Only one scan may run at once.
- Resource creation returns `201`; validation errors return `400`; missing
  resources return `404`; ID/content conflicts return `409`; unexpected
  failures return `500`.
- Errors use `{ "error": { "code": string, "message": string,
  "details"?: unknown } }`.
- IDs and timestamps in JSON use exactly the same rules as the vault schema.
- Media ordering is deterministic and media bytes resolve through the source
  index. Missing source bytes are `404`; the YAML identity record remains valid.
- Note editing, note APIs, search, albums, authentication, and coverage tracking
  are explicitly outside the MVP.

## Future schema, not MVP behavior

**Decision:** Bindings to external systems and flattened/export snapshots are
reserved future schema areas. Version 2.1 may document their intended durable
shape so future readers can recognize them, but neither their directories nor
their generation may be described as implemented MVP behavior.
