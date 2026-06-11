import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useLibrary } from "../hooks/useLibrary";

function fmtSize(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`;
  if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(0)} MB`;
  return `${(bytes / 1e3).toFixed(0)} KB`;
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: string }>;
}

declare global {
  interface Window { __bipEvent: BeforeInstallPromptEvent | null }
  interface Navigator { standalone?: boolean }
}

function isStandalone(): boolean {
  return window.matchMedia("(display-mode: standalone)").matches
    || navigator.standalone === true;
}

export default function Library() {
  const navigate = useNavigate();
  const { books, importProgress, addBook, removeBook } = useLibrary();
  const fileRef = useRef<HTMLInputElement>(null);
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState("");
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(isStandalone());
  const [showHelp, setShowHelp] = useState(false);

  useEffect(() => {
    // The event may have fired (and been stashed) before React mounted.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (window.__bipEvent) setInstallPrompt(window.__bipEvent);

    const onAvailable = () => setInstallPrompt(window.__bipEvent ?? null);
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => { setInstallPrompt(null); setInstalled(true); };
    window.addEventListener("bip-available", onAvailable);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("bip-available", onAvailable);
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const doInstall = async () => {
    if (!installPrompt) { setShowHelp(true); return; }  // no native prompt → show help
    await installPrompt.prompt();
    await installPrompt.userChoice;
    window.__bipEvent = null;
    setInstallPrompt(null);
  };

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImporting(true);
    setImportError("");
    try {
      const id = await addBook(file);
      navigate(`/read/${id}`);
    } catch (err: any) {
      setImportError(err?.message ?? "Import failed");
      setImporting(false);
    }
    // Reset input so the same file can be re-selected
    e.target.value = "";
  };

  return (
    <div style={s.page}>
      <div style={s.header}>
        <h1 style={s.title}>
          My Library
          <span style={s.version}>{__APP_VERSION__}</span>
        </h1>
        {!installed && (
          <button style={s.installBtn} onClick={doInstall}>⬇ Install app</button>
        )}
        <button
          style={{ ...s.addBtn, opacity: importing ? 0.6 : 1 }}
          disabled={importing}
          onClick={() => fileRef.current?.click()}
        >
          {importing ? "Importing…" : "+ Add EPUB"}
        </button>
        <input ref={fileRef} type="file" accept=".epub" style={{ display: "none" }} onChange={handleFile} />
      </div>

      {showHelp && (
        <div style={s.modalScrim} onClick={() => setShowHelp(false)}>
          <div style={s.modal} onClick={(e) => e.stopPropagation()}>
            <h2 style={s.modalTitle}>Install this app</h2>
            <p style={s.modalP}>Your browser didn't offer an automatic install. You can add it manually:</p>
            <p style={s.modalP}><b>Android — Chrome:</b> tap the <b>⋮</b> menu → <b>Add to Home screen</b> / <b>Install app</b>.</p>
            <p style={s.modalP}><b>iPhone/iPad — Safari:</b> tap the <b>Share</b> icon → <b>Add to Home Screen</b>.</p>
            <p style={s.modalNote}>Tip: install works best over a normal <code>https://</code> address (e.g. your reader.… domain), not over a self-signed dev certificate.</p>
            <button style={s.addBtn} onClick={() => setShowHelp(false)}>Got it</button>
          </div>
        </div>
      )}

      {importing && (
        <div style={s.progressWrap}>
          <div style={s.progressBar}>
            <div style={{ ...s.progressFill, width: `${importProgress ?? 0}%` }} />
          </div>
          <span style={s.progressLabel}>
            Writing to device storage… {importProgress ?? 0}%
          </span>
        </div>
      )}

      {importError && <p style={s.error}>{importError}</p>}

      {books.length === 0 && !importing ? (
        <div style={s.empty}>
          <p style={{ marginBottom: 16 }}>No books yet.</p>
          <button style={s.addBtn} onClick={() => fileRef.current?.click()}>
            Add your first EPUB
          </button>
        </div>
      ) : (
        <div style={s.grid}>
          {books.map((book) => (
            <div key={book.id} style={s.card}>
              <div style={s.cardCover} onClick={() => navigate(`/read/${book.id}`)}>
                {book.coverDataUrl
                  ? <img src={book.coverDataUrl} style={s.coverImg} alt="" />
                  : <div style={s.coverPlaceholder}>📖</div>
                }
              </div>
              <div style={s.cardBody}>
                <div style={s.cardTitle} onClick={() => navigate(`/read/${book.id}`)}>
                  {book.title}
                </div>
                {book.author && <div style={s.cardMeta}>{book.author}</div>}
                <div style={s.cardMeta}>{fmtSize(book.sizeBytes)}</div>
                <button style={s.removeBtn} onClick={() => removeBook(book.id)}>Remove</button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const s: Record<string, React.CSSProperties> = {
  page: { maxWidth: 960, margin: "0 auto", padding: "40px 20px" },
  header: { display: "flex", alignItems: "center", gap: 16, marginBottom: 24 },
  title: { margin: 0, fontSize: 24, flex: 1, display: "flex", alignItems: "baseline", gap: 10 },
  version: { fontSize: 11, color: "#585b70", fontWeight: 400, fontVariantNumeric: "tabular-nums" },
  addBtn: { padding: "9px 18px", background: "#4f46e5", color: "#fff", border: "none", borderRadius: 6, cursor: "pointer", fontWeight: 600, fontSize: 14 },
  installBtn: { padding: "9px 14px", background: "transparent", color: "#cdd6f4", border: "1px solid #45475a", borderRadius: 6, cursor: "pointer", fontWeight: 600, fontSize: 13 },
  modalScrim: { position: "fixed", inset: 0, background: "rgba(0,0,0,0.6)", zIndex: 200, display: "flex", alignItems: "center", justifyContent: "center", padding: 20 },
  modal: { background: "#1e1e2e", border: "1px solid #313244", borderRadius: 12, padding: "24px 24px 20px", maxWidth: 420, width: "100%" },
  modalTitle: { margin: "0 0 12px", fontSize: 18, color: "#cdd6f4" },
  modalP: { margin: "0 0 10px", fontSize: 14, color: "#cdd6f4", lineHeight: 1.5 },
  modalNote: { margin: "0 0 16px", fontSize: 12, color: "#a6adc8", lineHeight: 1.5 },
  progressWrap: { marginBottom: 20 },
  progressBar: { height: 6, background: "#313244", borderRadius: 3, overflow: "hidden", marginBottom: 6 },
  progressFill: { height: "100%", background: "#4f46e5", borderRadius: 3, transition: "width 0.3s ease" },
  progressLabel: { fontSize: 12, color: "#a6adc8" },
  error: { color: "#f38ba8", fontSize: 13, marginBottom: 16 },
  empty: { textAlign: "center", padding: "80px 0", color: "#888" },
  grid: { display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(160px, 1fr))", gap: 20 },
  card: { display: "flex", flexDirection: "column", background: "#313244", borderRadius: 10, overflow: "hidden" },
  cardCover: { cursor: "pointer", height: 220, background: "#1e1e2e", display: "flex", alignItems: "center", justifyContent: "center" },
  coverImg: { width: "100%", height: "100%", objectFit: "cover" },
  coverPlaceholder: { fontSize: 48 },
  cardBody: { padding: 12 },
  cardTitle: { fontWeight: 600, fontSize: 13, cursor: "pointer", marginBottom: 4, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  cardMeta: { fontSize: 11, color: "#a6adc8", marginBottom: 4 },
  removeBtn: { fontSize: 11, background: "transparent", color: "#f38ba8", border: "1px solid #f38ba8", borderRadius: 4, padding: "2px 8px", cursor: "pointer", marginTop: 4 },
};
