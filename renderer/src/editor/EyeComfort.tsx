import React from 'react'
import './eyeComfort.css'

const key = 'seal.eyeComfort.v1'
const event = 'seal-eye-comfort'
let fallback = false
let temporary = false
function read() {
  if (temporary) return fallback
  try { return localStorage.getItem(key) === 'on' } catch { return fallback }
}
function subscribe(update: () => void) {
  window.addEventListener(event, update)
  window.addEventListener('storage', update)
  return () => {
    window.removeEventListener(event, update)
    window.removeEventListener('storage', update)
  }
}
function toggle() {
  fallback = !read()
  try { localStorage.setItem(key, fallback ? 'on' : 'off') } catch {
    // 存储受限时仍允许在当前窗口切换。
    temporary = true
  }
  window.dispatchEvent(new Event(event))
}

export function EyeDisplay() {
  const enabled = React.useSyncExternalStore(subscribe, read)
  React.useLayoutEffect(() => {
    if (enabled) document.documentElement.dataset.eyeComfort = 'on'
    return () => { delete document.documentElement.dataset.eyeComfort }
  }, [enabled])
  return <svg width="0" height="0" aria-hidden="true" style={{position:'absolute',pointerEvents:'none'}}>
    <defs><filter id="seal-green-paper" colorInterpolationFilters="sRGB" x="0%" y="0%" width="100%" height="100%">
      <feColorMatrix type="matrix" values=".8 0 0 0 0  0 .91 0 0 0  0 0 .81 0 0  0 0 0 1 0"/>
    </filter></defs>
  </svg>
}

export function EyeButton() {
  const enabled = React.useSyncExternalStore(subscribe, read)
  const label = document.documentElement.lang.startsWith('en') ? 'Eye comfort' : '护眼模式'
  return <button className="seal-eye-button" type="button" title={label} aria-label={label} aria-pressed={enabled}
    onMouseDown={e=>e.preventDefault()} onClick={toggle}>
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
      <path d="M2 12Q12 -3 22 12Q12 27 2 12Z"/><circle cx="12" cy="12" r="3.3"/>
    </svg>
  </button>
}
