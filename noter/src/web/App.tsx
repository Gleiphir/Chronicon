import { useEffect, useRef, useState } from "react";
import { createStack, getMedia, getScan, startScan, type MediaItem, type ScanJob } from "./api";

const GROUP_BATCH_SIZE = 4;

function Icon({ name }: { name: "check" | "copy" | "layers" | "scan" | "x" }) {
  const paths = {
    check: <path d="m5 12 4 4L19 6" />,
    copy: <><rect x="8" y="8" width="11" height="11" rx="2" /><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" /></>,
    layers: <><path d="m12 2 9 5-9 5-9-5 9-5Z" /><path d="m3 12 9 5 9-5M3 17l9 5 9-5" /></>,
    scan: <><path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2" /><path d="M7 12h10" /></>,
    x: <path d="m6 6 12 12M18 6 6 18" />,
  };
  return <svg aria-hidden="true" viewBox="0 0 24 24">{paths[name]}</svg>;
}

function dateKey(item: MediaItem): string {
  const value = item.taken_at_local ?? item.taken_at;
  if (!value) return "undated";
  const match = value.match(/^\d{4}-\d{2}-\d{2}/);
  return match?.[0] ?? "undated";
}

function dateLabel(key: string): string {
  if (key === "undated") return "Date unknown";
  const date = new Date(`${key}T12:00:00`);
  return new Intl.DateTimeFormat(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  }).format(date);
}

function mediaUrl(id: string): string {
  return `/media/${encodeURIComponent(id)}`;
}

function externalMediaUrl(prefix: string, id: string): string {
  return `${prefix.replace(/\/$/, "")}/media/${encodeURIComponent(id)}`;
}

function MediaGroup({
  label,
  items,
  selected,
  onToggle,
}: {
  label: string;
  items: MediaItem[];
  selected: string[];
  onToggle: (id: string) => void;
}) {
  const sectionRef = useRef<HTMLElement>(null);
  const [isNear, setIsNear] = useState(true);
  const heightRef = useRef(320);

  useEffect(() => {
    const section = sectionRef.current;
    if (!section) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry) return;
      if (entry.isIntersecting) setIsNear(true);
      else {
        if (section.offsetHeight > 0) heightRef.current = section.offsetHeight;
        setIsNear(false);
      }
    }, { rootMargin: "800px 0px" });
    observer.observe(section);
    return () => observer.disconnect();
  }, []);

  return (
    <section
      className={`media-group${isNear ? "" : " is-virtual"}`}
      ref={sectionRef}
      style={!isNear ? { height: heightRef.current } : undefined}
      aria-label={label}
    >
      {isNear && <>
        <div className="group-heading"><h2>{label}</h2><span>{items.length}</span></div>
        <div className="media-grid">
          {items.map((item) => {
            const order = selected.indexOf(item.id);
            const active = order !== -1;
            const ratio = item.width && item.height ? `${item.width} / ${item.height}` : "1 / 1";
            return (
              <button
                className={`media-card${active ? " is-selected" : ""}`}
                key={item.id}
                type="button"
                onClick={() => onToggle(item.id)}
                aria-pressed={active}
                aria-label={`${active ? "Deselect" : "Select"} ${item.id}`}
                style={{ aspectRatio: ratio }}
              >
                <img src={mediaUrl(item.id)} alt="" loading="lazy" decoding="async" />
                <span className="card-shade" />
                <span className="kind-label">{item.kind === "motion_photo" ? "LIVE" : item.kind}</span>
                {active && <span className="selection-order">{order + 1}</span>}
              </button>
            );
          })}
        </div>
      </>}
    </section>
  );
}

