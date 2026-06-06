import ePub from "epubjs";
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useLibrary } from "../hooks/useLibrary";
import type { ReaderSettings } from "../readerSettings";
import {
  applySettings, fontFaceCss,
  FONTS,
  loadSettings, saveSettings,
  SCHEMES,
} from "../readerSettings";
import AudioPlayer from "./AudioPlayer";
import SettingsDrawer from "./SettingsDrawer";
import type { AudioTrack, SmilEntry } from "./SyncController";
import {
  buildAudioTracks,
  buildTimeIndex,
  findEntryAtTime,
  parseSmilFiles,
} from "./SyncController";
import type { TocItem } from "./TocDrawer";
import TocDrawer from "./TocDrawer";

// Infer audio MIME type from file extension
function audioMime(path: string): string {
  if (path.endsWith(".m4a") || path.endsWith(".aac")) return "audio/mp4";
  if (path.endsWith(".ogg")) return "audio/ogg";
  if (path.endsWith(".wav")) return "audio/wav";
  return "audio/mpeg";
}

// Mirror the backend _safe_id() so SMIL chapterId matches the spine idref.
function sanitizeId(raw: string): string {
  return raw.replace(/[^A-Za-z0-9_-]/g, "_");
}

// Load an audio file out of the epub as a real binary Blob.
//
// IMPORTANT: book.load() decodes resources by file extension and returns BINARY
// files (mp3/m4a/…) as a UTF-8 *text string*, which corrupts the audio. We must
// pull the bytes straight from the zip archive via getBlob()/request("blob").
// epubjs path resolution differs across versions, so we try several path forms.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function loadAudioBlob(book: any, path: string): Promise<Blob> {
  const mime = audioMime(path);
  const archive = book.archive;

  const candidates: string[] = [];
  try {
    if (typeof book.resolve === "function") {
      const r = book.resolve(path, false);
      if (r) candidates.push(r);
    }
  } catch { /* ignore */ }
  candidates.push("/" + path, path);

  if (archive?.getBlob) {
    for (const p of candidates) {
      try {
        const blob: Blob = await archive.getBlob(p, mime);
        if (blob && blob.size > 0) return blob;
      } catch { /* try next form */ }
    }
  }
  if (archive?.request) {
    for (const p of candidates) {
      try {
        const blob = await archive.request(p, "blob");
        if (blob && (blob as Blob).size > 0) return blob as Blob;
      } catch { /* try next form */ }
    }
  }
  throw new Error(`could not extract audio blob for "${path}" (tried: ${candidates.join(", ")})`);
}

interface SeekInfo { trackIndex: number; clipBegin: number; chapterId: string; }

