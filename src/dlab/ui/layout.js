// ChemLab Dynamic Lab — focus ("Tập trung") layout and drawer persistence.
const STORAGE_KEY = 'chemlab-dlab-panels'
const LIB_CLS = 'dlab--show-lib'
const SIDE_CLS = 'dlab--show-side'
const FOCUS_CLS = 'dlab--focus'
const LOCK_CLS = 'dlab-focus-lock'

export function createLayout(host, { isWide, reframe, announce, sync } = {}) {
  let focus = false
  let saved = null

  function initialPanels() {
    try {
      const data = JSON.parse(localStorage.getItem(STORAGE_KEY) || '')
      if (data && typeof data === 'object' && !Array.isArray(data) && typeof data.lib === 'boolean' && typeof data.side === 'boolean') {
        return { lib: data.lib, side: data.side }
      }
    }
    catch {}
    return { lib: true, side: false }
  }

  function remember() {
    if (focus || !isWide?.()) return
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        lib: host.classList.contains(LIB_CLS),
        side: host.classList.contains(SIDE_CLS)
      }))
    }
    catch {}
  }

  function setFocus(on, { restore = true } = {}) {
    const next = Boolean(on)
    if (next === focus) return
    focus = next
    if (focus) {
      saved = { lib: host.classList.contains(LIB_CLS), side: host.classList.contains(SIDE_CLS) }
      host.classList.remove(LIB_CLS, SIDE_CLS)
      host.classList.add(FOCUS_CLS)
      document.documentElement.classList.add(LOCK_CLS)
    }
    else {
      host.classList.remove(FOCUS_CLS)
      document.documentElement.classList.remove(LOCK_CLS)
      if (restore && saved) {
        host.classList.toggle(LIB_CLS, saved.lib)
        // Narrow screens hold one bottom sheet at a time.
        host.classList.toggle(SIDE_CLS, saved.side && (isWide?.() || !saved.lib))
      }
      saved = null
    }
    const btn = host.querySelector('[data-hd="focus"]')
    if (btn) {
      const span = btn.querySelector('span')
      if (span) span.textContent = focus ? 'Thoát tập trung' : 'Tập trung'
      btn.title = focus ? 'Trở lại bố cục trước (phím T hoặc Esc)' : 'Ẩn các bảng và mở rộng bàn thí nghiệm (phím T, Esc để thoát)'
    }
    // What the full-window bench covers must not take keyboard focus.
    document.querySelectorAll('.app-sidebar, .app-topbar, .app-bottom-nav, .app-footer').forEach(el => { el.inert = focus })
    sync?.()
    announce?.(focus ? 'Đã bật chế độ tập trung' : 'Đã thoát chế độ tập trung')
    if (typeof reframe === 'function') requestAnimationFrame(reframe)
  }

  const toggleFocus = () => setFocus(!focus)
  const isFocus = () => focus

  window.addEventListener('hashchange', () => {
    if (focus && window.location.hash !== '#lab') setFocus(false)
  })
  window.addEventListener('chemlab:view-change', e => {
    if (focus && e.detail?.view && e.detail.view !== 'lab') setFocus(false)
  })

  return { initialPanels, remember, setFocus, toggleFocus, isFocus }
}
