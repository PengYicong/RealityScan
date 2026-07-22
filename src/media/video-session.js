// © 2026 Epic Games, Inc. RealityScan® is a trademark of Epic Games, Inc.
// This tool is provided under the RealityScan End User License Agreement:
// https://www.realityscan.com/eula

const VIDEO_LOAD_TIMEOUT_MS = 30000;
const VIDEO_SEEK_TIMEOUT_MS = 30000;

// Lazy-open a video element for a file. Reused across frames of the same file
// (and across chunks if the video spans multiple ZIP parts).
export async function getVideoElement(file) {
    if (file._videoElement) return file._videoElement;
    const v = document.createElement("video");
    v.muted = true;
    v.preload = "auto";
    v.playsInline = true;
    const objectUrl = URL.createObjectURL(file);
    try {
        await new Promise((resolve, reject) => {
            let timeoutId = null;
            const cleanup = () => {
                if (timeoutId != null) clearTimeout(timeoutId);
                v.removeEventListener("loadeddata", onLoaded);
                v.removeEventListener("error", onError);
            };
            const onLoaded = () => {
                cleanup();
                resolve();
            };
            const onError = () => {
                cleanup();
                reject(new Error(`Couldn't load video: ${file.name}`));
            };
            v.addEventListener("loadeddata", onLoaded);
            v.addEventListener("error", onError);
            timeoutId = setTimeout(() => {
                cleanup();
                reject(new Error(`Timed out loading video: ${file.name}`));
            }, VIDEO_LOAD_TIMEOUT_MS);
            try {
                v.src = objectUrl;
            } catch (error) {
                cleanup();
                reject(error);
            }
        });
        file._videoElement = v;
        file._videoObjectUrl = objectUrl;
        return v;
    } catch (error) {
        try {
            v.pause();
            v.removeAttribute("src");
            v.load();
        } finally {
            URL.revokeObjectURL(objectUrl);
        }
        throw error;
    }
}

export function releaseVideoElement(file) {
    if (file && file._videoElement) {
        const objectUrl = file._videoObjectUrl || file._videoElement.src;
        try {
            file._videoElement.pause();
            file._videoElement.removeAttribute("src");
            file._videoElement.load();
        } finally {
            file._videoElement = null;
            file._videoObjectUrl = null;
            if (objectUrl) URL.revokeObjectURL(objectUrl);
        }
    }
}

export function cleanupVideoElements(files = []) {
    for (const file of files) releaseVideoElement(file);
}

export async function seekVideo(videoEl, t, timeoutMs = VIDEO_SEEK_TIMEOUT_MS) {
    if (videoEl.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA
        && Math.abs(videoEl.currentTime - t) < 0.0005) {
        return;
    }
    return new Promise((resolve, reject) => {
        let timeoutId = null;
        const cleanup = () => {
            if (timeoutId != null) clearTimeout(timeoutId);
            videoEl.removeEventListener("seeked", onSeeked);
            videoEl.removeEventListener("error", onErr);
        };
        const onSeeked = () => {
            cleanup();
            resolve();
        };
        const onErr = () => {
            cleanup();
            reject(new Error(`Video seek failed at ${t.toFixed(3)}s.`));
        };
        videoEl.addEventListener("seeked", onSeeked);
        videoEl.addEventListener("error", onErr);
        timeoutId = setTimeout(() => {
            cleanup();
            reject(new Error(`Video seek timed out at ${t.toFixed(3)}s.`));
        }, timeoutMs);
        try {
            videoEl.currentTime = t;
        } catch (error) {
            cleanup();
            reject(new Error(
                `Video seek failed at ${t.toFixed(3)}s: ${error.message || String(error)}`
            ));
        }
    });
}
