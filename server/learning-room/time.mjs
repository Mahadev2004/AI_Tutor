/**
 * Clock times for video lessons: "m:ss" / "mm:ss" / "h:mm:ss" <-> seconds.
 * Pure; shared by the ingest script, the page and Cly's timestamp chips.
 */
const CLOCK = /^(?:(\d{1,2}):)?(\d{1,3}):(\d{2}(?:\.\d+)?)$/;
/** "08:14" -> 494, "1:02:03" -> 3723. Null for anything else. */
export function parseClockToSeconds(value) {
    const match = CLOCK.exec(value.trim());
    if (!match)
        return null;
    const hours = match[1] ? Number(match[1]) : 0;
    const minutes = Number(match[2]);
    const secs = Number(match[3]);
    if (secs >= 60)
        return null;
    if (match[1] && minutes >= 60)
        return null;
    return hours * 3600 + minutes * 60 + secs;
}
/** 494 -> "8:14", 3723 -> "1:02:03". Fractions are dropped. */
export function formatSecondsAsClock(totalSeconds) {
    const whole = Math.max(0, Math.floor(totalSeconds));
    const hours = Math.floor(whole / 3600);
    const minutes = Math.floor((whole % 3600) / 60);
    const secs = whole % 60;
    const ss = String(secs).padStart(2, '0');
    if (hours > 0)
        return `${hours}:${String(minutes).padStart(2, '0')}:${ss}`;
    return `${minutes}:${ss}`;
}
/**
 * The start of the transcript line a moment belongs to: the last line that
 * starts at or before it. A moment before the first line snaps to the first
 * line. Null when the moment is outside the video.
 */
export function snapToLineStart(seconds, lines, durationSec) {
    if (!Number.isFinite(seconds) || seconds < 0 || seconds > durationSec + 1)
        return null;
    if (lines.length === 0)
        return Math.min(seconds, durationSec);
    let low = 0;
    let high = lines.length - 1;
    let found = 0;
    while (low <= high) {
        const mid = (low + high) >> 1;
        if (lines[mid].startSec <= seconds) {
            found = mid;
            low = mid + 1;
        }
        else {
            high = mid - 1;
        }
    }
    return lines[found].startSec;
}
/** The index of the item whose [startSec, endSec) contains a moment, or -1. */
export function indexAtTime(seconds, items) {
    for (let index = 0; index < items.length; index += 1) {
        const item = items[index];
        if (seconds >= item.startSec && seconds < item.endSec)
            return index;
    }
    if (items.length > 0 && seconds >= items[items.length - 1].endSec)
        return items.length - 1;
    return -1;
}