export default function Reader() {
  const { bookId } = useParams<{ bookId: string }>();
  const navigate = useNavigate();
  const { getBook, savePosition, getPosition } = useLibrary();

  const viewerRef = useRef<HTMLDivElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const bookRef = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const renditionRef = useRef<any>(null);

  // Audio track management
  const [audioTracks, setAudioTracks] = useState<AudioTrack[]>([]);
  const [trackIndex, setTrackIndex] = useState(0);
  const [trackBlobUrl, setTrackBlobUrl] = useState<string>("");
  const trackBlobUrlRef = useRef<string>("");
  const trackIndexRef = useRef<number>(0);
  const audioTracksRef = useRef<AudioTrack[]>([]);

  // Pending seek/autoplay applied after AudioPlayer mounts with the new src
  const pendingSeekRef = useRef<number | undefined>(undefined);
  const pendingAutoPlayRef = useRef<boolean>(false);

  // Per-track sorted SMIL entries and O(1) global progress lookup
  const trackSortedRef = useRef<SmilEntry[][]>([]);
  const segmentIndexMap = useRef<Map<string, number>>(new Map());
  const [totalSegments, setTotalSegments] = useState(0);

  // Navigation maps
  const segmentSeekMapRef = useRef<Map<string, SeekInfo>>(new Map());
  const chapterTrackMapRef = useRef<Map<string, number>>(new Map());  // chapter file → track
  const chapterHrefRef = useRef<Map<string, string>>(new Map()); // chapterId → spine href
  const seekToSegmentRef = useRef<(id: string) => void>(() => { });
  const swipedRef = useRef<boolean>(false);

  const activeSegmentRef = useRef<string | null>(null);
  const [speed, setSpeed] = useState(1.0);
  const speedRef = useRef(1.0);              // current speed (per-book), for saves
  const lastSaveRef = useRef(0);             // throttle for periodic position saves
  const pendingTurnRef = useRef(false);      // guard: only one auto page-turn in flight
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const wakeLockRef = useRef<any>(null);     // WakeLockSentinel | null
  const lastPageEndTimeRef = useRef<number | null>(null); // clipEnd of last visible SMIL entry on current page
  const fontStackRef = useRef<string>("");   // current reading font stack ("" = original)
  const [currentEntryIdx, setCurrentEntryIdx] = useState(0);
  const [loadingStep, setLoadingStep] = useState<string | null>("Loading book from storage…");
  const [audioError, setAudioError] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [toc, setToc] = useState<TocItem[]>([]);
  const [tocOpen, setTocOpen] = useState(false);

  // Display settings
  const [settings, setSettings] = useState<ReaderSettings>(() => loadSettings());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [viewerBg, setViewerBg] = useState<string>(() => SCHEMES[loadSettings().scheme].bg);
  const layoutRef = useRef(settings.layout);
  const imagesRef = useRef(settings.images);

  const lastCfiRef = useRef<string | undefined>(undefined);

  useEffect(() => { trackIndexRef.current = trackIndex; }, [trackIndex]);
  useEffect(() => { audioTracksRef.current = audioTracks; }, [audioTracks]);

  useEffect(() => {
    if (audioRef.current) audioRef.current.playbackRate = speed;
  }, [speed, trackBlobUrl]);

  // Save the current reading + audio position (per-book, incl. speed).
  const persistPosition = useCallback(() => {
    if (!bookId) return;
    savePosition({
      bookId,
      chapterId: audioTracksRef.current[trackIndexRef.current]?.resolvedPath ?? "",
      cfi: lastCfiRef.current,
      audioTime: audioRef.current?.currentTime ?? 0,
      speed: speedRef.current,
      savedAt: Date.now(),
    });
  }, [bookId, savePosition]);

  // Save when the app is backgrounded or closed (the main cause of stale resume).
  useEffect(() => {
    const onHide = () => { if (document.visibilityState === "hidden") persistPosition(); };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", persistPosition);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", persistPosition);
    };
  }, [persistPosition]);

  // Re-acquire the wake lock when returning to foreground — browsers automatically
  // release it on page hide, so we must request it again if audio is still playing.
  useEffect(() => {
    if (!("wakeLock" in navigator)) return;
    const onVisible = () => {
      if (
        document.visibilityState === "visible" &&
        audioRef.current && !audioRef.current.paused &&
        !wakeLockRef.current
      ) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (navigator as any).wakeLock.request("screen").then((lock: any) => {
          wakeLockRef.current = lock;
          lock.addEventListener("release", () => { wakeLockRef.current = null; });
        }).catch(() => { });
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);

  const onSpeedChange = useCallback((sp: number) => {
    setSpeed(sp);
    speedRef.current = sp;
    if (audioRef.current) audioRef.current.playbackRate = sp;
    persistPosition();
  }, [persistPosition]);

  // ── highlight / pagination ──────────────────────────────────────────────────

  // Build an epubjs display target ("chapterHref#segmentId") for a segment.
  const navFor = useCallback((segmentId: string): string | null => {
    const info = segmentSeekMapRef.current.get(segmentId);
    if (!info) return null;
    const href = chapterHrefRef.current.get(info.chapterId);
    return href ? `${href}#${segmentId}` : null;
  }, []);

  // Is `el` on the currently visible page? Map the element's rect (relative to
  // its iframe) into the top-level viewport by adding the iframe's own rect —
  // this correctly accounts for epubjs's column transform. Returns true when we
  // can't tell, so we never thrash display() (the highlight is added regardless).
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const isOnCurrentPage = useCallback((c: any, el: HTMLElement): boolean => {
    try {
      const iframe = c?.document?.defaultView?.frameElement as HTMLElement | null;
      const viewer = viewerRef.current;
      if (!iframe || !viewer) return true;
      const elR = el.getBoundingClientRect();
      const ifR = iframe.getBoundingClientRect();
      const vR = viewer.getBoundingClientRect();
      const left = ifR.left + elR.left;   // element's left edge in the top viewport
      const top = ifR.top + elR.top;
      const horizontallyIn = left >= vR.left - 4 && left < vR.right - 4;
      const verticallyIn = top < vR.bottom && top + elR.height > vR.top;
      return horizontallyIn && verticallyIn;
    } catch {
      return true;
    }
  }, []);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const cfiOf = (c: any, el: HTMLElement): string | null => {
    try { return c?.cfiFromNode?.(el) || null; } catch { return null; }
  };

  // Scan the current track's SMIL entries to find the clipEnd of the last entry
  // whose element is visible on the current page.  Stored in lastPageEndTimeRef
  // so handleTimeUpdate can fire an auto page-turn without needing a segment change.
  // Called only on page changes (relocated) — not every tick, so cost is fine.
  const recomputePageEndTime = useCallback(() => {
    if (layoutRef.current !== "paginated") { lastPageEndTimeRef.current = null; return; }
    const rendition = renditionRef.current;
    if (!rendition) return;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const contentsList: any[] = rendition.getContents?.() ?? [];
    const sorted = trackSortedRef.current[trackIndexRef.current] ?? [];
    let maxEnd: number | null = null;
    for (const entry of sorted) {
      for (const c of contentsList) {
        const el = (c?.document as Document | undefined)?.getElementById(entry.segmentId);
        if (el && isOnCurrentPage(c, el)) {
          if (maxEnd === null || entry.clipEnd > maxEnd) maxEnd = entry.clipEnd;
          break; // found in this contents frame; skip remaining frames for this entry
        }
      }
    }
    lastPageEndTimeRef.current = maxEnd;
  }, [isOnCurrentPage]);

  // Force the chosen reading font onto EVERY element (incl. decorative chapter
  // titles that carry their own font-family). "" = original (book's own fonts).
  // Updates a dedicated <style> in each rendered chapter so titles convert too.
  const applyFont = useCallback(() => {
    const css = fontStackRef.current
      ? `* { font-family: ${fontStackRef.current} !important; }`
      : "";
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    for (const c of (renditionRef.current?.getContents?.() ?? []) as any[]) {
      const doc: Document | undefined = c?.document;
      if (!doc?.head) continue;
      let st = doc.getElementById("__reader_font") as HTMLStyleElement | null;
      if (!st) {
        st = doc.createElement("style");
        st.id = "__reader_font";
        doc.head.appendChild(st);
      }
      st.textContent = css;
    }
  }, []);

  // Highlight a segment and (when bringIntoView) make it visible: scroll in
  // scrolled layout, or turn the page in paginated layout.
  const highlightSegment = useCallback((segmentId: string, bringIntoView: boolean) => {
    const rendition = renditionRef.current;
    if (!rendition) return;
    const paginated = layoutRef.current === "paginated";
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const contentsList: any[] = rendition.getContents?.() ?? [];

    for (const c of contentsList) {
      const doc: Document | undefined = c?.document;
      doc?.querySelector(".-epub-media-overlay-active")
        ?.classList.remove("-epub-media-overlay-active");
    }

    let el: HTMLElement | null = null;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let elContents: any = null;
    for (const c of contentsList) {
      const found = (c?.document as Document | undefined)?.getElementById(segmentId);
      if (found) { el = found; elContents = c; break; }
    }

    if (el) {
      el.classList.add("-epub-media-overlay-active");   // highlight always applied
      if (bringIntoView) {
        if (!paginated) {
          el.scrollIntoView({ behavior: "smooth", block: "center" });
        } else if (!pendingTurnRef.current && !isOnCurrentPage(elContents, el)) {
          // Turn to the element's page — at most one turn in flight (anti-thrash).
          // Same-chapter display() just shifts the visible page; the highlight
          // class persists. relocated also clears the guard as a backstop.
          const target = navFor(segmentId) ?? cfiOf(elContents, el);
          if (target) {
            pendingTurnRef.current = true;
            Promise.resolve(rendition.display(target)).finally(() => {
              pendingTurnRef.current = false;
            });
          }
        }
      }
    } else if (bringIntoView) {
      // Segment's chapter isn't rendered (default manager) — navigate, then mark.
      const nav = navFor(segmentId);
      if (nav) {
        rendition.display(nav).then(() => {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          for (const c of (rendition.getContents?.() ?? []) as any[]) {
            const found = (c?.document as Document | undefined)?.getElementById(segmentId);
            if (found) { found.classList.add("-epub-media-overlay-active"); break; }
          }
        }).catch(() => { });
      }
    }

    const globalIdx = segmentIndexMap.current.get(segmentId);
    if (globalIdx !== undefined) setCurrentEntryIdx(globalIdx);
    activeSegmentRef.current = segmentId;
  }, [navFor, isOnCurrentPage]);

  // ── audio element listeners (seek/autoplay, pause-save, play snap-back) ──────

  useEffect(() => {
    const el = audioRef.current;
    if (!el || !trackBlobUrl) return;

    const onCanPlay = () => {
      if (pendingSeekRef.current !== undefined) {
        el.currentTime = pendingSeekRef.current;
        pendingSeekRef.current = undefined;
      }
      if (pendingAutoPlayRef.current) {
        el.play().catch(() => { });
        pendingAutoPlayRef.current = false;
      }
    };
    el.addEventListener("canplay", onCanPlay, { once: true });

    const onPause = () => {
      persistPosition();
      try { wakeLockRef.current?.release(); } catch { /* ignore */ }
      wakeLockRef.current = null;
    };
    el.addEventListener("pause", onPause);

    // On play, snap the view back to where the audio is and acquire wake lock.
    const onPlay = () => {
      const sorted = trackSortedRef.current[trackIndexRef.current];
      const entry = sorted && findEntryAtTime(sorted, el.currentTime);
      if (entry) highlightSegment(entry.segmentId, true);
      if ("wakeLock" in navigator && !wakeLockRef.current) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (navigator as any).wakeLock.request("screen").then((lock: any) => {
          wakeLockRef.current = lock;
          lock.addEventListener("release", () => { wakeLockRef.current = null; });
        }).catch(() => { });
      }
    };
    el.addEventListener("play", onPlay);

    return () => {
      el.removeEventListener("canplay", onCanPlay);
      el.removeEventListener("pause", onPause);
      el.removeEventListener("play", onPlay);
    };
    // bookId/savePosition/highlightSegment are stable; trackBlobUrl is the trigger
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trackBlobUrl]);

  // ── loadTrack ──────────────────────────────────────────────────────────────

  const loadTrack = useCallback(async (
    index: number,
    autoPlay: boolean,
    seekTo?: number,
  ) => {
    const book = bookRef.current;
    if (!book || !audioTracksRef.current[index]) return;

    const track = audioTracksRef.current[index];
    console.log(`[Reader] loadTrack ${index}: ${track.resolvedPath}`);

    let url: string;
    try {
      const blob = await loadAudioBlob(book, track.resolvedPath);
      url = URL.createObjectURL(blob);
    } catch (err) {
      console.error("[Reader] failed to load audio:", track.resolvedPath, err);
      setAudioError(`Could not load audio: ${track.resolvedPath}`);
      return;
    }

    setAudioError(null);
    if (trackBlobUrlRef.current) URL.revokeObjectURL(trackBlobUrlRef.current);

    trackBlobUrlRef.current = url;
    pendingSeekRef.current = seekTo;
    pendingAutoPlayRef.current = autoPlay;
    setTrackIndex(index);
    setTrackBlobUrl(url);
  }, []);

  // ── transport handlers ─────────────────────────────────────────────────────

  const handleEnded = useCallback(() => {
    const idx = trackIndexRef.current;
    const tracks = audioTracksRef.current;
    if (idx < tracks.length - 1) loadTrack(idx + 1, true);
  }, [loadTrack]);

  const handleSkipForward = useCallback(() => {
    const el = audioRef.current;
    if (!el) return;
    const newTime = el.currentTime + 10;
    if (newTime >= (el.duration || Infinity)) {
      const idx = trackIndexRef.current;
      const tracks = audioTracksRef.current;
      if (idx < tracks.length - 1) loadTrack(idx + 1, true);
    } else {
      el.currentTime = newTime;
    }
  }, [loadTrack]);

  const handleSkipBack = useCallback(() => {
    const el = audioRef.current;
    if (!el) return;
    el.currentTime = Math.max(0, el.currentTime - 10);
  }, []);

  const handleTimeUpdate = useCallback((t: number) => {
    // Save position at most every 5s so resume stays fresh during playback.
    const now = Date.now();
    if (now - lastSaveRef.current > 5000) {
      lastSaveRef.current = now;
      persistPosition();
    }

    const idx = trackIndexRef.current;
    const sorted = trackSortedRef.current[idx];
    if (!sorted?.length) return;

    const entry = findEntryAtTime(sorted, t);
    if (entry && entry.segmentId !== activeSegmentRef.current) {
      highlightSegment(entry.segmentId, true);
    }

    // Auto page-turn: when audio time passes the clipEnd of the last SMIL sync
    // point visible on the current page, advance without waiting for a segment
    // change.  lastPageEndTimeRef is recomputed after every page navigation.
    if (
      layoutRef.current === "paginated" &&
      !pendingTurnRef.current &&
      !audioRef.current?.paused &&
      lastPageEndTimeRef.current !== null &&
      t > lastPageEndTimeRef.current + 0.3   // 300 ms grace period
    ) {
      pendingTurnRef.current = true;
      lastPageEndTimeRef.current = null; // prevent re-firing before relocated resets it
      Promise.resolve(renditionRef.current?.next()).finally(() => {
        pendingTurnRef.current = false;
      });
    }
  }, [highlightSegment, persistPosition]);

  // Seek audio to a given segment (and play). Used by click-to-seek.
  const seekToSegment = useCallback((segmentId: string, autoPlay = true) => {
    const target = segmentSeekMapRef.current.get(segmentId);
    if (!target) return;
    if (target.trackIndex === trackIndexRef.current) {
      const el = audioRef.current;
      if (el) {
        el.currentTime = target.clipBegin;
        if (autoPlay) el.play().catch(() => { });
      }
    } else {
      loadTrack(target.trackIndex, autoPlay, target.clipBegin);
    }
  }, [loadTrack]);

  useEffect(() => { seekToSegmentRef.current = (id: string) => seekToSegment(id); }, [seekToSegment]);

  const jumpToChapter = useCallback((href: string) => {
    setTocOpen(false);
    const rendition = renditionRef.current;
    if (rendition) rendition.display(href);

    const file = href.split("#")[0].split("/").pop();
    if (file) {
      const ti = chapterTrackMapRef.current.get(file);
      if (ti !== undefined) {
        const firstClip = trackSortedRef.current[ti]?.[0]?.clipBegin ?? 0;
        loadTrack(ti, true, firstClip);
      }
    }
  }, [loadTrack]);

  // ── manual page turns ───────────────────────────────────────────────────────

  const pageNext = useCallback(() => renditionRef.current?.next(), []);
  const pagePrev = useCallback(() => renditionRef.current?.prev(), []);

  // ── settings changes ────────────────────────────────────────────────────────

  const changeSettings = useCallback((patch: Partial<ReaderSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      saveSettings(next);   // persist synchronously, independent of React batching
      const rendition = renditionRef.current;
      if (rendition) {
        setViewerBg(applySettings(rendition, next));
        fontStackRef.current = FONTS[next.font].stack;
        applyFont();
        if (patch.layout && patch.layout !== prev.layout) {
          layoutRef.current = patch.layout;
          try {
            rendition.flow(patch.layout === "scrolled" ? "scrolled-doc" : "paginated");
            if (lastCfiRef.current) rendition.display(lastCfiRef.current);
          } catch (e) { console.warn("[Reader] flow switch failed", e); }
        }
        if (patch.images && patch.images !== prev.images) {
          imagesRef.current = patch.images;
          if (lastCfiRef.current) rendition.display(lastCfiRef.current);
        }
      }
      return next;
    });
  }, [applyFont]);

  // ── main init effect ───────────────────────────────────────────────────────

  useEffect(() => {
    if (!bookId || !viewerRef.current) return;

    let cancelled = false;
    let objectUrl = "";
    const initialSettings = loadSettings();

    // Ask the browser to keep our storage (large OPFS books + IndexedDB position
    // + localStorage settings) from being evicted under storage pressure.
    navigator.storage?.persist?.().catch(() => { });

    (async () => {
      try {
        setLoadingStep("Loading book from storage…");
        const file = await getBook(bookId);
        if (cancelled) return;
        if (!file) { navigate("/"); return; }

        setTitle(file.name.replace(/\.epub$/i, ""));
        objectUrl = URL.createObjectURL(file);

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const book: any = ePub(objectUrl, { openAs: "epub" });
        bookRef.current = book;

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const rendition: any = book.renderTo(viewerRef.current!, {
          width: "100%",
          height: "100%",
          manager: "default",
          flow: initialSettings.layout === "scrolled" ? "scrolled-doc" : "paginated",
          spread: "none",
        });
        renditionRef.current = rendition;
        layoutRef.current = initialSettings.layout;
        imagesRef.current = initialSettings.images;
        fontStackRef.current = FONTS[initialSettings.font].stack;

        // Per-chapter CSS + click-to-seek + swipe page turns.
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        rendition.hooks.content.register((contents: any) => {
          const doc: Document = contents.document;

          contents.addStylesheetCss(`
  ${fontFaceCss()}

  .-epub-media-overlay-active {
    background: rgba(255,215,0,0.40) !important;
    border-radius: 3px;
    transition: background 0.2s;
    z-index: 2;
  }

  p, h1, h2, h3, h4, h5, h6, li, blockquote { cursor: pointer; }

  h1 { font-size: 2.2em !important; }
  h2 { font-size: 1.6em !important; }
  * { overflow-wrap: break-word; }

  ${imagesRef.current === "hide" ? `
  /* === Images hidden — replaced by alt text labels in JS below === */
  img, svg, image { display: none !important; }
  figure, .figure { margin: 0.5em 0 !important; }
  .__img-alt {
    display: block;
    font-style: italic;
    color: #888;
    border: 1px dashed #ccc;
    border-radius: 4px;
    padding: 0.3em 0.6em;
    margin: 0.5em 0;
    font-size: 0.85em;
  }
  ` : `
  /* === Images shown — JS (setTimeout below) applies precise px max-width via inline !important === */
  img, svg, image {
    max-width: 100% !important;
    max-height: 90vh !important;
    width: auto !important;
    height: auto !important;
    display: block !important;
    break-inside: avoid !important;
    page-break-inside: avoid !important;
    position: relative !important;
    z-index: 0 !important;
  }
  body > img:first-child + *,
  body > figure:first-child + * { clear: both !important; display: block !important; }
  h1, h2, h3 { break-before: avoid !important; page-break-before: avoid !important; }
  figure, .figure { break-inside: avoid !important; page-break-inside: avoid !important; margin: 1.5em auto !important; }
  `}
`);

          setTimeout(() => {
            if (imagesRef.current === "hide") {
              // Insert alt-text labels before each hidden image.
              (doc.querySelectorAll('img') as NodeListOf<HTMLImageElement>).forEach(img => {
                const alt = img.getAttribute('alt')?.trim();
                if (alt) {
                  const span = doc.createElement('span');
                  span.className = '__img-alt';
                  span.textContent = alt;
                  img.parentNode?.insertBefore(span, img);
                }
              });
            } else {
              // Constrain ALL images to the column width with inline !important styles
              // (beats both EPUB CSS and our own injected stylesheet !important rules).
              // IMPORTANT: viewerRef.current.clientWidth is the FULL multi-column iframe
              // width (all columns combined). doc.body.clientWidth is the single column
              // width — the correct value to use here.
              const colW = doc.body.clientWidth  || viewerRef.current?.clientWidth  || 400;
              const colH = doc.body.clientHeight || viewerRef.current?.clientHeight || 600;
              (doc.querySelectorAll('img') as NodeListOf<HTMLImageElement>).forEach(img => {
                img.style.setProperty('max-width',  colW + 'px', 'important');
                img.style.setProperty('max-height', colH + 'px', 'important');
                img.style.setProperty('width',  'auto', 'important');
                img.style.setProperty('height', 'auto', 'important');
              });

              // Apply page break after the chapter-opener image only.
              const firstImg: HTMLElement | null = doc.querySelector(
                'body > img:first-child, body > figure:first-child img, body > div:first-child > img:first-child, body > p:first-child > img:first-child'
              );
              if (firstImg) {
                firstImg.style.pageBreakAfter = 'always';
                firstImg.style.breakAfter = 'column';
                const nextEl = firstImg.nextElementSibling ||
                  firstImg.parentElement?.nextElementSibling;
                if (nextEl) {
                  (nextEl as HTMLElement).style.clear     = 'both';
                  (nextEl as HTMLElement).style.marginTop = '1em';
                }
              }
            }
          }, 120);

          // Universal reading-font override (converts decorative chapter titles too).
          if (fontStackRef.current && doc.head) {
            const st = doc.createElement("style");
            st.id = "__reader_font";
            st.textContent = `* { font-family: ${fontStackRef.current} !important; }`;
            doc.head.appendChild(st);
          }

          doc.addEventListener("click", (e: Event) => {
            if (swipedRef.current) { swipedRef.current = false; return; }
            let node = e.target as HTMLElement | null;
            while (node && node !== doc.body) {
              if (node.id && segmentSeekMapRef.current.has(node.id)) {
                seekToSegmentRef.current(node.id);
                return;
              }
              node = node.parentElement;
            }
          });

          // Swipe to turn pages (paginated only)
          let sx = 0, sy = 0;
          doc.addEventListener("touchstart", (e: TouchEvent) => {
            const t = e.changedTouches[0];
            sx = t.clientX; sy = t.clientY; swipedRef.current = false;
          }, { passive: true });
          doc.addEventListener("touchend", (e: TouchEvent) => {
            const t = e.changedTouches[0];
            const dx = t.clientX - sx, dy = t.clientY - sy;
            if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) {
              swipedRef.current = true;
              if (layoutRef.current === "paginated") {
                if (dx < 0) renditionRef.current?.next();
                else renditionRef.current?.prev();
              }
            }
          }, { passive: true });
        });

        setLoadingStep("Parsing chapters…");

        const pos = await getPosition(bookId);
        if (cancelled) return;

        // Restore per-book playback speed
        if (pos?.speed && pos.speed > 0) {
          speedRef.current = pos.speed;
          setSpeed(pos.speed);
        }

        if (pos?.cfi) rendition.display(pos.cfi);
        else rendition.display();

        await book.opened;
        if (cancelled) return;

        // Apply saved display settings now that a view exists
        const bg = applySettings(rendition, initialSettings);
        setViewerBg(bg);
        applyFont();

        // chapterId (sanitized spine idref) → spine href, for paginated nav
        const hrefMap = new Map<string, string>();
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        for (const it of (book.spine?.spineItems ?? []) as any[]) {
          if (it?.idref && it?.href) hrefMap.set(sanitizeId(it.idref), it.href);
        }
        chapterHrefRef.current = hrefMap;

        // Table of contents
        try {
          const nav = await book.loaded.navigation;
          if (!cancelled) setToc(nav?.toc ?? []);
        } catch { /* no TOC */ }

        const entries = await parseSmilFiles(book);
        if (cancelled) return;

        const tracks = buildAudioTracks(entries);
        trackSortedRef.current = tracks.map(t => buildTimeIndex(t.entries));

        const idxMap = new Map<string, number>();
        entries.forEach((e, i) => idxMap.set(e.segmentId, i));
        segmentIndexMap.current = idxMap;
        setTotalSegments(entries.length);

        const seekMap = new Map<string, SeekInfo>();
        const chapMap = new Map<string, number>();
        tracks.forEach((track, ti) => {
          for (const e of track.entries) {
            seekMap.set(e.segmentId, { trackIndex: ti, clipBegin: e.clipBegin, chapterId: e.chapterId });
            const file = e.textSrc.split("#")[0].split("/").pop();
            if (file && !chapMap.has(file)) chapMap.set(file, ti);
          }
        });
        segmentSeekMapRef.current = seekMap;
        chapterTrackMapRef.current = chapMap;

        setAudioTracks(tracks);
        audioTracksRef.current = tracks;

        setLoadingStep("Loading audio…");

        if (tracks.length > 0 && !cancelled) {
          let startIdx = 0;
          if (pos?.chapterId) {
            const match = tracks.findIndex(t => t.resolvedPath === pos.chapterId);
            if (match >= 0) startIdx = match;
          }
          await loadTrack(startIdx, false, pos?.audioTime ?? undefined);
        }

        if (cancelled) return;
        setLoadingStep(null);
        // Seed the auto-turn threshold for the first page the user lands on.
        setTimeout(recomputePageEndTime, 500);

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        rendition.on("relocated", (loc: any) => {
          lastCfiRef.current = loc?.start?.cfi;
          pendingTurnRef.current = false;   // backstop: clear the auto-turn guard
          persistPosition();
          // Recompute after the DOM has settled on the new page.
          setTimeout(recomputePageEndTime, 150);
        });

      } catch (err: unknown) {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : String(err);
        console.error("[Reader] load failed:", err);
        setLoadingStep(`Error: ${msg}`);
      }
    })();

    return () => {
      cancelled = true;
      bookRef.current?.destroy();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      if (trackBlobUrlRef.current) URL.revokeObjectURL(trackBlobUrlRef.current);
      try { wakeLockRef.current?.release(); } catch { /* ignore */ }
      wakeLockRef.current = null;
    };
    // getBook/getPosition/savePosition/navigate/loadTrack are stable
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookId]);

  const progress = totalSegments > 0
    ? Math.round(currentEntryIdx / totalSegments * 100)
    : 0;

  const paginated = settings.layout === "paginated";

  return (
    <div style={s.page}>
      {loadingStep && (
        <div style={s.loadingOverlay}>
          <div style={s.loadingCard}>
            <div style={s.spinner} />
            <p style={s.loadingText}>{loadingStep}</p>
          </div>
        </div>
      )}

      <div style={s.topBar}>
        <button style={s.iconBtn} onClick={() => navigate("/")} title="Library">←</button>
        <span style={s.bookTitle}>{title}</span>
        <button style={s.iconBtn} onClick={() => setTocOpen(true)} title="Contents">☰</button>
        <button style={s.iconBtn} onClick={() => setSettingsOpen(true)} title="Display settings">⚙</button>
      </div>

      <TocDrawer toc={toc} open={tocOpen} onClose={() => setTocOpen(false)} onSelect={jumpToChapter} />
      <SettingsDrawer settings={settings} open={settingsOpen} onClose={() => setSettingsOpen(false)} onChange={changeSettings} />

      {audioError && <div style={s.errorBanner}>{audioError}</div>}

      <div style={{ ...s.viewerWrap, background: viewerBg }}>
        <div ref={viewerRef} style={s.viewer} />
        {paginated && (
          <>
            <div style={{ ...s.edge, left: 0 }} onClick={pagePrev} />
            <div style={{ ...s.edge, right: 0 }} onClick={pageNext} />
          </>
        )}
      </div>

      {trackBlobUrl && (
        <AudioPlayer
          src={trackBlobUrl}
          audioRef={audioRef}
          onTimeUpdate={handleTimeUpdate}
          onEnded={handleEnded}
          onSkipBack={handleSkipBack}
          onSkipForward={handleSkipForward}
          speed={speed}
          onSpeedChange={onSpeedChange}
          progress={progress}
        />
      )}

      {!trackBlobUrl && !loadingStep && totalSegments === 0 && (
        <div style={s.noAudio}>Text only — no audio overlay found</div>
      )}
    </div>
  );
}

