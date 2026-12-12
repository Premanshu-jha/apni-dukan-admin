import { render, screen } from '@testing-library/react'
import { Brand, TAGLINE } from './Brand'

test('the sign-in header shows the logo, read as "Clozest Admin", the tagline and the line under it', () => {
  const { container } = render(<Brand subtitle="Sign in with your mobile number." />)
  expect(screen.getByText('Clozest Admin')).toHaveClass('sr-only')
  expect(container.querySelector('img')).toHaveAttribute('aria-hidden', 'true')
  expect(screen.getByText(TAGLINE)).toHaveTextContent('Near You. For You.')
  expect(screen.getByText('Sign in with your mobile number.')).toBeVisible()
})
