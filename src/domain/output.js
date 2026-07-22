// © 2026 Epic Games, Inc. RealityScan® is a trademark of Epic Games, Inc.
// This tool is provided under the RealityScan End User License Agreement:
// https://www.realityscan.com/eula

export const ZIP_BUDGET_BYTES = 800 * 1024 * 1024;

export function stemPath(relPath) {
    return relPath.replace(/\.[^./]+$/, "");
}

export function sanitizeName(value) {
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

export function deriveBaseName(files) {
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

export function outputPathKey(parent, mediaId) {
    return `${parent}${mediaId}`.normalize("NFC").toLowerCase();
}

export function baseMediaOutputLocation(file) {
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

export function allocateMediaOutputLocations(files) {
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

export function estimateOutputDimensions(srcWidth, sizeSetting, profile) {
    const width = sizeSetting === "match"
        ? Math.max(1, Math.floor(srcWidth / 4 * (profile.horizontalFov / 90)))
        : Math.max(1, parseInt(sizeSetting, 10));
    return {
        width,
        height: Math.max(1, Math.round(width / profile.aspectRatio)),
    };
}

export function estimateUnitBytes(unit, sizeSetting, format) {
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

export function planChunks(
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

export function formatBytes(bytes) {
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
    if (bytes < 1024 * 1024 * 1024) {
        return `${(bytes / (1024 * 1024)).toFixed(0)} MB`;
    }
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}
