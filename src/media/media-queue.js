// © 2026 Epic Games, Inc. RealityScan® is a trademark of Epic Games, Inc.
// This tool is provided under the RealityScan End User License Agreement:
// https://www.realityscan.com/eula

import { isImage, isVideo, tagRelPath, walkEntry } from "./files.js";
import { forEachLimited, probeImage, probeVideo } from "./probe.js";
import { cleanupVideoElements } from "./video-session.js";

export function createMediaQueue(elements, {
    profileEditor,
    videoWorkspace,
    conversionLock,
    errors,
    onQueueChange,
}) {
    const els = elements;
    let queuedFiles = [];

    async function addFiles(files) {
        if (conversionLock.isInProgress()) {
            errors.show("Wait for the current conversion to finish before adding media.");
            return;
        }
        errors.clear();
        const incomingFiles = Array.from(files).filter(file => isImage(file) || isVideo(file));
        if (incomingFiles.length === 0) return;

        if (videoWorkspace.isSegmentedVideoMode() && videoWorkspace.getSegments().length > 0
            && incomingFiles.some(file => !queuedFiles.includes(file))
            && !window.confirm(
                "Adding more media switches to batch mode. Existing segment marks will be kept " +
                "but ignored while the batch is processed as whole media. Continue?"
            )) {
            return;
        }

        const newVideos = [];
        const newImages = [];
        const initialProfile = profileEditor.activeProfile();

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
        onQueueChange();
        // Probe video metadata/cadence and image dimensions concurrently; refresh
        // estimates as results land. Bound video decoding so large batches do not
        // start dozens of hidden playback pipelines at once.
        let imgProbed = 0;
        await Promise.all([
            forEachLimited(newVideos, 2, async v => {
                try {
                    v.videoMeta = await probeVideo(v, metadata => {
                        v.videoMeta = metadata;
                        onQueueChange();
                    });
                }
                catch (e) { v.videoError = e.message; }
                onQueueChange();
            }),
            forEachLimited(newImages, 16, async img => {
                img.imageMeta = await probeImage(img);
                if (++imgProbed % 16 === 0) onQueueChange();
            }).then(onQueueChange),
        ]);
    }

    async function handleDrop(e) {
        e.preventDefault();
        els.dropZone.classList.remove("dragging");
        if (conversionLock.isInProgress()) {
            errors.show("Wait for the current conversion to finish before adding media.");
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
            if (conversionLock.isInProgress()) return;
            cleanupVideoElements(queuedFiles);
            videoWorkspace.clearSegmentPreview(true);
            profileEditor.clearPreviewMedia();
            queuedFiles = [];
            videoWorkspace.resetWorkflow();
            onQueueChange();
        });
    }

    return {
        setup: setupDropZone,
        addFiles,
        get files() {
            return queuedFiles;
        },
    };
}
