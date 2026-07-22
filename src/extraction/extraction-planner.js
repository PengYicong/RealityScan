// © 2026 Epic Games, Inc. RealityScan® is a trademark of Epic Games, Inc.
// This tool is provided under the RealityScan End User License Agreement:
// https://www.realityscan.com/eula

import {
    buildExtractionProfileDefinition,
    normalizeFrameSampling,
    profileSelectedCount,
    scheduleSegmentFrameTimes,
    scheduleWholeVideoFrameTimes,
} from "../domain/index.js";

export function createExtractionPlanner({
    getFiles,
    getWorkflowMode,
    getSegments,
    getProfileById,
}) {
    function completedSegmentEntries() {
        return getSegments()
            .map((segment, segmentIndex) => ({ segment, segmentIndex }))
            .filter(({ segment }) => segment.end != null);
    }

    function extractionIssue(files = getFiles(), frameSampling = { mode: "interval" }) {
        for (const file of files) {
            if (file.kind !== "video") continue;
            if (!file.videoMeta) {
                return file.videoError || `${file.name} is still being inspected.`;
            }
        }

        const sampling = normalizeFrameSampling(frameSampling);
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

        if (getWorkflowMode(files) === "segmented-video") {
            if (getSegments().some(segment => segment.end == null)) {
                return "Finish or delete the draft segment before converting.";
            }
            const entries = completedSegmentEntries();
            if (entries.length === 0) {
                return "Mark at least one completed video segment before converting.";
            }
            for (const { segment, segmentIndex } of entries) {
                const profile = getProfileById(segment.profileId);
                if (!profile) {
                    return `Segment ${segmentIndex + 1} does not have an extraction profile.`;
                }
                if (profileSelectedCount(profile) === 0) {
                    return `The profile assigned to Segment ${segmentIndex + 1} has no selected views.`;
                }
            }
            return null;
        }

        for (const file of files) {
            const profile = getProfileById(file.profileId);
            const label = file.relPath || file.name;
            if (!profile) return `${label} does not have an extraction profile.`;
            if (profileSelectedCount(profile) === 0) {
                return `The profile assigned to ${label} has no selected views.`;
            }
        }
        return null;
    }

    // Expand images once, whole videos at the selected cadence, and a single
    // video's marked segments independently (including partial overlaps).
    function expandToUnits(files, frameSampling) {
        const units = [];
        const mode = getWorkflowMode(files);
        const sampling = normalizeFrameSampling(frameSampling);
        for (const file of files) {
            if (file.kind === "video" && mode === "segmented-video") {
                if (!file.videoMeta) continue;
                for (const { segment, segmentIndex } of completedSegmentEntries()) {
                    const profile = getProfileById(segment.profileId);
                    if (!profile || profileSelectedCount(profile) === 0) continue;
                    const definition = buildExtractionProfileDefinition(profile);
                    const times = scheduleSegmentFrameTimes(
                        file.videoMeta,
                        segment,
                        sampling
                    );
                    times.forEach((time, frameIndex) => {
                        units.push({
                            kind: "frame",
                            file,
                            frameIndex,
                            time,
                            segmentId: segment.id,
                            segmentIndex,
                            profileId: profile.id,
                            profileDefinition: definition,
                        });
                    });
                }
                continue;
            }

            const profile = getProfileById(file.profileId);
            if (!profile || profileSelectedCount(profile) === 0) continue;
            const definition = buildExtractionProfileDefinition(profile);
            if (file.kind === "image") {
                units.push({
                    kind: "image",
                    file,
                    profileId: profile.id,
                    profileDefinition: definition,
                });
                continue;
            }

            if (!file.videoMeta) continue;
            const times = scheduleWholeVideoFrameTimes(file.videoMeta, sampling);
            times.forEach((time, frameIndex) => {
                units.push({
                    kind: "frame",
                    file,
                    frameIndex,
                    time,
                    segmentId: null,
                    segmentIndex: null,
                    wholeVideo: true,
                    profileId: profile.id,
                    profileDefinition: definition,
                });
            });
        }
        return units;
    }

    return {
        completedSegmentEntries,
        extractionIssue,
        expandToUnits,
    };
}
