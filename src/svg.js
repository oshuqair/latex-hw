// Stage 8: timing + static SVG / JSON output. Coordinates become absolute px,
// y down, origin at the ink box's top-left plus a margin. No transforms inside.

import { emptyBox, addPoint, linePath, polylineLength, smoothPath } from './geom.js';

const fmt = (n) => {
  const v = Math.round(n * 100) / 100;
  return (Object.is(v, -0) ? 0 : v).toString();
};
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function paintPath(cmds, map, format) {
  let d = '';
  for (const cmd of cmds) {
    if (cmd.op === 'Z') { d += 'Z'; continue; }
    const p = cmd.p.map(([x, y]) => map(x, y));
    if (cmd.op === 'M') d += `M${format(p[0][0])} ${format(p[0][1])}`;
    else if (cmd.op === 'L') d += `L${format(p[0][0])} ${format(p[0][1])}`;
    else if (cmd.op === 'Q') d += `Q${format(p[0][0])} ${format(p[0][1])} ${format(p[1][0])} ${format(p[1][1])}`;
    else if (cmd.op === 'C') d += `C${format(p[0][0])} ${format(p[0][1])} ${format(p[1][0])} ${format(p[1][1])} ${format(p[2][0])} ${format(p[2][1])}`;
  }
  return d;
}

/**
 * Printed SVG: filled font outlines and straight rules, plus the synthesized
 * radicals and delimiters drawn in full (no dash timing). Nothing here is a
 * pen stroke, so there is no duration to animate.
 */
function emitPrint(units, opts) {
  const u = opts.fontSize / 1000;
  const ink = emptyBox();
  const all = [];
  for (const unit of units) for (const s of unit.strokes) {
    all.push(s);
    const pad = s.fill ? 0 : s.w / 2;
    for (const [x, y] of s.pts) {
      addPoint(ink, x - pad, y - pad);
      addPoint(ink, x + pad, y + pad);
    }
  }
  const margin = opts.margin ?? Math.max(4, opts.pen * u * 2);
  if (!all.length) { ink.x0 = ink.y0 = 0; ink.x1 = ink.y1 = 1; }
  const ox = ink.x0, oy = ink.y0;
  const W = (ink.x1 - ink.x0) * u + 2 * margin;
  const H = (ink.y1 - ink.y0) * u + 2 * margin;
  const px = ([x, y]) => [(x - ox) * u + margin, (y - oy) * u + margin];
  const strokes = all.map((s, index) => {
    let d;
    let width = 0;
    if (s.cmds) d = paintPath(s.cmds, (x, y) => px([x, y]), fmt);
    else {
      const pts = s.pts.map(px);
      d = (s.smooth ? smoothPath(pts, fmt) : linePath(pts, fmt)).d;
      width = Math.round(s.w * u * 100) / 100;
    }
    return {
      index,
      d,
      width,
      length: 0,
      start: 0,
      duration: 0,
      source: s.source,
      ...(s.char ? { char: s.char } : {}),
      ...(s.font ? { font: s.font } : {}),
      ...(s.glyphId ? { glyphId: s.glyphId } : {}),
      mirrored: !!s.mirrored,
      node: s.node || '',
      priority: s.priority ?? 0,
      fill: !!s.fill,
    };
  });
  const baseline = (0 - oy) * u + margin;
  const color = esc(opts.color);
  const lines = strokes.map((s) => {
    const attrs = [
      `class="hw-print"`,
      s.fill ? `fill="${color}" stroke="none"` : `fill="none" stroke="${color}" stroke-width="${fmt(s.width)}" stroke-linecap="round" stroke-linejoin="round"`,
      `d="${s.d}"`,
      `data-i="${s.index}"`,
      `data-source="${s.source}"`,
      s.char ? `data-char="${esc(s.char)}"` : '',
      s.font ? `data-font="${s.font}"` : '',
      s.glyphId ? `data-glyph="${esc(s.glyphId)}"` : '',
      s.mirrored ? `data-mirrored="true"` : '',
      s.node ? `data-node="${esc(s.node)}"` : '',
    ].filter(Boolean);
    return `    <path ${attrs.join(' ')}/>`;
  });
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${fmt(W)} ${fmt(H)}" width="${fmt(W)}" height="${fmt(H)}" data-style="print" data-dir="${opts.rtl ? 'rtl' : 'ltr'}" data-baseline="${fmt(baseline)}" data-stroke-count="${strokes.length}" data-total-duration="0">`,
    ...lines,
    '</svg>',
    '',
  ].join('\n');
  const pub = strokes.map(({ fill, ...s }) => s);
  return { svg, strokes: pub, width: Math.round(W * 100) / 100, height: Math.round(H * 100) / 100, baseline: Math.round(baseline * 100) / 100, totalDuration: 0 };
}

