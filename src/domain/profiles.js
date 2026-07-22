// © 2026 Epic Games, Inc. RealityScan® is a trademark of Epic Games, Inc.
// This tool is provided under the RealityScan End User License Agreement:
// https://www.realityscan.com/eula

export const DEFAULT_VIEW_COLORS = Object.freeze([
    "#ff5c5c", "#32b66c", "#8b6cff",
    "#f0a12b", "#27a9cf", "#e052a0",
]);

// ---------- Profiles ----------

export function createDefaultExtractionProfile(id = 1, name = "Default 6-view") {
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

export function extractionProfileName(profile) {
    const name = profile && profile.name ? profile.name.trim() : "";
    return name || `Profile ${profile ? profile.id : ""}`.trim();
}

export function profileYawForView(index, count) {
    return index * 360 / count;
}

export function isPolarProfilePitch(pitch) {
    return Math.abs(pitch) === 90;
}

export function constrainPolarProfileGroup(group) {
    if (!isPolarProfilePitch(group.pitch)) return false;
    const yawZeroSelected = group.selected[0] !== false;
    const changed = group.count !== 1 || group.selected.length !== 1;
    group.count = 1;
    group.selected = [yawZeroSelected];
    if (changed) group.viewNames = null;
    return changed;
}

export function resizeProfileHorizontalViews(group, nextCount) {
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

export function profileAspectLabel(aspectRatio) {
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

export function formatProfileDegrees(value) {
    return Number.isInteger(value)
        ? String(value)
        : value.toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
}

export function profileCandidateCount(profile) {
    return profile.groups.reduce((sum, group) => sum + group.count, 0);
}

export function profileSelectedCount(profile) {
    return profile.groups.reduce(
        (sum, group) => sum + group.selected.filter(Boolean).length,
        0
    );
}

export function profileCandidateOffset(profile, groupIndex) {
    return profile.groups
        .slice(0, groupIndex)
        .reduce((sum, group) => sum + group.count, 0);
}

export function profileColorForView(group, index, colors = DEFAULT_VIEW_COLORS) {
    return colors[(group.colorOffset + index) % colors.length];
}

export function buildExtractionProfileDefinition(profile, colors = DEFAULT_VIEW_COLORS) {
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
