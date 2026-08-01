<%*
const alphabet = "0123456789abcdefghjkmnpqrstvwxyz";
const now = new Date();
const timestamp = now.toISOString().replace(/Z$/, "+00:00");
const date = [
  String(now.getUTCFullYear()).slice(-2),
  String(now.getUTCMonth() + 1).padStart(2, "0"),
  String(now.getUTCDate()).padStart(2, "0"),
].join("");

const existingIds = new Set();
for (const file of app.vault.getMarkdownFiles()) {
  existingIds.add(file.basename);
  const id = app.metadataCache.getFileCache(file)?.frontmatter?.id;
  if (typeof id === "string") existingIds.add(id);
}

const randomIndex = () => {
  if (globalThis.crypto?.getRandomValues) {
    const value = new Uint32Array(1);
    globalThis.crypto.getRandomValues(value);
    return value[0] & 31;
  }
  return Math.floor(Math.random() * alphabet.length);
};

let id;
for (let attempt = 0; attempt < 1024; attempt += 1) {
  let suffix = "";
  for (let i = 0; i < 6; i += 1) suffix += alphabet[randomIndex()];
  const candidate = `n_${date}_${suffix}`;
  if (!existingIds.has(candidate)) {
    id = candidate;
    break;
  }
}
if (!id) throw new Error("Unable to allocate a unique note ID after 1024 attempts");

tR += `---\nid: ${id}\ntitle: ""\ncreated_at: ${timestamp}\ntags: []\n---\n\n<!-- entry e_001 ${timestamp} -->\n\n`;
%>
