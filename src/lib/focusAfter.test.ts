import { describe, expect, it } from 'vitest'
import { nextInList } from './focusAfter'

describe('focus after a row leaves a list', () => {
  it('the same place (the next row), else the one before, else the banner', () => {
    document.body.innerHTML = '<div id="note" tabindex="-1"></div><ul id="l"><li><button data-x>a</button></li><li><button data-x>b</button></li></ul>'
    expect(nextInList('l', 'button[data-x]', 1, 'note')?.textContent).toBe('b')
    expect(nextInList('l', 'button[data-x]', 5, 'note')?.textContent).toBe('b')
    expect(nextInList('l', 'button[data-x]', 0, 'note')?.textContent).toBe('a')
    document.getElementById('l')!.innerHTML = ''
    expect(nextInList('l', 'button[data-x]', 0, 'note')?.id).toBe('note')
    expect(nextInList('missing', 'button', 0, 'note')?.id).toBe('note')
  })
})
