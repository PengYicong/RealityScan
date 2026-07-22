// © 2026 Epic Games, Inc. RealityScan® is a trademark of Epic Games, Inc.
// This tool is provided under the RealityScan End User License Agreement:
// https://www.realityscan.com/eula

export const SEGMENT_COLORS = Object.freeze([
    "#e64b4b", "#2c8a4d", "#8b5cf6", "#e38b22",
    "#0f8fa8", "#d9469f", "#6f7f20", "#3b6edc",
]);

export function normalizeYaw(degrees) {
    return ((degrees + 180) % 360 + 360) % 360 - 180;
}

export function formatPlaybackTime(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) seconds = 0;
    const whole = Math.floor(seconds);
    const hours = Math.floor(whole / 3600);
    const minutes = Math.floor((whole % 3600) / 60);
    const secs = whole % 60;
    if (hours > 0) {
        return `${hours}:${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
    }
    return `${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function formatSegmentTime(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) seconds = 0;
    const totalHundredths = Math.round(seconds * 100);
    const hundredths = totalHundredths % 100;
    const totalSeconds = Math.floor(totalHundredths / 100);
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const secs = totalSeconds % 60;
    const fraction = String(hundredths).padStart(2, "0");
    if (hours > 0) {
        return `${hours}:${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${fraction}`;
    }
    return `${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${fraction}`;
}
