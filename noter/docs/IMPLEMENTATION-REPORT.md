# MVP Implementation Report

## Implemented

- TypeScript CLI, Fastify backend, React/Vite picker, and shared domain code.
- `pn scan`, `pn check`, `pn stack create`, and `pn serve`.
- Read-only source traversal, SHA-1/SHA-256 identity, SQLite hash/source cache,
  atomic vault writes, collision reporting, ExifTool metadata, motion-photo
  classification, sibling detection, and missing derivative generation.
- libvips-family image processing through Sharp, RAW PreviewImage extraction,
  FFmpeg video contact strips, paired-motion still reuse, and burned-in badges.
- Immutable media responses at the three specified sizes, source validation,
  traversal-safe media IDs, and on-demand derivative rebuilding.
- The four WebUI operations: date grid, ordered embed copy, stack creation, and
  scan orchestration/progress.
- Full documented `check` code coverage and whitelisted fixes followed by a
  second validation pass.
- UTC Templater note/entry templates, Docker Compose, Caddy, Docker image,
  configuration examples, and Chinese setup/operation documentation.
- Corrected, versioned `schema/SCHEMA-2.1.md`; first non-dry-run scan installs
  it as `vault/SCHEMA.md` with the configured URL prefix.

## Confirmed Decisions And Deviations

These choices were explicitly confirmed before implementation. The normative
record is `docs/DECISIONS.md`.

1. Noter-generated IDs use the UTC date and timestamps use explicit `+00:00`.
   This intentionally deviates from the original local-date requirement.
2. Both hash data and media-to-source path mappings live under `/cache`.
3. Derived responses retain the specified one-year `immutable` cache policy,
   accepting that a client with an old derived image will not immediately see
   a later badge/algorithm rebuild at the same URL.
4. `claude-schemas/SCHEMA.md` is not modified. The corrected implementation
   source is `schema/SCHEMA-2.1.md`.
5. Existing media identity fields are not rewritten. Scan may add only newly
   established `motion` or `siblings` mechanical relationships.
6. Duplicate bytes share one media record. The existing preferred source wins;
   otherwise deterministic path order chooses it.
7. Media without capture time appears in the WebUI's unknown-date group.
8. Entry IDs are unique only within their note.
9. ExifTool failure still produces a safe minimum identity record after hashing.
10. Stacks require a cover and at least two distinct existing members; title may be empty.
11. A first non-dry-run scan installs `SCHEMA.md`; dry-run performs no writes.

## Specification Conflict Resolutions

- `/cache/hashes.db` was selected over the handoff's conflicting `/state`
  description, per the confirmed storage decision and the task's explicit path.
- Compose uses `build: .` and contains no Immich environment variables. Immich
  is outside MVP despite its appearance in the broader handoff Compose sample.
- Web-triggered scan is treated as CLI/shared-service orchestration, not a
  separate privileged HTTP filesystem writer.
- Existing records suppress identity/metadata rewrites but do not suppress
  missing derivative rebuilds or confirmed mechanical relationship additions.
- The task's `check` table and the handoff's authoritative repair whitelist are
  implemented together; no destructive or speculative repair was added.

## Deliberately Not Implemented

- Any Immich API, sync, pull, binding generation, or credential handling.
- Git commands or orchestration.
- Search, backlinks, note editing/listing/preview, album creation UI, auth,
  coverage indicators, exports, video playback, or motion-photo playback.
- `pn rewrite-prefix`, export snapshots, and generated link indexes because
  those are outside the stated MVP even though the broader handoff mentions them.

## Remaining Acceptance Gaps

- The automated suite uses generated images and synthetic ExifTool records.
  Redistributable real-camera RAW, RAW+JPEG, Apple Live Photo, and embedded
  Motion Photo binaries are not available in this repository. See
  `fixtures/README.md`; these samples are still required for final hardware-file
  acceptance and exact vendor tag verification.
- Obsidian behavior and Templater installation are documented and the HTTP
  image path is tested, but a manual Obsidian desktop acceptance run was not
  possible in the automated environment.
- A forced process kill during the exact rename window is not automated. Atomic
  file creation/replacement and no-overwrite behavior are unit-tested.
- `phash` is optional in the schema and is not generated in this MVP.
- Recursive discovery intentionally does not follow symbolic links, preventing
  source-tree loops and escapes. Additional real directories must be listed as
  scan sources.

## Verification

Verified on 2026-07-31:

- `npm run typecheck`
- `npm test`: 66 tests passed, including every documented `check` code
- `npm run build`
- `npm audit --audit-level=moderate`: 0 vulnerabilities
- `docker compose --env-file .env.example config`
- `docker build -t noter:test .`
- Container tools: ExifTool 13.03, FFmpeg 6.1.2, libvips 8.15.3
- Container smoke test: `/api/health` returned JSON and `/` returned HTTP 200
- Container-generated JPEG + MP4 end-to-end scan: 2 records and four derivatives,
  no warnings; second scan added 0; `pn check` returned 0 errors and 0 warnings
