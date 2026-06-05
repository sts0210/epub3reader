/**
 * Parses SMIL files from an epub.js Book and builds a lookup table
 * for synchronizing text highlights to audio playback.
 */

export interface SmilEntry {
  chapterId: string;
  segmentId: string;
  audioSrc: string;           // raw value from SMIL attribute
  resolvedAudioPath: string;  // resolved relative to EPUB root, for book.load()
  clipBegin: number;
  clipEnd: number;
  textSrc: string;
}

export interface AudioTrack {
  resolvedPath: string;
  entries: SmilEntry[];
}

function parseClockValue(value: string): number {
  // Accepts "3.500s", "00:01:23.456", "1.5"
  if (value.endsWith("s")) return parseFloat(value);
  if (value.includes(":")) {
    const parts = value.split(":").map(parseFloat);
    return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  return parseFloat(value);
}

// Resolve a path relative to a base file's directory.
// e.g. resolveRelPath("overlays/c001.smil", "../audio/01.mp3") → "audio/01.mp3"
function resolveRelPath(baseHref: string, src: string): string {
  const parts = baseHref.split("/").slice(0, -1);
  for (const seg of src.split("/")) {
    if (seg === "..") parts.pop();
    else if (seg && seg !== ".") parts.push(seg);
  }
  return parts.join("/");
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function parseSmilFiles(book: any): Promise<SmilEntry[]> {
  const entries: SmilEntry[] = [];

  // Ensure packaging is available — epubjs may need book.loaded.manifest to settle
  if (!book.packaging?.manifest) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    try { await (book.loaded as any)?.manifest; } catch { /* ignore */ }
  }

  // epubjs parses the OPF manifest and stores media-type as `type` (not `media-type`)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const manifest: Record<string, any> = book.packaging?.manifest ?? {};
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const allItems: any[] = Object.values(manifest);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const smilItems: any[] = allItems.filter((item: any) => item.type === "application/smil+xml");

  console.log(
    `[SyncController] manifest has ${allItems.length} items, ${smilItems.length} SMIL`,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    smilItems.map((i: any) => i.href)
  );

  for (const item of smilItems) {
    let smilText: string;
    try {
      smilText = await book.load(item.href);
    } catch (err) {
      console.error("[SyncController] failed to load SMIL:", item.href, err);
      continue;
    }

    const parser = new DOMParser();
    const doc = parser.parseFromString(smilText, "application/xml");
    const pars = doc.querySelectorAll("par");

    pars.forEach((par) => {
      const textEl = par.querySelector("text");
      const audioEl = par.querySelector("audio");
      if (!textEl || !audioEl) return;

      const textSrc = textEl.getAttribute("src") ?? "";
      const audioSrc = audioEl.getAttribute("src") ?? "";
      const clipBegin = parseClockValue(audioEl.getAttribute("clipBegin") ?? "0");
      const clipEnd = parseClockValue(audioEl.getAttribute("clipEnd") ?? "0");

      const resolvedAudioPath = resolveRelPath(item.href, audioSrc);

      // Extract segment id from text src: "../chapter.xhtml#seg_id"
      const hash = textSrc.split("#")[1] ?? "";
      const chapterId = (par.closest("seq")?.getAttribute("id") ?? "").replace("_overlay", "");

      entries.push({
        chapterId,
        segmentId: hash,
        audioSrc,
        resolvedAudioPath,
        clipBegin,
        clipEnd,
        textSrc,
      });
    });
  }

  console.log(`[SyncController] parsed ${entries.length} sync entries from ${smilItems.length} SMIL files`);
  return entries;
}

/** Group flat SMIL entries into per-audio-file tracks, preserving spine order. */
export function buildAudioTracks(entries: SmilEntry[]): AudioTrack[] {
  const map = new Map<string, SmilEntry[]>();
  for (const entry of entries) {
    const key = entry.resolvedAudioPath;
    if (!map.has(key)) map.set(key, []);
    map.get(key)!.push(entry);
  }
  return Array.from(map.entries()).map(([resolvedPath, trackEntries]) => ({
    resolvedPath,
    entries: trackEntries,
  }));
}

export function buildTimeIndex(entries: SmilEntry[]): SmilEntry[] {
  return [...entries].sort((a, b) => a.clipBegin - b.clipBegin);
}

export function findEntryAtTime(sorted: SmilEntry[], time: number): SmilEntry | null {
  for (let i = sorted.length - 1; i >= 0; i--) {
    if (sorted[i].clipBegin <= time) return sorted[i];
  }
  return null;
}
