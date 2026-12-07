/**
 * Frontend synced LRC (line & Enhanced word-level <mm:ss.xx>) + plain Suno USLT lyrics parser.
 */

const LRC_LINE_TAG_RE = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
const LRC_WORD_TAG_RE = /<(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?>/g;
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

function parseEnhancedWords(rawBody, offsetMs) {
  LRC_WORD_TAG_RE.lastIndex = 0;
  const tags = [];
  let m;
  while ((m = LRC_WORD_TAG_RE.exec(rawBody)) !== null) {
    const sec = parseTimestampMatch(m[1], m[2], m[3]);
    if (sec !== null) {
      tags.push({
        startPos: m.index,
        endPos: m.index + m[0].length,
        sec: Math.max(0, sec + offsetMs / 1000),
      });
    }
  }
  if (tags.length === 0) return null;

  const words = [];
  for (let i = 0; i < tags.length; i += 1) {
    const cur = tags[i];
    const next = tags[i + 1] || null;
    const chunk = rawBody.slice(cur.endPos, next ? next.startPos : rawBody.length);
    const cleanText = chunk.trim();
    if (!cleanText) continue;

    let wordEnd = null;
    if (next) {
      const afterNext = rawBody.slice(next.endPos, tags[i + 2] ? tags[i + 2].startPos : rawBody.length);
      // If `next` tag is immediately closing this word (nothing or whitespace before the following tag)
      if (!afterNext.trim()) {
        wordEnd = Math.max(cur.sec + 0.04, next.sec);
      } else {
        wordEnd = Math.max(cur.sec + 0.04, next.sec);
      }
    } else {
      wordEnd = cur.sec + 0.45;
    }

    words.push({
      startSec: cur.sec,
      endSec: wordEnd,
      text: cleanText,
    });
  }

  return words.length > 0 ? words : null;
}

/**
 * Parse LRC timestamped lyrics (line or Enhanced word-level) or plain USLT lyrics into structured lines.
 * @param {string} rawText
 * @returns {{
 *   synced: boolean,
 *   hasWordTiming: boolean,
 *   offsetMs: number,
 *   lines: Array<{ timeSec: number | null, endSec: number | null, text: string, isSection: boolean, words: Array<{ startSec: number, endSec: number, text: string }> | null }>
 * }}
 */
export function parseLrcLyrics(rawText) {
  const src = String(rawText || "").replace(/\r\n?/g, "\n").trim();
  if (!src) {
    return { synced: false, hasWordTiming: false, offsetMs: 0, lines: [] };
  }

  const rawLines = src.split("\n");
  let offsetMs = 0;
  const timedEntries = [];
  let hasWordTiming = false;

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
      const rawBody = trimmed.replace(LRC_LINE_TAG_RE, "").trim();
      for (const baseSec of timestamps) {
        const lineShiftMs = Math.round((baseSec - timestamps[0]) * 1000);
        const words = parseEnhancedWords(rawBody, offsetMs + lineShiftMs);
        if (words) hasWordTiming = true;
        const plainText = words
          ? words.map((w) => w.text).join(" ")
          : rawBody.replace(LRC_WORD_TAG_RE, "").trim();
        const shifted = Math.max(0, baseSec + offsetMs / 1000);
        const endSec = words ? words[words.length - 1].endSec : null;
        timedEntries.push({
          timeSec: shifted,
          endSec,
          text: plainText,
          isSection: SECTION_HEADER_RE.test(plainText),
          words,
        });
      }
    }
  }

  if (timedEntries.length > 0) {
    timedEntries.sort((a, b) => a.timeSec - b.timeSec);
    // Fill missing line endSec from next line start where reasonable
    for (let i = 0; i < timedEntries.length; i += 1) {
      if (timedEntries[i].endSec == null) {
        const nextT = timedEntries[i + 1]?.timeSec;
        timedEntries[i].endSec =
          typeof nextT === "number" ? nextT : timedEntries[i].timeSec + 4.0;
      }
    }
    return { synced: true, hasWordTiming, offsetMs, lines: timedEntries };
  }

  const plainLines = rawLines.map((rawLine) => {
    const text = rawLine.trim();
    return {
      timeSec: null,
      endSec: null,
      text,
      isSection: Boolean(text) && SECTION_HEADER_RE.test(text),
      words: null,
    };
  });

  return { synced: false, hasWordTiming: false, offsetMs: 0, lines: plainLines };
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

  const target = t + 0.08;
  let lo = 0;
  let hi = lines.length - 1;
  let best = -1;

  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const item = lines[mid];
    if (item == null || typeof item.timeSec !== "number") {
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

/**
 * Find the active word index & whether a word is currently mid-syllable/sung.
 * @param {Array<{ startSec: number, endSec: number, text: string }> | null} words
 * @param {number} currentTimeSec
 * @returns {{ wordIdx: number, isSingingNow: boolean, progress: number }}
 */
export function findActiveWordState(words, currentTimeSec) {
  if (!Array.isArray(words) || words.length === 0) {
    return { wordIdx: -1, isSingingNow: false, progress: 0 };
  }
  const t = Number(currentTimeSec);
  if (!Number.isFinite(t) || t < 0) {
    return { wordIdx: -1, isSingingNow: false, progress: 0 };
  }
  const target = t + 0.09;
  let best = -1;
  for (let i = 0; i < words.length; i += 1) {
    if (words[i].startSec <= target) {
      best = i;
    } else {
      break;
    }
  }
  if (best < 0) {
    return { wordIdx: -1, isSingingNow: false, progress: 0 };
  }
  const w = words[best];
  const nextWord = words[best + 1] || null;
  const holdUntil = nextWord
    ? Math.max(w.endSec + 0.16, nextWord.startSec - 0.03)
    : w.endSec + 0.38;
  const dur = Math.max(0.08, holdUntil - w.startSec);
  const progress = Math.max(0, Math.min(1, (target - w.startSec) / dur));
  const isSingingNow = target <= holdUntil;
  return { wordIdx: best, isSingingNow, progress };
}
