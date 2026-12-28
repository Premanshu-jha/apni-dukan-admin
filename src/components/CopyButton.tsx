import { useState } from 'react'
import { Button } from './ui'

/** Copies a text; says so on the button, or how to do it by hand when the browser refuses. */
export function CopyButton({ text, label, name }: { text: string; label: string; /** Read out instead of the label, where several buttons say the same */ name?: string }) {
  const [ok, setOk] = useState<boolean | null>(null)
  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setOk(true)
    } catch {
      setOk(false)
    }
  }
  return (
    <Button variant="secondary" className="text-sm" aria-label={ok === null ? name : undefined} onClick={() => void copy()}>
      <span aria-live="polite">{ok === null ? label : ok ? 'Copied' : "Couldn't copy: select the text and copy it"}</span>
    </Button>
  )
}
