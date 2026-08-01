import Database from "better-sqlite3";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";

export interface FileObservation {
  path: string;
  size: number;
  mtimeNs: string;
  inode: string;
}

export interface Hashes {
  sha1: string;
  sha256: string;
}

export class Cache {
  readonly #database: Database.Database;

  private constructor(database: Database.Database) {
    this.#database = database;
    database.pragma("journal_mode = WAL");
    database.exec(`
      CREATE TABLE IF NOT EXISTS hashes (
        path TEXT NOT NULL,
        size INTEGER NOT NULL,
        mtime_ns TEXT NOT NULL,
        inode TEXT NOT NULL,
        sha1 TEXT NOT NULL,
        sha256 TEXT NOT NULL,
        PRIMARY KEY (path, size, mtime_ns, inode)
      );
      CREATE TABLE IF NOT EXISTS sources (
        media_id TEXT NOT NULL,
        path TEXT NOT NULL UNIQUE,
        preferred INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (media_id, path)
      );
      CREATE INDEX IF NOT EXISTS sources_media_id ON sources(media_id, preferred DESC, path);
    `);
  }

  static async open(cachePath: string): Promise<Cache> {
    await mkdir(cachePath, { recursive: true });
    return new Cache(new Database(join(cachePath, "hashes.db")));
  }

  getHashes(observation: FileObservation): Hashes | undefined {
    return this.#database.prepare(`
      SELECT sha1, sha256 FROM hashes
      WHERE path = ? AND size = ? AND mtime_ns = ? AND inode = ?
    `).get(observation.path, observation.size, observation.mtimeNs, observation.inode) as Hashes | undefined;
  }

  putHashes(observation: FileObservation, hashes: Hashes): void {
    this.#database.prepare(`
      INSERT OR REPLACE INTO hashes(path, size, mtime_ns, inode, sha1, sha256)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(observation.path, observation.size, observation.mtimeNs, observation.inode, hashes.sha1, hashes.sha256);
  }

  putSource(mediaId: string, path: string): void {
    const current = this.#database.prepare("SELECT media_id FROM sources WHERE path = ?").get(path) as { media_id: string } | undefined;
    if (current?.media_id === mediaId) return;
    this.#database.transaction(() => {
      if (current) {
        const wasPreferred = this.#database.prepare("SELECT preferred FROM sources WHERE path = ?").get(path) as { preferred: number };
        this.#database.prepare("DELETE FROM sources WHERE path = ?").run(path);
        if (wasPreferred.preferred === 1) {
          const replacement = this.#database.prepare("SELECT path FROM sources WHERE media_id = ? ORDER BY path LIMIT 1").get(current.media_id) as { path: string } | undefined;
          if (replacement) this.#database.prepare("UPDATE sources SET preferred = 1 WHERE path = ?").run(replacement.path);
        }
      }
      const hasPreferred = this.#database.prepare("SELECT 1 FROM sources WHERE media_id = ? AND preferred = 1").get(mediaId);
      this.#database.prepare("INSERT INTO sources(media_id, path, preferred) VALUES (?, ?, ?)").run(mediaId, path, hasPreferred ? 0 : 1);
    })();
  }

  source(mediaId: string): string | undefined {
    const row = this.#database.prepare(`
      SELECT path FROM sources WHERE media_id = ? ORDER BY preferred DESC, path LIMIT 1
    `).get(mediaId) as { path: string } | undefined;
    return row?.path;
  }

  sources(mediaId: string): string[] {
    return (this.#database.prepare(`
      SELECT path FROM sources WHERE media_id = ? ORDER BY preferred DESC, path
    `).all(mediaId) as Array<{ path: string }>).map((row) => row.path);
  }

  close(): void {
    this.#database.close();
  }
}
