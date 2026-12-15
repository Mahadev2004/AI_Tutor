/**
 * Joining the transcription windows of a video into one timed transcript.
 *
 * Gemini reads a YouTube video in short clips (`videoMetadata` offsets). Asked
 * for times relative to the clip, as MM:SS, it agrees with itself across
 * overlapping clips to about a second; asked for absolute times it stretched a
 * 60 s clip over 100 s (measured 9 Nov 2026). So each window reports relative
 * times, and this module adds the offset, cuts each overlap at its midpoint,
 * drops what is left over twice, and measures how well the overlaps agreed:
 * the timing quality score stored with the lesson.
 */
const SPARSE_SHARE = 0.4;
/**
 * A clip can be fine overall and still leave a hole: one line of a handful of
 * words, then nothing for 25-75 s (found 5 Dec 2026 in 54 places across 206
 * videos on gemini-3.8-flash). Checked against a second reading and the next
 * clip, the one examined was a jump in the clip's times, not silence: what
 * came after the hole ran 37 s late, so the clip's last 37 s fell past the
 * stitch and were lost. A stretch of 25 s or more holding under a quarter of
 * the video's typical words for that time is THIN; a teacher writing in
 * silence for that long is flagged too, and a second reading then keeps it.
 */
const THIN_GAP_SEC = 25;
const THIN_SHARE = 0.25;
const MISPLACED_MIN_WORDS = 6;
const MISPLACED_SIMILARITY = 0.85;
const MISPLACED_DISTANCE_SEC = 30;
/**
 * A teacher repeats sentences on purpose ("what is the effect on time?" came
 * up a dozen times in the pilot video). A clip that lost its place is
 * different: a run of lines that another clip has in the same order, shifted
 * by the same amount. So: four lines whose shifts agree within 5 s, all
 * within 45 s of each other.
 */
const MISPLACED_MIN_LINES = 4;
const MISPLACED_SHIFT_TOLERANCE_SEC = 5;
const MISPLACED_RUN_SPAN_SEC = 45;
/**
 * Clips a model got wrong, before they are stitched in (measured 9 Nov 2026
 * on gemini-3.5-flash-lite: one 90 s clip came back with 5 lines where its
 * neighbours had 20 to 40, and the next repeated the previous clip's
 * sentences 80 s late). Two signs:
 * - SPARSE: far fewer words a minute than the video's typical clip;
 * - MISPLACED: a run of sentences (six words or more each) that another clip
 *   has in the same order, shifted by the same 30 s or more. Scattered
 *   repeats are just a teacher repeating themselves.
 * - THIN: a clip that is not sparse overall but passes over a stretch of
 *   25 s or more (see THIN_GAP_SEC); `gaps` says where.
 * The overlap agreement cannot see any of them: it only measures lines that match.
 */
export function assessWindowTranscriptions(transcriptions) {
    const flags = [];
    const rates = transcriptions.map((t) => {
        const minutes = Math.max(1 / 60, (t.window.endSec - t.window.startSec) / 60);
        return t.speech.reduce((sum, line) => sum + tokens(line.spoken).length, 0) / minutes;
    });
    const sorted = [...rates].sort((a, b) => a - b);
    const typical = sorted.length ? sorted[sorted.length >> 1] : 0;
    transcriptions.forEach((t, index) => {
        const length = t.window.endSec - t.window.startSec;
        if (typical > 0 && length >= 45 && rates[index] < typical * SPARSE_SHARE) {
            flags.push({
                index: t.window.index,
                startSec: t.window.startSec,
                endSec: t.window.endSec,
                reason: 'SPARSE',
                detail: `${Math.round(rates[index])} words a minute against a typical ${Math.round(typical)}`,
            });
            return;
        }
        const gaps = typical > 0 ? thinGaps(t, typical / 60, index === transcriptions.length - 1) : [];
        if (gaps.length) {
            flags.push({
                index: t.window.index,
                startSec: t.window.startSec,
                endSec: t.window.endSec,
                reason: 'THIN',
                detail: gaps.map((gap) => `${Math.round(gap.endSec - gap.startSec)}s from ${Math.round(gap.startSec)}s with ${gap.words} words`).join('; '),
                gaps: gaps.map(({ startSec, endSec }) => ({ startSec, endSec })),
            });
        }
    });
    const lines = transcriptions.flatMap((t) => t.speech
        .filter((line) => tokens(line.spoken).length >= MISPLACED_MIN_WORDS)
        .map((line) => ({ window: t.window, absSec: t.window.startSec + line.relSec, spoken: line.spoken })));
    const repeats = new Map();
    for (let a = 0; a < lines.length; a += 1) {
        for (let b = a + 1; b < lines.length; b += 1) {
            const left = lines[a];
            const right = lines[b];
            if (left.window.index === right.window.index)
                continue;
            if (Math.abs(left.absSec - right.absSec) <= MISPLACED_DISTANCE_SEC)
                continue;
            if (lineSimilarity(left.spoken, right.spoken) < MISPLACED_SIMILARITY)
                continue;
            const suspect = left.window.startSec > right.window.startSec ? left : right;
            const other = suspect === left ? right : left;
            const key = `${suspect.window.index}:${other.window.index}`;
            const entry = repeats.get(key) ?? { suspect: suspect.window.index, items: [] };
            entry.items.push({
                suspectSec: suspect.absSec,
                shift: suspect.absSec - other.absSec,
                example: `"${suspect.spoken.slice(0, 60)}" at ${Math.round(suspect.absSec)}s, also at ${Math.round(other.absSec)}s`,
            });
            repeats.set(key, entry);
        }
    }
    const misplaced = new Map();
    for (const { suspect, items } of repeats.values()) {
        if (misplaced.has(suspect))
            continue;
        // The largest group of repeats that share one shift and sit close together.
        for (const anchor of items) {
            const run = items.filter((item) => Math.abs(item.shift - anchor.shift) <= MISPLACED_SHIFT_TOLERANCE_SEC &&
                item.suspectSec >= anchor.suspectSec &&
                item.suspectSec - anchor.suspectSec <= MISPLACED_RUN_SPAN_SEC);
            if (run.length >= MISPLACED_MIN_LINES) {
                misplaced.set(suspect, `${run.length} sentences in a row another clip has ${Math.round(Math.abs(anchor.shift))}s away, such as ${anchor.example}`);
                break;
            }
        }
    }
    for (const t of transcriptions) {
        const detail = misplaced.get(t.window.index);
        if (detail)
            flags.push({ index: t.window.index, startSec: t.window.startSec, endSec: t.window.endSec, reason: 'MISPLACED', detail });
    }
    return flags.sort((a, b) => a.index - b.index || a.reason.localeCompare(b.reason));
}
/**
 * The stretches of a clip from one line's start to the next (or from the clip's
 * start to its first line, or its last line to its end) that last THIN_GAP_SEC
 * or more and hold under THIN_SHARE of the words the video's typical clip says
 * in that time. Silence before a video's first line and after its last is
 * left alone: intros and outros are often music.
 */
