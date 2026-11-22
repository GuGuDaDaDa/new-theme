/** Unit coverage for continuous segmented progress-bar mapping and sliding-window taper. */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeProgressSegments,
  mapScrollProgressToPosition,
} from '../../assets/js/components/gallery-progress.js';

/**
 * Assert two floating-point numbers are equal within epsilon.
 * @param {number} actual - Computed value.
 * @param {number} expected - Expected value.
 * @param {number} [eps] - Allowed tolerance.
 * @returns {void}
 */
function assertClose(actual, expected, eps = 1e-6) {
  assert.ok(
    Math.abs(actual - expected) <= eps,
    `Expected ${actual} to be within ${eps} of ${expected}`,
  );
}

test('mapScrollProgressToPosition interpolates uniform and variable-width snaps and clamps overscroll', () => {
  const uniform = [0, 0.25, 0.5, 0.75, 1];
  assertClose(mapScrollProgressToPosition(uniform, 0), 0);
  assertClose(mapScrollProgressToPosition(uniform, 0.25), 1);
  assertClose(mapScrollProgressToPosition(uniform, 0.375), 1.5);
  assertClose(mapScrollProgressToPosition(uniform, 1), 4);

  const variable = [0, 0.25, 1];
  assertClose(mapScrollProgressToPosition(variable, 0.125), 0.5);
  assertClose(mapScrollProgressToPosition(variable, 0.25), 1);
  assertClose(mapScrollProgressToPosition(variable, 0.625), 1.5);
  assertClose(mapScrollProgressToPosition(variable, 1), 2);

  // Overscroll clamping & degenerate inputs
  assertClose(mapScrollProgressToPosition(variable, -0.15), 0);
  assertClose(mapScrollProgressToPosition(variable, 1.25), 2);
  assertClose(mapScrollProgressToPosition(variable, Number.NaN), 0);
  assertClose(mapScrollProgressToPosition(variable, -Infinity), 0);
  assert.equal(mapScrollProgressToPosition([], 0.5), 0);
  assert.equal(mapScrollProgressToPosition([0], 0.5), 0);
  assertClose(mapScrollProgressToPosition([0, 0.5, 0.5, 1], 0.5), 1);
});

test('computeProgressSegments keeps all segments normal when total <= 7 and interpolates adjacent pairs', () => {
  for (const total of [2, 5, 7]) {
    for (const active of [0, Math.floor(total / 2), total - 1]) {
      const segments = computeProgressSegments(total, active);
      assert.equal(segments.length, total);
      assert.deepEqual(
        segments.map((s) => s.active),
        Array.from({ length: total }, (_, i) => i === active),
      );
      assert.ok(segments.every((s) => s.visible && s.opacity === 1));
      assert.ok(segments.every((s) => s.scale === 'normal'));
      assert.equal(segments[0].marginLeft, 0);
      assert.ok(segments.slice(1).every((s) => s.marginLeft === 5));
      assert.equal(segments[active].width, 28);
      assert.equal(segments[active].activeWeight, 1);
      assert.ok(
        segments.every(
          (s, i) => i === active || (s.width === 12 && s.activeWeight === 0),
        ),
      );
    }
  }

  // Fractional midpoint morphs adjacent pair symmetrically and conserves total width
  const mid = computeProgressSegments(5, 1.5);
  assertClose(mid[1].activeWeight, 0.5);
  assertClose(mid[2].activeWeight, 0.5);
  assertClose(mid[1].width, 20);
  assertClose(mid[2].width, 20);
  assertClose(
    mid.reduce((sum, s) => sum + s.width, 0),
    28 + 12 * 4,
  );
  assert.ok(mid.every((s) => s.opacity === 1 && s.visible));
});

