// © 2026 Epic Games, Inc. RealityScan® is a trademark of Epic Games, Inc.
// This tool is provided under the RealityScan End User License Agreement:
// https://www.realityscan.com/eula

// UI orchestration: drag-drop, segment/profile planning, video frame extraction,
// render loop, and auto-batched ZIP packaging.

const els = {
    dropZone:    document.getElementById("dropZone"),
    fileInput:   document.getElementById("fileInput"),
    folderInput: document.getElementById("folderInput"),
    pickFilesBtn:  document.getElementById("pickFilesBtn"),
    pickFolderBtn: document.getElementById("pickFolderBtn"),
    fileList:    document.getElementById("fileList"),
    fileSummary: document.getElementById("fileSummary"),
    multiNotice: document.getElementById("multiPartNotice"),
    outputNamingNotice: document.getElementById("outputNamingNotice"),
    progressLabel: document.getElementById("progressLabel"),
    sizeSelect:  document.getElementById("sizeSelect"),
    imageFormat: document.getElementById("imageFormatSelect"),
    intervalField: document.getElementById("intervalField"),
    frameSamplingMode: document.getElementById("frameSamplingModeSelect"),
    frameSamplingDescription: document.getElementById("frameSamplingDescription"),
    frameIntervalControl: document.getElementById("frameIntervalControl"),
    intervalInput: document.getElementById("intervalInput"),
    writeXmp:    document.getElementById("writeXmp"),
    outputName:  document.getElementById("outputNameInput"),
    convertBtn:  document.getElementById("convertBtn"),
    clearBtn:    document.getElementById("clearBtn"),
    progress:    document.getElementById("progress"),
    progressBar: document.getElementById("progressBar"),
    progressText:document.getElementById("progressText"),
    downloadBox: document.getElementById("downloadBox"),
    downloadLink:document.getElementById("downloadLink"),
    errorBox:    document.getElementById("errorBox"),
    videoPlayerCard: document.getElementById("videoPlayerCard"),
    previewVideo: document.getElementById("previewVideo"),
    videoPreviewCanvas: document.getElementById("videoPreviewCanvas"),
    videoPlayerLoading: document.getElementById("videoPlayerLoading"),
    videoDirection: document.getElementById("videoDirection"),
    videoPlayPauseBtn: document.getElementById("videoPlayPauseBtn"),
    videoSeek: document.getElementById("videoSeek"),
    videoTime: document.getElementById("videoTime"),
    videoResetViewBtn: document.getElementById("videoResetViewBtn"),
    videoPlayerError: document.getElementById("videoPlayerError"),
    videoSegmentOverlay: document.getElementById("videoSegmentOverlay"),
    advancedVideoSettings: document.getElementById("advancedVideoSettings"),
    advancedVideoSummary: document.getElementById("advancedVideoSummary"),
    singleVideoWorkflow: document.getElementById("singleVideoWorkflowSelect"),
    singleVideoWorkflowDescription: document.getElementById("singleVideoWorkflowDescription"),
    segmentRecorder: document.getElementById("segmentRecorder"),
    segmentMarkStartBtn: document.getElementById("segmentMarkStartBtn"),
    segmentMarkEndBtn: document.getElementById("segmentMarkEndBtn"),
    segmentRecorderMessage: document.getElementById("segmentRecorderMessage"),
    segmentEmpty: document.getElementById("segmentEmpty"),
    segmentList: document.getElementById("segmentList"),
    profileWorkspaceCard: document.getElementById("profileWorkspaceCard"),
    profileWorkspaceDescription: document.getElementById("profileWorkspaceDescription"),
    profilePreviewStage: document.getElementById("profilePreviewStage"),
    profilePreviewVideo: document.getElementById("profilePreviewVideo"),
    profilePreviewImage: document.getElementById("profilePreviewImage"),
    profilePreviewPlaceholder: document.getElementById("profilePreviewPlaceholder"),
    profileMaskCanvas: document.getElementById("profileMaskCanvas"),
    profileViewLabelLayer: document.getElementById("profileViewLabelLayer"),
    profilePreviewMediaName: document.getElementById("profilePreviewMediaName"),
    profilePreviewName: document.getElementById("profilePreviewName"),
    profileMaskToggle: document.getElementById("profileMaskToggle"),
    profilePreviewSummary: document.getElementById("profilePreviewSummary"),
    profileViewLegend: document.getElementById("profileViewLegend"),
    addExtractionProfileBtn: document.getElementById("addExtractionProfileBtn"),
    extractionProfileList: document.getElementById("extractionProfileList"),
    profileEditorMessage: document.getElementById("profileEditorMessage"),
    profileAssignmentTitle: document.getElementById("profileAssignmentTitle"),
    profileAssignmentDescription: document.getElementById("profileAssignmentDescription"),
    profileAssignmentEmpty: document.getElementById("profileAssignmentEmpty"),
    profileAssignmentList: document.getElementById("profileAssignmentList"),
};

const {
    MIN_FRAME_INTERVAL,
    MAX_FRAME_INTERVAL,
} = PanoDomain;
const CONVERSION_VIDEO_LOAD_TIMEOUT_MS = 30000;
const CONVERSION_VIDEO_SEEK_TIMEOUT_MS = 30000;
const COMMON_FRAME_RATES = Object.freeze([
    24000 / 1001, 24, 25, 30000 / 1001, 30,
    48000 / 1001, 48, 50, 60000 / 1001, 60,
    100, 120000 / 1001, 120,
]);

let queuedFiles = [];   // each File: .relPath, .kind ('image'|'video'), .videoMeta?, ._videoElement?
let renderer = null;
let previewRenderer = null;
let previewFile = null;
let previewObjectUrl = null;
let previewYaw = 0;
let previewPitch = 0;
let previewFrameRequest = null;
let previewFrameRequestType = null;
let previewRenderBlocked = false;
let segmentState = { segments: [], nextId: 1, openSegmentId: null };
let extractionProfileState = null;
let extractionViewOverlay = null;
let profileMaskRenderRequest = null;
let profilePreviewResizeObserver = null;
let profilePreviewFile = null;
let profilePreviewObjectUrl = null;
let singleVideoWorkflow = "entire";
let conversionInProgress = false;

function conversionLockedControls() {
    return [
        els.fileInput,
        els.folderInput,
        els.pickFilesBtn,
        els.pickFolderBtn,
        els.clearBtn,
        els.singleVideoWorkflow,
        els.segmentMarkStartBtn,
        els.segmentMarkEndBtn,
        els.addExtractionProfileBtn,
        els.frameSamplingMode,
        els.intervalInput,
        els.outputName,
        els.sizeSelect,
        els.imageFormat,
        els.writeXmp,
        els.convertBtn,
        ...document.querySelectorAll(
            "#extractionProfileList button, #extractionProfileList input, " +
            "#extractionProfileList select, #segmentList button, " +
            "#profileAssignmentList button, #profileAssignmentList select"
        ),
    ].filter(Boolean);
}

function syncConversionLockUi() {
    const controls = new Set(conversionLockedControls());
    controls.forEach(control => {
        if (conversionInProgress) {
            if (!control.disabled) control.dataset.disabledForConversion = "true";
            control.disabled = true;
        } else if (control.dataset.disabledForConversion === "true") {
            control.disabled = false;
            delete control.dataset.disabledForConversion;
        }
    });
}

function setConversionInProgress(inProgress) {
    conversionInProgress = !!inProgress;
    els.convertBtn.textContent = conversionInProgress ? "Converting…" : "Convert";
    els.dropZone.classList.toggle("conversion-locked", conversionInProgress);
    els.dropZone.setAttribute("aria-disabled", String(conversionInProgress));
    const container = document.querySelector(".container");
    if (container) container.setAttribute("aria-busy", String(conversionInProgress));
    syncConversionLockUi();
    syncFrameSamplingUi();
}

// ---------- File / folder collection ----------

function tagRelPath(file, relPath) {
    try { file.relPath = relPath; } catch (e) { /* ignore */ }
    return file;
}

async function walkEntry(entry, parentPath = "") {
    const out = [];
    if (entry.isFile) {
        const file = await new Promise((resolve, reject) =>
            entry.file(resolve, reject)
        );
        out.push(tagRelPath(file, parentPath + entry.name));
    } else if (entry.isDirectory) {
        const reader = entry.createReader();
        const here = parentPath + entry.name + "/";
        while (true) {
            const batch = await new Promise((resolve, reject) =>
                reader.readEntries(resolve, reject)
            );
            if (batch.length === 0) break;
            for (const child of batch) {
                const grandkids = await walkEntry(child, here);
                out.push(...grandkids);
            }
        }
    }
    return out;
}

function isImage(file) {
    if (file.type && file.type.startsWith("image/")) return true;
    return /\.(jpe?g|png|webp)$/i.test(file.name);
}
function isVideo(file) {
    if (file.type && file.type.startsWith("video/")) return true;
    return /\.(mp4|mov|m4v|webm)$/i.test(file.name);
}

function workflowMode(files = queuedFiles) {
    if (files.length === 0) return "empty";
    if (files.length === 1) {
        if (files[0].kind === "video") {
            return singleVideoWorkflow === "segments"
                ? "segmented-video"
                : "single-video-entire";
        }
        return "single-image";
    }
    return "batch";
}

function isSegmentedVideoMode() {
    return workflowMode() === "segmented-video";
}

function isSingleVideoMode(mode = workflowMode()) {
    return mode === "single-video-entire" || mode === "segmented-video";
}

function profileById(profileId) {
    if (!extractionProfileState) return null;
    return extractionProfileState.profiles.find(profile => profile.id === profileId) || null;
}

function ensureMediaProfileAssignment(file) {
    const assigned = profileById(file && file.profileId);
    if (assigned) return assigned;
    const fallback = activeExtractionProfile();
    if (file) file.profileId = fallback ? fallback.id : null;
    return fallback;
}

