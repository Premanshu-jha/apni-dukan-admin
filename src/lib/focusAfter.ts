import { useEffect, useRef } from 'react'

/**
 * Moves focus once the screen has drawn the change (after a row leaves a list, or a sheet closes and hands focus back
 * to a button that is gone): `focusAfter(find)` runs `find` after the next render and focuses what it returns. So
 * someone working down a list with a keyboard or a screen reader doesn't lose their place.
 */
export function useFocusAfter(): (find: () => HTMLElement | null | undefined) => void {
  const pending = useRef<(() => HTMLElement | null | undefined) | null>(null)
  useEffect(() => {
    const find = pending.current
    if (!find) return
    pending.current = null
    find()?.focus()
  })
  return (find) => {
    pending.current = find
  }
}

/**
 * The button to go on with after the row at `index` left the list `listId`: the same place (the next row's), else
 * the one before, else `fallbackId` (the status banner).
 */
export function nextInList(listId: string, selector: string, index: number, fallbackId: string): HTMLElement | null {
  const buttons = Array.from(document.getElementById(listId)?.querySelectorAll<HTMLElement>(selector) ?? [])
  return buttons[Math.min(index, buttons.length - 1)] ?? document.getElementById(fallbackId)
}
