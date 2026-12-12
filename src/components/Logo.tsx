/**
 * The Clozest logo: the owner's approved artwork for the dark background (public/brand/logo-on-dark.svg, through svgo
 * at whole numbers, its viewBox cropped to the drawing), the "C" and globe mark and the word CLOZEST. A file rather
 * than inline paths: the browser caches it once for every screen, the service worker keeps it for the offline page
 * (which shows it), and its gradient ids stay inside the file, so two logos on one screen never clash. Sized by its height (`className`),
 * the width follows. The picture is hidden from screen readers; they read `name` instead.
 */
export function Logo({ name = 'Clozest', className = '' }: { name?: string; className?: string }) {
  return (
    <span className={`inline-block ${className}`}>
      <span className="sr-only">{name}</span>
      <img src="/brand/logo-on-dark.svg" alt="" aria-hidden="true" width={5566} height={1434} className="block h-full w-auto" />
    </span>
  )
}