function normalizeMeasuredFrameRate(value) {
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
async function measureVideoFrameRate(video) {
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
async function probeVideo(file, onMetadata = null) {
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
function probeImage(file) {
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
async function forEachLimited(items, limit, fn) {
    let i = 0;
    const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
        while (i < items.length) {
            const idx = i++;
            await fn(items[idx], idx);
        }
    });
    await Promise.all(workers);
}

async function addFiles(files) {
    if (conversionInProgress) {
        showError("Wait for the current conversion to finish before adding media.");
        return;
    }
    clearError();
    const incomingFiles = Array.from(files).filter(file => isImage(file) || isVideo(file));
    if (incomingFiles.length === 0) return;

    if (isSegmentedVideoMode() && segmentState.segments.length > 0
        && incomingFiles.some(file => !queuedFiles.includes(file))
        && !window.confirm(
            "Adding more media switches to batch mode. Existing segment marks will be kept " +
            "but ignored while the batch is processed as whole media. Continue?"
        )) {
        return;
    }

    const newVideos = [];
    const newImages = [];
    const initialProfile = activeExtractionProfile();

    for (const f of incomingFiles) {
        if (queuedFiles.includes(f)) continue;
        if (isImage(f)) {
            if (!f.relPath) tagRelPath(f, f.webkitRelativePath || f.name);
            f.kind = "image";
            f.profileId = initialProfile ? initialProfile.id : null;
            f.imageMeta = null;
            queuedFiles.push(f);
            newImages.push(f);
        } else if (isVideo(f)) {
            if (!f.relPath) tagRelPath(f, f.webkitRelativePath || f.name);
            f.kind = "video";
            f.profileId = initialProfile ? initialProfile.id : null;
            f.videoMeta = null;
            f.videoError = null;
            queuedFiles.push(f);
            newVideos.push(f);
        }
        // silently skip non-media files
    }
    updateFileList();
    // Probe video metadata/cadence and image dimensions concurrently; refresh
    // estimates as results land. Bound video decoding so large batches do not
    // start dozens of hidden playback pipelines at once.
    let imgProbed = 0;
    await Promise.all([
        forEachLimited(newVideos, 2, async v => {
            try {
                v.videoMeta = await probeVideo(v, metadata => {
                    v.videoMeta = metadata;
                    updateFileList();
                });
            }
            catch (e) { v.videoError = e.message; }
            updateFileList();
        }),
        forEachLimited(newImages, 16, async img => {
            img.imageMeta = await probeImage(img);
            if (++imgProbed % 16 === 0) updateFileList();
        }).then(updateFileList),
    ]);
}

async function handleDrop(e) {
    e.preventDefault();
    els.dropZone.classList.remove("dragging");
    if (conversionInProgress) {
        showError("Wait for the current conversion to finish before adding media.");
        return;
    }
    const items = e.dataTransfer.items;
    if (items && items.length && items[0].webkitGetAsEntry) {
        const collected = [];
        for (const item of items) {
            const entry = item.webkitGetAsEntry && item.webkitGetAsEntry();
            if (!entry) continue;
            const files = await walkEntry(entry);
            collected.push(...files);
        }
        await addFiles(collected);
    } else {
        await addFiles(e.dataTransfer.files);
    }
}

function setupDropZone() {
    ["dragenter", "dragover"].forEach(evt =>
        els.dropZone.addEventListener(evt, e => {
            e.preventDefault();
            els.dropZone.classList.add("dragging");
        })
    );
    els.dropZone.addEventListener("dragleave", e => {
        e.preventDefault();
        els.dropZone.classList.remove("dragging");
    });
    els.dropZone.addEventListener("drop", handleDrop);

    els.pickFilesBtn.addEventListener("click", () => els.fileInput.click());
    els.fileInput.addEventListener("change", async e => {
        await addFiles(e.target.files);
        e.target.value = "";
    });

    els.pickFolderBtn.addEventListener("click", () => els.folderInput.click());
    els.folderInput.addEventListener("change", async e => {
        await addFiles(e.target.files);
        e.target.value = "";
    });

    els.clearBtn.addEventListener("click", () => {
        if (conversionInProgress) return;
        cleanupVideoElements();
        clearSegmentPreview(true);
        clearProfilePreviewMedia();
        queuedFiles = [];
        singleVideoWorkflow = "entire";
        els.singleVideoWorkflow.value = "entire";
        els.advancedVideoSettings.open = false;
        updateFileList();
    });
}

// ---------- Render unit expansion (images + video frames) ----------

function completedSegmentEntries() {
    return segmentState.segments
        .map((segment, segmentIndex) => ({ segment, segmentIndex }))
        .filter(({ segment }) => segment.end != null);
}

function extractionIssue(files = queuedFiles) {
    for (const file of files) {
        if (file.kind !== "video") continue;
        if (!file.videoMeta) {
            return file.videoError || `${file.name} is still being inspected.`;
        }
    }

    const sampling = frameSamplingFromInput();
    if (sampling.mode !== "interval") {
        for (const file of files) {
            if (file.kind !== "video") continue;
            if (!Number.isFinite(file.videoMeta.frameRate)) {
                if (file.videoMeta.frameRateStatus === "probing") {
                    return `Source cadence for ${file.name} is still being measured.`;
                }
                return `Source cadence couldn't be measured for ${file.name}. ` +
                    "Use Time interval sampling for this file.";
            }
        }
    }

    if (workflowMode(files) === "segmented-video") {
        if (segmentState.segments.some(segment => segment.end == null)) {
            return "Finish or delete the draft segment before converting.";
        }
        const entries = completedSegmentEntries();
        if (entries.length === 0) {
            return "Mark at least one completed video segment before converting.";
        }
        for (const { segment, segmentIndex } of entries) {
            const profile = profileById(segment.profileId);
            if (!profile) return `Segment ${segmentIndex + 1} does not have an extraction profile.`;
            if (profileSelectedCount(profile) === 0) {
                return `The profile assigned to Segment ${segmentIndex + 1} has no selected views.`;
            }
        }
        return null;
    }

    for (const file of files) {
        const profile = profileById(file.profileId);
        const label = file.relPath || file.name;
        if (!profile) return `${label} does not have an extraction profile.`;
        if (profileSelectedCount(profile) === 0) {
            return `The profile assigned to ${label} has no selected views.`;
        }
    }
    return null;
}

function refreshConversionPlan() {
    if (queuedFiles.length > 0) updateFileList();
}

function normalizeFrameInterval(value) {
    return PanoDomain.normalizeFrameInterval(value);
}

function frameIntervalFromInput(commit = false) {
    const interval = normalizeFrameInterval(els.intervalInput.value);
    if (commit) els.intervalInput.value = String(interval);
    return interval;
}

function normalizeFrameSampling(value) {
    return PanoDomain.normalizeFrameSampling(value);
}

function frameSamplingFromInput(commitInterval = false) {
    return normalizeFrameSampling({
        mode: els.frameSamplingMode.value,
        interval: frameIntervalFromInput(commitInterval),
    });
}

function formatFrameRate(frameRate) {
    if (!Number.isFinite(frameRate)) return "unknown fps";
    return `${frameRate.toFixed(2).replace(/\.00$/, "")} fps`;
}

function frameSamplingLabel(sampling) {
    if (sampling.mode === "interval") return `every ${sampling.interval}s`;
    if (sampling.mode === "source-half") return "half source cadence";
    if (sampling.mode === "source-quarter") return "quarter source cadence";
    return "full source cadence";
}

// Expand images once, whole batch videos at the selected sampling strategy,
// and a single video's marked segments independently (including overlaps).
function expandToUnits(files, frameSampling) {
    const units = [];
    const mode = workflowMode(files);
    const sampling = normalizeFrameSampling(frameSampling);
    for (const f of files) {
        if (f.kind === "video" && mode === "segmented-video") {
            if (!f.videoMeta) continue;
            for (const { segment, segmentIndex } of completedSegmentEntries()) {
                const profile = profileById(segment.profileId);
                if (!profile || profileSelectedCount(profile) === 0) continue;
                const definition = buildExtractionProfileDefinition(profile);
                const times = PanoDomain.scheduleSegmentFrameTimes(
                    f.videoMeta,
                    segment,
                    sampling
                );
                for (let frameIndex = 0; frameIndex < times.length; frameIndex++) {
                    units.push({
                        kind: "frame",
                        file: f,
                        frameIndex,
                        time: times[frameIndex],
                        segmentId: segment.id,
                        segmentIndex,
                        profileId: profile.id,
                        profileDefinition: definition,
                    });
                }
            }
            continue;
        }

        const profile = profileById(f.profileId);
        if (!profile || profileSelectedCount(profile) === 0) continue;
        const definition = buildExtractionProfileDefinition(profile);
        if (f.kind === "image") {
            units.push({
                kind: "image",
                file: f,
                profileId: profile.id,
                profileDefinition: definition,
            });
            continue;
        }

        if (!f.videoMeta) continue;
        const times = PanoDomain.scheduleWholeVideoFrameTimes(f.videoMeta, sampling);
        for (let frameIndex = 0; frameIndex < times.length; frameIndex++) {
            units.push({
                kind: "frame",
                file: f,
                frameIndex,
                time: times[frameIndex],
                segmentId: null,
                segmentIndex: null,
                wholeVideo: true,
                profileId: profile.id,
                profileDefinition: definition,
            });
        }
    }
    return units;
}

// ---------- Output name derivation ----------

// Preserve Unicode names while replacing characters that cannot be extracted
// safely on common Windows/macOS/Linux filesystems.
function sanitizeName(value) {
    return PanoDomain.sanitizeName(value);
}

// Pick a base name from the queued files:
//   - If all files share a common top-level folder, use that folder's name
//   - Else if exactly one file, use its filename stem
//   - Else fall back to "pano2views"
function deriveBaseName(files) {
    return PanoDomain.deriveBaseName(files);
}

function currentBaseName() {
    const userVal = (els.outputName.value || "").trim();
    if (userVal) return sanitizeName(userVal) || "pano2views";
    return deriveBaseName(queuedFiles);
}

function baseMediaOutputLocation(file) {
    return PanoDomain.baseMediaOutputLocation(file);
}

// Allocate one case-insensitively unique output folder per input. Clean stems are
// kept when possible. A colliding stem first gains its source extension; exact
// or normalized duplicates then gain a stable numeric suffix.
function allocateMediaOutputLocations(files) {
    return PanoDomain.allocateMediaOutputLocations(files);
}

function renderOutputNamingNotice(plan) {
    const notice = els.outputNamingNotice;
    notice.replaceChildren();
    if (plan.adjustments.length === 0) {
        notice.style.display = "none";
        return;
    }

    const title = document.createElement("strong");
    title.textContent = "Output names adjusted to prevent file overwrites";
    const description = document.createElement("p");
    description.textContent =
        `${plan.adjustments.length} input${plan.adjustments.length === 1 ? "" : "s"} ` +
        "resolved to duplicate media names. Unique output folders will be used:";
    const list = document.createElement("ul");
    const visibleAdjustments = plan.adjustments.slice(0, 6);
    visibleAdjustments.forEach(adjustment => {
        const item = document.createElement("li");
        item.textContent = `${adjustment.sourceLabel} → ${adjustment.outputFolder}`;
        list.appendChild(item);
    });
    if (plan.adjustments.length > visibleAdjustments.length) {
        const item = document.createElement("li");
        item.textContent = `…and ${plan.adjustments.length - visibleAdjustments.length} more`;
        list.appendChild(item);
    }
    notice.append(title, description, list);
    notice.style.display = "block";
}

// ---------- Auto-batching ----------

function outputImageFormat() {
    return els.imageFormat.value === "png"
        ? { value: "png", extension: "png", mimeType: "image/png", bytesPerPixel: 4 }
        : { value: "jpeg", extension: "jpg", mimeType: "image/jpeg", bytesPerPixel: 0.5 };
}

function estimateUnitBytes(unit, sizeSetting, format) {
    return PanoDomain.estimateUnitBytes(unit, sizeSetting, format);
}

function planChunks(units, sizeSetting, format) {
    return PanoDomain.planChunks(units, sizeSetting, format);
}

function formatBytes(b) {
    return PanoDomain.formatBytes(b);
}

// ---------- File list / summary display ----------

function updateFileList() {
    const n = queuedFiles.length;
    const nImg = queuedFiles.filter(f => f.kind === "image").length;
    const nVid = queuedFiles.filter(f => f.kind === "video").length;
    const probingVideos = queuedFiles.filter(f => f.kind === "video" && !f.videoMeta && !f.videoError).length;
    const mode = workflowMode();

    syncWorkflowUi();

    // Show/hide the frame-interval field based on whether any videos are queued.
    els.intervalField.style.display = nVid > 0 ? "block" : "none";
    syncFrameSamplingUi();

    if (n === 0) {
        els.fileSummary.textContent = "";
        els.fileList.innerHTML = "";
        els.clearBtn.style.display = "none";
        els.multiNotice.style.display = "none";
        els.outputNamingNotice.replaceChildren();
        els.outputNamingNotice.style.display = "none";
        els.convertBtn.disabled = true;
        els.outputName.placeholder = "auto (from folder/file name)";
        syncConversionLockUi();
        return;
    }

    els.outputName.placeholder = deriveBaseName(queuedFiles);
    renderOutputNamingNotice(allocateMediaOutputLocations(queuedFiles));

    const folders = new Set();
    for (const f of queuedFiles) {
        const path = f.relPath || f.name;
        const idx = path.lastIndexOf("/");
        folders.add(idx >= 0 ? path.slice(0, idx) : "(loose files)");
    }
    const folderCount = folders.size;

    const sizeSetting = els.sizeSelect.value;
    const format = outputImageFormat();
    const sampling = frameSamplingFromInput();
    const units = expandToUnits(queuedFiles, sampling);
    const nFrames = units.filter(u => u.kind === "frame").length;
    const segmentCount = completedSegmentEntries().length;
    const issue = probingVideos > 0 ? null : extractionIssue();
    const totalEst = units.reduce(
        (sum, unit) => sum + estimateUnitBytes(unit, sizeSetting, format),
        0
    );
    const chunks = planChunks(units, sizeSetting, format);

    // Compose summary line.
    const parts = [];
    if (nImg > 0) parts.push(`${nImg} image${nImg === 1 ? "" : "s"}`);
    if (nVid > 0) {
        let v = `${nVid} video${nVid === 1 ? "" : "s"}`;
        if (probingVideos > 0) v += ` (${probingVideos} probing…)`;
        else if (issue) v += ` · ${issue}`;
        else if (mode === "segmented-video") {
            v += ` → ${segmentCount} segment${segmentCount === 1 ? "" : "s"}, ` +
                `${nFrames} frame${nFrames === 1 ? "" : "s"} · ${frameSamplingLabel(sampling)}`;
        } else {
            v += ` → ${nFrames} whole-video frame${nFrames === 1 ? "" : "s"} · ` +
                frameSamplingLabel(sampling);
        }
        parts.push(v);
    }
    const modeLabel = mode === "batch"
        ? "batch mode"
        : mode === "single-image"
            ? "image mode"
            : mode === "single-video-entire"
                ? "whole-video mode"
                : "segmented mode";
    parts.push(modeLabel);
    parts.push(`from ${folderCount} folder${folderCount === 1 ? "" : "s"}`);
    if (probingVideos === 0 && !issue) {
        parts.push(`~${formatBytes(totalEst)} output, ${chunks.length} ZIP${chunks.length === 1 ? "" : "s"}`);
    }
    els.fileSummary.textContent = parts.join(" · ");

    if (chunks.length > 1 && probingVideos === 0 && !issue) {
        els.multiNotice.innerHTML =
            `<strong>This job will be split into ${chunks.length} ZIP files</strong> ` +
            `(~${formatBytes(totalEst)} total) so the browser doesn't run out of memory. ` +
            `Each ZIP downloads automatically when its part is ready. ` +
            `Your browser will ask once whether to allow multiple downloads — ` +
            `<strong>please click Allow</strong> so you receive every part. ` +
            `When you extract them all to the same folder, they merge cleanly.`;
        els.multiNotice.style.display = "block";
    } else {
        els.multiNotice.style.display = "none";
    }

    // First 8 file paths.
    els.fileList.innerHTML = "";
    const SHOW = 8;
    queuedFiles.slice(0, SHOW).forEach(f => {
        const li = document.createElement("li");
        let label = f.relPath || f.name;
        if (f.kind === "video") {
            if (f.videoMeta) {
                const videoUnits = units.filter(unit => unit.kind === "frame" && unit.file === f);
                const cadence = Number.isFinite(f.videoMeta.frameRate)
                    ? `, ${formatFrameRate(f.videoMeta.frameRate)}`
                    : f.videoMeta.frameRateStatus === "probing"
                        ? ", measuring source cadence…"
                        : ", source cadence unavailable";
                if (issue) {
                    label += `   [video, ${f.videoMeta.duration.toFixed(1)}s${cadence} — ${issue}]`;
                } else if (mode === "segmented-video") {
                    label += `   [video, ${f.videoMeta.duration.toFixed(1)}s${cadence} → ` +
                        `${segmentCount} segments, ${videoUnits.length} frames]`;
                } else {
                    label += `   [video, ${f.videoMeta.duration.toFixed(1)}s${cadence} → ` +
                        `${videoUnits.length} full-range frames]`;
                }
            } else if (f.videoError) {
                label += `   [video, error: ${f.videoError}]`;
            } else {
                label += `   [video, probing…]`;
            }
        }
        li.textContent = label;
        els.fileList.appendChild(li);
    });
    if (n > SHOW) {
        const li = document.createElement("li");
        li.style.fontStyle = "italic";
        li.style.color = "var(--muted)";
        li.textContent = `…and ${n - SHOW} more`;
        els.fileList.appendChild(li);
    }
    els.clearBtn.style.display = "inline-block";
    els.convertBtn.disabled = probingVideos > 0 || !!issue || units.length === 0;
    syncConversionLockUi();
}

// ---------- Field setup ----------

function setupSizeSelect() {
    els.sizeSelect.addEventListener("change", updateFileList);
}
function setupImageFormatSelect() {
    els.imageFormat.addEventListener("change", updateFileList);
}
function syncFrameSamplingUi() {
    const sampling = frameSamplingFromInput();
    const usesInterval = sampling.mode === "interval";
    if (!conversionInProgress) els.intervalInput.disabled = !usesInterval;
    els.frameIntervalControl.classList.toggle("inactive", !usesInterval);
    if (usesInterval) {
        els.frameSamplingDescription.textContent =
            "Extract one frame every N seconds. Allowed range: 0.1–60 seconds. " +
            "Smaller intervals produce more frames and take longer.";
        return;
    }
    const rateCount = new Set(queuedFiles
        .filter(file => file.kind === "video" && file.videoMeta
            && Number.isFinite(file.videoMeta.frameRate))
        .map(file => formatFrameRate(file.videoMeta.frameRate))).size;
    const detected = rateCount > 1
        ? " Each video uses its own measured frame rate."
        : "";
    const fraction = sampling.stride === 1
        ? "every decoded source frame"
        : `every ${sampling.stride}${sampling.stride === 2 ? "nd" : "th"} source frame`;
    els.frameSamplingDescription.textContent =
        `Extract ${fraction}, using measured presentation timestamps.${detected} ` +
        "Variable-frame-rate media uses its dominant measured cadence.";
}
function setupIntervalInput() {
    els.intervalInput.min = String(MIN_FRAME_INTERVAL);
    els.intervalInput.max = String(MAX_FRAME_INTERVAL);
    // Estimates use the effective value immediately without interrupting typing.
    els.intervalInput.addEventListener("input", updateFileList);
    // Commit a valid, visible value on blur, Enter, or spinner changes.
    els.intervalInput.addEventListener("change", () => {
        frameIntervalFromInput(true);
        updateFileList();
    });
    els.frameSamplingMode.addEventListener("change", () => {
        syncFrameSamplingUi();
        updateFileList();
    });
    syncFrameSamplingUi();
}

// ---------- Auto-download helper ----------

async function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    await new Promise(r => setTimeout(r, 800));
    URL.revokeObjectURL(url);
}

// ---------- Interactive 360 video preview ----------

const PREVIEW_FOV_FALLBACK = 90;
const PREVIEW_DRAG_DEGREES_PER_PIXEL = 0.18;
const SEGMENT_COLORS = [
    "#e64b4b", "#2c8a4d", "#8b5cf6", "#e38b22",
    "#0f8fa8", "#d9469f", "#6f7f20", "#3b6edc",
];

function normalizeYaw(degrees) {
    return ((degrees + 180) % 360 + 360) % 360 - 180;
}

function formatPlaybackTime(seconds) {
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

function formatSegmentTime(seconds) {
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

// ---------- Extraction profiles ----------

function createDefaultExtractionProfile(id = 1, name = "Default 6-view") {
    return PanoDomain.createDefaultExtractionProfile(id, name);
}

function createExtractionProfileState() {
    return {
        profiles: [createDefaultExtractionProfile()],
        nextProfileId: 2,
        activeProfileId: 1,
    };
}

function activeExtractionProfile() {
    if (!extractionProfileState) return null;
    return extractionProfileState.profiles.find(
        profile => profile.id === extractionProfileState.activeProfileId
    ) || extractionProfileState.profiles[0] || null;
}

function extractionProfileName(profile) {
    return PanoDomain.extractionProfileName(profile);
}

function profileYawForView(index, count) {
    return PanoDomain.profileYawForView(index, count);
}

function isPolarProfilePitch(pitch) {
    return PanoDomain.isPolarProfilePitch(pitch);
}

function constrainPolarProfileGroup(group) {
    return PanoDomain.constrainPolarProfileGroup(group);
}

function profileAspectLabel(aspectRatio) {
    return PanoDomain.profileAspectLabel(aspectRatio);
}

function formatProfileDegrees(value) {
    return PanoDomain.formatProfileDegrees(value);
}

function profileCandidateCount(profile) {
    return PanoDomain.profileCandidateCount(profile);
}

function profileSelectedCount(profile) {
    return PanoDomain.profileSelectedCount(profile);
}

function profileColorForView(group, index) {
    return PanoDomain.profileColorForView(group, index, VIEW_MASK_COLORS);
}

function profileCandidateOffset(profile, groupIndex) {
    return PanoDomain.profileCandidateOffset(profile, groupIndex);
}

function buildExtractionProfileDefinition(profile) {
    return PanoDomain.buildExtractionProfileDefinition(profile, VIEW_MASK_COLORS);
}

function setProfileEditorMessage(message) {
    els.profileEditorMessage.textContent = message || "";
    els.profileEditorMessage.classList.toggle("visible", !!message);
}

function buildActiveProfileLegend(definition) {
    els.profileViewLegend.innerHTML = "";
    definition.views.forEach((view, index) => {
        const item = document.createElement("span");
        item.className = "profile-view-legend-item";
        const swatch = document.createElement("span");
        swatch.className = "profile-view-legend-swatch";
        swatch.style.backgroundColor = view.color;
        const label = document.createElement("span");
        label.textContent = `${view.displayLabel || index + 1} · ${view.name}`;
        item.append(swatch, label);
        els.profileViewLegend.appendChild(item);
    });
}

function buildActiveProfileCenterLabels(definition) {
    els.profileViewLabelLayer.innerHTML = "";
    definition.views.forEach((view, index) => {
        const yaw = normalizeYaw(view.yaw || 0);
        const rawX = (yaw + 180) / 360 * 100;
        const y = Math.max(3, Math.min(97, (90 - (view.pitch || 0)) / 180 * 100));
        const xPositions = Math.abs(Math.abs(yaw) - 180) < 0.001
            ? [1.8, 98.2]
            : [Math.max(1.8, Math.min(98.2, rawX))];

        for (const x of xPositions) {
            const marker = document.createElement("span");
            marker.className = "profile-view-center-label";
            marker.textContent = String(view.displayLabel || index + 1);
            marker.title = `${view.name}: yaw ${view.yaw}°, pitch ${view.pitch}°`;
            marker.style.left = `${x}%`;
            marker.style.top = `${y}%`;
            marker.style.setProperty("--view-color", view.color);
            els.profileViewLabelLayer.appendChild(marker);
        }
    });
}

function ensureExtractionViewOverlay() {
    if (extractionViewOverlay) return true;
    try {
        extractionViewOverlay = new EquirectViewOverlay(els.profileMaskCanvas);
        return true;
    } catch (err) {
        els.profileMaskToggle.checked = false;
        els.profileMaskToggle.disabled = true;
        setProfileEditorMessage(err.message || String(err));
        return false;
    }
}

function renderActiveProfileMasks() {
    profileMaskRenderRequest = null;
    const visible = els.profileMaskToggle.checked;
    els.profileMaskCanvas.hidden = !visible;
    els.profileViewLabelLayer.hidden = !visible;
    els.profileViewLegend.hidden = !visible;
    const profile = activeExtractionProfile();
    if (!visible || !profile || !profilePreviewFile
        || !ensureExtractionViewOverlay()) return;
    extractionViewOverlay.render(buildExtractionProfileDefinition(profile));
}

function scheduleActiveProfileMasks() {
    if (profileMaskRenderRequest != null) {
        cancelAnimationFrame(profileMaskRenderRequest);
    }
    profileMaskRenderRequest = requestAnimationFrame(renderActiveProfileMasks);
}

function updateActiveProfileVisualization() {
    const profile = activeExtractionProfile();
    if (!profile) return;
    const definition = buildExtractionProfileDefinition(profile);
    const selectedCount = definition.views.length;
    const candidateCount = profileCandidateCount(profile);
    els.profilePreviewName.textContent = definition.name;
    els.profilePreviewSummary.textContent =
        `${selectedCount} of ${candidateCount} views · ` +
        `${formatProfileDegrees(profile.horizontalFov)}° horizontal FOV · ` +
        profileAspectLabel(profile.aspectRatio);
    buildActiveProfileLegend(definition);
    buildActiveProfileCenterLabels(definition);
    scheduleActiveProfileMasks();
    renderPreviewFrame();
}

function updateProfileGroupSummary(element, group) {
    const selectedCount = group.selected.filter(Boolean).length;
    if (isPolarProfilePitch(group.pitch)) {
        element.textContent = `${selectedCount} of 1 kept · polar yaw fixed at 0°`;
        return;
    }
    element.textContent =
        `${selectedCount} of ${group.count} kept · ` +
        `${formatProfileDegrees(360 / group.count)}° yaw interval`;
}

function resizeProfileHorizontalViews(group, nextCount) {
    PanoDomain.resizeProfileHorizontalViews(group, nextCount);
}

function updateProfileCardStatus(profile, card, summary, validation) {
    const selectedCount = profileSelectedCount(profile);
    const candidateCount = profileCandidateCount(profile);
    summary.textContent =
        `${selectedCount}/${candidateCount} views · ` +
        `${formatProfileDegrees(profile.horizontalFov)}° · ${profileAspectLabel(profile.aspectRatio)}`;
    validation.textContent = selectedCount > 0
        ? ""
        : "Select at least one view before assigning this profile for extraction.";
    card.classList.toggle("invalid", selectedCount === 0);
    if (profile.id === extractionProfileState.activeProfileId) {
        updateActiveProfileVisualization();
    }
}

function createProfileField(labelText, input, inputId) {
    const field = document.createElement("div");
    field.className = "profile-field";
    const label = document.createElement("label");
    label.textContent = labelText;
    label.htmlFor = inputId;
    input.id = inputId;
    field.append(label, input);
    return field;
}

function buildProfileYawSelector(profile, group, groupIndex, card, summary, validation) {
    const scroll = document.createElement("div");
    scroll.className = "profile-yaw-scroll";
    const track = document.createElement("div");
    track.className = "profile-yaw-track";
    track.style.minWidth = `${Math.max(520, group.count * 34)}px`;
    const axis = document.createElement("div");
    axis.className = "profile-yaw-axis";
    const line = document.createElement("span");
    line.className = "profile-yaw-line";
    axis.appendChild(line);

    for (const degrees of [0, 90, 180, 270, 360]) {
        const position = degrees / 360 * 100;
        const tick = document.createElement("span");
        tick.className = "profile-yaw-tick";
        tick.style.left = `${position}%`;
        const label = document.createElement("span");
        label.className = "profile-yaw-label";
        label.style.left = `${position}%`;
        label.textContent = `${degrees}°`;
        axis.append(tick, label);
    }

    const candidateOffset = profileCandidateOffset(profile, groupIndex);
    const groupSummary = document.createElement("div");
    groupSummary.className = "profile-group-summary";
    updateProfileGroupSummary(groupSummary, group);

    group.selected.forEach((selected, index) => {
        const yaw = profileYawForView(index, group.count);
        const button = document.createElement("button");
        button.type = "button";
        button.className = `profile-yaw-option${selected ? " selected" : ""}`;
        button.textContent = String(candidateOffset + index + 1);
        button.title = `Yaw ${formatProfileDegrees(yaw)}° — ${selected ? "kept" : "excluded"}`;
        button.setAttribute("aria-label", `Yaw ${formatProfileDegrees(yaw)} degrees`);
        button.setAttribute("aria-pressed", String(selected));
        button.style.left = `${yaw / 360 * 100}%`;
        button.style.setProperty("--view-color", profileColorForView(group, index));
        button.addEventListener("click", () => {
            group.selected[index] = !group.selected[index];
            const isSelected = group.selected[index];
            button.classList.toggle("selected", isSelected);
            button.title = `Yaw ${formatProfileDegrees(yaw)}° — ${isSelected ? "kept" : "excluded"}`;
            button.setAttribute("aria-pressed", String(isSelected));
            updateProfileGroupSummary(groupSummary, group);
            updateProfileCardStatus(profile, card, summary, validation);
            refreshConversionPlan();
        });
        axis.appendChild(button);
    });

    track.append(axis, groupSummary);
    scroll.appendChild(track);
    return scroll;
}

function renderProfileGroups(profile, container, card, summary, validation) {
    container.innerHTML = "";
    profile.groups.forEach((group, groupIndex) => {
        constrainPolarProfileGroup(group);
        const groupCard = document.createElement("div");
        groupCard.className = "profile-group-card";
        const header = document.createElement("div");
        header.className = "profile-group-header";
        const title = document.createElement("div");
        title.className = "profile-group-title";
        title.textContent = `View group ${groupIndex + 1}`;

        const pitchInput = document.createElement("input");
        pitchInput.type = "number";
        pitchInput.min = "-90";
        pitchInput.max = "90";
        pitchInput.step = "1";
        pitchInput.value = String(group.pitch);
        const pitchField = createProfileField(
            "Pitch (degrees)",
            pitchInput,
            `profile${profile.id}Group${group.id}Pitch`
        );
        const updatePitch = commit => {
            const parsed = parseFloat(pitchInput.value);
            if (!commit && (!Number.isFinite(parsed) || parsed < -90 || parsed > 90)) return;
            const value = commit
                ? Math.max(-90, Math.min(90, Number.isFinite(parsed) ? parsed : 0))
                : parsed;
            const wasPolar = isPolarProfilePitch(group.pitch);
            group.pitch = value;
            group.viewNames = null;
            pitchInput.value = String(value);
            const constrained = constrainPolarProfileGroup(group);
            if (wasPolar !== isPolarProfilePitch(value) || constrained) {
                renderExtractionProfiles();
            } else {
                updateProfileCardStatus(profile, card, summary, validation);
            }
            refreshConversionPlan();
        };
        pitchInput.addEventListener("input", () => updatePitch(false));
        pitchInput.addEventListener("change", () => updatePitch(true));

        const countInput = document.createElement("input");
        countInput.type = "number";
        countInput.min = "1";
        countInput.max = "36";
        countInput.step = "1";
        countInput.value = String(group.count);
        countInput.disabled = isPolarProfilePitch(group.pitch);
        if (countInput.disabled) {
            countInput.title = "Polar groups use one view fixed at yaw 0°.";
        }
        countInput.addEventListener("change", () => {
            if (isPolarProfilePitch(group.pitch)) {
                constrainPolarProfileGroup(group);
            } else {
                const value = Math.max(1, Math.min(36,
                    Math.round(parseFloat(countInput.value) || 1)));
                resizeProfileHorizontalViews(group, value);
            }
            renderExtractionProfiles();
            refreshConversionPlan();
        });
        const countField = createProfileField(
            "Horizontal views",
            countInput,
            `profile${profile.id}Group${group.id}Count`
        );

        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "profile-group-remove";
        remove.textContent = "Remove group";
        remove.disabled = profile.groups.length === 1;
        remove.addEventListener("click", () => {
            profile.groups.splice(groupIndex, 1);
            renderExtractionProfiles();
            refreshConversionPlan();
        });

        header.append(title, pitchField, countField, remove);
        groupCard.append(
            header,
            buildProfileYawSelector(profile, group, groupIndex, card, summary, validation)
        );
        container.appendChild(groupCard);
    });
}

function resetExtractionProfile(profile) {
    const replacement = createDefaultExtractionProfile(profile.id, profile.name);
    replacement.expanded = true;
    Object.assign(profile, replacement);
    renderExtractionProfiles();
    renderProfileAssignments();
    refreshConversionPlan();
}

function addGroupToExtractionProfile(profile) {
    const candidateCount = profileCandidateCount(profile);
    profile.groups.push({
        id: profile.nextGroupId++,
        pitch: 0,
        count: 8,
        selected: Array(8).fill(true),
        colorOffset: candidateCount % VIEW_MASK_COLORS.length,
        viewNames: null,
    });
    profile.expanded = true;
    renderExtractionProfiles();
    refreshConversionPlan();
}

function deleteExtractionProfile(profileId) {
    if (!extractionProfileState || extractionProfileState.profiles.length <= 1) return;
    extractionProfileState.profiles = extractionProfileState.profiles.filter(
        profile => profile.id !== profileId
    );
    if (extractionProfileState.activeProfileId === profileId) {
        extractionProfileState.activeProfileId = extractionProfileState.profiles[0].id;
    }
    const fallbackProfileId = extractionProfileState.activeProfileId;
    segmentState.segments.forEach(segment => {
        if (segment.profileId === profileId) segment.profileId = fallbackProfileId;
    });
    queuedFiles.forEach(file => {
        if (file.profileId === profileId) file.profileId = fallbackProfileId;
    });
    renderExtractionProfiles();
    renderProfileAssignments();
    refreshConversionPlan();
}

function createExtractionProfile() {
    const id = extractionProfileState.nextProfileId++;
    extractionProfileState.profiles.forEach(profile => { profile.expanded = false; });
    const profile = createDefaultExtractionProfile(id, `Profile ${id}`);
    extractionProfileState.profiles.push(profile);
    extractionProfileState.activeProfileId = id;
    setProfileEditorMessage("");
    renderExtractionProfiles();
    renderProfileAssignments();
    refreshConversionPlan();
}

function renderExtractionProfiles() {
    if (!extractionProfileState) return;
    els.extractionProfileList.innerHTML = "";
    extractionProfileState.profiles.forEach(profile => {
        const card = document.createElement("article");
        card.className = "extraction-profile-card";
        if (profile.id === extractionProfileState.activeProfileId) card.classList.add("active");

        const header = document.createElement("div");
        header.className = "extraction-profile-card-header";
        const activeChoice = document.createElement("label");
        activeChoice.className = "profile-active-choice";
        const radio = document.createElement("input");
        radio.type = "radio";
        radio.name = "activeExtractionProfile";
        radio.checked = profile.id === extractionProfileState.activeProfileId;
        radio.addEventListener("change", () => {
            extractionProfileState.activeProfileId = profile.id;
            renderExtractionProfiles();
        });
        activeChoice.append(radio, document.createTextNode("Active"));

        const fold = document.createElement("button");
        fold.type = "button";
        fold.className = "profile-fold-toggle";
        fold.setAttribute("aria-expanded", String(profile.expanded));
        const name = document.createElement("strong");
        name.textContent = extractionProfileName(profile);
        const summary = document.createElement("span");
        fold.append(name, summary);
        fold.addEventListener("click", () => {
            profile.expanded = !profile.expanded;
            renderExtractionProfiles();
        });

        const chevron = document.createElement("button");
        chevron.type = "button";
        chevron.className = "profile-fold-chevron";
        chevron.textContent = profile.expanded ? "▾" : "▸";
        chevron.title = profile.expanded ? "Collapse profile" : "Expand profile";
        chevron.setAttribute("aria-label", chevron.title);
        chevron.addEventListener("click", () => {
            profile.expanded = !profile.expanded;
            renderExtractionProfiles();
        });

        const removeProfile = document.createElement("button");
        removeProfile.type = "button";
        removeProfile.className = "profile-delete-btn";
        removeProfile.textContent = "Delete";
        removeProfile.disabled = extractionProfileState.profiles.length === 1;
        removeProfile.addEventListener("click", () => deleteExtractionProfile(profile.id));
        header.append(activeChoice, fold, chevron, removeProfile);

        const body = document.createElement("div");
        body.className = "extraction-profile-card-body";
        body.hidden = !profile.expanded;
        const settings = document.createElement("div");
        settings.className = "profile-settings-grid";

        const nameInput = document.createElement("input");
        nameInput.type = "text";
        nameInput.value = profile.name;
        nameInput.addEventListener("input", () => {
            profile.name = nameInput.value;
            name.textContent = extractionProfileName(profile);
            renderProfileAssignments();
            if (profile.id === extractionProfileState.activeProfileId) {
                updateActiveProfileVisualization();
            }
        });
        const nameField = createProfileField("Profile name", nameInput, `profile${profile.id}Name`);

        const fovInput = document.createElement("input");
        fovInput.type = "number";
        fovInput.min = "10";
        fovInput.max = "160";
        fovInput.step = "1";
        fovInput.value = String(profile.horizontalFov);
        fovInput.addEventListener("input", () => {
            const value = parseFloat(fovInput.value);
            if (!Number.isFinite(value) || value < 10 || value > 160) return;
            profile.horizontalFov = value;
            updateProfileCardStatus(profile, card, summary, validation);
            refreshConversionPlan();
        });
        fovInput.addEventListener("change", () => {
            const parsed = parseFloat(fovInput.value);
            profile.horizontalFov = Math.max(10, Math.min(160,
                Number.isFinite(parsed) ? parsed : 90));
            fovInput.value = String(profile.horizontalFov);
            updateProfileCardStatus(profile, card, summary, validation);
            refreshConversionPlan();
        });
        const fovField = createProfileField("Horizontal FOV", fovInput, `profile${profile.id}Fov`);

        const aspect = document.createElement("select");
        for (const [value, label] of [[1, "1:1"], [16 / 9, "16:9"], [4 / 3, "4:3"], [3 / 2, "3:2"]]) {
            const option = document.createElement("option");
            option.value = String(value);
            option.textContent = label;
            aspect.appendChild(option);
        }
        aspect.value = String(profile.aspectRatio);
        aspect.addEventListener("change", () => {
            profile.aspectRatio = parseFloat(aspect.value) || 1;
            updateProfileCardStatus(profile, card, summary, validation);
            refreshConversionPlan();
        });
        const aspectField = createProfileField("Aspect ratio", aspect, `profile${profile.id}Aspect`);

        const reset = document.createElement("button");
        reset.type = "button";
        reset.className = "profile-reset-btn";
        reset.textContent = "Reset views";
        reset.addEventListener("click", () => resetExtractionProfile(profile));
        settings.append(nameField, fovField, aspectField, reset);

        const groupList = document.createElement("div");
        groupList.className = "profile-group-list";
        const footer = document.createElement("div");
        footer.className = "profile-card-footer";
        const addGroup = document.createElement("button");
        addGroup.type = "button";
        addGroup.className = "profile-add-btn";
        addGroup.textContent = "Add pitch group";
        addGroup.addEventListener("click", () => addGroupToExtractionProfile(profile));
        const validation = document.createElement("span");
        validation.className = "profile-validation";
        footer.append(addGroup, validation);
        body.append(settings, groupList, footer);
        card.append(header, body);
        els.extractionProfileList.appendChild(card);

        renderProfileGroups(profile, groupList, card, summary, validation);
        updateProfileCardStatus(profile, card, summary, validation);
    });
    updateActiveProfileVisualization();
    syncConversionLockUi();
}

function resetExtractionProfileState() {
    extractionProfileState = createExtractionProfileState();
    setProfileEditorMessage("");
    renderExtractionProfiles();
    renderProfileAssignments();
}

function ensureSegmentProfileAssignment(segment) {
    if (!extractionProfileState) return null;
    const assigned = extractionProfileState.profiles.find(
        profile => profile.id === segment.profileId
    );
    if (assigned) return assigned;
    const fallback = activeExtractionProfile();
    segment.profileId = fallback ? fallback.id : null;
    return fallback;
}

function appendProfileOptions(select) {
    extractionProfileState.profiles.forEach(profile => {
        const option = document.createElement("option");
        option.value = String(profile.id);
        option.textContent = extractionProfileName(profile);
        select.appendChild(option);
    });
}

function mediaAssignmentMetadata(file) {
    if (file.kind === "video") {
        if (file.videoError) return `Video error · ${file.videoError}`;
        if (!file.videoMeta) return "Video · inspecting metadata…";
        return `Video · ${formatPlaybackTime(file.videoMeta.duration)} · ` +
            `${file.videoMeta.width}×${file.videoMeta.height}`;
    }
    if (!file.imageMeta) return "Image";
    return `Image · ${file.imageMeta.width}×${file.imageMeta.height}`;
}

function renderSegmentAssignments() {
    const segments = previewFile ? segmentState.segments : [];
    els.profileAssignmentTitle.textContent = "Segment profile assignments";
    els.profileAssignmentDescription.textContent =
        "Choose which reusable extraction profile belongs to each marked segment.";
    els.profileAssignmentEmpty.textContent = "Mark a segment to assign an extraction profile.";
    els.profileAssignmentEmpty.style.display = segments.length > 0 ? "none" : "block";

    segments.forEach((segment, index) => {
        const assigned = ensureSegmentProfileAssignment(segment);
        const row = document.createElement("div");
        row.className = "profile-assignment-row";
        const color = document.createElement("span");
        color.className = "segment-color";
        color.style.backgroundColor = SEGMENT_COLORS[(segment.id - 1) % SEGMENT_COLORS.length];
        const details = document.createElement("div");
        details.className = "profile-assignment-details";
        const title = document.createElement("strong");
        title.textContent = `Segment ${index + 1}`;
        const range = document.createElement("span");
        range.textContent = segment.end == null
            ? `${formatSegmentTime(segment.start)} → waiting for end`
            : `${formatSegmentTime(segment.start)} → ${formatSegmentTime(segment.end)}`;
        details.append(title, range);

        const select = document.createElement("select");
        select.className = "profile-assignment-select";
        select.setAttribute("aria-label", `Extraction profile for Segment ${index + 1}`);
        appendProfileOptions(select);
        select.value = assigned ? String(assigned.id) : "";
        select.addEventListener("change", () => {
            segment.profileId = parseInt(select.value, 10);
            refreshConversionPlan();
        });
        row.append(color, details, select);
        els.profileAssignmentList.appendChild(row);
    });
}

function renderMediaAssignments() {
    const mode = workflowMode();
    els.profileAssignmentTitle.textContent = mode === "single-image"
        ? "Image profile assignment"
        : mode === "single-video-entire"
            ? "Video profile assignment"
            : "Batch media profile assignments";
    els.profileAssignmentDescription.textContent = mode === "single-image"
        ? "Choose the reusable profile used to render this image."
        : mode === "single-video-entire"
            ? "Choose the reusable profile used across the complete video."
            : "Select media to preview it, then assign one reusable profile to each input.";
    els.profileAssignmentEmpty.textContent = "Add an image or a media batch to assign profiles.";
    els.profileAssignmentEmpty.style.display = queuedFiles.length > 0 ? "none" : "block";

    queuedFiles.forEach(file => {
        const assigned = ensureMediaProfileAssignment(file);
        const row = document.createElement("div");
        row.className = "profile-assignment-row";
        if (file === profilePreviewFile) row.classList.add("preview-active");

        const choose = document.createElement("button");
        choose.type = "button";
        choose.className = "profile-assignment-select-media";
        choose.textContent = file === profilePreviewFile ? "✓" : "▶";
        choose.title = `Preview ${file.relPath || file.name}`;
        choose.setAttribute("aria-label", choose.title);
        choose.addEventListener("click", () => selectProfilePreviewMedia(file));

        const details = document.createElement("div");
        details.className = "profile-assignment-details";
        const title = document.createElement("strong");
        title.textContent = file.relPath || file.name;
        const metadata = document.createElement("span");
        metadata.textContent = mediaAssignmentMetadata(file);
        details.append(title, metadata);

        const select = document.createElement("select");
        select.className = "profile-assignment-select";
        select.setAttribute("aria-label", `Extraction profile for ${file.relPath || file.name}`);
        appendProfileOptions(select);
        select.value = assigned ? String(assigned.id) : "";
        select.addEventListener("change", () => {
            file.profileId = parseInt(select.value, 10);
            if (file === profilePreviewFile) {
                extractionProfileState.activeProfileId = file.profileId;
                renderExtractionProfiles();
            }
            refreshConversionPlan();
        });

        row.append(choose, details, select);
        row.addEventListener("click", event => {
            if (event.target === select || event.target.closest("select")) return;
            if (event.target !== choose) selectProfilePreviewMedia(file);
        });
        els.profileAssignmentList.appendChild(row);
    });
}

function renderProfileAssignments() {
    if (!els.profileAssignmentList || !extractionProfileState) return;
    els.profileAssignmentList.innerHTML = "";
    if (isSegmentedVideoMode()) renderSegmentAssignments();
    else renderMediaAssignments();
    syncConversionLockUi();
}

function setupExtractionProfileEditor() {
    resetExtractionProfileState();
    els.addExtractionProfileBtn.addEventListener("click", createExtractionProfile);
    els.profileMaskToggle.addEventListener("change", scheduleActiveProfileMasks);
    els.profilePreviewVideo.addEventListener("loadedmetadata", scheduleActiveProfileMasks);
    els.profilePreviewImage.addEventListener("load", scheduleActiveProfileMasks);
    els.profilePreviewVideo.addEventListener("play", () => {
        if (!els.previewVideo.paused) els.previewVideo.pause();
    });
    if (window.ResizeObserver) {
        profilePreviewResizeObserver = new ResizeObserver(scheduleActiveProfileMasks);
        profilePreviewResizeObserver.observe(els.profilePreviewStage);
    } else {
        window.addEventListener("resize", scheduleActiveProfileMasks);
    }
    window.addEventListener("beforeunload", () => {
        if (profileMaskRenderRequest != null) cancelAnimationFrame(profileMaskRenderRequest);
    });
}

function resetSegmentState() {
    segmentState = { segments: [], nextId: 1, openSegmentId: null };
}

function getSegmentState() {
    return segmentState;
}

function setSegmentMessage(message, type = "info") {
    els.segmentRecorderMessage.textContent = message || "";
    els.segmentRecorderMessage.className = message
        ? `segment-message ${type}`
        : "segment-message";
}

function validateCompletedSegment(candidate, state) {
    return PanoDomain.validateCompletedSegment(candidate, state);
}

function renderSegmentTimeline() {
    els.videoSegmentOverlay.innerHTML = "";
    if (!previewFile || !Number.isFinite(els.previewVideo.duration)
        || els.previewVideo.duration <= 0) return;

    const state = getSegmentState();
    const duration = els.previewVideo.duration;
    const percentAt = time => Math.max(0, Math.min(100, time / duration * 100));

    state.segments.forEach((segment, index) => {
        const color = SEGMENT_COLORS[(segment.id - 1) % SEGMENT_COLORS.length];
        const startPct = percentAt(segment.start);
        const laneTop = 2 + (index % 4) * 4;

        if (segment.end != null) {
            const endPct = percentAt(segment.end);
            const range = document.createElement("span");
            range.className = "video-segment-range";
            range.style.left = `${startPct}%`;
            range.style.width = `${Math.max(0, endPct - startPct)}%`;
            range.style.top = `${laneTop}px`;
            range.style.backgroundColor = color;
            els.videoSegmentOverlay.appendChild(range);

            for (const pct of [startPct, endPct]) {
                const marker = document.createElement("span");
                marker.className = "video-segment-marker";
                marker.style.left = `${pct}%`;
                marker.style.backgroundColor = color;
                els.videoSegmentOverlay.appendChild(marker);
            }
        } else {
            const marker = document.createElement("span");
            marker.className = "video-segment-marker draft";
            marker.style.left = `${startPct}%`;
            marker.style.color = color;
            els.videoSegmentOverlay.appendChild(marker);
        }
    });
}

function deleteSegment(id) {
    const state = getSegmentState();
    state.segments = state.segments.filter(segment => segment.id !== id);
    if (state.openSegmentId === id) state.openSegmentId = null;
    setSegmentMessage("");
    renderSegmentRecorder();
}

function renderSegmentRecorder() {
    const videoReady = !!previewFile && !previewRenderBlocked
        && els.previewVideo.readyState >= HTMLMediaElement.HAVE_METADATA;
    const state = previewFile ? getSegmentState() : null;
    const openSegment = state
        ? state.segments.find(segment => segment.id === state.openSegmentId)
        : null;

    els.segmentMarkStartBtn.disabled = !videoReady || !!openSegment;
    els.segmentMarkEndBtn.disabled = !videoReady || !openSegment;
    els.segmentList.innerHTML = "";
    els.segmentEmpty.style.display = state && state.segments.length > 0 ? "none" : "block";

    if (state) {
        state.segments.forEach((segment, index) => {
            const row = document.createElement("div");
            row.className = `segment-row${segment.end == null ? " draft" : ""}`;
            row.setAttribute("role", "group");
            row.setAttribute("aria-label", `Segment ${index + 1}`);

            const color = document.createElement("span");
            color.className = "segment-color";
            color.style.backgroundColor = SEGMENT_COLORS[(segment.id - 1) % SEGMENT_COLORS.length];

            const startValue = document.createElement("div");
            startValue.className = "segment-value";
            const startLabel = document.createElement("span");
            startLabel.className = "segment-value-label";
            startLabel.textContent = `Segment ${index + 1} · Start`;
            const startTime = document.createElement("time");
            startTime.textContent = formatSegmentTime(segment.start);
            startValue.append(startLabel, startTime);

            const endValue = document.createElement("div");
            endValue.className = "segment-value";
            const endLabel = document.createElement("span");
            endLabel.className = "segment-value-label";
            endLabel.textContent = "End";
            const endTime = document.createElement("time");
            endTime.textContent = segment.end == null
                ? "Waiting for end…"
                : formatSegmentTime(segment.end);
            endValue.append(endLabel, endTime);

            const duration = document.createElement("span");
            duration.className = "segment-duration";
            duration.textContent = segment.end == null
                ? "Draft"
                : `${(segment.end - segment.start).toFixed(2)}s`;

            const remove = document.createElement("button");
            remove.type = "button";
            remove.className = "segment-delete";
            remove.textContent = "×";
            remove.title = `Delete Segment ${index + 1}`;
            remove.setAttribute("aria-label", `Delete Segment ${index + 1}`);
            remove.addEventListener("click", () => deleteSegment(segment.id));

            row.append(color, startValue, endValue, duration, remove);
            els.segmentList.appendChild(row);
        });
    }

    renderSegmentTimeline();
    renderProfileAssignments();
    refreshConversionPlan();
}

function markSegmentStart() {
    if (!previewFile || !Number.isFinite(els.previewVideo.currentTime)) return;
    const state = getSegmentState();
    if (state.openSegmentId != null) {
        setSegmentMessage("Finish or delete the current draft before marking another start.", "error");
        return;
    }

    const segment = {
        id: state.nextId++,
        start: els.previewVideo.currentTime,
        end: null,
        profileId: activeExtractionProfile() ? activeExtractionProfile().id : null,
    };
    state.segments.push(segment);
    state.openSegmentId = segment.id;
    setSegmentMessage(`Start marked at ${formatSegmentTime(segment.start)}.`, "info");
    renderSegmentRecorder();
}

function markSegmentEnd() {
    if (!previewFile || !Number.isFinite(els.previewVideo.currentTime)) return;
    const state = getSegmentState();
    const segment = state.segments.find(item => item.id === state.openSegmentId);
    if (!segment) {
        setSegmentMessage("Mark a segment start first.", "error");
        return;
    }

    const candidate = { ...segment, end: els.previewVideo.currentTime };
    const validationError = validateCompletedSegment(candidate, state);
    if (validationError) {
        setSegmentMessage(validationError, "error");
        return;
    }

    segment.end = Math.max(segment.start, candidate.end);
    state.openSegmentId = null;
    setSegmentMessage(
        `Segment recorded: ${formatSegmentTime(segment.start)}–${formatSegmentTime(segment.end)}.`,
        "info"
    );
    renderSegmentRecorder();
}

function updatePreviewDirectionLabel() {
    const yaw = Math.abs(previewYaw) < 0.05 ? 0 : previewYaw;
    const pitch = Math.abs(previewPitch) < 0.05 ? 0 : previewPitch;
    els.videoDirection.textContent =
        `yaw ${yaw.toFixed(1)}° · pitch ${pitch.toFixed(1)}°`;
}

function updatePreviewTime() {
    const video = els.previewVideo;
    const duration = Number.isFinite(video.duration) ? video.duration : 0;
    const current = Number.isFinite(video.currentTime) ? video.currentTime : 0;
    if (!els.videoSeek.matches(":active")) {
        els.videoSeek.value = String(Math.min(current, duration));
    }
    els.videoTime.textContent =
        `${formatPlaybackTime(current)} / ${formatPlaybackTime(duration)}`;
}

function showPreviewError(message) {
    els.videoPlayerError.textContent = message;
    els.videoPlayerError.style.display = "block";
}

function clearPreviewError() {
    els.videoPlayerError.textContent = "";
    els.videoPlayerError.style.display = "none";
}

function stopPreviewFrameLoop() {
    if (previewFrameRequest == null) return;
    if (previewFrameRequestType === "video" && els.previewVideo.cancelVideoFrameCallback) {
        els.previewVideo.cancelVideoFrameCallback(previewFrameRequest);
    } else if (previewFrameRequestType === "animation") {
        cancelAnimationFrame(previewFrameRequest);
    }
    previewFrameRequest = null;
    previewFrameRequestType = null;
}

function renderPreviewFrame() {
    const video = els.previewVideo;
    if (!previewFile || previewRenderBlocked || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return;

    try {
        if (!previewRenderer) previewRenderer = new FaceRenderer(els.videoPreviewCanvas);
        const rect = els.videoPreviewCanvas.getBoundingClientRect();
        const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
        const width = Math.max(2, Math.round(rect.width * pixelRatio));
        const height = Math.max(2, Math.round(rect.height * pixelRatio));
        const activeProfile = activeExtractionProfile();
        const fov = activeProfile
            ? activeProfile.horizontalFov
            : PREVIEW_FOV_FALLBACK;

        previewRenderer.setEquirect(video);
        previewRenderer.drawView(
            { yaw: previewYaw, pitch: previewPitch },
            fov,
            width,
            height
        );
        els.videoPlayerLoading.style.display = "none";
    } catch (err) {
        previewRenderBlocked = true;
        els.previewVideo.pause();
        stopPreviewFrameLoop();
        showPreviewError(err.message || String(err));
        renderSegmentRecorder();
    }
}

function schedulePreviewFrame() {
    stopPreviewFrameLoop();
    if (els.previewVideo.paused || els.previewVideo.ended || previewRenderBlocked) return;

    if (els.previewVideo.requestVideoFrameCallback) {
        previewFrameRequestType = "video";
        previewFrameRequest = els.previewVideo.requestVideoFrameCallback(() => {
            previewFrameRequest = null;
            previewFrameRequestType = null;
            renderPreviewFrame();
            updatePreviewTime();
            schedulePreviewFrame();
        });
    } else {
        previewFrameRequestType = "animation";
        previewFrameRequest = requestAnimationFrame(() => {
            previewFrameRequest = null;
            previewFrameRequestType = null;
            renderPreviewFrame();
            updatePreviewTime();
            schedulePreviewFrame();
        });
    }
}

function resetPreviewDirection() {
    previewYaw = 0;
    previewPitch = 0;
    updatePreviewDirectionLabel();
    renderPreviewFrame();
}

function clearSegmentPreview(resetSegments = false) {
    if (!previewFile && !previewObjectUrl) {
        if (resetSegments) resetSegmentState();
        return;
    }
    stopPreviewFrameLoop();
    els.previewVideo.pause();
    els.previewVideo.removeAttribute("src");
    els.previewVideo.load();
    if (previewObjectUrl) URL.revokeObjectURL(previewObjectUrl);
    previewObjectUrl = null;
    previewFile = null;
    if (resetSegments) resetSegmentState();
    previewRenderBlocked = false;
    previewYaw = 0;
    previewPitch = 0;
    els.videoPlayPauseBtn.textContent = "Play";
    els.videoPlayPauseBtn.disabled = true;
    els.videoResetViewBtn.disabled = true;
    els.videoSeek.disabled = true;
    els.videoSeek.max = "0";
    els.videoSeek.value = "0";
    els.videoTime.textContent = "00:00 / 00:00";
    els.videoPlayerLoading.style.display = "flex";
    updatePreviewDirectionLabel();
    clearPreviewError();
    setSegmentMessage("");
}

function loadPreviewVideo(file) {
    if (!file || file === previewFile) return;

    clearSegmentPreview(false);
    resetSegmentState();
    previewFile = file;
    previewObjectUrl = URL.createObjectURL(file);
    previewRenderBlocked = false;
    previewYaw = 0;
    previewPitch = 0;
    els.videoPlayerLoading.textContent = "Loading video preview…";
    els.videoPlayerLoading.style.display = "flex";
    els.videoPlayPauseBtn.textContent = "Play";
    els.videoPlayPauseBtn.disabled = true;
    els.videoResetViewBtn.disabled = true;
    els.videoSeek.disabled = true;
    els.videoSeek.max = "0";
    els.videoSeek.value = "0";
    els.videoTime.textContent = "00:00 / 00:00";
    clearPreviewError();
    setSegmentMessage("");
    updatePreviewDirectionLabel();

    els.previewVideo.src = previewObjectUrl;
    els.previewVideo.load();
    renderSegmentRecorder();
}

function clearProfilePreviewMedia() {
    els.profilePreviewVideo.pause();
    els.profilePreviewVideo.removeAttribute("src");
    els.profilePreviewVideo.load();
    els.profilePreviewVideo.hidden = true;
    els.profilePreviewImage.removeAttribute("src");
    els.profilePreviewImage.hidden = true;
    if (profilePreviewObjectUrl) URL.revokeObjectURL(profilePreviewObjectUrl);
    profilePreviewObjectUrl = null;
    profilePreviewFile = null;
    els.profilePreviewPlaceholder.style.display = "grid";
    els.profilePreviewMediaName.textContent = "No media selected";
    if (extractionViewOverlay) extractionViewOverlay.clear();
}

function selectProfilePreviewMedia(file) {
    if (!file || !queuedFiles.includes(file)) {
        clearProfilePreviewMedia();
        renderProfileAssignments();
        return;
    }

    if (file !== profilePreviewFile) {
        clearProfilePreviewMedia();
        profilePreviewFile = file;
        profilePreviewObjectUrl = URL.createObjectURL(file);
        els.profilePreviewPlaceholder.style.display = "none";
        els.profilePreviewMediaName.textContent = file.relPath || file.name;
        if (file.kind === "video") {
            els.profilePreviewVideo.hidden = false;
            els.profilePreviewVideo.src = profilePreviewObjectUrl;
            els.profilePreviewVideo.load();
        } else {
            els.profilePreviewImage.hidden = false;
            els.profilePreviewImage.src = profilePreviewObjectUrl;
        }
    }

    const assigned = ensureMediaProfileAssignment(file);
    if (assigned) extractionProfileState.activeProfileId = assigned.id;
    renderExtractionProfiles();
    renderProfileAssignments();
    scheduleActiveProfileMasks();
}

function syncWorkflowUi() {
    const mode = workflowMode();
    const hasMedia = mode !== "empty";
    els.profileWorkspaceCard.style.display = hasMedia ? "block" : "none";
    els.videoPlayerCard.style.display = isSingleVideoMode(mode) ? "block" : "none";
    const useSegments = mode === "segmented-video";
    els.segmentRecorder.hidden = !useSegments;
    els.segmentRecorder.style.display = useSegments ? "block" : "none";
    els.videoSegmentOverlay.style.display = useSegments ? "block" : "none";
    els.singleVideoWorkflow.value = useSegments ? "segments" : "entire";
    els.advancedVideoSummary.textContent = useSegments ? "Marked segments" : "Entire video";
    els.singleVideoWorkflowDescription.textContent = useSegments
        ? "Render only marked time ranges and assign a reusable extraction profile to each segment."
        : "Sample the complete video with the selected frame-sampling strategy and use one assigned extraction profile.";
    if (useSegments) els.advancedVideoSettings.open = true;

    if (isSingleVideoMode(mode)) {
        const video = queuedFiles[0];
        loadPreviewVideo(video);
        els.profileWorkspaceDescription.textContent = useSegments
            ? "Preview the video and visualize profiles assigned to its marked segments."
            : "Preview the complete video and visualize its assigned extraction profile.";
    } else {
        clearSegmentPreview(false);
        els.profileWorkspaceDescription.textContent = mode === "batch"
            ? "Select a batch item to preview its media and assigned extraction profile."
            : "Preview the image and visualize its assigned extraction profile.";
    }

    if (!hasMedia) {
        clearProfilePreviewMedia();
    } else {
        const selected = queuedFiles.includes(profilePreviewFile)
            ? profilePreviewFile
            : queuedFiles[0];
        if (selected !== profilePreviewFile) selectProfilePreviewMedia(selected);
    }
    renderProfileAssignments();
}

function setupVideoPreviewPlayer() {
    const video = els.previewVideo;
    const canvas = els.videoPreviewCanvas;
    let dragging = false;
    let lastX = 0;
    let lastY = 0;

    els.videoPlayPauseBtn.addEventListener("click", async () => {
        if (video.paused || video.ended) {
            if (video.ended) video.currentTime = 0;
            try { await video.play(); }
            catch (err) { showPreviewError(err.message || "Video playback could not start."); }
        } else {
            video.pause();
        }
    });

    els.videoSeek.addEventListener("input", () => {
        if (!Number.isFinite(video.duration)) return;
        video.currentTime = Math.min(parseFloat(els.videoSeek.value) || 0, video.duration);
        updatePreviewTime();
    });

    els.videoResetViewBtn.addEventListener("click", resetPreviewDirection);
    els.singleVideoWorkflow.addEventListener("change", () => {
        singleVideoWorkflow = els.singleVideoWorkflow.value === "segments"
            ? "segments"
            : "entire";
        if (singleVideoWorkflow === "segments") els.advancedVideoSettings.open = true;
        updateFileList();
    });
    els.segmentMarkStartBtn.addEventListener("click", markSegmentStart);
    els.segmentMarkEndBtn.addEventListener("click", markSegmentEnd);

    video.addEventListener("loadedmetadata", () => {
        const duration = Number.isFinite(video.duration) ? video.duration : 0;
        els.videoSeek.max = String(duration);
        els.videoSeek.value = "0";
        els.videoSeek.disabled = false;
        els.videoPlayPauseBtn.disabled = false;
        els.videoResetViewBtn.disabled = false;
        updatePreviewTime();
        renderSegmentRecorder();
    });
    video.addEventListener("loadeddata", renderPreviewFrame);
    video.addEventListener("play", () => {
        if (!els.profilePreviewVideo.paused) els.profilePreviewVideo.pause();
        els.videoPlayPauseBtn.textContent = "Pause";
        schedulePreviewFrame();
    });
    video.addEventListener("pause", () => {
        els.videoPlayPauseBtn.textContent = video.ended ? "Replay" : "Play";
        stopPreviewFrameLoop();
        renderPreviewFrame();
        updatePreviewTime();
    });
    video.addEventListener("ended", () => {
        els.videoPlayPauseBtn.textContent = "Replay";
        stopPreviewFrameLoop();
        updatePreviewTime();
    });
    video.addEventListener("seeked", () => {
        renderPreviewFrame();
        updatePreviewTime();
    });
    video.addEventListener("timeupdate", updatePreviewTime);
    video.addEventListener("error", () => {
        if (!previewFile) return;
        previewRenderBlocked = true;
        els.videoPlayerLoading.style.display = "none";
        showPreviewError(
            `Couldn't preview ${previewFile.name}. Its codec may not be supported by this browser.`
        );
        renderSegmentRecorder();
    });

    canvas.addEventListener("pointerdown", e => {
        if (!previewFile || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return;
        dragging = true;
        lastX = e.clientX;
        lastY = e.clientY;
        canvas.classList.add("dragging");
        canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener("pointermove", e => {
        if (!dragging) return;
        const dx = e.clientX - lastX;
        const dy = e.clientY - lastY;
        lastX = e.clientX;
        lastY = e.clientY;
        previewYaw = normalizeYaw(previewYaw - dx * PREVIEW_DRAG_DEGREES_PER_PIXEL);
        previewPitch = Math.max(-89, Math.min(89,
            previewPitch + dy * PREVIEW_DRAG_DEGREES_PER_PIXEL));
        updatePreviewDirectionLabel();
        renderPreviewFrame();
    });
    const finishDrag = e => {
        if (!dragging) return;
        dragging = false;
        canvas.classList.remove("dragging");
        if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
    };
    canvas.addEventListener("pointerup", finishDrag);
    canvas.addEventListener("pointercancel", finishDrag);

    window.addEventListener("resize", renderPreviewFrame);
    window.addEventListener("beforeunload", () => {
        stopPreviewFrameLoop();
        if (previewObjectUrl) URL.revokeObjectURL(previewObjectUrl);
        if (profilePreviewObjectUrl) URL.revokeObjectURL(profilePreviewObjectUrl);
    });
    updatePreviewDirectionLabel();
    renderSegmentRecorder();
}

// ---------- Video element lifecycle ----------

// Lazy-open a video element for a file. Reused across frames of the same file
// (and across chunks if the video spans multiple ZIP parts).
async function getVideoElement(file) {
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
            }, CONVERSION_VIDEO_LOAD_TIMEOUT_MS);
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

function releaseVideoElement(file) {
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

function cleanupVideoElements(files = queuedFiles) {
    for (const file of files) releaseVideoElement(file);
}

async function seekVideo(videoEl, t, timeoutMs = CONVERSION_VIDEO_SEEK_TIMEOUT_MS) {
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

// ---------- Conversion ----------

function showError(msg) {
    els.errorBox.textContent = msg;
    els.errorBox.style.display = "block";
}
function clearError() {
    els.errorBox.textContent = "";
    els.errorBox.style.display = "none";
}

function computeOutDimensions(equirectWidth, profile, sizeSetting, maxTextureSize) {
    let width = sizeSetting === "match"
        ? Math.max(1, Math.floor(equirectWidth / 4 * (profile.horizontalFov / 90)))
        : Math.max(1, parseInt(sizeSetting, 10));
    let height = Math.max(1, Math.round(width / profile.aspectRatio));
    const scale = Math.min(1, maxTextureSize / width, maxTextureSize / height);
    width = Math.max(1, Math.floor(width * scale));
    height = Math.max(1, Math.floor(height * scale));
    return { width, height };
}

function stemPath(relPath) {
    return PanoDomain.stemPath(relPath);
}

function mediaOutputLocation(file, outputLocations = null) {
    const assigned = outputLocations && outputLocations.get(file);
    if (assigned) return assigned;
    const base = baseMediaOutputLocation(file);
    return {
        parent: base.parent,
        mediaId: base.mediaStem,
        sourceStem: base.mediaStem,
    };
}

function profileViewFolders(view) {
    return {
        groupFolder: `group_${String(view.groupIndex + 1).padStart(3, "0")}`,
        viewFolder: `view_${String(view.groupViewIndex + 1).padStart(3, "0")}`,
    };
}

// 35mm-equivalent focal from a horizontal FOV on a square sensor (36 mm wide).
// f = (36/2) / tan(fov/2). 90° -> 18 mm; 60° -> 31.18 mm; 120° -> 10.39 mm.
function focal35mmFromFov(fovDeg) {
    const half = (fovDeg / 2) * Math.PI / 180;
    return 18 / Math.tan(half);
}

// Minimal RealityScan XMP sidecar: fixed calibration only, no pose.
// CalibrationPrior="exact" tells RS not to refine the intrinsics.
// No xcr:Rotation / xcr:Position / xcr:PosePrior — alignment solves pose freely.
function buildXmp(fovDeg) {
    const f = focal35mmFromFov(fovDeg).toFixed(6);
    return `<x:xmpmeta xmlns:x="adobe:ns:meta/">
  <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
    <rdf:Description xcr:Version="3"
       xcr:DistortionModel="perspective" xcr:DistortionCoeficients="0 0 0 0 0 0"
       xcr:FocalLength35mm="${f}" xcr:Skew="0" xcr:AspectRatio="1"
       xcr:PrincipalPointU="0" xcr:PrincipalPointV="0"
       xcr:CalibrationPrior="exact" xcr:CalibrationGroup="-1" xcr:DistortionGroup="-1"
       xcr:InTexturing="1" xcr:InMeshing="1"
       xmlns:xcr="http://www.capturingreality.com/ns/xcr/1.1#"/>
  </rdf:RDF>
</x:xmpmeta>
`;
}

async function convertAll() {
    if (conversionInProgress) return;
    const jobFiles = queuedFiles.slice();
    setConversionInProgress(true);
    clearError();
    els.downloadBox.style.display = "none";

    try {
        const sizeSetting = els.sizeSelect.value;
        const format = outputImageFormat();
        const sampling = frameSamplingFromInput(true);
        const writeXmp = !!(els.writeXmp && els.writeXmp.checked);
        const baseName = currentBaseName();
        const issue = extractionIssue(jobFiles);
        if (issue) throw new Error(issue);
        if (!renderer) renderer = new FaceRenderer();

        const outputPlan = allocateMediaOutputLocations(jobFiles);
        const units = expandToUnits(jobFiles, sampling);
        const chunks = planChunks(units, sizeSetting, format);
        const totalSteps = units.reduce(
            (sum, unit) => sum + unit.profileDefinition.views.length,
            0
        );
        let stepsDone = 0;

        if (totalSteps === 0) {
            throw new Error("Nothing to render. Add at least one image or video.");
        }

        els.progress.style.display = "block";
        els.progressBar.style.width = "0%";

        for (let ci = 0; ci < chunks.length; ci++) {
            const chunk = chunks[ci];
            const zip = new JSZip();
            if (chunks.length > 1) {
                els.progressLabel.textContent = `Part ${ci + 1} of ${chunks.length}`;
                els.progressLabel.style.display = "block";
            } else {
                els.progressLabel.style.display = "none";
            }

            for (const u of chunk) {
                if (u.kind === "image") {
                    await renderImageUnit(
                        u, zip, sizeSetting, format, writeXmp, outputPlan.locations
                    );
                } else {
                    await renderFrameUnit(
                        u, zip, sizeSetting, format, writeXmp, outputPlan.locations
                    );
                }
                stepsDone += u.profileDefinition.views.length;
                const pct = Math.floor((stepsDone / totalSteps) * 100);
                els.progressBar.style.width = pct + "%";
            }

            els.progressText.textContent = `Packaging part ${ci + 1}/${chunks.length}…`;
            const zipBlob = await zip.generateAsync({ type: "blob" });
            const partLabel = chunks.length > 1
                ? `_part${String(ci + 1).padStart(2, "0")}_of_${String(chunks.length).padStart(2, "0")}`
                : "";
            const zipName = `${baseName}_views_${format.value}${partLabel}.zip`;
            await downloadBlob(zipBlob, zipName);
        }

        els.downloadLink.style.display = "none";
        const summary = chunks.length === 1
            ? "Your extracted views are ready — check your downloads folder."
            : `${chunks.length} ZIPs downloaded — check your downloads folder. ` +
              `(Your browser may have asked permission for multiple downloads; allow it to receive every part.)`;
        els.downloadBox.querySelector("p").textContent = summary;
        els.downloadBox.style.display = "block";
        els.progressText.textContent =
            `Done — ${units.length} source frame${units.length === 1 ? "" : "s"}, ` +
            `${stepsDone} rendered view${stepsDone === 1 ? "" : "s"}, ` +
            `${chunks.length} ZIP${chunks.length === 1 ? "" : "s"}.`;
    } catch (err) {
        console.error(err);
        showError(err.message || String(err));
    } finally {
        cleanupVideoElements(jobFiles);
        setConversionInProgress(false);
        updateFileList();
    }
}

// Profile-driven image output keeps source folders and groups each rendered
// perspective by the profile's group and candidate-view indices.
async function renderImageUnit(
    unit, zip, sizeSetting, format, writeXmp, outputLocations = null
) {
    const file = unit.file;
    const location = mediaOutputLocation(file, outputLocations);
    const bitmap = await createImageBitmap(file);
    try {
        renderer.setEquirect(bitmap);
        const profile = unit.profileDefinition;
        const dimensions = computeOutDimensions(
            bitmap.width,
            profile,
            sizeSetting,
            renderer.maxTextureSize
        );
        const xmpText = writeXmp ? buildXmp(profile.horizontalFov) : null;
        for (const view of profile.views) {
            const folders = profileViewFolders(view);
            const blob = await renderer.renderView(
                view,
                profile.horizontalFov,
                dimensions.width,
                dimensions.height,
                format.mimeType
            );
            const base = `${location.parent}${location.mediaId}/` +
                `${folders.groupFolder}/${folders.viewFolder}/${location.mediaId}`;
            zip.file(`${base}.${format.extension}`, blob);
            if (xmpText) zip.file(`${base}.xmp`, xmpText);
            els.progressText.textContent =
                `${file.relPath || file.name} · ${folders.groupFolder}/${folders.viewFolder}`;
            await new Promise(r => setTimeout(r, 0));
        }
    } finally {
        if (typeof bitmap.close === "function") bitmap.close();
    }
}

// Render one marked-segment frame into:
// video/segment_###/group_###/view_###/frame_######.(jpg|png)
function videoFrameOutputBase(file, unit, view, outputLocations = null) {
    const location = mediaOutputLocation(file, outputLocations);
    const videoStem = location.mediaId || "video";
    const segmentFolder = unit.segmentIndex == null
        ? null
        : `segment_${String(unit.segmentIndex + 1).padStart(3, "0")}`;
    const { groupFolder, viewFolder } = profileViewFolders(view);
    const frameName = `frame_${String(unit.frameIndex + 1).padStart(6, "0")}`;
    const rangeFolder = segmentFolder ? `${segmentFolder}/` : "";
    return {
        videoStem,
        segmentFolder,
        groupFolder,
        viewFolder,
        frameName,
        base: `${location.parent}${videoStem}/${rangeFolder}` +
            `${groupFolder}/${viewFolder}/${frameName}`,
    };
}

async function renderFrameUnit(
    unit, zip, sizeSetting, format, writeXmp, outputLocations = null
) {
    const file = unit.file;
    const profile = unit.profileDefinition;

    const videoEl = await getVideoElement(file);
    await seekVideo(videoEl, unit.time);
    renderer.setEquirect(videoEl);
    const dimensions = computeOutDimensions(
        videoEl.videoWidth,
        profile,
        sizeSetting,
        renderer.maxTextureSize
    );
    const xmpText = writeXmp ? buildXmp(profile.horizontalFov) : null;
    for (const view of profile.views) {
        const output = videoFrameOutputBase(file, unit, view, outputLocations);
        const blob = await renderer.renderView(
            view,
            profile.horizontalFov,
            dimensions.width,
            dimensions.height,
            format.mimeType
        );
        zip.file(`${output.base}.${format.extension}`, blob);
        if (xmpText) zip.file(`${output.base}.xmp`, xmpText);
        els.progressText.textContent =
            `${output.videoStem} · ${output.segmentFolder ? `${output.segmentFolder} · ` : ""}` +
            `${output.groupFolder}/${output.viewFolder} · ` +
            `${output.frameName} @ ${unit.time.toFixed(2)}s`;
        await new Promise(r => setTimeout(r, 0));
    }
}

// ---------- Init ----------

document.addEventListener("DOMContentLoaded", () => {
    setupDropZone();
    setupExtractionProfileEditor();
    setupVideoPreviewPlayer();
    setupSizeSelect();
    setupImageFormatSelect();
    setupIntervalInput();
    els.convertBtn.addEventListener("click", convertAll);
});