test('computeProgressSegments applies two-tier far-end taper, zero-gap collapse, and exact total bar width when total > 7', () => {
  for (const total of [8, 10, 12, 20]) {
    // 1. Start position (pos = 0): first 7 visible, indices 5 and 6 taper cleanly, 7+ hidden
    const start = computeProgressSegments(total, 0);
    assert.equal(start.filter((s) => s.visible).length, 7);
    assert.equal(start[0].marginLeft, 0);
    assert.equal(start[0].width, 28);
    assert.equal(start[0].scale, 'normal');
    assertClose(start[5].width, 8);
    assertClose(start[5].opacity, 0.72);
    assert.equal(start[5].scale, 'mid');
    assertClose(start[6].width, 4);
    assertClose(start[6].opacity, 0.4);
    assert.equal(start[6].scale, 'edge');
    assert.ok(
      start
        .slice(7)
        .every(
          (s) =>
            !s.visible &&
            s.scale === 'hidden' &&
            s.width === 0 &&
            s.height === 0 &&
            s.opacity === 0 &&
            s.marginLeft === 0,
        ),
    );

    // 2. End position (pos = total - 1): last 7 visible, first visible has marginLeft === 0
    const end = computeProgressSegments(total, total - 1);
    const firstVisibleIndex = total - 7;
    assert.equal(end.filter((s) => s.visible).length, 7);
    assert.ok(
      end
        .slice(0, firstVisibleIndex)
        .every(
          (s) =>
            !s.visible &&
            s.width === 0 &&
            s.opacity === 0 &&
            s.marginLeft === 0,
        ),
    );
    assert.equal(end[firstVisibleIndex].marginLeft, 0);
    assertClose(end[firstVisibleIndex].width, 4);
    assertClose(end[firstVisibleIndex].opacity, 0.4);
    assert.equal(end[firstVisibleIndex].scale, 'edge');
    assertClose(end[firstVisibleIndex + 1].width, 8);
    assertClose(end[firstVisibleIndex + 1].opacity, 0.72);
    assert.equal(end[firstVisibleIndex + 1].scale, 'mid');
    assert.equal(end[total - 1].width, 28);
    assert.equal(end[total - 1].scale, 'normal');
  }

  // 3. Middle integer position for total = 12 (pos = 5 -> visible window [2..8])
  const mid12 = computeProgressSegments(12, 5);
  assert.deepEqual(
    mid12.filter((s) => s.visible).map((s) => s.index),
    [2, 3, 4, 5, 6, 7, 8],
  );
  assert.equal(mid12[2].marginLeft, 0);
  assertClose(mid12[2].width, 4);
  assert.equal(mid12[2].scale, 'edge');
  assertClose(mid12[3].width, 8);
  assert.equal(mid12[3].scale, 'mid');
  assertClose(mid12[4].width, 12);
  assertClose(mid12[5].width, 28);
  assertClose(mid12[6].width, 12);
  assertClose(mid12[7].width, 8);
  assert.equal(mid12[7].scale, 'mid');
  assertClose(mid12[8].width, 4);
  assert.equal(mid12[8].scale, 'edge');
  assert.ok(
    [0, 1, 9, 10, 11].every(
      (i) =>
        !mid12[i].visible &&
        mid12[i].width === 0 &&
        mid12[i].opacity === 0 &&
        mid12[i].marginLeft === 0,
    ),
  );

  // 4. Fractional midpoint for total = 10 (pos = 4.5) preserves exact total bar width (106px)
  const settled4 = computeProgressSegments(10, 4);
  const settledTotal = settled4.reduce(
    (sum, s) => sum + s.width + s.marginLeft,
    0,
  );
  assertClose(settledTotal, 106);

  const frac45 = computeProgressSegments(10, 4.5);
  assertClose(frac45[4].activeWeight, 0.5);
  assertClose(frac45[5].activeWeight, 0.5);
  assertClose(frac45[4].width, 20);
  assertClose(frac45[5].width, 20);
  assertClose(frac45[1].width, 2);
  assertClose(frac45[1].height, 2);
  assertClose(frac45[1].opacity, 0.2);
  assertClose(frac45[8].width, 2);
  assertClose(frac45[8].height, 2);
  assertClose(frac45[8].opacity, 0.2);
  assertClose(
    frac45.reduce((sum, s) => sum + s.width + s.marginLeft, 0),
    106,
  );
});

test('computeProgressSegments is first-order continuous across window slide thresholds', () => {
  for (const total of [8, 10]) {
    let prev = computeProgressSegments(total, 0);
    for (let step = 1; step <= (total - 1) * 20; step += 1) {
      const pos = step / 20;
      const curr = computeProgressSegments(total, pos);
      for (let i = 0; i < total; i += 1) {
        assert.ok(
          Math.abs(curr[i].width - prev[i].width) <= 1.0,
          `Width jump at total=${total}, pos=${pos}, index=${i}: ${prev[i].width} -> ${curr[i].width}`,
        );
        assert.ok(
          Math.abs(curr[i].opacity - prev[i].opacity) <= 0.1,
          `Opacity jump at total=${total}, pos=${pos}, index=${i}: ${prev[i].opacity} -> ${curr[i].opacity}`,
        );
        assert.ok(
          Math.abs(curr[i].marginLeft - prev[i].marginLeft) <= 0.5,
          `Margin jump at total=${total}, pos=${pos}, index=${i}: ${prev[i].marginLeft} -> ${curr[i].marginLeft}`,
        );
      }
      prev = curr;
    }
  }
});

test('computeProgressSegments clamps out-of-range positions and handles non-positive totals', () => {
  assert.deepEqual(computeProgressSegments(0, 0), []);
  assert.deepEqual(computeProgressSegments(-3, 0), []);

  const under = computeProgressSegments(5, -2);
  assert.equal(
    under.findIndex((s) => s.active),
    0,
  );
  assert.equal(under[0].width, 28);

  const over = computeProgressSegments(5, 99);
  assert.equal(
    over.findIndex((s) => s.active),
    4,
  );
  assert.equal(over[4].width, 28);

  const nanPos = computeProgressSegments(5, Number.NaN);
  assert.equal(nanPos[0].width, 28);
});