function StackDialog({
  members,
  media,
  onClose,
  onCreated,
}: {
  members: string[];
  media: Map<string, MediaItem>;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [ordered, setOrdered] = useState(members);
  const [cover, setCover] = useState(members[0] ?? "");
  const [title, setTitle] = useState("");
  const [dragged, setDragged] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
    const cancel = (event: Event) => { event.preventDefault(); onClose(); };
    dialog?.addEventListener("cancel", cancel);
    return () => dialog?.removeEventListener("cancel", cancel);
  }, [onClose]);

  function move(from: number, to: number) {
    if (to < 0 || to >= ordered.length || from === to) return;
    setOrdered((current) => {
      const next = [...current];
      const [item] = next.splice(from, 1);
      if (item) next.splice(to, 0, item);
      return next;
    });
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (new Set(ordered).size < 2) return;
    setSaving(true);
    setError("");
    try {
      const body: { title?: string; cover: string; members: string[] } = { cover, members: ordered };
      if (title.trim()) body.title = title.trim();
      const result = await createStack(body);
      onCreated(result.stack.id);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not create stack");
      setSaving(false);
    }
  }

  return (
    <dialog className="stack-dialog" ref={dialogRef}>
      <form onSubmit={submit}>
        <header>
          <div><span className="eyebrow">New stack</span><h2>Arrange your story</h2></div>
          <button className="icon-button" type="button" onClick={onClose} aria-label="Close"><Icon name="x" /></button>
        </header>
        <label className="field-label" htmlFor="stack-title">Title <span>optional</span></label>
        <input id="stack-title" value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Weekend in the mountains" maxLength={160} autoFocus />
        <div className="arrange-heading"><span>Order & cover</span><small>Drag to reorder. Pick one cover.</small></div>
        <ol className="stack-list">
          {ordered.map((id, index) => (
            <li
              key={id}
              draggable
              className={dragged === id ? "is-dragging" : ""}
              onDragStart={() => setDragged(id)}
              onDragEnd={() => setDragged(null)}
              onDragOver={(event) => event.preventDefault()}
              onDrop={() => {
                if (dragged) move(ordered.indexOf(dragged), index);
                setDragged(null);
              }}
            >
              <span className="drag-handle" aria-hidden="true">⠿</span>
              <img src={mediaUrl(id)} alt="" />
              <span className="stack-item-id"><b>{index + 1}</b>{id}</span>
              <label className="cover-choice"><input type="radio" name="cover" checked={cover === id} onChange={() => setCover(id)} /><span>Cover</span></label>
              <span className="mobile-order">
                <button type="button" onClick={() => move(index, index - 1)} disabled={index === 0} aria-label="Move up">↑</button>
                <button type="button" onClick={() => move(index, index + 1)} disabled={index === ordered.length - 1} aria-label="Move down">↓</button>
              </span>
            </li>
          ))}
        </ol>
        {ordered.some((id) => !media.has(id)) && <p className="form-error">Some selected media is no longer available.</p>}
        {error && <p className="form-error" role="alert">{error}</p>}
        <footer>
          <button className="button secondary" type="button" onClick={onClose}>Cancel</button>
          <button className="button primary" type="submit" disabled={saving || new Set(ordered).size < 2}>{saving ? "Creating…" : "Create stack"}</button>
        </footer>
      </form>
    </dialog>
  );
}

function progressDetails(job: ScanJob): { label: string; percent?: number } {
  if (typeof job.progress === "number") {
    const value = job.progress <= 1 ? job.progress * 100 : job.progress;
    return { label: `${Math.round(value)}%`, percent: Math.max(0, Math.min(100, value)) };
  }
  if (job.progress && typeof job.progress === "object") {
    const { phase, completed, total } = job.progress;
    const label = [phase, completed !== undefined && total !== undefined ? `${completed} / ${total}` : ""].filter(Boolean).join(" · ");
    return total && completed !== undefined ? { label, percent: completed / total * 100 } : { label: label || job.status };
  }
  return { label: job.status };
}

