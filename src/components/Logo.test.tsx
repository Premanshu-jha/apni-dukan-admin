import { render, screen } from '@testing-library/react'
import { Logo } from './Logo'

test('screen readers read the name, never the drawing', () => {
  const { container } = render(<Logo name="Clozest Partner" />)
  expect(screen.getByText('Clozest Partner')).toHaveClass('sr-only')
  const img = container.querySelector('img')!
  expect(img).toHaveAttribute('alt', '')
  expect(img).toHaveAttribute('aria-hidden', 'true')
})

test('the approved artwork, sized by its height with the width following', () => {
  const { container } = render(<Logo className="h-8" />)
  expect(container.firstElementChild).toHaveClass('h-8')
  const img = container.querySelector('img')!
  expect(img).toHaveAttribute('src', '/brand/logo-on-dark.svg')
  expect(img).toHaveClass('h-full', 'w-auto')
})
