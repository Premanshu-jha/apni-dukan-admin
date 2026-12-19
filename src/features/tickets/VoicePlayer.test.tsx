import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { VoicePlayer } from './VoicePlayer'

/** jsdom plays nothing: play and pause as a browser reports them. */
let refuse = false
beforeEach(() => {
  refuse = false
  const paused = new WeakMap<HTMLMediaElement, boolean>()
  vi.spyOn(HTMLMediaElement.prototype, 'paused', 'get').mockImplementation(function (this: HTMLMediaElement) {
    return paused.get(this) ?? true
  })
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(async function (this: HTMLMediaElement) {
    if (refuse) throw new DOMException('no', 'NotSupportedError')
    paused.set(this, false)
    fireEvent.play(this)
  })
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(function (this: HTMLMediaElement) {
    if (paused.get(this) === false) {
      paused.set(this, true)
      fireEvent.pause(this)
    }
  })
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const audioOf = (c: HTMLElement) => c.querySelector('audio')!

it('plays and pauses, and keeps its link when the ticket is read again meanwhile', async () => {
  const { container, rerender } = render(<VoicePlayer url="https://r2/1?a" seconds={21} />)
  expect(audioOf(container)).not.toHaveAttribute('src')   // nothing is downloaded before Play
  expect(screen.getByRole('group', { name: 'Voice message, 21 seconds' })).toHaveTextContent('0:21')
  await userEvent.click(screen.getByRole('button', { name: 'Play' }))
  expect(audioOf(container)).toHaveAttribute('src', 'https://r2/1?a')
  rerender(<VoicePlayer url="https://r2/1?b" seconds={21} />)
  expect(audioOf(container)).toHaveAttribute('src', 'https://r2/1?a')
  await userEvent.click(screen.getByRole('button', { name: 'Pause' }))
  await userEvent.click(screen.getByRole('button', { name: 'Play' }))
  expect(audioOf(container)).toHaveAttribute('src', 'https://r2/1?a')
})

it('takes the newest link once the one it has is over 10 minutes old', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-19T15:30:00Z') })
  const { container, rerender } = render(<VoicePlayer url="https://r2/1?a" seconds={21} />)
  await userEvent.click(screen.getByRole('button', { name: 'Play' }))
  await userEvent.click(screen.getByRole('button', { name: 'Pause' }))
  rerender(<VoicePlayer url="https://r2/1?b" seconds={21} />)
  vi.setSystemTime(new Date('2026-12-19T15:41:00Z'))
  await userEvent.click(screen.getByRole('button', { name: 'Play' }))
  expect(audioOf(container)).toHaveAttribute('src', 'https://r2/1?b')
})

it('starting one pauses the other', async () => {
  render(
    <>
      <VoicePlayer url="https://r2/1" seconds={5} />
      <VoicePlayer url="https://r2/2" seconds={9} />
    </>,
  )
  await userEvent.click(screen.getAllByRole('button', { name: 'Play' })[0])
  await userEvent.click(screen.getByRole('button', { name: 'Play' }))
  expect(screen.getAllByRole('button', { name: 'Pause' })).toHaveLength(1)
  expect(screen.getAllByRole('button').at(-1)).toHaveAccessibleName('Pause')
})

it('one that cannot be played says so, offers the download, and Play tries the newest link', async () => {
  refuse = true
  const { container, rerender } = render(<VoicePlayer url="https://r2/1?a" downloadUrl="https://r2/1?save" seconds={21} />)
  await userEvent.click(screen.getByRole('button', { name: 'Play' }))
  expect(await screen.findByRole('alert')).toHaveTextContent("It couldn't be played here")
  expect(screen.getByRole('link', { name: 'download it' })).toHaveAttribute('href', 'https://r2/1?save')
  refuse = false
  rerender(<VoicePlayer url="https://r2/1?b" downloadUrl="https://r2/1?save" seconds={21} />)
  await userEvent.click(screen.getByRole('button', { name: 'Play' }))
  expect(audioOf(container)).toHaveAttribute('src', 'https://r2/1?b')
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})