function thinGaps(t, typicalWordsPerSec, isLast) {
    const length = t.window.endSec - t.window.startSec;
    const lines = [...t.speech].sort((a, b) => a.relSec - b.relSec);
    const marks = [];
    if (t.window.startSec > 0)
        marks.push({ relSec: 0, words: 0 });
    for (const line of lines)
        marks.push({ relSec: Math.max(0, line.relSec), words: tokens(line.spoken).length });
    const gaps = [];
    marks.forEach((mark, i) => {
        if (i + 1 === marks.length && isLast)
            return;
        const next = i + 1 < marks.length ? marks[i + 1].relSec : length;
        const span = next - mark.relSec;
        if (span >= THIN_GAP_SEC && mark.words < typicalWordsPerSec * span * THIN_SHARE) {
            gaps.push({ startSec: t.window.startSec + mark.relSec, endSec: t.window.startSec + next, words: mark.words });
        }
    });
    return gaps;
}
/** Windows of `windowSec`, each starting `overlapSec` before the previous one ends. */
export function planVideoWindows(durationSec, windowSec, overlapSec) {
    if (!(durationSec > 0))
        throw new Error('A video needs a positive duration.');
    if (!(windowSec > overlapSec) || overlapSec < 0)
        throw new Error('A window must be longer than its overlap.');
    const windows = [];
    let start = 0;
    for (;;) {
        const end = Math.min(start + windowSec, durationSec);
        windows.push({ index: windows.length, startSec: start, endSec: end });
        if (end >= durationSec)
            break;
        start = end - overlapSec;
    }
    return windows;
}
function tokens(text) {
    return text
        .toLowerCase()
        .normalize('NFKD')
        .replace(/[^\p{L}\p{N}\s]/gu, ' ')
        .split(/\s+/)
        .filter(Boolean);
}
/**
 * How much two lines say the same thing: the share of the shorter line's
 * words found in the other. 1 for a fragment of a longer line.
 */
export function lineSimilarity(a, b) {
    const left = tokens(a);
    const right = tokens(b);
    if (left.length === 0 || right.length === 0)
        return 0;
    const rightCounts = new Map();
    for (const word of right)
        rightCounts.set(word, (rightCounts.get(word) ?? 0) + 1);
    let shared = 0;
    for (const word of left) {
        const count = rightCounts.get(word) ?? 0;
        if (count > 0) {
            shared += 1;
            rightCounts.set(word, count - 1);
        }
    }
    return shared / Math.min(left.length, right.length);
}
const MATCH_SIMILARITY = 0.6;
const MATCH_MIN_WORDS = 3;
const DUPLICATE_WINDOW_SEC = 4;
const BOARD_DUPLICATE_WINDOW_SEC = 15;
const LINE_MAX_SEC = 30;
const LAST_LINE_SEC = 10;
function median(values) {
    if (values.length === 0)
        return null;
    const sorted = [...values].sort((a, b) => a - b);
    const mid = sorted.length >> 1;
    return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}
