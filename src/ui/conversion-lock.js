// © 2026 Epic Games, Inc. RealityScan® is a trademark of Epic Games, Inc.
// This tool is provided under the RealityScan End User License Agreement:
// https://www.realityscan.com/eula

export function createConversionLock(elements, { syncFrameSamplingUi }) {
    let conversionInProgress = false;

    function lockedControls() {
        return [
            elements.fileInput,
            elements.folderInput,
            elements.pickFilesBtn,
            elements.pickFolderBtn,
            elements.clearBtn,
            elements.singleVideoWorkflow,
            elements.segmentMarkStartBtn,
            elements.segmentMarkEndBtn,
            elements.addExtractionProfileBtn,
            elements.frameSamplingMode,
            elements.intervalInput,
            elements.outputName,
            elements.sizeSelect,
            elements.imageFormat,
            elements.writeXmp,
            elements.convertBtn,
            ...document.querySelectorAll(
                "#extractionProfileList button, #extractionProfileList input, " +
                "#extractionProfileList select, #segmentList button, " +
                "#profileAssignmentList button, #profileAssignmentList select"
            ),
        ].filter(Boolean);
    }

    function syncUi() {
        const controls = new Set(lockedControls());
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

    function setInProgress(inProgress) {
        conversionInProgress = Boolean(inProgress);
        elements.convertBtn.textContent = conversionInProgress ? "Converting…" : "Convert";
        elements.dropZone.classList.toggle("conversion-locked", conversionInProgress);
        elements.dropZone.setAttribute("aria-disabled", String(conversionInProgress));
        const container = document.querySelector(".container");
        if (container) {
            container.setAttribute("aria-busy", String(conversionInProgress));
        }
        syncUi();
        syncFrameSamplingUi();
    }

    return {
        isInProgress: () => conversionInProgress,
        setInProgress,
        syncUi,
    };
}
