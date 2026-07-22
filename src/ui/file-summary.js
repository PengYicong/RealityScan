// © 2026 Epic Games, Inc. RealityScan® is a trademark of Epic Games, Inc.
// This tool is provided under the RealityScan End User License Agreement:
// https://www.realityscan.com/eula

import {
    MAX_FRAME_INTERVAL,
    MIN_FRAME_INTERVAL,
    allocateMediaOutputLocations,
    deriveBaseName,
    estimateUnitBytes,
    formatBytes,
    normalizeFrameInterval,
    normalizeFrameSampling,
    planChunks,
    sanitizeName,
} from "../domain/index.js";

export function createFileSummary(elements, {
    getFiles,
    getWorkflowMode,
    planner,
    syncWorkflowUi,
    syncConversionLockUi,
    isConversionInProgress,
}) {
    const els = elements;

    function refreshConversionPlan() {
        if (getFiles().length > 0) updateFileList();
    }

    function frameIntervalFromInput(commit = false) {
        const interval = normalizeFrameInterval(els.intervalInput.value);
        if (commit) els.intervalInput.value = String(interval);
        return interval;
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

    // Pick a base name from the queued files:
    //   - If all files share a common top-level folder, use that folder's name
    //   - Else if exactly one file, use its filename stem
    //   - Else fall back to "pano2views"
    function currentBaseName() {
        const userVal = (els.outputName.value || "").trim();
        if (userVal) return sanitizeName(userVal) || "pano2views";
        return deriveBaseName(getFiles());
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

    // ---------- File list / summary display ----------

    function updateFileList() {
        const n = getFiles().length;
        const nImg = getFiles().filter(f => f.kind === "image").length;
        const nVid = getFiles().filter(f => f.kind === "video").length;
        const probingVideos = getFiles().filter(f => f.kind === "video" && !f.videoMeta && !f.videoError).length;
        const mode = getWorkflowMode();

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

        els.outputName.placeholder = deriveBaseName(getFiles());
        renderOutputNamingNotice(allocateMediaOutputLocations(getFiles()));

        const folders = new Set();
        for (const f of getFiles()) {
            const path = f.relPath || f.name;
            const idx = path.lastIndexOf("/");
            folders.add(idx >= 0 ? path.slice(0, idx) : "(loose files)");
        }
        const folderCount = folders.size;

        const sizeSetting = els.sizeSelect.value;
        const format = outputImageFormat();
        const sampling = frameSamplingFromInput();
        const units = planner.expandToUnits(getFiles(), sampling);
        const nFrames = units.filter(u => u.kind === "frame").length;
        const segmentCount = planner.completedSegmentEntries().length;
        const issue = probingVideos > 0 ? null : planner.extractionIssue(getFiles(), sampling);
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
        getFiles().slice(0, SHOW).forEach(f => {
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
        if (!isConversionInProgress()) els.intervalInput.disabled = !usesInterval;
        els.frameIntervalControl.classList.toggle("inactive", !usesInterval);
        if (usesInterval) {
            els.frameSamplingDescription.textContent =
                "Extract one frame every N seconds. Allowed range: 0.1–60 seconds. " +
                "Smaller intervals produce more frames and take longer.";
            return;
        }
        const rateCount = new Set(getFiles()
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

    return {
        setup() {
            setupSizeSelect();
            setupImageFormatSelect();
            setupIntervalInput();
        },
        update: updateFileList,
        refresh: refreshConversionPlan,
        syncFrameSamplingUi,
        frameSamplingFromInput,
        outputImageFormat,
        currentBaseName,
    };
}