function round1(value) {
    return Math.round(value * 10) / 10;
}
function absolute(transcription, items) {
    const length = transcription.window.endSec - transcription.window.startSec;
    return items
        // A time outside the clip is the model guessing, not reading: drop it.
        .filter((item) => Number.isFinite(item.relSec) && item.relSec >= 0 && item.relSec <= length + 1)
        .map((item) => ({
        ...item,
        absSec: Math.min(transcription.window.startSec + item.relSec, transcription.window.endSec),
        windowIndex: transcription.window.index,
    }));
}
/** Lines both sides of an overlap heard, and how far apart their times were. */
function overlapDeltas(left, right, from, to) {
    const deltas = [];
    const used = new Set();
    for (const line of left) {
        if (line.absSec < from || line.absSec > to)
            continue;
        if (tokens(line.spoken).length < MATCH_MIN_WORDS)
            continue;
        let best = -1;
        let bestScore = 0;
        right.forEach((candidate, index) => {
            if (used.has(index) || candidate.absSec < from - 5 || candidate.absSec > to + 5)
                return;
            if (tokens(candidate.spoken).length < MATCH_MIN_WORDS)
                return;
            const score = lineSimilarity(line.spoken, candidate.spoken);
            if (score > bestScore) {
                bestScore = score;
                best = index;
            }
        });
        if (best >= 0 && bestScore >= MATCH_SIMILARITY) {
            used.add(best);
            deltas.push(Math.abs(line.absSec - right[best].absSec));
        }
    }
    return deltas;
}
/**
 * One transcript from overlapping windows. Each overlap is cut at its
 * midpoint (the earlier window keeps what starts before it, the later one the
 * rest), so the half-heard sentences at every clip's edges fall away; a line
 * kept by both sides of a cut is kept once.
 */
export function stitchWindowTranscriptions(transcriptions, durationSec) {
    const ordered = [...transcriptions].sort((a, b) => a.window.startSec - b.window.startSec);
    const speech = ordered.map((t) => absolute(t, t.speech).sort((a, b) => a.absSec - b.absSec));
    const board = ordered.map((t) => absolute(t, t.board).sort((a, b) => a.absSec - b.absSec));
    const deltas = [];
    const keptSpeech = [];
    const keptBoard = [];
    for (let index = 0; index < ordered.length; index += 1) {
        const window = ordered[index].window;
        const previous = ordered[index - 1]?.window;
        const next = ordered[index + 1]?.window;
        const lowerCut = previous ? (window.startSec + previous.endSec) / 2 : -Infinity;
        const upperCut = next ? (next.startSec + window.endSec) / 2 : Infinity;
        if (next)
            deltas.push(...overlapDeltas(speech[index], speech[index + 1], next.startSec, window.endSec));
        for (const line of speech[index]) {
            if (line.absSec < lowerCut || line.absSec >= upperCut)
                continue;
            const duplicate = keptSpeech.some((kept) => kept.windowIndex !== line.windowIndex &&
                Math.abs(kept.absSec - line.absSec) <= DUPLICATE_WINDOW_SEC &&
                lineSimilarity(kept.spoken, line.spoken) >= MATCH_SIMILARITY);
            if (!duplicate)
                keptSpeech.push(line);
        }
        for (const item of board[index]) {
            if (item.absSec < lowerCut || item.absSec >= upperCut)
                continue;
            const duplicate = keptBoard.some((kept) => Math.abs(kept.absSec - item.absSec) <= BOARD_DUPLICATE_WINDOW_SEC &&
                (kept.latex.trim() !== ''
                    ? kept.latex.replace(/\s+/g, '') === item.latex.replace(/\s+/g, '')
                    : lineSimilarity(kept.description, item.description) >= 0.8));
            if (!duplicate)
                keptBoard.push(item);
        }
    }
    keptSpeech.sort((a, b) => a.absSec - b.absSec);
    keptBoard.sort((a, b) => a.absSec - b.absSec);
    const lines = keptSpeech.map((line, index) => {
        const nextStart = keptSpeech[index + 1]?.absSec;
        const startSec = round1(line.absSec);
        const endSec = round1(nextStart !== undefined
            ? Math.min(nextStart, line.absSec + LINE_MAX_SEC)
            : Math.min(line.absSec + LAST_LINE_SEC, durationSec));
        const stitched = { startSec, endSec: Math.max(endSec, startSec), spoken: line.spoken.trim() };
        const english = line.english?.trim();
        if (english && english !== stitched.spoken)
            stitched.english = english;
        return stitched;
    });
    return {
        lines,
        board: keptBoard.map((item) => ({ atSec: round1(item.absSec), latex: item.latex.trim(), description: item.description.trim() })),
        agreement: {
            matchedLines: deltas.length,
            medianDeltaSec: deltas.length ? round1(median(deltas)) : null,
            worstDeltaSec: deltas.length ? round1(Math.max(...deltas)) : null,
        },
    };
}
