import { useEffect, useRef, useState } from "react";

interface Props {
  src: string;
  audioRef: React.RefObject<HTMLAudioElement | null>;
  onTimeUpdate: (t: number) => void;
  onEnded: () => void;
  onSkipBack: () => void;
  onSkipForward: () => void;
  speed: number;
  onSpeedChange: (s: number) => void;
  progress: number; // 0–100, book-wide
}

const SPEEDS = [1.0, 1.1, 1.2, 1.3, 1.4, 1.5];

export default function AudioPlayer({
  src,
  audioRef,
  onTimeUpdate,
  onEnded,
  onSkipBack,
  onSkipForward,
  speed,
  onSpeedChange,
  progress,
}: Props) {
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);

  // Bug 4 fix: reset UI state when a new track src is set
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPlaying(false);
    setCurrentTime(0);
    setDuration(0);
  }, [src]);

  // Keep latest callbacks in refs so the event listener useEffect doesn't
  // need to re-register on every render.
  const onTimeUpdateRef = useRef(onTimeUpdate);
  const onEndedRef = useRef(onEnded);
  useEffect(() => { onTimeUpdateRef.current = onTimeUpdate; }, [onTimeUpdate]);
  useEffect(() => { onEndedRef.current = onEnded; }, [onEnded]);

  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    const onTime = () => {
      setCurrentTime(el.currentTime);
      onTimeUpdateRef.current(el.currentTime);
    };
    const onDur  = () => setDuration(el.duration);
    const onPlay  = () => setPlaying(true);
    const onPause = () => setPlaying(false);
    const onEnd   = () => { setPlaying(false); onEndedRef.current(); };

    el.addEventListener("timeupdate", onTime);
    el.addEventListener("durationchange", onDur);
    el.addEventListener("play", onPlay);
    el.addEventListener("pause", onPause);
    el.addEventListener("ended", onEnd);
    return () => {
      el.removeEventListener("timeupdate", onTime);
      el.removeEventListener("durationchange", onDur);
      el.removeEventListener("play", onPlay);
      el.removeEventListener("pause", onPause);
      el.removeEventListener("ended", onEnd);
    };
  }, [audioRef]); // register once; latest callbacks are picked up via refs

  const togglePlay = () => {
    const el = audioRef.current;
    if (!el) return;
    if (playing) {
      el.pause();
    } else {
      el.play().catch((err) => {
        console.error("[AudioPlayer] play() failed:", err, "src=", el.currentSrc, "error=", el.error);
      });
    }
  };

  const seek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const el = audioRef.current;
    if (!el) return;
    el.currentTime = parseFloat(e.target.value);
  };

  const fmt = (s: number) => {
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = Math.floor(s % 60);
    if (h > 0) return `${h}:${m.toString().padStart(2, "0")}:${sec.toString().padStart(2, "0")}`;
    return `${m}:${sec.toString().padStart(2, "0")}`;
  };

  return (
    <div style={s.bar}>
      <audio ref={audioRef} src={src} preload="metadata" />

      {/* Row 1: controls */}
      <div style={s.controls}>
        <button style={s.skipBtn} onClick={onSkipBack} title="Back 10 seconds">
          « 10
        </button>
        <button style={s.playBtn} onClick={togglePlay}>
          {playing ? "⏸" : "▶"}
        </button>
        <button style={s.skipBtn} onClick={onSkipForward} title="Forward 10 seconds">
          10 »
        </button>

        <span style={s.time}>{fmt(currentTime)} / {fmt(duration)}</span>

        <select
          style={s.speedSelect}
          value={speed}
          onChange={e => onSpeedChange(parseFloat(e.target.value))}
          title="Playback speed"
        >
          {SPEEDS.map(sp => (
            <option key={sp} value={sp}>{sp.toFixed(1)}×</option>
          ))}
        </select>

        <span style={s.progressLabel}>{progress}%</span>
      </div>

      {/* Row 2: seek slider */}
      <input
        type="range"
        style={s.seek}
        min={0}
        max={duration || 1}
        step={0.1}
        value={currentTime}
        onChange={seek}
      />
    </div>
  );
}

const s: Record<string, React.CSSProperties> = {
  bar: {
    flexShrink: 0,
    background: "#181825",
    borderTop: "1px solid #313244",
    padding: "8px 16px calc(env(safe-area-inset-bottom) + 10px)",
    zIndex: 100,
    display: "flex",
    flexDirection: "column",
    gap: 6,
  },
  controls: {
    display: "flex",
    alignItems: "center",
    gap: 8,
  },
  skipBtn: {
    background: "transparent",
    border: "1px solid #45475a",
    color: "#cdd6f4",
    borderRadius: 4,
    padding: "4px 9px",
    cursor: "pointer",
    fontSize: 12,
    fontFamily: "inherit",
    flexShrink: 0,
  },
  playBtn: {
    width: 38,
    height: 38,
    borderRadius: "50%",
    border: "none",
    background: "#4f46e5",
    color: "#fff",
    fontSize: 16,
    cursor: "pointer",
    flexShrink: 0,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
  },
  time: {
    fontSize: 12,
    color: "#a6adc8",
    whiteSpace: "nowrap",
    minWidth: 100,
  },
  speedSelect: {
    background: "#313244",
    border: "1px solid #45475a",
    color: "#cdd6f4",
    borderRadius: 4,
    padding: "3px 6px",
    fontSize: 12,
    cursor: "pointer",
    fontFamily: "inherit",
    flexShrink: 0,
  },
  progressLabel: {
    fontSize: 12,
    color: "#89b4fa",
    marginLeft: "auto",
    minWidth: 36,
    textAlign: "right",
    flexShrink: 0,
  },
  seek: {
    width: "100%",
    accentColor: "#4f46e5",
    margin: 0,
  },
};
