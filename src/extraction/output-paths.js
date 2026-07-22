// © 2026 Epic Games, Inc. RealityScan® is a trademark of Epic Games, Inc.
// This tool is provided under the RealityScan End User License Agreement:
// https://www.realityscan.com/eula

import { baseMediaOutputLocation } from "../domain/index.js";

export function computeOutDimensions(
    equirectWidth,
    profile,
    sizeSetting,
    maxTextureSize
) {
    let width = sizeSetting === "match"
        ? Math.max(1, Math.floor(equirectWidth / 4 * (profile.horizontalFov / 90)))
        : Math.max(1, parseInt(sizeSetting, 10));
    let height = Math.max(1, Math.round(width / profile.aspectRatio));
    const scale = Math.min(1, maxTextureSize / width, maxTextureSize / height);
    width = Math.max(1, Math.floor(width * scale));
    height = Math.max(1, Math.floor(height * scale));
    return { width, height };
}

export function mediaOutputLocation(file, outputLocations = null) {
    const assigned = outputLocations && outputLocations.get(file);
    if (assigned) return assigned;
    const base = baseMediaOutputLocation(file);
    return {
        parent: base.parent,
        mediaId: base.mediaStem,
        sourceStem: base.mediaStem,
    };
}

export function profileViewFolders(view) {
    return {
        groupFolder: `group_${String(view.groupIndex + 1).padStart(3, "0")}`,
        viewFolder: `view_${String(view.groupViewIndex + 1).padStart(3, "0")}`,
    };
}

export function videoFrameOutputBase(file, unit, view, outputLocations = null) {
    const location = mediaOutputLocation(file, outputLocations);
    const videoStem = location.mediaId || "video";
    const segmentFolder = unit.segmentIndex == null
        ? null
        : `segment_${String(unit.segmentIndex + 1).padStart(3, "0")}`;
    const { groupFolder, viewFolder } = profileViewFolders(view);
    const frameName = `frame_${String(unit.frameIndex + 1).padStart(6, "0")}`;
    const rangeFolder = segmentFolder ? `${segmentFolder}/` : "";
    return {
        videoStem,
        segmentFolder,
        groupFolder,
        viewFolder,
        frameName,
        base: `${location.parent}${videoStem}/${rangeFolder}` +
            `${groupFolder}/${viewFolder}/${frameName}`,
    };
}

export function focal35mmFromFov(fovDeg) {
    const half = (fovDeg / 2) * Math.PI / 180;
    return 18 / Math.tan(half);
}

export function buildXmp(fovDeg) {
    const focalLength = focal35mmFromFov(fovDeg).toFixed(6);
    return `<x:xmpmeta xmlns:x="adobe:ns:meta/">
  <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
    <rdf:Description xcr:Version="3"
       xcr:DistortionModel="perspective" xcr:DistortionCoeficients="0 0 0 0 0 0"
       xcr:FocalLength35mm="${focalLength}" xcr:Skew="0" xcr:AspectRatio="1"
       xcr:PrincipalPointU="0" xcr:PrincipalPointV="0"
       xcr:CalibrationPrior="exact" xcr:CalibrationGroup="-1" xcr:DistortionGroup="-1"
       xcr:InTexturing="1" xcr:InMeshing="1"
       xmlns:xcr="http://www.capturingreality.com/ns/xcr/1.1#"/>
  </rdf:RDF>
</x:xmpmeta>
`;
}
