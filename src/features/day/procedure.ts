/**
 * The written procedures (serious-photos.md, kept word for word, then cannot-sign-in.md) as the page public/procedure.html. It
 * is a plain page, not a screen of the app, so that it opens without a connection. Anybody who knows the address can read it: only what
 * somebody needs who can't sign in belongs here; the rest is in jobs.ts. procedure.test.ts writes it: `npx vitest run -u procedure`.
 * Only what that file uses is read: headings, numbered and plain paragraphs, and **bold**.
 */
const escape = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
const inline = (s: string) => escape(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')

export function blocks(md: string): string {
  const out: string[] = []
  let list = false
  for (const line of md.split('\n').map((l) => l.trim())) {
    const item = /^(\d+)\. (.*)$/.exec(line)
    if (list && !item) {
      out.push('</ol>')
      list = false
    }
    if (!line) continue
    const heading = /^(#+) (.*)$/.exec(line)
    if (item) {
      if (!list) out.push('<ol>')
      list = true
      out.push(`<li value="${item[1]}">${inline(item[2])}</li>`)
    } else if (heading) out.push(`<h${heading[1].length}>${inline(heading[2])}</h${heading[1].length}>`)
    else out.push(`<p>${inline(line)}</p>`)
  }
  if (list) out.push('</ol>')
  return out.join('\n')
}

export function procedurePage(md: string, call: string): string {
  return `<!doctype html>
<html lang="en" class="dark">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
<meta name="theme-color" content="#0a1f44" />
<meta name="robots" content="noindex" />
<title>What to do · Clozest Admin</title>
<link rel="icon" type="image/svg+xml" href="/icon.svg" />
<link rel="stylesheet" href="/procedure.css" />
</head>
<body>
<main>
<a href="/your-day">Your day</a>
<p class="note">(?) marks what is not confirmed. This page opens without internet too.</p>
<p><a href="#call">You can't sign in, and your phone says "Call … now"</a></p>
${blocks(md)}
<section id="call">
${blocks(call)}
</section>
</main>
</body>
</html>
`
}
