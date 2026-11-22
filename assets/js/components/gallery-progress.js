/** Pure continuous progress computation and DOM reuse for segmented gallery progress bars. */

const ACTIVE_WIDTH = 28;
const NORMAL_WIDTH = 12;
const MID_WIDTH = 8;
const EDGE_WIDTH = 4;
const SEGMENT_HEIGHT = 4;
const SEGMENT_GAP = 5;
const MID_OPACITY = 0.72;
const EDGE_OPACITY = 0.4;
const SNAP_EPSILON = 1e-4;

/**
 * @typedef {object} ProgressSegment
 * @property {number} index - Original 0-based snap/slide index.
 * @property {boolean} active - Whether this segment is the closest primary snap/slide.
 * @property {number} activeWeight - Continuous activation weight in [0, 1].
 * @property {number} width - Rendered pixel width.
 * @property {number} height - Rendered pixel height.
 * @property {number} marginLeft - Left gap in pixels (collapses to 0 at hidden boundaries).
 * @property {number} opacity - Rendered opacity in [0, 1].
 * @property {number} visibility - Normalized edge emergence factor in [0, 1].
 * @property {boolean} visible - Whether this segment occupies visible space.
 * @property {'normal'|'mid'|'edge'|'hidden'} scale - Discrete tier label for inspection.
 */

/**
 * Linearly interpolate between two numbers.
 * @param {number} a - Start value.
 * @param {number} b - End value.
 * @param {number} t - Interpolation factor in [0, 1].
 * @returns {number} Interpolated number.
 */
function lerp(a, b, t) {
  return a + (b - a) * t;
}

/**
 * Map a normalized carousel scroll progress onto a continuous 0-based snap position.
 * Values beyond the first or last snap are clamped cleanly to [0, snaps.length - 1].
 * @param {number[]} snaps - Ordered Embla snap positions from scrollSnapList().
 * @param {number} scrollProgress - Normalized scroll progress from scrollProgress().
 * @returns {number} Continuous 0-based snap position in [0, Math.max(0, snaps.length - 1)].
 */
export function mapScrollProgressToPosition(snaps, scrollProgress) {
  if (!Array.isArray(snaps) || snaps.length <= 1) return 0;
  const lastIndex = snaps.length - 1;
  const first = snaps[0];
  const last = snaps[lastIndex];
  if (!Number.isFinite(scrollProgress) || scrollProgress <= first) return 0;
  if (scrollProgress >= last) return lastIndex;

  for (let i = 0; i < lastIndex; i += 1) {
    if (scrollProgress <= snaps[i + 1]) {
      const span = snaps[i + 1] - snaps[i];
      return span <= 0 ? i : i + (scrollProgress - snaps[i]) / span;
    }
  }
  return lastIndex;
}

/**
 * Sample the continuous two-tier far-end taper curve for one side of the sliding window.
 * @param {number} distance - Signed distance inward from the window boundary.
 * @param {number} overflow - How far the window has overflowed past this boundary in [0, 1].
 * @returns {{width: number, opacity: number, visibility: number}} Base dimensions before active boost.
 */
function sampleSideTaper(distance, overflow) {
  if (overflow <= 0) {
    return { width: NORMAL_WIDTH, opacity: 1, visibility: 1 };
  }

  let target;
  if (distance <= -1) {
    target = { width: 0, opacity: 0, visibility: 0 };
  } else if (distance <= 0) {
    const t = distance + 1;
    target = {
      width: EDGE_WIDTH * t,
      opacity: EDGE_OPACITY * t,
      visibility: t,
    };
  } else if (distance <= 1) {
    const t = distance;
    target = {
      width: lerp(EDGE_WIDTH, MID_WIDTH, t),
      opacity: lerp(EDGE_OPACITY, MID_OPACITY, t),
      visibility: 1,
    };
  } else if (distance <= 2) {
    const t = distance - 1;
    target = {
      width: lerp(MID_WIDTH, NORMAL_WIDTH, t),
      opacity: lerp(MID_OPACITY, 1, t),
      visibility: 1,
    };
  } else {
    target = { width: NORMAL_WIDTH, opacity: 1, visibility: 1 };
  }

  if (overflow >= 1) return target;
  return {
    width: lerp(NORMAL_WIDTH, target.width, overflow),
    opacity: lerp(1, target.opacity, overflow),
    visibility: lerp(1, target.visibility, overflow),
  };
}

/**
 * Compute continuous progress segment descriptors for a total count and floating position.
 * When `total > maxVisible`, overflowing ends smoothly taper through two tiers down to 0px / 0 opacity.
 * @param {number} total - Total number of snaps or images.
 * @param {number} position - Continuous 0-based position in [0, total - 1].
 * @param {number} [maxVisible] - Maximum visible segments in the sliding window (default 7).
 * @returns {ProgressSegment[]} Ordered segment descriptors for all `total` segments.
 */
