// © 2026 Epic Games, Inc. RealityScan® is a trademark of Epic Games, Inc.
// This tool is provided under the RealityScan End User License Agreement:
// https://www.realityscan.com/eula

export function createErrorPresenter(elements) {
    return {
        show(message) {
            elements.errorBox.textContent = message;
            elements.errorBox.style.display = "block";
        },
        clear() {
            elements.errorBox.textContent = "";
            elements.errorBox.style.display = "none";
        },
    };
}