export function emitSvg(units, opts) {
  if (opts.style === 'print') return emitPrint(units, opts);
  const u = opts.fontSize / 1000; // px per MathJax unit
  const ink = emptyBox();
  const all = [];
  for (const unit of units) for (const s of unit.strokes) {
    all.push({ s, unit });
    for (const [x, y] of s.pts) {
      addPoint(ink, x - s.w / 2, y - s.w / 2);
      addPoint(ink, x + s.w / 2, y + s.w / 2);
    }
  }
  const margin = opts.margin ?? Math.max(4, opts.pen * u * 2);
  if (!all.length) { ink.x0 = ink.y0 = 0; ink.x1 = ink.y1 = 1; }
  const ox = ink.x0, oy = ink.y0;
  const W = (ink.x1 - ink.x0) * u + 2 * margin;
  const H = (ink.y1 - ink.y0) * u + 2 * margin;
  const px = ([x, y]) => [(x - ox) * u + margin, (y - oy) * u + margin];

  let t = 0;
  let first = true;
  const strokes = [];
  for (const unit of units) {
    unit.strokes.forEach((s, k) => {
      const gap = first ? 0 : k === 0 ? opts.unitPause : s.gap ?? 0;
      first = false;
      const pts = s.pts.map(px);
      const { d, samples } = s.smooth ? smoothPath(pts, fmt) : linePath(pts, fmt);
      const length = Math.max(0.01, polylineLength(samples));
      const start = t + gap;
      const duration = s.dur;
      t = start + duration;
      strokes.push({
        index: strokes.length,
        d,
        width: Math.round(s.w * u * 100) / 100,
        length: Math.round(length * 100) / 100,
        start: Math.round(start * 1000) / 1000,
        duration: Math.round(duration * 1000) / 1000,
        source: s.source,
        ...(s.char ? { char: s.char } : {}),
        ...(s.font ? { font: s.font } : {}),
        ...(s.glyphId ? { glyphId: s.glyphId } : {}),
        mirrored: !!s.mirrored,
        node: s.node || '',
        priority: s.priority ?? 0,
      });
    });
  }
  const total = Math.round(t * 1000) / 1000;
  const baseline = (0 - oy) * u + margin;
  const lines = strokes.map((s) => {
    const attrs = [
      `class="hw-stroke"`,
      `d="${s.d}"`,
      `stroke-width="${fmt(s.width)}"`,
      `pathLength="${fmt(s.length)}"`,
      `data-i="${s.index}"`,
      `data-start="${s.start}"`,
      `data-dur="${s.duration}"`,
      `data-len="${fmt(s.length)}"`,
      `data-source="${s.source}"`,
      s.char ? `data-char="${esc(s.char)}"` : '',
      s.font ? `data-font="${s.font}"` : '',
      s.glyphId ? `data-glyph="${esc(s.glyphId)}"` : '',
      s.mirrored ? `data-mirrored="true"` : '',
      s.node ? `data-node="${esc(s.node)}"` : '',
      s.priority ? `data-priority="${s.priority}"` : '',
    ].filter(Boolean);
    return `    <path ${attrs.join(' ')}/>`;
  });
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${fmt(W)} ${fmt(H)}" width="${fmt(W)}" height="${fmt(H)}" data-dir="${opts.rtl ? 'rtl' : 'ltr'}" data-baseline="${fmt(baseline)}" data-stroke-count="${strokes.length}" data-total-duration="${total}">`,
    `  <g fill="none" stroke="${esc(opts.color)}" stroke-linecap="round" stroke-linejoin="round">`,
    ...lines,
    '  </g>',
    '</svg>',
    '',
  ].join('\n');
  return { svg, strokes, width: Math.round(W * 100) / 100, height: Math.round(H * 100) / 100, baseline: Math.round(baseline * 100) / 100, totalDuration: total };
}
