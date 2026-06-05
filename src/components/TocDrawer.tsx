export interface TocItem {
  label: string;
  href: string;
  subitems?: TocItem[];
}

interface Props {
  toc: TocItem[];
  open: boolean;
  onClose: () => void;
  onSelect: (href: string) => void;
}

export default function TocDrawer({ toc, open, onClose, onSelect }: Props) {
  if (!open) return null;

  const renderItems = (items: TocItem[], level: number): React.ReactNode =>
    items.map((item, i) => (
      <div key={`${level}-${i}-${item.href}`}>
        <button
          style={{ ...s.row, paddingLeft: 16 + level * 16 }}
          onClick={() => onSelect(item.href)}
          title={item.label}
        >
          {item.label || "(untitled)"}
        </button>
        {item.subitems && item.subitems.length > 0 && renderItems(item.subitems, level + 1)}
      </div>
    ));

  return (
    <>
      <div style={s.scrim} onClick={onClose} />
      <div style={s.panel}>
        <div style={s.header}>
          <span style={s.headerTitle}>Contents</span>
          <button style={s.closeBtn} onClick={onClose}>✕</button>
        </div>
        <div style={s.list}>
          {toc.length === 0
            ? <p style={s.empty}>No table of contents found.</p>
            : renderItems(toc, 0)}
        </div>
      </div>
    </>
  );
}

const s: Record<string, React.CSSProperties> = {
  scrim: {
    position: "fixed",
    inset: 0,
    background: "rgba(0,0,0,0.5)",
    zIndex: 150,
  },
  panel: {
    position: "fixed",
    top: 0,
    left: 0,
    bottom: 0,
    width: "min(360px, 85vw)",
    background: "#1e1e2e",
    borderRight: "1px solid #313244",
    zIndex: 151,
    display: "flex",
    flexDirection: "column",
  },
  header: {
    display: "flex",
    alignItems: "center",
    padding: "14px 16px",
    borderBottom: "1px solid #313244",
    flexShrink: 0,
  },
  headerTitle: {
    fontSize: 15,
    fontWeight: 600,
    color: "#cdd6f4",
    flex: 1,
  },
  closeBtn: {
    background: "transparent",
    border: "none",
    color: "#a6adc8",
    fontSize: 16,
    cursor: "pointer",
  },
  list: {
    overflowY: "auto",
    padding: "8px 0",
  },
  row: {
    display: "block",
    width: "100%",
    textAlign: "left",
    background: "transparent",
    border: "none",
    color: "#cdd6f4",
    fontSize: 13,
    padding: "9px 16px",
    cursor: "pointer",
    fontFamily: "inherit",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  empty: {
    color: "#a6adc8",
    fontSize: 13,
    padding: "16px",
    textAlign: "center",
  },
};
