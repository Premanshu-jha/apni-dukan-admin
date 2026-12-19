/**
 * The outline icons of the bottom tab bar: 22 px, stroke 1.75, in the colour of the text around them (`currentColor`),
 * so the active tab's link colour reaches them. Hidden from screen readers: the label says it. The same style as the
 * customer and partner apps' icons.
 */
const PATHS = {
  businesses: (
    <>
      <path d="M4.5 10.5v9a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1v-9" />
      <path d="M3.5 7.5 5 3.5h14l1.5 4a2.75 2.75 0 0 1-5.5 0 2.75 2.75 0 0 1-5.5 0 2.75 2.75 0 0 1-5.5 0z" />
      <path d="M10 20.5V15h4v5.5" />
    </>
  ),
  tickets: (
    <>
      <rect x="3" y="5.5" width="18" height="13" rx="2" />
      <path d="m3.5 7 8.5 6.5L20.5 7" />
    </>
  ),
  // A warning triangle (the flag is Test mode's sign on More)
  strikes: (
    <>
      <path d="M10.3 4.2 2.6 17.8A2 2 0 0 0 4.3 20.8h15.4a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0z" />
      <path d="M12 9.5v4.5M12 17.25v.01" />
    </>
  ),
  team: (
    <>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20.5c.5-3.6 3.2-6 6.5-6s6 2.4 6.5 6" />
      <path d="M15.5 4.7a3.5 3.5 0 0 1 0 6.6M17.6 14.8c2.1.8 3.5 2.9 3.9 5.7" />
    </>
  ),
  leads: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <circle cx="12" cy="12" r="4.5" />
      <circle cx="12" cy="12" r="0.75" />
    </>
  ),
  bell: <path d="M6 10a6 6 0 1 1 12 0c0 5 2 6.5 2 6.5H4S6 15 6 10M10 19.5a2.2 2.2 0 0 0 4 0" />,
  more: <path d="M4 6.5h16M4 12h16M4 17.5h16" />,
} as const

export type LineIconName = keyof typeof PATHS

export function LineIcon({ name, size = 22 }: { name: LineIconName; size?: number }) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {PATHS[name]}
    </svg>
  )
}