function App() {
  const [items, setItems] = useState<MediaItem[]>([]);
  const [urlPrefix, setUrlPrefix] = useState("");
  const [pollSeconds, setPollSeconds] = useState(60);
  const [selected, setSelected] = useState<string[]>([]);
  const [visibleGroups, setVisibleGroups] = useState(GROUP_BATCH_SIZE);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [stackOpen, setStackOpen] = useState(false);
  const [toast, setToast] = useState("");
  const [scan, setScan] = useState<{ id: string; job: ScanJob } | null>(null);
  const [scanError, setScanError] = useState("");
  const sentinelRef = useRef<HTMLDivElement>(null);

  async function refreshMedia(signal?: AbortSignal, quiet = false) {
    if (!quiet) setLoading(true);
    try {
      const result = await getMedia(signal);
      setItems(result.items);
      setUrlPrefix(result.url_prefix);
      setPollSeconds(Math.max(1, result.poll_interval_seconds));
      setLoadError("");
      setSelected((current) => current.filter((id) => result.items.some((item) => item.id === id)));
    } catch (reason) {
      if (reason instanceof DOMException && reason.name === "AbortError") return;
      if (!quiet) setLoadError(reason instanceof Error ? reason.message : "Could not load media");
    } finally {
      if (!quiet) setLoading(false);
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    void refreshMedia(controller.signal);
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => void refreshMedia(undefined, true), pollSeconds * 1000);
    return () => window.clearInterval(timer);
  }, [pollSeconds]);

  const groups = new Map<string, MediaItem[]>();
  for (const item of items) {
    const key = dateKey(item);
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  const grouped = [...groups.entries()].sort(([a], [b]) => b.localeCompare(a));

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) setVisibleGroups((count) => Math.min(grouped.length, count + GROUP_BATCH_SIZE));
    }, { rootMargin: "600px" });
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [grouped.length, visibleGroups]);

  useEffect(() => {
    if (!scan || ["complete", "completed", "done", "failed", "error"].includes(scan.job.status.toLowerCase())) return;
    const timer = window.setTimeout(async () => {
      try {
        const job = await getScan(scan.id);
        setScanError("");
        setScan({ id: scan.id, job });
        if (["complete", "completed", "done"].includes(job.status.toLowerCase())) void refreshMedia(undefined, true);
      } catch (reason) {
        setScanError(reason instanceof Error ? reason.message : "Could not read scan status");
        setScan((current) => current ? { ...current } : null);
      }
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [scan]);

  function toggle(id: string) {
    setSelected((current) => current.includes(id) ? current.filter((value) => value !== id) : [...current, id]);
  }

  async function copy(text: string, message: string) {
    try {
      if (navigator.clipboard?.writeText && window.isSecureContext) await navigator.clipboard.writeText(text);
      else {
        const textarea = document.createElement("textarea");
        textarea.value = text;
        textarea.setAttribute("readonly", "");
        textarea.style.position = "fixed";
        textarea.style.opacity = "0";
        document.body.append(textarea);
        textarea.select();
        const copied = document.execCommand("copy");
        textarea.remove();
        if (!copied) {
          window.prompt("Copy this text", text);
          return;
        }
      }
      setToast(message);
      window.setTimeout(() => setToast(""), 2400);
    } catch {
      window.prompt("Copy this text", text);
    }
  }

  async function runScan() {
    setScanError("");
    try {
      const result = await startScan();
      setScan({ id: result.scan_id, job: { status: "queued" } });
    } catch (reason) {
      setScanError(reason instanceof Error ? reason.message : "Could not start scan");
    }
  }

  const mediaMap = new Map(items.map((item) => [item.id, item]));
  const progress = scan ? progressDetails(scan.job) : null;
  const scanFinished = scan && ["complete", "completed", "done", "failed", "error"].includes(scan.job.status.toLowerCase());
  const scanFailed = scan && ["failed", "error"].includes(scan.job.status.toLowerCase());

  return (
    <div className="app-shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="Noter home"><span>n</span>noter</a>
        <div className="top-actions">
          <button className="button scan-button" type="button" onClick={runScan} disabled={!!scan && !scanFinished}><Icon name="scan" />{scan && !scanFinished ? "Scanning…" : "Scan media"}</button>
        </div>
      </header>

      <main>
        <div className="hero">
          <div><span className="eyebrow">Media library</span><h1>Choose the moment.</h1><p>Select media in the order you want to use it.</p></div>
          <div className="library-count"><strong>{items.length.toLocaleString()}</strong><span>items</span></div>
        </div>

        {(scan || scanError) && <section className={`scan-status${scanFinished ? " is-finished" : ""}`} aria-live="polite">
          <div className="scan-status-icon"><Icon name={scanFailed ? "x" : scanFinished ? "check" : "scan"} /></div>
          <div className="scan-status-copy">
            <div><strong>{scanFailed ? "Scan failed" : scanFinished ? "Scan finished" : "Scanning media"}</strong><span>{scanError || progress?.label}</span></div>
            {!scanFinished && <div className="progress-track"><span style={{ width: `${progress?.percent ?? 12}%` }} /></div>}
            {scanFinished && scan?.job.report !== undefined && <pre>{typeof scan.job.report === "string" ? scan.job.report : JSON.stringify(scan.job.report, null, 2)}</pre>}
            {scan?.job.error !== undefined && <p className="form-error">{typeof scan.job.error === "string" ? scan.job.error : JSON.stringify(scan.job.error)}</p>}
          </div>
          <button className="icon-button" type="button" onClick={() => { setScan(null); setScanError(""); }} aria-label="Dismiss scan status"><Icon name="x" /></button>
        </section>}

        {loadError && <div className="error-state" role="alert"><strong>Media unavailable</strong><span>{loadError}</span><button className="button secondary" onClick={() => void refreshMedia()}>Try again</button></div>}
        {loading && <div className="loading-grid" aria-label="Loading media">{Array.from({ length: 12 }, (_, index) => <span key={index} />)}</div>}
        {!loading && !loadError && items.length === 0 && <div className="empty-state"><span className="empty-mark">n</span><h2>No media yet</h2><p>Run a scan to bring your media into the library.</p><button className="button primary" onClick={runScan}>Scan media</button></div>}

        {!loading && grouped.slice(0, visibleGroups).map(([key, group]) => (
          <MediaGroup key={key} label={dateLabel(key)} items={group} selected={selected} onToggle={toggle} />
        ))}
        <div className="load-sentinel" ref={sentinelRef}>{visibleGroups < grouped.length && <span>Loading more…</span>}</div>
      </main>

      {selected.length > 0 && <aside className="selection-bar" aria-label={`${selected.length} selected`}>
        <div className="selected-summary"><span><Icon name="check" /></span><strong>{selected.length}</strong><small>selected</small></div>
        <div className="selection-actions">
          <button className="button secondary" type="button" onClick={() => void copy(selected.map((id) => `![${id}](${externalMediaUrl(urlPrefix, id)})`).join("\n\n"), "Markdown embeds copied")}><Icon name="copy" />Copy embeds</button>
          <button className="button primary" type="button" disabled={selected.length < 2} onClick={() => setStackOpen(true)} title={selected.length < 2 ? "Select at least two items" : undefined}><Icon name="layers" />Create stack</button>
          <button className="clear-selection" type="button" onClick={() => setSelected([])}>Clear</button>
        </div>
      </aside>}

      {stackOpen && <StackDialog members={selected} media={mediaMap} onClose={() => setStackOpen(false)} onCreated={(id) => {
        setStackOpen(false);
        setSelected([]);
        void copy(`stack:${id}`, "Stack reference copied");
      }} />}
      {toast && <div className="toast" role="status"><Icon name={toast.includes("denied") ? "x" : "check"} />{toast}</div>}
    </div>
  );
}

export default App;
