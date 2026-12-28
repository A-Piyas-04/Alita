import assert from "node:assert/strict";
import { test } from "node:test";
import { tokens } from "./dist/index.js";

const lum = (hex) => {
  const c = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const contrast = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};

test("both themes define the same colours", () => {
  assert.deepEqual(Object.keys(tokens.color.dark), Object.keys(tokens.color.light));
});

for (const mode of ["dark", "light"]) {
  test(`${mode}: text is readable on every surface`, () => {
    const c = tokens.color[mode];
    for (const bg of [c.bg, c.surface, c.surfaceRaised, c.well])
      for (const fg of [c.text, c.textMuted, c.textFaint, c.accent, c.danger, c.warning, c.success])
        assert.ok(contrast(fg, bg) >= 4.5, `${fg} on ${bg}: ${contrast(fg, bg).toFixed(2)}`);
    assert.ok(contrast(c.onAccent, c.accent) >= 4.5);
    for (const [fg, bg] of [
      [c.accent, c.accentSoft],
      [c.danger, c.dangerSoft],
      [c.warning, c.warningSoft],
      [c.success, c.successSoft],
    ])
      assert.ok(contrast(fg, bg) >= 4.5, `${fg} on ${bg}: ${contrast(fg, bg).toFixed(2)}`);
  });
}
