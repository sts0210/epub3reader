import {
  SCHEMES, FONTS, MIN_FONT_SIZE, MAX_FONT_SIZE, FONT_STEP,
} from "../readerSettings";
import type { ReaderSettings, Scheme, FontKey, Layout, Images } from "../readerSettings";

interface Props {
  settings: ReaderSettings;
  open: boolean;
  onClose: () => void;
  onChange: (patch: Partial<ReaderSettings>) => void;
}

const SCHEME_KEYS: Scheme[] = ["paper", "light", "sepia", "dark"];
const FONT_KEYS: FontKey[] = ["original", "literata", "atkinson", "dyslexic"];
const LAYOUTS: { key: Layout; label: string }[] = [
  { key: "paginated", label: "Page" },
  { key: "scrolled", label: "Scroll" },
];
const IMAGE_MODES: { key: Images; label: string }[] = [
  { key: "show", label: "Show" },
  { key: "hide", label: "Hide (alt text)" },
];

export default function SettingsDrawer({ settings, open, onClose, onChange }: Props) {
  if (!open) return null;

  const dec = () => onChange({ fontSize: Math.max(MIN_FONT_SIZE, settings.fontSize - FONT_STEP) });
  const inc = () => onChange({ fontSize: Math.min(MAX_FONT_SIZE, settings.fontSize + FONT_STEP) });

  return (
    <>
      <div style={s.scrim} onClick={onClose} />
      <div style={s.panel}>
        <div style={s.header}>
          <span style={s.headerTitle}>Display</span>
          <button style={s.closeBtn} onClick={onClose}>✕</button>
        </div>

        <div style={s.body}>
          {/* Theme */}
          <div style={s.label}>Color scheme</div>
          <div style={s.segRow}>
            {SCHEME_KEYS.map((k) => (
              <button
                key={k}
                style={{
                  ...s.swatch,
                  background: SCHEMES[k].bg,
                  color: SCHEMES[k].fg || "#333",
                  outline: settings.scheme === k ? "2px solid #89b4fa" : "1px solid #45475a",
                }}
                onClick={() => onChange({ scheme: k })}
              >
                {SCHEMES[k].label}
              </button>
            ))}
          </div>

          {/* Font */}
          <div style={s.label}>Font</div>
          <div style={s.fontCol}>
            {FONT_KEYS.map((k) => (
              <button
                key={k}
                style={{
                  ...s.fontBtn,
                  fontFamily: FONTS[k].stack || "inherit",
                  outline: settings.font === k ? "2px solid #89b4fa" : "1px solid #45475a",
                }}
                onClick={() => onChange({ font: k })}
              >
                {FONTS[k].label}
              </button>
            ))}
          </div>

          {/* Font size */}
          <div style={s.label}>Font size</div>
          <div style={s.sizeRow}>
            <button style={s.sizeBtn} onClick={dec}>A−</button>
            <span style={s.sizeVal}>{settings.fontSize}%</span>
            <button style={s.sizeBtn} onClick={inc}>A+</button>
          </div>

          {/* Layout */}
          <div style={s.label}>Layout</div>
          <div style={s.segRow}>
            {LAYOUTS.map((l) => (
              <button
                key={l.key}
                style={{
                  ...s.toggleBtn,
                  background: settings.layout === l.key ? "#4f46e5" : "transparent",
                  color: settings.layout === l.key ? "#fff" : "#cdd6f4",
                }}
                onClick={() => onChange({ layout: l.key })}
              >
                {l.label}
              </button>
            ))}
          </div>

          {/* Images */}
          <div style={s.label}>Images</div>
          <div style={s.segRow}>
            {IMAGE_MODES.map((m) => (
              <button
                key={m.key}
                style={{
                  ...s.toggleBtn,
                  background: settings.images === m.key ? "#4f46e5" : "transparent",
                  color: settings.images === m.key ? "#fff" : "#cdd6f4",
                }}
                onClick={() => onChange({ images: m.key })}
              >
                {m.label}
              </button>
            ))}
          </div>

          <div style={s.version}>build {__APP_VERSION__}</div>
        </div>
      </div>
    </>
  );
}

const s: Record<string, React.CSSProperties> = {
  scrim: { position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", zIndex: 150 },
  panel: {
    position: "fixed", top: 0, right: 0, bottom: 0, width: "min(360px, 88vw)",
    background: "#1e1e2e", borderLeft: "1px solid #313244", zIndex: 151,
    display: "flex", flexDirection: "column",
    paddingTop: "env(safe-area-inset-top)",
  },
  header: {
    display: "flex", alignItems: "center", padding: "14px 16px",
    borderBottom: "1px solid #313244", flexShrink: 0,
  },
  headerTitle: { fontSize: 15, fontWeight: 600, color: "#cdd6f4", flex: 1 },
  closeBtn: { background: "transparent", border: "none", color: "#a6adc8", fontSize: 16, cursor: "pointer" },
  body: { padding: "16px", overflowY: "auto" },
  label: { fontSize: 12, color: "#a6adc8", textTransform: "uppercase", letterSpacing: 0.5, margin: "18px 0 8px" },
  segRow: { display: "flex", gap: 8 },
  swatch: {
    flex: 1, padding: "12px 4px", borderRadius: 6, border: "none",
    fontSize: 12, fontWeight: 600, cursor: "pointer",
  },
  fontCol: { display: "flex", flexDirection: "column", gap: 8 },
  fontBtn: {
    textAlign: "left", padding: "11px 14px", borderRadius: 6, border: "none",
    background: "#313244", color: "#cdd6f4", fontSize: 16, cursor: "pointer",
  },
  sizeRow: { display: "flex", alignItems: "center", gap: 12 },
  sizeBtn: {
    width: 48, height: 40, borderRadius: 6, border: "1px solid #45475a",
    background: "transparent", color: "#cdd6f4", fontSize: 15, cursor: "pointer",
  },
  sizeVal: { fontSize: 14, color: "#cdd6f4", minWidth: 48, textAlign: "center" },
  toggleBtn: {
    flex: 1, padding: "10px", borderRadius: 6, border: "1px solid #45475a",
    fontSize: 14, cursor: "pointer", fontWeight: 600,
  },
  version: {
    marginTop: 28, textAlign: "center", fontSize: 11,
    color: "#585b70", fontVariantNumeric: "tabular-nums",
  },
};
