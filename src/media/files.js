// © 2026 Epic Games, Inc. RealityScan® is a trademark of Epic Games, Inc.
// This tool is provided under the RealityScan End User License Agreement:
// https://www.realityscan.com/eula

export function tagRelPath(file, relPath) {
    try { file.relPath = relPath; } catch (e) { /* ignore */ }
    return file;
}

export async function walkEntry(entry, parentPath = "") {
    const out = [];
    if (entry.isFile) {
        const file = await new Promise((resolve, reject) =>
            entry.file(resolve, reject)
        );
        out.push(tagRelPath(file, parentPath + entry.name));
    } else if (entry.isDirectory) {
        const reader = entry.createReader();
        const here = parentPath + entry.name + "/";
        while (true) {
            const batch = await new Promise((resolve, reject) =>
                reader.readEntries(resolve, reject)
            );
            if (batch.length === 0) break;
            for (const child of batch) {
                const grandkids = await walkEntry(child, here);
                out.push(...grandkids);
            }
        }
    }
    return out;
}

export function isImage(file) {
    if (file.type && file.type.startsWith("image/")) return true;
    return /\.(jpe?g|png|webp)$/i.test(file.name);
}
export function isVideo(file) {
    if (file.type && file.type.startsWith("video/")) return true;
    return /\.(mp4|mov|m4v|webm)$/i.test(file.name);
}
