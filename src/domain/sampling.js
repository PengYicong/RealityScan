// © 2026 Epic Games, Inc. RealityScan® is a trademark of Epic Games, Inc.
// This tool is provided under the RealityScan End User License Agreement:
// https://www.realityscan.com/eula

export const DEFAULT_FRAME_INTERVAL = 1;
export const MIN_FRAME_INTERVAL = 0.1;
export const MAX_FRAME_INTERVAL = 60;
export const FRAME_GRID_EPSILON = 1e-7;
export const SOURCE_CADENCE_STRIDES = Object.freeze({
    "source-full": 1,
    "source-half": 2,
    "source-quarter": 4,
});

import { SEGMENT_TIME_EPSILON } from "./segments.js";

export function normalizeFrameInterval(value) {
    const parsed = typeof value === "number" ? value : Number.parseFloat(value);
    if (!Number.isFinite(parsed)) return DEFAULT_FRAME_INTERVAL;
    return Math.max(MIN_FRAME_INTERVAL, Math.min(MAX_FRAME_INTERVAL, parsed));
}

export function normalizeFrameSampling(value) {
    if (typeof value === "number" || typeof value === "string") {
        return {
            mode: "interval",
            interval: normalizeFrameInterval(value),
            stride: null,
        };
    }
    const requestedMode = value && typeof value.mode === "string"
        ? value.mode
        : "interval";
    const stride = SOURCE_CADENCE_STRIDES[requestedMode];
    if (stride) return { mode: requestedMode, interval: null, stride };
    return {
        mode: "interval",
        interval: normalizeFrameInterval(value && value.interval),
        stride: null,
    };
}

export function frameStepForMetadata(videoMeta, frameSampling) {
    const sampling = normalizeFrameSampling(frameSampling);
    if (sampling.mode === "interval") return sampling.interval;
    const frameRate = videoMeta && videoMeta.frameRate;
    if (!Number.isFinite(frameRate) || frameRate <= 0) return null;
    return sampling.stride / frameRate;
}

export function scheduleWholeVideoFrameTimes(videoMeta, frameSampling) {
    if (!videoMeta || !Number.isFinite(videoMeta.duration)) return [];
    const step = frameStepForMetadata(videoMeta, frameSampling);
    if (!Number.isFinite(step) || step <= 0) return [];
    const duration = Math.max(0, videoMeta.duration);
    const lastTime = Math.max(0, duration - 0.001);
    const frameCount = Math.max(1, Math.ceil(lastTime / step));
    return Array.from({ length: frameCount }, (_unused, frameIndex) =>
        Math.min(frameIndex * step, lastTime)
    );
}

export function scheduleSegmentFrameTimes(videoMeta, segment, frameSampling) {
    if (!videoMeta || !Number.isFinite(videoMeta.duration) || !segment
        || !Number.isFinite(segment.start) || !Number.isFinite(segment.end)) {
        return [];
    }
    const sampling = normalizeFrameSampling(frameSampling);
    const step = frameStepForMetadata(videoMeta, sampling);
    if (!Number.isFinite(step) || step <= 0) return [];
    const durationEnd = Math.max(0, videoMeta.duration - 0.001);
    const segmentEnd = Math.min(segment.end, durationEnd);
    const times = [];

    if (sampling.mode === "interval") {
        const span = Math.max(0, segment.end - segment.start);
        const frameCount = Math.max(
            1,
            Math.floor((span + SEGMENT_TIME_EPSILON) / step) + 1
        );
        for (let frameIndex = 0; frameIndex < frameCount; frameIndex++) {
            times.push(Math.min(segment.start + frameIndex * step, segmentEnd));
        }
        return times;
    }

    const firstSourceIndex = Math.max(0, Math.ceil(
        (segment.start / step) - FRAME_GRID_EPSILON
    ));
    for (let sourceIndex = firstSourceIndex; ; sourceIndex++) {
        const time = sourceIndex * step;
        if (time > segmentEnd + FRAME_GRID_EPSILON) break;
        times.push(time);
    }
    if (times.length === 0) times.push(Math.min(segment.start, segmentEnd));
    return times;
}