const s: Record<string, React.CSSProperties> = {
  page: {
    display: "flex",
    flexDirection: "column",
    height: "100dvh",
    overflow: "hidden",
    background: "#181825",
  },
  topBar: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    padding: "calc(env(safe-area-inset-top) + 8px) 12px 8px",
    background: "#181825",
    borderBottom: "1px solid #313244",
    flexShrink: 0,
  },
  iconBtn: {
    background: "transparent",
    border: "1px solid #45475a",
    color: "#cdd6f4",
    borderRadius: 6,
    padding: "6px 11px",
    cursor: "pointer",
    fontSize: 15,
    flexShrink: 0,
    lineHeight: 1,
  },
  bookTitle: {
    fontSize: 14,
    color: "#a6adc8",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    flex: 1,
  },
  viewerWrap: {
    position: "relative",
    flex: 1,
    overflow: "hidden",
  },
  viewer: {
    position: "absolute",
    inset: 0,
  },
  edge: {
    position: "absolute",
    top: 0,
    bottom: 0,
    width: "12%",
    zIndex: 5,
    cursor: "pointer",
  },
  noAudio: {
    background: "#181825",
    padding: "12px 20px",
    fontSize: 13,
    color: "#a6adc8",
    textAlign: "center",
    flexShrink: 0,
  },
  errorBanner: {
    background: "#f38ba8",
    color: "#11111b",
    padding: "8px 20px",
    fontSize: 13,
    flexShrink: 0,
  },
  loadingOverlay: {
    position: "fixed",
    inset: 0,
    background: "rgba(0,0,0,0.80)",
    zIndex: 200,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
  },
  loadingCard: {
    background: "#1e1e2e",
    border: "1px solid #313244",
    borderRadius: 12,
    padding: "32px 40px",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: 16,
    minWidth: 240,
  },
  spinner: {
    width: 36,
    height: 36,
    border: "3px solid #313244",
    borderTopColor: "#4f46e5",
    borderRadius: "50%",
    animation: "spin 0.8s linear infinite",
  },
  loadingText: {
    margin: 0,
    color: "#cdd6f4",
    fontSize: 14,
    textAlign: "center",
  },
};
