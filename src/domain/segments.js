// © 2026 Epic Games, Inc. RealityScan® is a trademark of Epic Games, Inc.
// This tool is provided under the RealityScan End User License Agreement:
// https://www.realityscan.com/eula

export const SEGMENT_TIME_EPSILON = 0.005;

export function segmentEncloses(a, b) {
    return a.start <= b.start + SEGMENT_TIME_EPSILON
        && a.end >= b.end - SEGMENT_TIME_EPSILON;
}

export function validateCompletedSegment(candidate, state) {
    if (!candidate || !Number.isFinite(candidate.start)
        || !Number.isFinite(candidate.end)) {
        return "Segment start and end times must be finite numbers.";
    }
    if (candidate.end + SEGMENT_TIME_EPSILON < candidate.start) {
        return "End time cannot come before start time. Seek forward and mark the end again.";
    }

    for (const other of state.segments) {
        if (other.id === candidate.id || other.end == null) continue;
        if (segmentEncloses(candidate, other) || segmentEncloses(other, candidate)) {
            const otherNumber = state.segments.indexOf(other) + 1;
            return `This would nest one segment inside Segment ${otherNumber}. ` +
                "Partial overlaps are allowed, but enclosed or duplicate segments are not.";
        }
    }
    return null;
}
