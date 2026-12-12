// Makes the PNG icons from the brand artwork: 192 and 512 from public/icon.svg (the rounded square) for Android and
// the install prompt; a maskable 512 and the iPhone home-screen icon from scripts/brand/icon-square.svg (full square,
// the mark inside the middle 80% that a round or squircle launcher never cuts; no transparency, iPhone rounds the
// corners itself). Run `npm run icons` after changing the artwork, and commit the PNGs.
import { readFile } from 'node:fs/promises'
import sharp from 'sharp'

const pub = new URL('../public/', import.meta.url)
const icon = await readFile(new URL('icon.svg', pub))
const square = await readFile(new URL('brand/icon-square.svg', import.meta.url))
// The app's background colour (the manifest's background_color)
const BG = '#0a1f44'

/** The SVG drawn at this size (rendered large first, so the edges stay sharp). */
const draw = (svg, size) => sharp(svg, { density: 288 }).resize(size, size).png().toBuffer()

/** The drawing as it is, on a transparent background (or flattened onto the background colour). */
async function save(svg, size, name, flat = false) {
  let img = sharp(await draw(svg, size))
  if (flat) img = img.flatten({ background: BG })
  await img.png().toFile(new URL(name, pub).pathname)
  console.log(name)
}

await save(icon, 192, 'icon-192.png')
await save(icon, 512, 'icon-512.png')
await save(square, 512, 'icon-maskable-512.png', true)
await save(square, 180, 'apple-touch-icon.png', true)