export function computeProgressSegments(total, position, maxVisible = 7) {
  if (!Number.isInteger(total) || total <= 0) return [];
  const limit = Math.max(1, Math.trunc(maxVisible));
  const rawPos = Number.isFinite(position)
    ? Math.min(Math.max(0, position), total - 1)
    : 0;
  const nearest = Math.round(rawPos);
  const pos = Math.abs(rawPos - nearest) < SNAP_EPSILON ? nearest : rawPos;
  const primaryIndex = Math.min(Math.max(0, Math.round(pos)), total - 1);

  if (total <= limit) {
    return Array.from({ length: total }, (_, index) => {
      const activeWeight = Math.max(0, 1 - Math.abs(index - pos));
      return {
        index,
        active: index === primaryIndex,
        activeWeight,
        width: NORMAL_WIDTH + (ACTIVE_WIDTH - NORMAL_WIDTH) * activeWeight,
        height: SEGMENT_HEIGHT,
        marginLeft: index === 0 ? 0 : SEGMENT_GAP,
        opacity: 1,
        visibility: 1,
        visible: true,
        scale: 'normal',
      };
    });
  }

  const half = (limit - 1) / 2;
  const maxStart = total - limit;
  const start = Math.min(Math.max(0, pos - half), maxStart);
  const end = start + limit - 1;
  const leftOverflow = Math.min(1, start);
  const rightOverflow = Math.min(1, total - 1 - end);

  const segments = Array.from({ length: total }, (_, index) => {
    const activeWeight = Math.max(0, 1 - Math.abs(index - pos));
    const left = sampleSideTaper(index - start, leftOverflow);
    const right = sampleSideTaper(end - index, rightOverflow);
    const baseWidth = Math.min(left.width, right.width);
    const baseOpacity = Math.min(left.opacity, right.opacity);
    const visibility = Math.min(left.visibility, right.visibility);
    const width = baseWidth + (ACTIVE_WIDTH - NORMAL_WIDTH) * activeWeight;
    const opacity = Math.min(1, Math.max(baseOpacity, activeWeight));
    const effectiveVisibility = Math.min(1, Math.max(visibility, activeWeight));
    const visible = width > SNAP_EPSILON && opacity > SNAP_EPSILON;
    const finalWidth = visible ? width : 0;
    const finalOpacity = visible ? opacity : 0;
    const finalVisibility = visible ? effectiveVisibility : 0;
    const height = visible ? Math.min(SEGMENT_HEIGHT, finalWidth) : 0;

    let scale;
    if (!visible) {
      scale = 'hidden';
    } else if (activeWeight > 0 || baseWidth >= NORMAL_WIDTH - 0.5) {
      scale = 'normal';
    } else if (baseWidth <= EDGE_WIDTH + 0.5) {
      scale = 'edge';
    } else {
      scale = 'mid';
    }

    return {
      index,
      active: index === primaryIndex,
      activeWeight,
      width: finalWidth,
      height,
      marginLeft: 0,
      opacity: finalOpacity,
      visibility: finalVisibility,
      visible,
      scale,
    };
  });

  for (let index = 1; index < segments.length; index += 1) {
    segments[index].marginLeft =
      SEGMENT_GAP *
      Math.min(segments[index - 1].visibility, segments[index].visibility);
  }

  return segments;
}

/**
 * Render or update continuous progress segments in place without rebuilding unchanged DOM nodes.
 * @param {HTMLElement} container - Progress bar container (`[data-gallery-progress]` or `[data-lightbox-progress]`).
 * @param {number} total - Total number of snaps or slides.
 * @param {number} position - Continuous 0-based position in [0, total - 1].
 * @param {number} [maxVisible] - Maximum visible segments (default 7).
 * @returns {void}
 */
export function renderProgressBar(container, total, position, maxVisible = 7) {
  if (total <= 1) {
    container.hidden = true;
    container.replaceChildren();
    return;
  }

  const segments = computeProgressSegments(total, position, maxVisible);
  if (container.children.length !== segments.length) {
    const doc = container.ownerDocument;
    const nodes = segments.map((segment) => {
      const span = doc.createElement('span');
      span.className = 'gallery-progress-segment';
      span.dataset.index = String(segment.index);
      return span;
    });
    container.replaceChildren(...nodes);
  }

  for (let i = 0; i < segments.length; i += 1) {
    const segment = segments[i];
    const span = container.children[i];
    span.dataset.index = String(segment.index);
    span.classList.toggle('is-active', segment.active);
    if (segment.active) {
      span.dataset.active = '';
    } else {
      span.removeAttribute('data-active');
    }
    span.classList.toggle('is-edge', segment.scale === 'edge');
    span.dataset.scale = segment.scale;
    span.dataset.visible = segment.visible ? 'true' : 'false';
    span.style.width = `${+segment.width.toFixed(2)}px`;
    span.style.height = `${+segment.height.toFixed(2)}px`;
    span.style.marginLeft = `${+segment.marginLeft.toFixed(2)}px`;
    span.style.opacity = String(+segment.opacity.toFixed(3));
    span.style.setProperty(
      '--progress-active-pct',
      `${+(segment.activeWeight * 100).toFixed(2)}%`,
    );
  }

  container.hidden = false;
}
