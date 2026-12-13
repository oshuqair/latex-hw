// Glyph outlines for `style: 'print'`.
// Handwriting stays Caveat. Printed Latin, Greek, digits and math symbols come
// from Libertinus (Math for symbols and math italic; Serif for upright text).
// HarfBuzz contours are y-up font units. The same bytes in Node and the browser.

import { Blob, Face, Font } from 'harfbuzzjs';

// Mathematical Alphanumeric Symbols, same map MathJax uses for italic variables.
// Italic h is unassigned at U+1D455 and lives at U+210E.
const PLANCK = 0x210E;

function italicCode(cp) {
  if (cp >= 0x41 && cp <= 0x5A) return 0x1D434 + (cp - 0x41);
  if (cp >= 0x61 && cp <= 0x7A) {
    const c = 0x1D44E + (cp - 0x61);
    return c === 0x1D455 ? PLANCK : c;
  }
  // Greek capitals, with U+03F4 (ϴ) sitting in the unassigned U+03A2 slot.
  if (cp >= 0x391 && cp <= 0x3A9) return 0x1D6E2 + (cp - 0x391);
  if (cp >= 0x3B1 && cp <= 0x3C9) return 0x1D6FC + (cp - 0x3B1);
  return null;
}

function openFace(buffer) {
  const face = new Face(new Blob(buffer), 0);
  return { font: new Font(face), upem: face.upem || 1000 };
}

function measure(font, gid, upem) {
  const d = font.glyphToPath(gid);
  const ext = font.glyphExtents(gid);
  const adv = font.glyphHAdvance(gid);
  if (!d || !ext || !(adv > 0)) return null;
  const top = ext.yBearing;
  const bottom = ext.yBearing + ext.height;
  const y0 = Math.min(top, bottom);
  const y1 = Math.max(top, bottom);
  const u = upem || 1000;
  return {
    d,
    adv,
    upem: u,
    x0: ext.xBearing,
    x1: ext.xBearing + ext.width,
    y0,
    y1,
    w: adv / u,
    h: Math.max(0, y1) / u,
    dpt: Math.max(0, -y0) / u,
    ic: 0,
    sk: ((ext.xBearing + ext.width / 2) - adv / 2) / u,
  };
}

/**
 * @param {{ math: ArrayBuffer, roman: ArrayBuffer, italic: ArrayBuffer }} buffers
 *   Libertinus Math, Libertinus Serif Regular, Libertinus Serif Italic.
 */
export function createPrintFont(buffers) {
  const math = openFace(buffers.math);
  const roman = openFace(buffers.roman);
  const italic = openFace(buffers.italic);
  const cache = new Map();
  const space = measure(roman.font, roman.font.nominalGlyph(0x20), roman.upem);
  const spaceAdv = space?.adv > 0 ? space.adv : roman.upem * 0.25;

  function from(face, cp) {
    const gid = face.font.nominalGlyph(cp);
    if (!gid) return null;
    return measure(face.font, gid, face.upem);
  }

  /** One character. `wantItalic` selects the math-italic glyph for letters and Greek. */
  function glyph(ch, wantItalic) {
    const cp = ch?.codePointAt?.(0);
    if (cp == null) return null;
    const italicCp = wantItalic ? italicCode(cp) : null;
    const key = `${italicCp ?? ''}:${cp}`;
    if (cache.has(key)) return cache.get(key);
    let rec = null;
    if (italicCp != null) rec = from(math, italicCp) || from(italic, cp);
    if (!rec) rec = from(math, cp) || from(roman, cp);
    cache.set(key, rec);
    return rec;
  }

  /** Upright Serif run for `\\text{}`. Advances are font units. */
  function layout(text) {
    const glyphs = [];
    let pen = 0;
    for (const ch of text) {
      if (/\s/u.test(ch)) {
        glyphs.push({ char: ch, x: pen, space: true, rec: null });
        pen += spaceAdv;
        continue;
      }
      const rec = glyph(ch, false);
      const w = rec ? rec.adv : roman.upem * 0.5;
      glyphs.push({ char: ch, x: pen, space: false, rec });
      pen += w;
    }
    return { glyphs, advance: pen, upem: roman.upem };
  }

  return {
    upem: roman.upem,
    glyph,
    layout,
    /** Metrics record for applyPrintMetrics (`h`/`d` are the em height and depth). */
    metric(ch, wantItalic) {
      const rec = glyph(ch, wantItalic);
      if (!rec) return null;
      return { w: rec.w, h: rec.h, d: rec.dpt, ic: rec.ic, sk: rec.sk };
    },
  };
}

/**
 * Caveat Math outlines, used when Libertinus has no glyph.
 * @returns {(ch: string) => { d: string, x0: number, y0: number, x1: number, y1: number } | null}
 */
export function createLatinOutlines(buffer) {
  const face = openFace(buffer);
  const cache = new Map();
  return function latinOutline(ch) {
    const cp = ch?.codePointAt?.(0);
    if (cp == null) return null;
    const key = String(cp);
    if (cache.has(key)) return cache.get(key);
    const rec = fromNominal(face, cp);
    cache.set(key, rec);
    return rec;
  };
}

function fromNominal(face, cp) {
  const gid = face.font.nominalGlyph(cp);
  if (!gid) return null;
  const rec = measure(face.font, gid, face.upem);
  return rec;
}
