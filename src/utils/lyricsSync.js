/**
 * Frontend synced LRC & plain Suno USLT lyrics parser.
 */

const LRC_LINE_TAG_RE = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
const LRC_META_TAG_RE = /^\[(ti|ar|al|au|by|re|ve|length|id|la):(.*)\]$/i;
const LRC_OFFSET_RE = /^\[offset:([+-]?\d+)\]$/i;
const SECTION_HEADER_RE = /^\[[^\]]+\]$/;

function parseTimestampMatch(minsStr, secsStr, fracStr) {
  const mins = Number(minsStr);
  const secs = Number(secsStr);
  if (!Number.isFinite(mins) || !Number.isFinite(secs)) return null;
  let fracSec = 0;
  if (fracStr) {
    if (fracStr.length === 1) fracSec = Number(fracStr) / 10;
    else if (fracStr.length === 2) fracSec = Number(fracStr) / 100;
    else fracSec = Number(fracStr) / 1000;
  }
  const total = mins * 60 + secs + (Number.isFinite(fracSec) ? fracSec : 0);
  return Number.isFinite(total) && total >= 0 ? total : null;
}

/**
 * Parse LRC timestamped lyrics or plain USLT lyrics into structured lines.
 * @param {string} rawText
 * @returns {{ synced: boolean, offsetMs: number, lines: Array<{ timeSec: number | null, text: string, isSection: boolean }> }}
 */
export function parseLrcLyrics(rawText) {
  const src = String(rawText || "").replace(/\r\n?/g, "\n").trim();
  if (!src) {
    return { synced: false, offsetMs: 0, lines: [] };
  }

  const rawLines = src.split("\n");
  let offsetMs = 0;
  const timedEntries = [];

  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    const offsetMatch = trimmed.match(LRC_OFFSET_RE);
    if (offsetMatch) {
      const parsedOff = Number(offsetMatch[1]);
      if (Number.isFinite(parsedOff)) offsetMs = parsedOff;
      continue;
    }

    if (LRC_META_TAG_RE.test(trimmed)) {
      continue;
    }

    LRC_LINE_TAG_RE.lastIndex = 0;
    const timestamps = [];
    let m;
    while ((m = LRC_LINE_TAG_RE.exec(trimmed)) !== null) {
      const t = parseTimestampMatch(m[1], m[2], m[3]);
      if (t !== null) timestamps.push(t);
    }

    if (timestamps.length > 0) {
      const lyricText = trimmed.replace(LRC_LINE_TAG_RE, "").trim();
      for (const baseSec of timestamps) {
        const shifted = Math.max(0, baseSec + offsetMs / 1000);
        timedEntries.push({
          timeSec: shifted,
          text: lyricText,
          isSection: SECTION_HEADER_RE.test(lyricText),
        });
      }
    }
  }

  if (timedEntries.length > 0) {
    timedEntries.sort((a, b) => a.timeSec - b.timeSec);
    return { synced: true, offsetMs, lines: timedEntries };
  }

  const plainLines = rawLines.map((rawLine) => {
    const text = rawLine.trim();
    return {
      timeSec: null,
      text,
      isSection: Boolean(text) && SECTION_HEADER_RE.test(text),
    };
  });

  return { synced: false, offsetMs: 0, lines: plainLines };
}

/**
 * Find the active synced lyric index for a playback position (in seconds).
 * @param {Array<{ timeSec: number | null }>} lines
 * @param {number} currentTimeSec
 * @returns {number}
 */
export function findActiveLyricIndex(lines, currentTimeSec) {
  if (!Array.isArray(lines) || lines.length === 0) return -1;
  const t = Number(currentTimeSec);
  if (!Number.isFinite(t) || t < 0) return -1;

  const target = t + 0.05;
  let lo = 0;
  let hi = lines.length - 1;
  let best = -1;

  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const item = lines[mid];
    if (item == null || typeof item.timeSec !== "number") {
      // Fall back to linear scan if unsorted/non-uniform nulls appear
      best = -1;
      for (let i = 0; i < lines.length; i += 1) {
        const ts = lines[i]?.timeSec;
        if (typeof ts === "number" && ts <= target) best = i;
      }
      return best;
    }
    if (item.timeSec <= target) {
      best = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return best;
}
