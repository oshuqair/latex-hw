import { test } from 'node:test';
import assert from 'node:assert/strict';
import { render, layout } from '../src/node.js';

const QUAD_RTL = '\\text{س} = \\frac{-\\text{ب} \\pm \\sqrt{\\text{ب}^\\text{٢} - \\text{٤}\\text{أ}\\text{ج}}}{\\text{٢}\\text{أ}}';
const centerX = (s) => {
  const xs = [...s.d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((m) => Number(m[1]));
  return (Math.min(...xs) + Math.max(...xs)) / 2;
};

test('deterministic: same input gives byte-identical SVG', async () => {
  const a = await render(QUAD_RTL, { dir: 'rtl' });
  const b = await render(QUAD_RTL, { dir: 'rtl' });
  assert.equal(a.svg, b.svg);
  assert.deepEqual(a.strokes, b.strokes);
});

test('ltr slice renders with no warnings and one path per stroke', async () => {
  const r = await render('\\frac{a+b}{2} = \\sqrt{x^2+1}');
  assert.equal(r.warnings.length, 0);
  assert.equal((r.svg.match(/<path /g) || []).length, r.strokes.length);
  assert.ok(r.svg.includes('stroke-linecap="round"'));
  // every stroke has one constant width
  for (const s of r.strokes) assert.ok(s.width > 0);
});

test('fraction order: numerator, then bar, then denominator', async () => {
  const r = await render('\\frac{a+b}{2}');
  const bar = r.strokes.findIndex((s) => s.source === 'rule');
  assert.ok(bar > 0);
  assert.ok(r.strokes.slice(0, bar).every((s) => /mfrac\/mrow/.test(s.node)));
  assert.ok(r.strokes.slice(bar + 1).every((s) => s.char === '2'));
});

test('radical sign (with its bar) comes before the radicand, as one stroke', async () => {
  const r = await render('\\sqrt{x+1}');
  assert.equal(r.strokes[0].source, 'radical');
  assert.equal(r.strokes.filter((s) => s.source === 'radical').length, 1);
  assert.equal(r.strokes.filter((s) => s.source === 'rule').length, 0);
});

test('base before superscript', async () => {
  const r = await render('x^2');
  assert.equal(r.strokes[0].char, 'x');
  assert.equal(r.strokes.at(-1).char, '2');
});

test('bare Arabic wraps into \\text{}: variables stay separate, words join', async () => {
  const off = { dir: 'rtl', autoWrapArabic: false };
  const quad = 'س = \\frac{-ب \\pm \\sqrt{ب^٢ - ٤أج}}{٢أ}';
  const bare = await render(quad, { dir: 'rtl' });
  const explicit = await render(QUAD_RTL, off);
  assert.equal(bare.expression, QUAD_RTL);
  assert.equal(bare.warnings.length, 0);
  assert.equal(bare.svg, explicit.svg);

  const word = await render('إذا', { dir: 'rtl' });
  assert.equal(word.svg, (await render('\\text{إذا}', off)).svg);

  const product = await render('أج', { dir: 'rtl' });
  assert.equal(product.svg, (await render('\\text{أ}\\text{ج}', off)).svg);
  assert.notEqual(product.svg, (await render('\\text{أج}', off)).svg);

  const sup = await render('س^2', { dir: 'rtl' });
  assert.equal(sup.expression, '\\text{س}^2');
  assert.equal(sup.svg, (await render('\\text{س}^2', off)).svg);
  const isolated = await render('س^2', off);
  assert.notEqual(sup.svg, isolated.svg);

  const kept = await render(QUAD_RTL, { dir: 'rtl' });
  assert.equal(kept.svg, explicit.svg);
  assert.equal((await render('x^2')).svg, (await render('x^2', { autoWrapArabic: false })).svg);

  const op = await render('\\sin س', { dir: 'rtl' });
  assert.equal(op.warnings.length, 0);
  assert.ok(op.expression.includes('\\mathop{\\text{جا}}\\nolimits'));
  assert.ok(op.expression.includes('\\text{س}'));
  assert.equal(op.svg, (await render('\\sin \\text{س}', off)).svg);
});

test('rtl reads right to left at the top level', async () => {
  const r = await render('\\text{أ} + \\text{ب} = \\text{ج}', { dir: 'rtl' });
  const firstOf = (ch) => r.strokes.find((s) => s.char === ch);
  assert.ok(centerX(firstOf('أ')) > centerX(firstOf('ب')));
  assert.ok(centerX(firstOf('ب')) > centerX(firstOf('ج')));
  assert.equal(r.warnings.length, 0);
});

test('rtl quadratic formula: Amiri strokes, mirrored radical, no warnings', async () => {
  const r = await render(QUAD_RTL, { dir: 'rtl' });
  assert.equal(r.warnings.length, 0);
  assert.ok(r.strokes.some((s) => s.font === 'arabic' && s.glyphId));
  const rad = r.strokes.find((s) => s.source === 'radical');
  assert.ok(rad.mirrored);
  // a mirrored radical starts at its tick on the right
  const xs = [...rad.d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((m) => Number(m[1]));
  assert.ok(xs[0] > xs.at(-1));
});

test('Arabic dots come after letter bodies within a word', async () => {
  const r = await render('\\text{ب}', { dir: 'rtl' });
  const pr = r.strokes.map((s) => s.priority);
  const firstDot = pr.findIndex((p) => p < 0);
  assert.ok(firstDot > 0);
  assert.ok(pr.slice(firstDot).every((p) => p < 0));
});

test('operator words: \\sin -> جا joined, \\lim -> نهـــا with tatweel strokes from Amiri', async () => {
  const r = await render('\\lim_{\\text{س} \\to \\text{٠}} \\sin \\text{س}', { dir: 'rtl' });
  assert.equal(r.warnings.length, 0);
  // Amiri joins ـــا into one long kashida glyph; it is drawn from the bundle.
  const tatweel = r.strokes.filter((s) => s.char === 'ـ');
  assert.ok(tatweel.length >= 1);
  assert.ok(tatweel.every((s) => s.source === 'glyph' && s.font === 'arabic'));
  assert.ok(!r.strokes.some((s) => s.source === 'kashida'));
  assert.ok(r.expression.includes('\\mathop{\\text{جا}}\\nolimits'));
});

test('Arabic punctuation and ؤ come from the Amiri bundle, no fallback', async () => {
  const r = await render('\\text{ؤ، ؛ ؟ ٪ ٣٫٥ ١٬٠٠٠}', { dir: 'rtl' });
  assert.equal(r.warnings.length, 0);
  for (const c of 'ؤ،؛؟٪٫٬') assert.ok(r.strokes.some((s) => s.char === c && s.source === 'glyph'), c);
  // ؤ: the waw body before its hamza
  const w = r.strokes.filter((s) => s.char === 'ؤ');
  assert.ok(w[0].priority === 0 && w.at(-1).priority < 0);
});

test('Greek letters are drawn from Caveat Math, no fallback', async () => {
  const tex = '\\alpha\\beta\\gamma\\delta\\epsilon\\varepsilon\\zeta\\eta\\theta\\vartheta\\iota\\kappa\\lambda\\mu\\nu\\xi\\pi\\varpi\\rho\\varrho\\sigma\\varsigma\\tau\\upsilon\\phi\\varphi\\chi\\psi\\omega' +
    '\\Gamma\\Delta\\Theta\\Lambda\\Xi\\Pi\\Sigma\\Upsilon\\Phi\\Psi\\Omega';
  for (const dir of ['ltr', 'rtl']) {
    const r = await render(tex, { dir });
    assert.deepEqual(r.warnings, [], dir);
    assert.ok(r.strokes.every((s) => s.source === 'glyph'), dir);
  }
});

test('rtl relations are mirrored by default and drawn as their partner glyph', async () => {
  const r = await render('\\text{س} < \\text{٥} \\le \\text{ص}', { dir: 'rtl' });
  const lt = r.strokes.filter((s) => s.char === '<');
  const le = r.strokes.filter((s) => s.char === '≤');
  assert.ok(lt.length && lt.every((s) => s.mirrored && s.glyphId === '>'));
  assert.ok(le.length && le.every((s) => s.mirrored && s.glyphId === '≥'));
  // the point of < faces س, which is on the right in rtl
  const pts = [...lt[0].d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((m) => Number(m[1]));
  const mid = pts[Math.floor(pts.length / 2)];
  assert.ok(mid > pts[0] && mid > pts.at(-1), 'vertex on the right');
  const off = await render('\\text{س} < \\text{٥}', { dir: 'rtl', mirrorRelations: false });
  assert.ok(off.strokes.filter((s) => s.char === '<').every((s) => !s.glyphId));
});

test('rtl relations without a partner in Caveat Math are reflected (⊨)', async () => {
  const l = await layout('a \\models b', { dir: 'rtl' });
  const m = l.elements.find((e) => e.char === '⊨');
  assert.ok(m.mirrored && !m.drawnAs);
  const l2 = await layout('a \\in B', { dir: 'rtl' });
  assert.equal(l2.elements.find((e) => e.char === '∈').drawnAs, '∋');
});

test('horizontal arrows are mirrored in rtl', async () => {
  const l = await layout('\\text{س} \\to \\text{ص}', { dir: 'rtl' });
  const arrow = l.elements.find((e) => e.char === '→');
  assert.ok(arrow.mirrored);
});

test('digits keep their order in rtl text (١٠٠)', async () => {
  const r = await render('\\text{١٠٠}', { dir: 'rtl' });
  const one = r.strokes.find((s) => s.char === '١');
  const zero = r.strokes.find((s) => s.char === '٠');
  assert.ok(centerX(one) < centerX(zero), '١ is drawn left of the zeros');
});

test('rtl prose keeps a Latin word inside \\text{} left to right (He)', async () => {
  const tex = '\\text{ألفا } (\\alpha): \\text{ أنوية هيليوم } (^4_2\\text{He}) \\text{ ، الشحنة: } +2 \\text{ ، قدرة اختراق ضعيفة (توقفها ورقة)}';
  const r = await render(tex, { dir: 'rtl' });
  assert.equal(r.warnings.length, 0);
  const meanX = (ch) => {
    const ss = r.strokes.filter((s) => s.char === ch);
    assert.ok(ss.length, ch);
    return ss.reduce((sum, s) => sum + centerX(s), 0) / ss.length;
  };
  const H = meanX('H');
  const e = meanX('e');
  assert.ok(H < e, `He is reversed: H at ${H.toFixed(1)}, e at ${e.toFixed(1)}`);
  const iH = r.strokes.findIndex((s) => s.char === 'H');
  const iE = r.strokes.findIndex((s) => s.char === 'e');
  assert.ok(iH >= 0 && iH < iE, 'H is written before e');
});

test('operator names stay separate glyphs; Latin \\text{} stays one run', async () => {
  const sin = await layout('\\sin x');
  const letters = sin.elements.filter((e) => e.char === 's' || e.char === 'i' || e.char === 'n');
  assert.equal(letters.length, 3);
  assert.ok(letters.every((e) => e.kind === 'glyph'));
  const lim = await layout('\\lim_{x \\to 0}');
  assert.equal(lim.elements.some((e) => e.kind === 'text-run'), false);
  assert.ok(lim.elements.some((e) => e.kind === 'glyph' && e.char === 'l'));
  const word = await layout('\\text{He}', { dir: 'rtl' });
  assert.ok(word.elements.some((e) => e.kind === 'text-run' && e.text === 'He'));
});

test('latin \\text{He} stays left to right in ltr, and an Arabic word is unchanged', async () => {
  const meanOf = (strokes, ch) => {
    const ss = strokes.filter((s) => s.char === ch);
    assert.ok(ss.length, ch);
    return ss.reduce((sum, s) => sum + centerX(s), 0) / ss.length;
  };
  const ltr = await render('\\text{He}', { dir: 'ltr' });
  assert.equal(ltr.warnings.length, 0);
  assert.ok(ltr.strokes.every((s) => s.font === 'latin' && s.source === 'glyph'));
  assert.ok(meanOf(ltr.strokes, 'H') < meanOf(ltr.strokes, 'e'));

  const water = await render('\\text{H2O}', { dir: 'rtl' });
  assert.equal(water.warnings.length, 0);
  assert.ok(meanOf(water.strokes, 'H') < meanOf(water.strokes, '2'));
  assert.ok(meanOf(water.strokes, '2') < meanOf(water.strokes, 'O'));

  const ar = await render('\\text{هيليوم}', { dir: 'rtl' });
  assert.equal(ar.warnings.length, 0);
  assert.ok(ar.strokes.length > 0 && ar.strokes.every((s) => s.font === 'arabic'));
  assert.ok(meanOf(ar.strokes, 'ه') > meanOf(ar.strokes, 'م'), 'هيليوم still reads right to left');
});

test('unknown glyph falls back to its outline with a warning, never silently', async () => {
  const r = await render('\\aleph');
  assert.ok(r.strokes.length > 0);
  assert.ok(r.warnings.some((w) => w.code === 'fallback-glyph' && w.char === 'ℵ'));
});

test('TeX errors are reported and drawn, not dropped', async () => {
  const r = await render('\\frac{a}{b');
  assert.ok(r.warnings.some((w) => w.code === 'tex-error'));
  assert.ok(r.strokes.length > 0);
});

test('letter spacing follows Caveat advances, not TeX italic widths', async () => {
  // Caveat m advances 560 font units; latinScale 1.2 maps that to 672 MathJax units.
  const l = await layout('mm');
  const ms = l.elements.filter((e) => e.char === 'm');
  assert.equal(ms.length, 2);
  const dx = ms[1].matrix[4] - ms[0].matrix[4];
  assert.ok(Math.abs(dx - 672) < 1, `default latinScale dx=${dx}`);
  const tight = await layout('mm', { latinScale: 1 });
  const ms1 = tight.elements.filter((e) => e.char === 'm');
  const dx1 = ms1[1].matrix[4] - ms1[0].matrix[4];
  assert.ok(Math.abs(dx1 - 560) < 1, `latinScale 1 dx=${dx1}`);
  const again = await layout('mm');
  const againDx = again.elements.filter((e) => e.char === 'm').map((e) => e.matrix[4]);
  assert.deepEqual(againDx, ms.map((e) => e.matrix[4]));
});

test('printed style is filled outlines with no timing, and handwriting is unchanged', async () => {
  const hand = await render('\\frac{a+b}{2} = \\sqrt{x^2+1}');
  assert.equal(hand.svg, (await render('\\frac{a+b}{2} = \\sqrt{x^2+1}', { style: 'hand' })).svg);
  assert.ok(hand.svg.includes('hw-stroke'));
  const a = await render('\\frac{a+b}{2} = \\sqrt{x^2+1}', { style: 'print' });
  const b = await render('\\frac{a+b}{2} = \\sqrt{x^2+1}', { style: 'printed' });
  assert.equal(a.svg, b.svg);
  assert.notEqual(a.svg, hand.svg);
  assert.equal(a.warnings.length, 0);
  assert.equal(a.totalDuration, 0);
  assert.ok(a.strokes.every((s) => s.duration === 0 && s.start === 0));
  assert.equal(a.svg.includes('hw-stroke'), false);
  assert.equal(a.svg.includes('data-dur'), false);
  assert.equal(a.svg.includes('data-start'), false);
  assert.ok(a.svg.includes('data-style="print"'));
  assert.ok(a.svg.includes('class="hw-print"'));
  assert.ok(/[QC]/.test(a.svg), 'glyph outlines keep their curves');
  const bar = a.strokes.find((s) => s.source === 'rule');
  assert.ok(bar && bar.d.endsWith('Z') && bar.width === 0);
  const radical = a.strokes.find((s) => s.source === 'radical');
  assert.ok(radical && radical.width > 0 && radical.duration === 0);
  const letter = a.strokes.find((s) => s.char === 'a');
  assert.equal(letter.font, 'latin');
  assert.equal(letter.width, 0);
  // Libertinus math-italic x advances 460; latinScale 1.2 maps that to 552.
  const xx = await layout('xx', { style: 'print' });
  const xs = xx.elements.filter((e) => e.char === 'x');
  assert.equal(xs.length, 2);
  assert.ok(Math.abs((xs[1].matrix[4] - xs[0].matrix[4]) - 552) < 1, `italic x dx=${xs[1].matrix[4] - xs[0].matrix[4]}`);
  const handXx = await layout('xx');
  const handDx = handXx.elements.filter((e) => e.char === 'x');
  assert.notEqual(handDx[1].matrix[4] - handDx[0].matrix[4], xs[1].matrix[4] - xs[0].matrix[4]);
});

test('printed arabic uses Amiri, digits stay as written, and rtl relations use the partner glyph', async () => {
  const r = await render('\\text{س} < \\text{٥} + 5', { dir: 'rtl', style: 'print' });
  assert.equal(r.warnings.length, 0);
  assert.equal(r.totalDuration, 0);
  const seen = r.strokes.filter((s) => s.char === 'س');
  assert.ok(seen.length && seen.every((s) => s.font === 'arabic'));
  assert.ok(r.strokes.filter((s) => s.char === '٥').every((s) => s.font === 'arabic'));
  const western = r.strokes.filter((s) => s.char === '5');
  assert.ok(western.length && western.every((s) => s.font === 'latin'));
  assert.ok(centerX(seen[0]) > centerX(western[0]));
  const lt = r.strokes.find((s) => s.char === '<');
  assert.equal(lt.glyphId, '>');
  assert.equal(lt.mirrored, true);
  const word = await render('\\text{He}', { style: 'print' });
  assert.equal(word.warnings.length, 0);
  assert.ok(centerX(word.strokes.find((s) => s.char === 'H')) < centerX(word.strokes.find((s) => s.char === 'e')));
  const again = await render('\\text{س} < \\text{٥} + 5', { dir: 'rtl', style: 'print' });
  assert.equal(again.svg, r.svg);
});

test('element list has glyphs, rules, stretchy parts and text runs with matrices', async () => {
  const l = await layout('\\left( \\begin{matrix} a \\\\ b \\\\ c \\end{matrix} \\right) \\frac{\\text{س}}{2}', { dir: 'rtl' });
  const kinds = new Set(l.elements.map((e) => e.kind));
  for (const k of ['glyph', 'rule', 'stretchy', 'text-run']) assert.ok(kinds.has(k), k);
  for (const e of l.elements) if (e.matrix) assert.equal(e.matrix.length, 6);
});
