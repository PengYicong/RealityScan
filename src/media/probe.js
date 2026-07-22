// © 2026 Epic Games, Inc. RealityScan® is a trademark of Epic Games, Inc.
// This tool is provided under the RealityScan End User License Agreement:
// https://www.realityscan.com/eula

const COMMON_FRAME_RATES = Object.freeze([
    24000 / 1001, 24, 25, 30000 / 1001, 30,
    48000 / 1001, 48, 50, 60000 / 1001, 60,
    100, 120000 / 1001, 120,
]);

export function normalizeMeasuredFrameRate(value) {
    if (!Number.isFinite(value) || value < 0.5 || value > 240) return null;
    const nearest = COMMON_FRAME_RATES.reduce((best, candidate) =>
        Math.abs(candidate - value) < Math.abs(best - value) ? candidate : best
    );
    // Presentation timestamps have small measurement noise. Snap close values
    // to standard integer and NTSC rates, while preserving unusual cadences.
    if (Math.abs(nearest - value) / nearest <= 0.015) return nearest;
    return Math.round(value * 1000) / 1000;
}

// HTMLVideoElement does not expose a frame-rate field. Measure decoded
// presentation timestamps for a short, muted playback using the standard video
// frame callback API. This yields the source's dominant cadence without reading
// or uploading the media file.
export async function measureVideoFrameRate(video) {
    if (typeof video.requestVideoFrameCallback !== "function") return null;
    if (!Number.isFinite(video.duration) || video.duration <= 0) return null;

    const deltas = [];
    let callbackId = null;
    let timeoutId = null;
    let lastMediaTime = null;
    let firstMediaTime = null;
    let firstDecodedFrameCount = null;
    let lastDecodedFrameCount = null;

    await new Promise(resolve => {
        let finished = false;
        const finish = () => {
            if (finished) return;
            finished = true;
            if (callbackId != null && typeof video.cancelVideoFrameCallback === "function") {
                video.cancelVideoFrameCallback(callbackId);
            }
            if (timeoutId != null) clearTimeout(timeoutId);
            video.removeEventListener("ended", finish);
            video.pause();
            resolve();
        };
        const collect = (_now, metadata) => {
            if (finished) return;
            const mediaTime = metadata && Number.isFinite(metadata.mediaTime)
                ? metadata.mediaTime
                : video.currentTime;
            if (firstMediaTime == null) firstMediaTime = mediaTime;
            if (typeof video.getVideoPlaybackQuality === "function") {
                const quality = video.getVideoPlaybackQuality();
                if (quality && Number.isFinite(quality.totalVideoFrames)) {
                    if (firstDecodedFrameCount == null) {
                        firstDecodedFrameCount = quality.totalVideoFrames;
                    }
                    lastDecodedFrameCount = quality.totalVideoFrames;
                }
            }
            if (lastMediaTime != null) {
                const delta = mediaTime - lastMediaTime;
                if (delta > 0.0001 && delta < 2) deltas.push(delta);
            }
            lastMediaTime = mediaTime;
            const measuredSpan = mediaTime - firstMediaTime;
            if (deltas.length >= 18 || (deltas.length >= 5 && measuredSpan >= 0.75)) {
                finish();
                return;
            }
            callbackId = video.requestVideoFrameCallback(collect);
        };

        video.addEventListener("ended", finish);
        callbackId = video.requestVideoFrameCallback(collect);
        timeoutId = setTimeout(finish, 4000);
        video.play().catch(finish);
    });

    if (deltas.length < 2) return null;
    const ordered = deltas.slice().sort((a, b) => a - b);
    const middle = Math.floor(ordered.length / 2);
    const median = ordered.length % 2
        ? ordered[middle]
        : (ordered[middle - 1] + ordered[middle]) / 2;
    let measuredRate = 1 / median;
    const measuredSpan = lastMediaTime - firstMediaTime;
    const decodedFrameAdvance = lastDecodedFrameCount - firstDecodedFrameCount;
    if (Number.isFinite(decodedFrameAdvance) && decodedFrameAdvance > 0
        && measuredSpan > 0) {
        const decodedRate = decodedFrameAdvance / measuredSpan;
        // Frame callbacks are capped by display refresh. Playback-quality
        // counters include dropped frames, so they can recover 120 fps input on
        // a 60 Hz display. Ignore small differences to preserve median timing
        // for ordinary and variable-rate media.
        if (decodedRate > measuredRate * 1.5 && decodedRate <= 240) {
            measuredRate = decodedRate;
        }
    }
    return normalizeMeasuredFrameRate(measuredRate);
}

// Probe duration, resolution, and decoded source cadence. Cadence measurement
// adds less than a second for typical 24-60 fps media and is bounded by timeout.
export async function probeVideo(file, onMetadata = null) {
    const video = document.createElement("video");
    video.preload = "auto";
    video.muted = true;
    video.playsInline = true;
    const url = URL.createObjectURL(file);
    video.src = url;

    try {
        await new Promise((resolve, reject) => {
            video.addEventListener("loadeddata", resolve, { once: true });
            video.addEventListener("error", () => reject(new Error(
                `Couldn't read video: ${file.name}. Format may not be supported in this browser.`
            )), { once: true });
        });
        const metadata = {
            duration: video.duration,
            width: video.videoWidth,
            height: video.videoHeight,
            frameRate: null,
            frameRateStatus: "probing",
        };
        if (onMetadata) onMetadata(metadata);
        metadata.frameRate = await measureVideoFrameRate(video);
        metadata.frameRateStatus = Number.isFinite(metadata.frameRate)
            ? "ready"
            : "unavailable";
        return metadata;
    } finally {
        video.pause();
        video.removeAttribute("src");
        video.load();
        URL.revokeObjectURL(url);
    }
}

// Probe an image for its pixel dimensions so the ZIP estimate reflects the real
// input size (a small, low-byte JPEG can still be very high resolution).
// Cheap: just reads natural dimensions, doesn't keep a decoded bitmap.
export function probeImage(file) {
    return new Promise(resolve => {
        const img = new Image();
        const url = URL.createObjectURL(file);
        img.onload = () => {
            const meta = { width: img.naturalWidth, height: img.naturalHeight };
            URL.revokeObjectURL(url);
            resolve(meta);
        };
        img.onerror = () => { URL.revokeObjectURL(url); resolve(null); };
        img.src = url;
    });
}

// Run an async fn over items with a bounded number of concurrent workers.
export async function forEachLimited(items, limit, fn) {
    let i = 0;
    const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
        while (i < items.length) {
            const idx = i++;
            await fn(items[idx], idx);
        }
    });
    await Promise.all(workers);
}
