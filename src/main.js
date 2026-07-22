// © 2026 Epic Games, Inc. RealityScan® is a trademark of Epic Games, Inc.
// This tool is provided under the RealityScan End User License Agreement:
// https://www.realityscan.com/eula

import { createConverter } from "./extraction/converter.js";
import { createExtractionPlanner } from "./extraction/extraction-planner.js";
import { createMediaQueue } from "./media/media-queue.js";
import { getAppElements } from "./ui/elements.js";
import { createConversionLock } from "./ui/conversion-lock.js";
import { createErrorPresenter } from "./ui/errors.js";
import { createFileSummary } from "./ui/file-summary.js";
import { createProfileEditor } from "./ui/profile-editor.js";
import { createVideoWorkspace } from "./ui/video-workspace.js";

document.addEventListener("DOMContentLoaded", () => {
    const elements = getAppElements();
    const errors = createErrorPresenter(elements);

    let mediaQueue;
    let videoWorkspace;
    let fileSummary;
    let conversionLock;

    const getFiles = () => mediaQueue ? mediaQueue.files : [];

    const profileEditor = createProfileEditor(elements, {
        getFiles,
        getSegments: () => videoWorkspace ? videoWorkspace.getSegments() : [],
        getWorkflowMode: () => videoWorkspace
            ? videoWorkspace.workflowMode()
            : "empty",
        getSegmentPreviewFile: () => videoWorkspace
            ? videoWorkspace.getPreviewFile()
            : null,
        onPlanChange: () => fileSummary && fileSummary.refresh(),
        onPerspectivePreviewChange: () => {
            if (videoWorkspace) videoWorkspace.renderPreviewFrame();
        },
        syncConversionLockUi: () => {
            if (conversionLock) conversionLock.syncUi();
        },
    });

    videoWorkspace = createVideoWorkspace(elements, {
        getFiles,
        profileEditor,
        onPlanChange: () => fileSummary && fileSummary.update(),
    });

    const planner = createExtractionPlanner({
        getFiles,
        getWorkflowMode: files => videoWorkspace.workflowMode(files),
        getSegments: () => videoWorkspace.getSegments(),
        getProfileById: profileId => profileEditor.profileById(profileId),
    });

    conversionLock = createConversionLock(elements, {
        syncFrameSamplingUi: () => {
            if (fileSummary) fileSummary.syncFrameSamplingUi();
        },
    });

    fileSummary = createFileSummary(elements, {
        getFiles,
        getWorkflowMode: () => videoWorkspace.workflowMode(),
        planner,
        syncWorkflowUi: () => videoWorkspace.syncWorkflowUi(),
        syncConversionLockUi: () => conversionLock.syncUi(),
        isConversionInProgress: () => conversionLock.isInProgress(),
    });

    mediaQueue = createMediaQueue(elements, {
        profileEditor,
        videoWorkspace,
        conversionLock,
        errors,
        onQueueChange: () => fileSummary.update(),
    });

    const converter = createConverter(elements, {
        getFiles,
        planner,
        fileSummary,
        conversionLock,
        errors,
    });

    mediaQueue.setup();
    profileEditor.setup();
    videoWorkspace.setup();
    fileSummary.setup();
    elements.convertBtn.addEventListener("click", converter.convertAll);
});
