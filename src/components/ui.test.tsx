import { act, fireEvent, render, screen } from '@testing-library/react'
import { Button, Sheet } from './ui'

const tap = (el: Element) => {
  fireEvent.pointerDown(el)
  fireEvent.click(el, { detail: 1 })
}
const wait = (ms: number) => act(() => void vi.advanceTimersByTime(ms))

describe('a sheet takes no tap in its first half second', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())

  it('too soon: nothing is done on a button or the dark part, and the edge lights up; after it the first tap counts', () => {
    const [close, yes] = [vi.fn(), vi.fn()]
    render(<Sheet open title="Sure?" onClose={close}><Button onClick={yes}>Yes</Button></Sheet>)
    const button = screen.getByRole('button', { name: 'Yes' })
    const dark = screen.getByRole('dialog').parentElement!
    tap(button)
    tap(dark)
    expect(dark).toHaveAttribute('data-too-soon')
    // Put down in time, lifted after it: still the opening tap's
    fireEvent.pointerDown(button)
    // Not stuck: 0.6 s after opening the guard is gone
    wait(600)
    expect(dark).not.toHaveAttribute('data-opening')
    fireEvent.click(button, { detail: 1 })
    expect([close, yes].map((f) => f.mock.calls.length)).toEqual([0, 0])
    tap(button)
    expect(yes).toHaveBeenCalledTimes(1)
    tap(dark)
    expect(close).toHaveBeenCalledTimes(1)
  })

  it('the keyboard and a screen reader (a click without a pointer) count at once', () => {
    const yes = vi.fn()
    render(<Sheet open title="Sure?" onClose={() => {}}><Button onClick={yes}>Yes</Button></Sheet>)
    fireEvent.click(screen.getByRole('button', { name: 'Yes' }), { detail: 0 })
    expect(yes).toHaveBeenCalledTimes(1)
  })

  it('a step that acts has its own half second, each time it comes; going back from it none', () => {
    const yes = vi.fn()
    const sheet = (step?: string) => <Sheet open title="Sure?" onClose={() => {}} step={step}><Button onClick={yes}>Yes</Button></Sheet>
    const { rerender } = render(sheet())
    const press = () => tap(screen.getByRole('button', { name: 'Yes' }))
    wait(600)
    for (const n of [1, 3]) {
      rerender(sheet('confirm'))
      press()
      expect(yes).toHaveBeenCalledTimes(n - 1)
      wait(600)
      press()
      expect(yes).toHaveBeenCalledTimes(n)
      rerender(sheet())
      press()
      expect(yes).toHaveBeenCalledTimes(n + 1)
    }
  })
})
