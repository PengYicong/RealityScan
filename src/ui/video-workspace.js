// © 2026 Epic Games, Inc. RealityScan® is a trademark of Epic Games, Inc.
// This tool is provided under the RealityScan End User License Agreement:
// https://www.realityscan.com/eula

import { validateCompletedSegment as validateCompletedSegmentRule } from "../domain/index.js";
import { FaceRenderer } from "../rendering/perspective-renderer.js";
import { SEGMENT_COLORS, formatPlaybackTime, formatSegmentTime, normalizeYaw } from "./format.js";

const PREVIEW_FOV_FALLBACK = 90;
const PREVIEW_DRAG_DEGREES_PER_PIXEL = 0.18;

export function createVideoWorkspace(elements, {
    getFiles,
    profileEditor,
    onPlanChange,
}) {
    const els = elements;
    let previewRenderer = null;
    let previewFile = null;
    let previewObjectUrl = null;
    let previewYaw = 0;
    let previewPitch = 0;
    let previewFrameRequest = null;
    let previewFrameRequestType = null;
    let previewRenderBlocked = false;
    let segmentState = { segments: [], nextId: 1, openSegmentId: null };
    let singleVideoWorkflow = "entire";

    function workflowMode(files = getFiles()) {
        if (files.length === 0) return "empty";
        if (files.length === 1) {
            if (files[0].kind === "video") {
                return singleVideoWorkflow === "segments"
                    ? "segmented-video"
                    : "single-video-entire";
            }
            return "single-image";
        }
        return "batch";
    }

    function isSegmentedVideoMode() {
        return workflowMode() === "segmented-video";
    }

    function isSingleVideoMode(mode = workflowMode()) {
        return mode === "single-video-entire" || mode === "segmented-video";
    }

    function resetSegmentState() {
        segmentState = { segments: [], nextId: 1, openSegmentId: null };
    }

    function getSegmentState() {
        return segmentState;
    }

    function setSegmentMessage(message, type = "info") {
        els.segmentRecorderMessage.textContent = message || "";
        els.segmentRecorderMessage.className = message
            ? `segment-message ${type}`
            : "segment-message";
    }

    function validateCompletedSegment(candidate, state) {
        return validateCompletedSegmentRule(candidate, state);
    }

    function renderSegmentTimeline() {
        els.videoSegmentOverlay.innerHTML = "";
        if (!previewFile || !Number.isFinite(els.previewVideo.duration)
            || els.previewVideo.duration <= 0) return;

        const state = getSegmentState();
        const duration = els.previewVideo.duration;
        const percentAt = time => Math.max(0, Math.min(100, time / duration * 100));

        state.segments.forEach((segment, index) => {
            const color = SEGMENT_COLORS[(segment.id - 1) % SEGMENT_COLORS.length];
            const startPct = percentAt(segment.start);
            const laneTop = 2 + (index % 4) * 4;

            if (segment.end != null) {
                const endPct = percentAt(segment.end);
                const range = document.createElement("span");
                range.className = "video-segment-range";
                range.style.left = `${startPct}%`;
                range.style.width = `${Math.max(0, endPct - startPct)}%`;
                range.style.top = `${laneTop}px`;
                range.style.backgroundColor = color;
                els.videoSegmentOverlay.appendChild(range);

                for (const pct of [startPct, endPct]) {
                    const marker = document.createElement("span");
                    marker.className = "video-segment-marker";
                    marker.style.left = `${pct}%`;
                    marker.style.backgroundColor = color;
                    els.videoSegmentOverlay.appendChild(marker);
                }
            } else {
                const marker = document.createElement("span");
                marker.className = "video-segment-marker draft";
                marker.style.left = `${startPct}%`;
                marker.style.color = color;
                els.videoSegmentOverlay.appendChild(marker);
            }
        });
    }

    function deleteSegment(id) {
        const state = getSegmentState();
        state.segments = state.segments.filter(segment => segment.id !== id);
        if (state.openSegmentId === id) state.openSegmentId = null;
        setSegmentMessage("");
        renderSegmentRecorder();
    }

    function renderSegmentRecorder() {
        const videoReady = !!previewFile && !previewRenderBlocked
            && els.previewVideo.readyState >= HTMLMediaElement.HAVE_METADATA;
        const state = previewFile ? getSegmentState() : null;
        const openSegment = state
            ? state.segments.find(segment => segment.id === state.openSegmentId)
            : null;

        els.segmentMarkStartBtn.disabled = !videoReady || !!openSegment;
        els.segmentMarkEndBtn.disabled = !videoReady || !openSegment;
        els.segmentList.innerHTML = "";
        els.segmentEmpty.style.display = state && state.segments.length > 0 ? "none" : "block";

        if (state) {
            state.segments.forEach((segment, index) => {
                const row = document.createElement("div");
                row.className = `segment-row${segment.end == null ? " draft" : ""}`;
                row.setAttribute("role", "group");
                row.setAttribute("aria-label", `Segment ${index + 1}`);

                const color = document.createElement("span");
                color.className = "segment-color";
                color.style.backgroundColor = SEGMENT_COLORS[(segment.id - 1) % SEGMENT_COLORS.length];

                const startValue = document.createElement("div");
                startValue.className = "segment-value";
                const startLabel = document.createElement("span");
                startLabel.className = "segment-value-label";
                startLabel.textContent = `Segment ${index + 1} · Start`;
                const startTime = document.createElement("time");
                startTime.textContent = formatSegmentTime(segment.start);
                startValue.append(startLabel, startTime);

                const endValue = document.createElement("div");
                endValue.className = "segment-value";
                const endLabel = document.createElement("span");
                endLabel.className = "segment-value-label";
                endLabel.textContent = "End";
                const endTime = document.createElement("time");
                endTime.textContent = segment.end == null
                    ? "Waiting for end…"
                    : formatSegmentTime(segment.end);
                endValue.append(endLabel, endTime);

                const duration = document.createElement("span");
                duration.className = "segment-duration";
                duration.textContent = segment.end == null
                    ? "Draft"
                    : `${(segment.end - segment.start).toFixed(2)}s`;

                const remove = document.createElement("button");
                remove.type = "button";
                remove.className = "segment-delete";
                remove.textContent = "×";
                remove.title = `Delete Segment ${index + 1}`;
                remove.setAttribute("aria-label", `Delete Segment ${index + 1}`);
                remove.addEventListener("click", () => deleteSegment(segment.id));

                row.append(color, startValue, endValue, duration, remove);
                els.segmentList.appendChild(row);
            });
        }

        renderSegmentTimeline();
        profileEditor.renderAssignments();
        onPlanChange();
    }

    function markSegmentStart() {
        if (!previewFile || !Number.isFinite(els.previewVideo.currentTime)) return;
        const state = getSegmentState();
        if (state.openSegmentId != null) {
            setSegmentMessage("Finish or delete the current draft before marking another start.", "error");
            return;
        }

        const segment = {
            id: state.nextId++,
            start: els.previewVideo.currentTime,
            end: null,
            profileId: profileEditor.activeProfile() ? profileEditor.activeProfile().id : null,
        };
        state.segments.push(segment);
        state.openSegmentId = segment.id;
        setSegmentMessage(`Start marked at ${formatSegmentTime(segment.start)}.`, "info");
        renderSegmentRecorder();
    }

    function markSegmentEnd() {
        if (!previewFile || !Number.isFinite(els.previewVideo.currentTime)) return;
        const state = getSegmentState();
        const segment = state.segments.find(item => item.id === state.openSegmentId);
        if (!segment) {
            setSegmentMessage("Mark a segment start first.", "error");
            return;
        }

        const candidate = { ...segment, end: els.previewVideo.currentTime };
        const validationError = validateCompletedSegment(candidate, state);
        if (validationError) {
            setSegmentMessage(validationError, "error");
            return;
        }

        segment.end = Math.max(segment.start, candidate.end);
        state.openSegmentId = null;
        setSegmentMessage(
            `Segment recorded: ${formatSegmentTime(segment.start)}–${formatSegmentTime(segment.end)}.`,
            "info"
        );
        renderSegmentRecorder();
    }

    function updatePreviewDirectionLabel() {
        const yaw = Math.abs(previewYaw) < 0.05 ? 0 : previewYaw;
        const pitch = Math.abs(previewPitch) < 0.05 ? 0 : previewPitch;
        els.videoDirection.textContent =
            `yaw ${yaw.toFixed(1)}° · pitch ${pitch.toFixed(1)}°`;
    }

    function updatePreviewTime() {
        const video = els.previewVideo;
        const duration = Number.isFinite(video.duration) ? video.duration : 0;
        const current = Number.isFinite(video.currentTime) ? video.currentTime : 0;
        if (!els.videoSeek.matches(":active")) {
            els.videoSeek.value = String(Math.min(current, duration));
        }
        els.videoTime.textContent =
            `${formatPlaybackTime(current)} / ${formatPlaybackTime(duration)}`;
    }

    function showPreviewError(message) {
        els.videoPlayerError.textContent = message;
        els.videoPlayerError.style.display = "block";
    }

    function clearPreviewError() {
        els.videoPlayerError.textContent = "";
        els.videoPlayerError.style.display = "none";
    }

    function stopPreviewFrameLoop() {
        if (previewFrameRequest == null) return;
        if (previewFrameRequestType === "video" && els.previewVideo.cancelVideoFrameCallback) {
            els.previewVideo.cancelVideoFrameCallback(previewFrameRequest);
        } else if (previewFrameRequestType === "animation") {
            cancelAnimationFrame(previewFrameRequest);
        }
        previewFrameRequest = null;
        previewFrameRequestType = null;
    }

    function renderPreviewFrame() {
        const video = els.previewVideo;
        if (!previewFile || previewRenderBlocked || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return;

        try {
            if (!previewRenderer) previewRenderer = new FaceRenderer(els.videoPreviewCanvas);
            const rect = els.videoPreviewCanvas.getBoundingClientRect();
            const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
            const width = Math.max(2, Math.round(rect.width * pixelRatio));
            const height = Math.max(2, Math.round(rect.height * pixelRatio));
            const activeProfile = profileEditor.activeProfile();
            const fov = activeProfile
                ? activeProfile.horizontalFov
                : PREVIEW_FOV_FALLBACK;

            previewRenderer.setEquirect(video);
            previewRenderer.drawView(
                { yaw: previewYaw, pitch: previewPitch },
                fov,
                width,
                height
            );
            els.videoPlayerLoading.style.display = "none";
        } catch (err) {
            previewRenderBlocked = true;
            els.previewVideo.pause();
            stopPreviewFrameLoop();
            showPreviewError(err.message || String(err));
            renderSegmentRecorder();
        }
    }

    function schedulePreviewFrame() {
        stopPreviewFrameLoop();
        if (els.previewVideo.paused || els.previewVideo.ended || previewRenderBlocked) return;

        if (els.previewVideo.requestVideoFrameCallback) {
            previewFrameRequestType = "video";
            previewFrameRequest = els.previewVideo.requestVideoFrameCallback(() => {
                previewFrameRequest = null;
                previewFrameRequestType = null;
                renderPreviewFrame();
                updatePreviewTime();
                schedulePreviewFrame();
            });
        } else {
            previewFrameRequestType = "animation";
            previewFrameRequest = requestAnimationFrame(() => {
                previewFrameRequest = null;
                previewFrameRequestType = null;
                renderPreviewFrame();
                updatePreviewTime();
                schedulePreviewFrame();
            });
        }
    }

    function resetPreviewDirection() {
        previewYaw = 0;
        previewPitch = 0;
        updatePreviewDirectionLabel();
        renderPreviewFrame();
    }

    function clearSegmentPreview(resetSegments = false) {
        if (!previewFile && !previewObjectUrl) {
            if (resetSegments) resetSegmentState();
            return;
        }
        stopPreviewFrameLoop();
        els.previewVideo.pause();
        els.previewVideo.removeAttribute("src");
        els.previewVideo.load();
        if (previewObjectUrl) URL.revokeObjectURL(previewObjectUrl);
        previewObjectUrl = null;
        previewFile = null;
        if (resetSegments) resetSegmentState();
        previewRenderBlocked = false;
        previewYaw = 0;
        previewPitch = 0;
        els.videoPlayPauseBtn.textContent = "Play";
        els.videoPlayPauseBtn.disabled = true;
        els.videoResetViewBtn.disabled = true;
        els.videoSeek.disabled = true;
        els.videoSeek.max = "0";
        els.videoSeek.value = "0";
        els.videoTime.textContent = "00:00 / 00:00";
        els.videoPlayerLoading.style.display = "flex";
        updatePreviewDirectionLabel();
        clearPreviewError();
        setSegmentMessage("");
    }

    function loadPreviewVideo(file) {
        if (!file || file === previewFile) return;

        clearSegmentPreview(false);
        resetSegmentState();
        previewFile = file;
        previewObjectUrl = URL.createObjectURL(file);
        previewRenderBlocked = false;
        previewYaw = 0;
        previewPitch = 0;
        els.videoPlayerLoading.textContent = "Loading video preview…";
        els.videoPlayerLoading.style.display = "flex";
        els.videoPlayPauseBtn.textContent = "Play";
        els.videoPlayPauseBtn.disabled = true;
        els.videoResetViewBtn.disabled = true;
        els.videoSeek.disabled = true;
        els.videoSeek.max = "0";
        els.videoSeek.value = "0";
        els.videoTime.textContent = "00:00 / 00:00";
        clearPreviewError();
        setSegmentMessage("");
        updatePreviewDirectionLabel();

        els.previewVideo.src = previewObjectUrl;
        els.previewVideo.load();
        renderSegmentRecorder();
    }

    function syncWorkflowUi() {
        const mode = workflowMode();
        const hasMedia = mode !== "empty";
        els.profileWorkspaceCard.style.display = hasMedia ? "block" : "none";
        els.videoPlayerCard.style.display = isSingleVideoMode(mode) ? "block" : "none";
        const useSegments = mode === "segmented-video";
        els.segmentRecorder.hidden = !useSegments;
        els.segmentRecorder.style.display = useSegments ? "block" : "none";
        els.videoSegmentOverlay.style.display = useSegments ? "block" : "none";
        els.singleVideoWorkflow.value = useSegments ? "segments" : "entire";
        els.advancedVideoSummary.textContent = useSegments ? "Marked segments" : "Entire video";
        els.singleVideoWorkflowDescription.textContent = useSegments
            ? "Render only marked time ranges and assign a reusable extraction profile to each segment."
            : "Sample the complete video with the selected frame-sampling strategy and use one assigned extraction profile.";
        if (useSegments) els.advancedVideoSettings.open = true;

        if (isSingleVideoMode(mode)) {
            const video = getFiles()[0];
            loadPreviewVideo(video);
            els.profileWorkspaceDescription.textContent = useSegments
                ? "Preview the video and visualize profiles assigned to its marked segments."
                : "Preview the complete video and visualize its assigned extraction profile.";
        } else {
            clearSegmentPreview(false);
            els.profileWorkspaceDescription.textContent = mode === "batch"
                ? "Select a batch item to preview its media and assigned extraction profile."
                : "Preview the image and visualize its assigned extraction profile.";
        }

        if (!hasMedia) {
            profileEditor.clearPreviewMedia();
        } else {
            const selected = getFiles().includes(profileEditor.getPreviewFile())
                ? profileEditor.getPreviewFile()
                : getFiles()[0];
            if (selected !== profileEditor.getPreviewFile()) profileEditor.selectPreviewMedia(selected);
        }
        profileEditor.renderAssignments();
    }

    function setupVideoPreviewPlayer() {
        const video = els.previewVideo;
        const canvas = els.videoPreviewCanvas;
        let dragging = false;
        let lastX = 0;
        let lastY = 0;

        els.videoPlayPauseBtn.addEventListener("click", async () => {
            if (video.paused || video.ended) {
                if (video.ended) video.currentTime = 0;
                try { await video.play(); }
                catch (err) { showPreviewError(err.message || "Video playback could not start."); }
            } else {
                video.pause();
            }
        });

        els.videoSeek.addEventListener("input", () => {
            if (!Number.isFinite(video.duration)) return;
            video.currentTime = Math.min(parseFloat(els.videoSeek.value) || 0, video.duration);
            updatePreviewTime();
        });

        els.videoResetViewBtn.addEventListener("click", resetPreviewDirection);
        els.singleVideoWorkflow.addEventListener("change", () => {
            singleVideoWorkflow = els.singleVideoWorkflow.value === "segments"
                ? "segments"
                : "entire";
            if (singleVideoWorkflow === "segments") els.advancedVideoSettings.open = true;
            onPlanChange();
        });
        els.segmentMarkStartBtn.addEventListener("click", markSegmentStart);
        els.segmentMarkEndBtn.addEventListener("click", markSegmentEnd);

        video.addEventListener("loadedmetadata", () => {
            const duration = Number.isFinite(video.duration) ? video.duration : 0;
            els.videoSeek.max = String(duration);
            els.videoSeek.value = "0";
            els.videoSeek.disabled = false;
            els.videoPlayPauseBtn.disabled = false;
            els.videoResetViewBtn.disabled = false;
            updatePreviewTime();
            renderSegmentRecorder();
        });
        video.addEventListener("loadeddata", renderPreviewFrame);
        video.addEventListener("play", () => {
            if (!els.profilePreviewVideo.paused) els.profilePreviewVideo.pause();
            els.videoPlayPauseBtn.textContent = "Pause";
            schedulePreviewFrame();
        });
        video.addEventListener("pause", () => {
            els.videoPlayPauseBtn.textContent = video.ended ? "Replay" : "Play";
            stopPreviewFrameLoop();
            renderPreviewFrame();
            updatePreviewTime();
        });
        video.addEventListener("ended", () => {
            els.videoPlayPauseBtn.textContent = "Replay";
            stopPreviewFrameLoop();
            updatePreviewTime();
        });
        video.addEventListener("seeked", () => {
            renderPreviewFrame();
            updatePreviewTime();
        });
        video.addEventListener("timeupdate", updatePreviewTime);
        video.addEventListener("error", () => {
            if (!previewFile) return;
            previewRenderBlocked = true;
            els.videoPlayerLoading.style.display = "none";
            showPreviewError(
                `Couldn't preview ${previewFile.name}. Its codec may not be supported by this browser.`
            );
            renderSegmentRecorder();
        });

        canvas.addEventListener("pointerdown", e => {
            if (!previewFile || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return;
            dragging = true;
            lastX = e.clientX;
            lastY = e.clientY;
            canvas.classList.add("dragging");
            canvas.setPointerCapture(e.pointerId);
        });
        canvas.addEventListener("pointermove", e => {
            if (!dragging) return;
            const dx = e.clientX - lastX;
            const dy = e.clientY - lastY;
            lastX = e.clientX;
            lastY = e.clientY;
            previewYaw = normalizeYaw(previewYaw - dx * PREVIEW_DRAG_DEGREES_PER_PIXEL);
            previewPitch = Math.max(-89, Math.min(89,
                previewPitch + dy * PREVIEW_DRAG_DEGREES_PER_PIXEL));
            updatePreviewDirectionLabel();
            renderPreviewFrame();
        });
        const finishDrag = e => {
            if (!dragging) return;
            dragging = false;
            canvas.classList.remove("dragging");
            if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
        };
        canvas.addEventListener("pointerup", finishDrag);
        canvas.addEventListener("pointercancel", finishDrag);

        window.addEventListener("resize", renderPreviewFrame);
        window.addEventListener("beforeunload", () => {
            stopPreviewFrameLoop();
            if (previewObjectUrl) URL.revokeObjectURL(previewObjectUrl);
        });
        updatePreviewDirectionLabel();
        renderSegmentRecorder();
    }

    return {
        setup: setupVideoPreviewPlayer,
        workflowMode,
        isSegmentedVideoMode,
        isSingleVideoMode,
        getSegments: () => segmentState.segments,
        getSegmentState,
        getPreviewFile: () => previewFile,
        renderPreviewFrame,
        renderSegmentRecorder,
        syncWorkflowUi,
        loadPreviewVideo,
        clearSegmentPreview,
        resetWorkflow() {
            singleVideoWorkflow = "entire";
            els.singleVideoWorkflow.value = "entire";
            els.advancedVideoSettings.open = false;
        },
    };
}
