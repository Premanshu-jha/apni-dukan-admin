import type { ReactNode } from 'react'

/** Goes to another part of the same page (its heading's id), with the focus: a plain #link would add a step to Back. */
export function JumpTo({ to, children }: { to: string; children: ReactNode }) {
  return (
    <button
      type="button"
      className="inline-flex min-h-11 items-center self-start text-left font-semibold text-link underline"
      onClick={() => {
        const part = document.getElementById(to)
        if (!part) return
        part.tabIndex = -1
        part.scrollIntoView({ block: 'start' })
        part.focus({ preventScroll: true })
      }}
    >
      {children}
    </button>
  )
}
