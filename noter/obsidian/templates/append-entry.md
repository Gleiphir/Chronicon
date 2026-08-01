<%*
const file = app.workspace.getActiveFile();
if (!file || file.extension !== "md") {
  throw new Error("Open a Markdown note before appending an entry");
}

const timestamp = new Date().toISOString().replace(/Z$/, "+00:00");
await app.vault.process(file, (content) => {
  let maxEntry = 0;
  const pattern = /^<!-- entry e_(\d{3}) \S+ -->$/gm;
  for (const match of content.matchAll(pattern)) {
    maxEntry = Math.max(maxEntry, Number(match[1]));
  }
  if (maxEntry >= 999) throw new Error("Entry IDs are exhausted at e_999");

  const timestamps = [...content.matchAll(/^<!-- entry e_\d{3} (\S+) -->$/gm)].map((match) => match[1]);
  const lastTimestamp = timestamps.at(-1);
  if (lastTimestamp && Date.parse(timestamp) < Date.parse(lastTimestamp)) {
    throw new Error("Current UTC clock is earlier than the last entry timestamp");
  }

  const entryId = `e_${String(maxEntry + 1).padStart(3, "0")}`;
  const spacing = content.endsWith("\n\n") ? "" : content.endsWith("\n") ? "\n" : "\n\n";
  return `${content}${spacing}<!-- entry ${entryId} ${timestamp} -->\n\n`;
});
%>
