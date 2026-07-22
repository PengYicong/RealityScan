// © 2026 Epic Games, Inc. RealityScan® is a trademark of Epic Games, Inc.
// Dependency-free domain logic shared by the browser UI and automated tests.

(function exposePanoDomain(root, factory) {
    const api = factory();
    if (typeof module === "object" && module.exports) module.exports = api;
    if (root) root.PanoDomain = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function createPanoDomain() {
    "use strict";

    const DEFAULT_FRAME_INTERVAL = 1;
    const MIN_FRAME_INTERVAL = 0.1;
    const MAX_FRAME_INTERVAL = 60;
    const FRAME_GRID_EPSILON = 1e-7;
    const SEGMENT_TIME_EPSILON = 0.005;
    const ZIP_BUDGET_BYTES = 800 * 1024 * 1024;
    const SOURCE_CADENCE_STRIDES = Object.freeze({
        "source-full": 1,
        "source-half": 2,
        "source-quarter": 4,
    });
    const DEFAULT_VIEW_COLORS = Object.freeze([
        "#ff5c5c", "#32b66c", "#8b6cff",
        "#f0a12b", "#27a9cf", "#e052a0",
    ]);

    // ---------- Profiles ----------

    function createDefaultExtractionProfile(id = 1, name = "Default 6-view") {
        return {
            id,
            name,
            horizontalFov: 90,
            aspectRatio: 1,
            expanded: true,
            nextGroupId: 4,
            groups: [
                {
                    id: 1,
                    pitch: 0,
                    count: 4,
                    selected: [true, true, true, true],
                    colorOffset: 0,
                    viewNames: ["front", "right", "back", "left"],
                },
                {
                    id: 2,
                    pitch: 90,
                    count: 1,
                    selected: [true],
                    colorOffset: 4,
                    viewNames: ["up"],
                },
                {
                    id: 3,
                    pitch: -90,
                    count: 1,
                    selected: [true],
                    colorOffset: 5,
                    viewNames: ["down"],
                },
            ],
        };
    }

    function extractionProfileName(profile) {
        const name = profile && profile.name ? profile.name.trim() : "";
        return name || `Profile ${profile ? profile.id : ""}`.trim();
    }

    function profileYawForView(index, count) {
        return index * 360 / count;
    }

    function isPolarProfilePitch(pitch) {
        return Math.abs(pitch) === 90;
    }

    function constrainPolarProfileGroup(group) {
        if (!isPolarProfilePitch(group.pitch)) return false;
        const yawZeroSelected = group.selected[0] !== false;
        const changed = group.count !== 1 || group.selected.length !== 1;
        group.count = 1;
        group.selected = [yawZeroSelected];
        if (changed) group.viewNames = null;
        return changed;
    }

    function resizeProfileHorizontalViews(group, nextCount) {
        const priorSelection = new Map();
        for (let index = 0; index < group.count; index++) {
            priorSelection.set(
                profileYawForView(index, group.count).toFixed(6),
                group.selected[index]
            );
        }
        group.count = nextCount;
        group.selected = Array.from({ length: nextCount }, (_unused, index) => {
            const prior = priorSelection.get(
                profileYawForView(index, nextCount).toFixed(6)
            );
            return prior === undefined ? true : prior;
        });
        group.viewNames = null;
    }

    function profileAspectLabel(aspectRatio) {
        const options = [
            [1, "1:1"],
            [16 / 9, "16:9"],
            [4 / 3, "4:3"],
            [3 / 2, "3:2"],
        ];
        const match = options.find(([value]) =>
            Math.abs(value - aspectRatio) < 0.000001
        );
        return match ? match[1] : `${aspectRatio.toFixed(3)}:1`;
    }

    function formatProfileDegrees(value) {
        return Number.isInteger(value)
            ? String(value)
            : value.toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
    }

    function profileCandidateCount(profile) {
        return profile.groups.reduce((sum, group) => sum + group.count, 0);
    }

    function profileSelectedCount(profile) {
        return profile.groups.reduce(
            (sum, group) => sum + group.selected.filter(Boolean).length,
            0
        );
    }

    function profileCandidateOffset(profile, groupIndex) {
        return profile.groups
            .slice(0, groupIndex)
            .reduce((sum, group) => sum + group.count, 0);
    }

    function profileColorForView(group, index, colors = DEFAULT_VIEW_COLORS) {
        return colors[(group.colorOffset + index) % colors.length];
    }

    function buildExtractionProfileDefinition(profile, colors = DEFAULT_VIEW_COLORS) {
        const views = [];
        let candidateNumber = 0;
        profile.groups.forEach((group, groupIndex) => {
            constrainPolarProfileGroup(group);
            for (let index = 0; index < group.count; index++) {
                candidateNumber++;
                if (!group.selected[index]) continue;
                const yaw = profileYawForView(index, group.count);
                views.push({
                    name: group.viewNames && group.viewNames[index]
                        ? group.viewNames[index]
                        : `Group ${groupIndex + 1} · yaw ${Number(yaw.toFixed(2))}°`,
                    displayLabel: String(candidateNumber),
                    yaw,
                    pitch: group.pitch,
                    roll: 0,
                    color: profileColorForView(group, index, colors),
                    groupId: group.id,
                    groupIndex,
                    groupViewIndex: index,
                });
            }
        });

        return {
            id: `profile-${profile.id}`,
            name: extractionProfileName(profile),
            horizontalFov: profile.horizontalFov,
            aspectRatio: profile.aspectRatio,
            views,
        };
    }

    // ---------- Segments and frame scheduling ----------

    function segmentEncloses(a, b) {
        return a.start <= b.start + SEGMENT_TIME_EPSILON
            && a.end >= b.end - SEGMENT_TIME_EPSILON;
    }

    function validateCompletedSegment(candidate, state) {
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

    function normalizeFrameInterval(value) {
        const parsed = typeof value === "number" ? value : Number.parseFloat(value);
        if (!Number.isFinite(parsed)) return DEFAULT_FRAME_INTERVAL;
        return Math.max(MIN_FRAME_INTERVAL, Math.min(MAX_FRAME_INTERVAL, parsed));
    }

    function normalizeFrameSampling(value) {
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

    function frameStepForMetadata(videoMeta, frameSampling) {
        const sampling = normalizeFrameSampling(frameSampling);
        if (sampling.mode === "interval") return sampling.interval;
        const frameRate = videoMeta && videoMeta.frameRate;
        if (!Number.isFinite(frameRate) || frameRate <= 0) return null;
        return sampling.stride / frameRate;
    }

    function scheduleWholeVideoFrameTimes(videoMeta, frameSampling) {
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

    function scheduleSegmentFrameTimes(videoMeta, segment, frameSampling) {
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

    // ---------- Output paths and ZIP planning ----------

    function stemPath(relPath) {
        return relPath.replace(/\.[^./]+$/, "");
    }

    function sanitizeName(value) {
        let name = String(value == null ? "" : value).normalize("NFC");
        name = name
            .replace(/[\u0000-\u001F\u007F-\u009F]/g, "_")
            .replace(/[<>:"/\\|?*]/g, "_")
            .replace(/[\u202A-\u202E\u2066-\u2069]/g, "_")
            .trim()
            .replace(/[ .]+$/g, "");
        if (!name || name === "." || name === "..") return "";
        if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9]|conin\$|conout\$)(?:\..*)?$/i.test(name)) {
            name = `_${name}`;
        }
        return name;
    }

    function deriveBaseName(files) {
        if (files.length === 0) return "pano2views";
        const topFolders = new Set();
        for (const file of files) {
            const path = file.relPath || file.name;
            const separatorAt = path.indexOf("/");
            topFolders.add(separatorAt >= 0 ? path.slice(0, separatorAt) : null);
        }
        if (topFolders.size === 1) {
            const only = [...topFolders][0];
            if (only) return sanitizeName(only);
            if (files.length === 1) return sanitizeName(stemPath(files[0].name));
        }
        return "pano2views";
    }

    function outputPathKey(parent, mediaId) {
        return `${parent}${mediaId}`.normalize("NFC").toLowerCase();
    }

    function baseMediaOutputLocation(file) {
        const rawPath = (file.relPath || file.name || "media").replace(/\\/g, "/");
        const parts = rawPath.split("/").filter(part =>
            part && part !== "." && part !== ".."
        );
        const rawFileName = parts.pop() || "media";
        const rawMediaStem = stemPath(rawFileName) || "media";
        const extensionAt = rawFileName.lastIndexOf(".");
        const rawExtension = extensionAt > 0 && extensionAt < rawFileName.length - 1
            ? rawFileName.slice(extensionAt + 1).toLowerCase()
            : (file.kind || "media");
        const sourceExtension = sanitizeName(rawExtension) || file.kind || "media";
        const mediaStem = sanitizeName(rawMediaStem) || "media";
        const parentParts = parts.map(sanitizeName).filter(Boolean);
        return {
            parent: parentParts.length > 0 ? `${parentParts.join("/")}/` : "",
            mediaStem,
            sourceExtension,
        };
    }

    function allocateMediaOutputLocations(files) {
        const entries = files.map((file, index) => {
            const base = baseMediaOutputLocation(file);
            const sourceLabel = file.relPath || file.name || `Media ${index + 1}`;
            return {
                file,
                index,
                sourceLabel,
                sortLabel: sourceLabel.normalize("NFC").toLowerCase(),
                base,
                baseKey: outputPathKey(base.parent, base.mediaStem),
            };
        });
        const baseCounts = new Map();
        entries.forEach(entry => {
            baseCounts.set(entry.baseKey, (baseCounts.get(entry.baseKey) || 0) + 1);
        });

        const ordered = entries.slice().sort((a, b) => {
            if (a.sortLabel < b.sortLabel) return -1;
            if (a.sortLabel > b.sortLabel) return 1;
            if (a.sourceLabel < b.sourceLabel) return -1;
            if (a.sourceLabel > b.sourceLabel) return 1;
            return a.index - b.index;
        });
        const used = new Set();
        const locations = new Map();
        const adjustments = [];

        ordered.forEach(entry => {
            const { base } = entry;
            const stemCollides = baseCounts.get(entry.baseKey) > 1;
            const preferredId = stemCollides
                ? `${base.mediaStem}_${base.sourceExtension}`
                : base.mediaStem;
            let mediaId = preferredId;
            let suffix = 2;
            while (used.has(outputPathKey(base.parent, mediaId))) {
                mediaId = `${preferredId}_${String(suffix++).padStart(3, "0")}`;
            }
            used.add(outputPathKey(base.parent, mediaId));
            const location = {
                parent: base.parent,
                mediaId,
                sourceStem: base.mediaStem,
            };
            locations.set(entry.file, location);
            if (mediaId !== base.mediaStem) {
                adjustments.push({
                    index: entry.index,
                    sourceLabel: entry.sourceLabel,
                    outputFolder: `${base.parent}${mediaId}/`,
                });
            }
        });

        adjustments.sort((a, b) => a.index - b.index);
        return { locations, adjustments };
    }

    function estimateOutputDimensions(srcWidth, sizeSetting, profile) {
        const width = sizeSetting === "match"
            ? Math.max(1, Math.floor(srcWidth / 4 * (profile.horizontalFov / 90)))
            : Math.max(1, parseInt(sizeSetting, 10));
        return {
            width,
            height: Math.max(1, Math.round(width / profile.aspectRatio)),
        };
    }

    function estimateUnitBytes(unit, sizeSetting, format) {
        const profile = unit.profileDefinition;
        if (!profile) return 0;
        if (sizeSetting === "match" && unit.kind === "image"
            && !(unit.file.imageMeta && unit.file.imageMeta.width)) {
            const formatScale = format.value === "png" ? 4 : 1.5;
            return Math.ceil(unit.file.size * formatScale);
        }
        const srcWidth = unit.kind === "frame"
            ? unit.file.videoMeta.width
            : (unit.file.imageMeta ? unit.file.imageMeta.width : 0);
        const dimensions = estimateOutputDimensions(srcWidth, sizeSetting, profile);
        return Math.ceil(
            profile.views.length * dimensions.width * dimensions.height
            * format.bytesPerPixel
        );
    }

    function planChunks(
        units,
        sizeSetting,
        format,
        budgetBytes = ZIP_BUDGET_BYTES
    ) {
        if (units.length === 0) return [];
        const chunks = [[]];
        let running = 0;
        for (const unit of units) {
            const estimatedBytes = estimateUnitBytes(unit, sizeSetting, format);
            const current = chunks[chunks.length - 1];
            if (current.length > 0 && running + estimatedBytes > budgetBytes) {
                chunks.push([unit]);
                running = estimatedBytes;
            } else {
                current.push(unit);
                running += estimatedBytes;
            }
        }
        return chunks;
    }

    function formatBytes(bytes) {
        if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
        if (bytes < 1024 * 1024 * 1024) {
            return `${(bytes / (1024 * 1024)).toFixed(0)} MB`;
        }
        return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
    }

    return Object.freeze({
        DEFAULT_FRAME_INTERVAL,
        MIN_FRAME_INTERVAL,
        MAX_FRAME_INTERVAL,
        FRAME_GRID_EPSILON,
        SEGMENT_TIME_EPSILON,
        ZIP_BUDGET_BYTES,
        SOURCE_CADENCE_STRIDES,
        DEFAULT_VIEW_COLORS,
        createDefaultExtractionProfile,
        extractionProfileName,
        profileYawForView,
        isPolarProfilePitch,
        constrainPolarProfileGroup,
        resizeProfileHorizontalViews,
        profileAspectLabel,
        formatProfileDegrees,
        profileCandidateCount,
        profileSelectedCount,
        profileCandidateOffset,
        profileColorForView,
        buildExtractionProfileDefinition,
        segmentEncloses,
        validateCompletedSegment,
        normalizeFrameInterval,
        normalizeFrameSampling,
        frameStepForMetadata,
        scheduleWholeVideoFrameTimes,
        scheduleSegmentFrameTimes,
        stemPath,
        sanitizeName,
        deriveBaseName,
        outputPathKey,
        baseMediaOutputLocation,
        allocateMediaOutputLocations,
        estimateOutputDimensions,
        estimateUnitBytes,
        planChunks,
        formatBytes,
    });
});
