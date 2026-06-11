import { useRegisterSW } from 'virtual:pwa-register/react'

export default function UpdateToast() {
  const { needRefresh: [needRefresh], updateServiceWorker } = useRegisterSW()

  if (!needRefresh) return null

  return (
    <div style={s.toast}>
      <span style={s.text}>New version available</span>
      <button style={s.btn} onClick={() => updateServiceWorker(true)}>Reload</button>
      <button style={s.dismiss} onClick={() => updateServiceWorker(false)}>✕</button>
    </div>
  )
}

const s: Record<string, React.CSSProperties> = {
  toast: {
    position: 'fixed', bottom: 'calc(env(safe-area-inset-bottom) + 16px)', left: '50%',
    transform: 'translateX(-50%)', zIndex: 9999,
    display: 'flex', alignItems: 'center', gap: 10,
    background: '#313244', border: '1px solid #45475a', borderRadius: 10,
    padding: '10px 14px', boxShadow: '0 4px 24px rgba(0,0,0,0.5)',
    whiteSpace: 'nowrap',
  },
  text: { fontSize: 14, color: '#cdd6f4' },
  btn: {
    padding: '6px 14px', borderRadius: 6, border: 'none',
    background: '#89b4fa', color: '#1e1e2e', fontWeight: 700,
    fontSize: 13, cursor: 'pointer',
  },
  dismiss: {
    background: 'transparent', border: 'none', color: '#a6adc8',
    fontSize: 14, cursor: 'pointer', padding: '0 2px',
  },
}
