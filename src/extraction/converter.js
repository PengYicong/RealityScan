// © 2026 Epic Games, Inc. RealityScan® is a trademark of Epic Games, Inc.
// This tool is provided under the RealityScan End User License Agreement:
// https://www.realityscan.com/eula

import { allocateMediaOutputLocations, planChunks } from "../domain/index.js";
import { cleanupVideoElements, getVideoElement, seekVideo } from "../media/video-session.js";
import { FaceRenderer } from "../rendering/perspective-renderer.js";
import { downloadBlob } from "./zip-download.js";
import {
    buildXmp,
    computeOutDimensions,
    mediaOutputLocation,
    profileViewFolders,
    videoFrameOutputBase,
} from "./output-paths.js";

export function createConverter(elements, {
    getFiles,
    planner,
    fileSummary,
    conversionLock,
    errors,
}) {
    const els = elements;
    let renderer = null;

    async function convertAll() {
        if (conversionLock.isInProgress()) return;
        const jobFiles = getFiles().slice();
        conversionLock.setInProgress(true);
        errors.clear();
        els.downloadBox.style.display = "none";

        try {
            const sizeSetting = els.sizeSelect.value;
            const format = fileSummary.outputImageFormat();
            const sampling = fileSummary.frameSamplingFromInput(true);
            const writeXmp = !!(els.writeXmp && els.writeXmp.checked);
            const baseName = fileSummary.currentBaseName();
            const issue = planner.extractionIssue(jobFiles, sampling);
            if (issue) throw new Error(issue);
            if (!renderer) renderer = new FaceRenderer();

            const outputPlan = allocateMediaOutputLocations(jobFiles);
            const units = planner.expandToUnits(jobFiles, sampling);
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
            errors.show(err.message || String(err));
        } finally {
            cleanupVideoElements(jobFiles);
            conversionLock.setInProgress(false);
            fileSummary.update();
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

    return { convertAll };
}
