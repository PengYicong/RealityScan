// © 2026 Epic Games, Inc. RealityScan® is a trademark of Epic Games, Inc.
// This tool is provided under the RealityScan End User License Agreement:
// https://www.realityscan.com/eula

import {
    buildExtractionProfileDefinition as buildProfileDefinition,
    constrainPolarProfileGroup,
    createDefaultExtractionProfile,
    extractionProfileName,
    formatProfileDegrees,
    isPolarProfilePitch,
    profileAspectLabel,
    profileCandidateCount,
    profileCandidateOffset,
    profileColorForView as colorForProfileView,
    profileSelectedCount,
    profileYawForView,
    resizeProfileHorizontalViews,
} from "../domain/index.js";
import { EquirectViewOverlay, VIEW_MASK_COLORS } from "../rendering/view-overlay.js";
import {
    SEGMENT_COLORS,
    formatPlaybackTime,
    formatSegmentTime,
    normalizeYaw,
} from "./format.js";

export function createProfileEditor(elements, {
    getFiles,
    getSegments,
    getWorkflowMode,
    getSegmentPreviewFile,
    onPlanChange,
    onPerspectivePreviewChange,
    syncConversionLockUi,
}) {
    const els = elements;
    let extractionProfileState = null;
    let extractionViewOverlay = null;
    let profileMaskRenderRequest = null;
    let profilePreviewResizeObserver = null;
    let profilePreviewFile = null;
    let profilePreviewObjectUrl = null;

    function profileById(profileId) {
        if (!extractionProfileState) return null;
        return extractionProfileState.profiles.find(profile => profile.id === profileId) || null;
    }

    function ensureMediaProfileAssignment(file) {
        const assigned = profileById(file && file.profileId);
        if (assigned) return assigned;
        const fallback = activeExtractionProfile();
        if (file) file.profileId = fallback ? fallback.id : null;
        return fallback;
    }

    // ---------- Extraction profiles ----------

    function createExtractionProfileState() {
        return {
            profiles: [createDefaultExtractionProfile()],
            nextProfileId: 2,
            activeProfileId: 1,
        };
    }

    function activeExtractionProfile() {
        if (!extractionProfileState) return null;
        return extractionProfileState.profiles.find(
            profile => profile.id === extractionProfileState.activeProfileId
        ) || extractionProfileState.profiles[0] || null;
    }

    function profileColorForView(group, index) {
        return colorForProfileView(group, index, VIEW_MASK_COLORS);
    }

    function buildExtractionProfileDefinition(profile) {
        return buildProfileDefinition(profile, VIEW_MASK_COLORS);
    }

    function setProfileEditorMessage(message) {
        els.profileEditorMessage.textContent = message || "";
        els.profileEditorMessage.classList.toggle("visible", !!message);
    }

    function buildActiveProfileLegend(definition) {
        els.profileViewLegend.innerHTML = "";
        definition.views.forEach((view, index) => {
            const item = document.createElement("span");
            item.className = "profile-view-legend-item";
            const swatch = document.createElement("span");
            swatch.className = "profile-view-legend-swatch";
            swatch.style.backgroundColor = view.color;
            const label = document.createElement("span");
            label.textContent = `${view.displayLabel || index + 1} · ${view.name}`;
            item.append(swatch, label);
            els.profileViewLegend.appendChild(item);
        });
    }

    function buildActiveProfileCenterLabels(definition) {
        els.profileViewLabelLayer.innerHTML = "";
        definition.views.forEach((view, index) => {
            const yaw = normalizeYaw(view.yaw || 0);
            const rawX = (yaw + 180) / 360 * 100;
            const y = Math.max(3, Math.min(97, (90 - (view.pitch || 0)) / 180 * 100));
            const xPositions = Math.abs(Math.abs(yaw) - 180) < 0.001
                ? [1.8, 98.2]
                : [Math.max(1.8, Math.min(98.2, rawX))];

            for (const x of xPositions) {
                const marker = document.createElement("span");
                marker.className = "profile-view-center-label";
                marker.textContent = String(view.displayLabel || index + 1);
                marker.title = `${view.name}: yaw ${view.yaw}°, pitch ${view.pitch}°`;
                marker.style.left = `${x}%`;
                marker.style.top = `${y}%`;
                marker.style.setProperty("--view-color", view.color);
                els.profileViewLabelLayer.appendChild(marker);
            }
        });
    }

    function ensureExtractionViewOverlay() {
        if (extractionViewOverlay) return true;
        try {
            extractionViewOverlay = new EquirectViewOverlay(els.profileMaskCanvas);
            return true;
        } catch (err) {
            els.profileMaskToggle.checked = false;
            els.profileMaskToggle.disabled = true;
            setProfileEditorMessage(err.message || String(err));
            return false;
        }
    }

    function renderActiveProfileMasks() {
        profileMaskRenderRequest = null;
        const visible = els.profileMaskToggle.checked;
        els.profileMaskCanvas.hidden = !visible;
        els.profileViewLabelLayer.hidden = !visible;
        els.profileViewLegend.hidden = !visible;
        const profile = activeExtractionProfile();
        if (!visible || !profile || !profilePreviewFile
            || !ensureExtractionViewOverlay()) return;
        extractionViewOverlay.render(buildExtractionProfileDefinition(profile));
    }

    function scheduleActiveProfileMasks() {
        if (profileMaskRenderRequest != null) {
            cancelAnimationFrame(profileMaskRenderRequest);
        }
        profileMaskRenderRequest = requestAnimationFrame(renderActiveProfileMasks);
    }

    function updateActiveProfileVisualization() {
        const profile = activeExtractionProfile();
        if (!profile) return;
        const definition = buildExtractionProfileDefinition(profile);
        const selectedCount = definition.views.length;
        const candidateCount = profileCandidateCount(profile);
        els.profilePreviewName.textContent = definition.name;
        els.profilePreviewSummary.textContent =
            `${selectedCount} of ${candidateCount} views · ` +
            `${formatProfileDegrees(profile.horizontalFov)}° horizontal FOV · ` +
            profileAspectLabel(profile.aspectRatio);
        buildActiveProfileLegend(definition);
        buildActiveProfileCenterLabels(definition);
        scheduleActiveProfileMasks();
        onPerspectivePreviewChange();
    }

    function updateProfileGroupSummary(element, group) {
        const selectedCount = group.selected.filter(Boolean).length;
        if (isPolarProfilePitch(group.pitch)) {
            element.textContent = `${selectedCount} of 1 kept · polar yaw fixed at 0°`;
            return;
        }
        element.textContent =
            `${selectedCount} of ${group.count} kept · ` +
            `${formatProfileDegrees(360 / group.count)}° yaw interval`;
    }

    function updateProfileCardStatus(profile, card, summary, validation) {
        const selectedCount = profileSelectedCount(profile);
        const candidateCount = profileCandidateCount(profile);
        summary.textContent =
            `${selectedCount}/${candidateCount} views · ` +
            `${formatProfileDegrees(profile.horizontalFov)}° · ${profileAspectLabel(profile.aspectRatio)}`;
        validation.textContent = selectedCount > 0
            ? ""
            : "Select at least one view before assigning this profile for extraction.";
        card.classList.toggle("invalid", selectedCount === 0);
        if (profile.id === extractionProfileState.activeProfileId) {
            updateActiveProfileVisualization();
        }
    }

    function createProfileField(labelText, input, inputId) {
        const field = document.createElement("div");
        field.className = "profile-field";
        const label = document.createElement("label");
        label.textContent = labelText;
        label.htmlFor = inputId;
        input.id = inputId;
        field.append(label, input);
        return field;
    }

    function buildProfileYawSelector(profile, group, groupIndex, card, summary, validation) {
        const scroll = document.createElement("div");
        scroll.className = "profile-yaw-scroll";
        const track = document.createElement("div");
        track.className = "profile-yaw-track";
        track.style.minWidth = `${Math.max(520, group.count * 34)}px`;
        const axis = document.createElement("div");
        axis.className = "profile-yaw-axis";
        const line = document.createElement("span");
        line.className = "profile-yaw-line";
        axis.appendChild(line);

        for (const degrees of [0, 90, 180, 270, 360]) {
            const position = degrees / 360 * 100;
            const tick = document.createElement("span");
            tick.className = "profile-yaw-tick";
            tick.style.left = `${position}%`;
            const label = document.createElement("span");
            label.className = "profile-yaw-label";
            label.style.left = `${position}%`;
            label.textContent = `${degrees}°`;
            axis.append(tick, label);
        }

        const candidateOffset = profileCandidateOffset(profile, groupIndex);
        const groupSummary = document.createElement("div");
        groupSummary.className = "profile-group-summary";
        updateProfileGroupSummary(groupSummary, group);

        group.selected.forEach((selected, index) => {
            const yaw = profileYawForView(index, group.count);
            const button = document.createElement("button");
            button.type = "button";
            button.className = `profile-yaw-option${selected ? " selected" : ""}`;
            button.textContent = String(candidateOffset + index + 1);
            button.title = `Yaw ${formatProfileDegrees(yaw)}° — ${selected ? "kept" : "excluded"}`;
            button.setAttribute("aria-label", `Yaw ${formatProfileDegrees(yaw)} degrees`);
            button.setAttribute("aria-pressed", String(selected));
            button.style.left = `${yaw / 360 * 100}%`;
            button.style.setProperty("--view-color", profileColorForView(group, index));
            button.addEventListener("click", () => {
                group.selected[index] = !group.selected[index];
                const isSelected = group.selected[index];
                button.classList.toggle("selected", isSelected);
                button.title = `Yaw ${formatProfileDegrees(yaw)}° — ${isSelected ? "kept" : "excluded"}`;
                button.setAttribute("aria-pressed", String(isSelected));
                updateProfileGroupSummary(groupSummary, group);
                updateProfileCardStatus(profile, card, summary, validation);
                onPlanChange();
            });
            axis.appendChild(button);
        });

        track.append(axis, groupSummary);
        scroll.appendChild(track);
        return scroll;
    }

    function renderProfileGroups(profile, container, card, summary, validation) {
        container.innerHTML = "";
        profile.groups.forEach((group, groupIndex) => {
            constrainPolarProfileGroup(group);
            const groupCard = document.createElement("div");
            groupCard.className = "profile-group-card";
            const header = document.createElement("div");
            header.className = "profile-group-header";
            const title = document.createElement("div");
            title.className = "profile-group-title";
            title.textContent = `View group ${groupIndex + 1}`;

            const pitchInput = document.createElement("input");
            pitchInput.type = "number";
            pitchInput.min = "-90";
            pitchInput.max = "90";
            pitchInput.step = "1";
            pitchInput.value = String(group.pitch);
            const pitchField = createProfileField(
                "Pitch (degrees)",
                pitchInput,
                `profile${profile.id}Group${group.id}Pitch`
            );
            const updatePitch = commit => {
                const parsed = parseFloat(pitchInput.value);
                if (!commit && (!Number.isFinite(parsed) || parsed < -90 || parsed > 90)) return;
                const value = commit
                    ? Math.max(-90, Math.min(90, Number.isFinite(parsed) ? parsed : 0))
                    : parsed;
                const wasPolar = isPolarProfilePitch(group.pitch);
                group.pitch = value;
                group.viewNames = null;
                pitchInput.value = String(value);
                const constrained = constrainPolarProfileGroup(group);
                if (wasPolar !== isPolarProfilePitch(value) || constrained) {
                    renderExtractionProfiles();
                } else {
                    updateProfileCardStatus(profile, card, summary, validation);
                }
                onPlanChange();
            };
            pitchInput.addEventListener("input", () => updatePitch(false));
            pitchInput.addEventListener("change", () => updatePitch(true));

            const countInput = document.createElement("input");
            countInput.type = "number";
            countInput.min = "1";
            countInput.max = "36";
            countInput.step = "1";
            countInput.value = String(group.count);
            countInput.disabled = isPolarProfilePitch(group.pitch);
            if (countInput.disabled) {
                countInput.title = "Polar groups use one view fixed at yaw 0°.";
            }
            countInput.addEventListener("change", () => {
                if (isPolarProfilePitch(group.pitch)) {
                    constrainPolarProfileGroup(group);
                } else {
                    const value = Math.max(1, Math.min(36,
                        Math.round(parseFloat(countInput.value) || 1)));
                    resizeProfileHorizontalViews(group, value);
                }
                renderExtractionProfiles();
                onPlanChange();
            });
            const countField = createProfileField(
                "Horizontal views",
                countInput,
                `profile${profile.id}Group${group.id}Count`
            );

            const remove = document.createElement("button");
            remove.type = "button";
            remove.className = "profile-group-remove";
            remove.textContent = "Remove group";
            remove.disabled = profile.groups.length === 1;
            remove.addEventListener("click", () => {
                profile.groups.splice(groupIndex, 1);
                renderExtractionProfiles();
                onPlanChange();
            });

            header.append(title, pitchField, countField, remove);
            groupCard.append(
                header,
                buildProfileYawSelector(profile, group, groupIndex, card, summary, validation)
            );
            container.appendChild(groupCard);
        });
    }

    function resetExtractionProfile(profile) {
        const replacement = createDefaultExtractionProfile(profile.id, profile.name);
        replacement.expanded = true;
        Object.assign(profile, replacement);
        renderExtractionProfiles();
        renderProfileAssignments();
        onPlanChange();
    }

    function addGroupToExtractionProfile(profile) {
        const candidateCount = profileCandidateCount(profile);
        profile.groups.push({
            id: profile.nextGroupId++,
            pitch: 0,
            count: 8,
            selected: Array(8).fill(true),
            colorOffset: candidateCount % VIEW_MASK_COLORS.length,
            viewNames: null,
        });
        profile.expanded = true;
        renderExtractionProfiles();
        onPlanChange();
    }

    function deleteExtractionProfile(profileId) {
        if (!extractionProfileState || extractionProfileState.profiles.length <= 1) return;
        extractionProfileState.profiles = extractionProfileState.profiles.filter(
            profile => profile.id !== profileId
        );
        if (extractionProfileState.activeProfileId === profileId) {
            extractionProfileState.activeProfileId = extractionProfileState.profiles[0].id;
        }
        const fallbackProfileId = extractionProfileState.activeProfileId;
        getSegments().forEach(segment => {
            if (segment.profileId === profileId) segment.profileId = fallbackProfileId;
        });
        getFiles().forEach(file => {
            if (file.profileId === profileId) file.profileId = fallbackProfileId;
        });
        renderExtractionProfiles();
        renderProfileAssignments();
        onPlanChange();
    }

    function createExtractionProfile() {
        const id = extractionProfileState.nextProfileId++;
        extractionProfileState.profiles.forEach(profile => { profile.expanded = false; });
        const profile = createDefaultExtractionProfile(id, `Profile ${id}`);
        extractionProfileState.profiles.push(profile);
        extractionProfileState.activeProfileId = id;
        setProfileEditorMessage("");
        renderExtractionProfiles();
        renderProfileAssignments();
        onPlanChange();
    }

    function renderExtractionProfiles() {
        if (!extractionProfileState) return;
        els.extractionProfileList.innerHTML = "";
        extractionProfileState.profiles.forEach(profile => {
            const card = document.createElement("article");
            card.className = "extraction-profile-card";
            if (profile.id === extractionProfileState.activeProfileId) card.classList.add("active");

            const header = document.createElement("div");
            header.className = "extraction-profile-card-header";
            const activeChoice = document.createElement("label");
            activeChoice.className = "profile-active-choice";
            const radio = document.createElement("input");
            radio.type = "radio";
            radio.name = "activeExtractionProfile";
            radio.checked = profile.id === extractionProfileState.activeProfileId;
            radio.addEventListener("change", () => {
                extractionProfileState.activeProfileId = profile.id;
                renderExtractionProfiles();
            });
            activeChoice.append(radio, document.createTextNode("Active"));

            const fold = document.createElement("button");
            fold.type = "button";
            fold.className = "profile-fold-toggle";
            fold.setAttribute("aria-expanded", String(profile.expanded));
            const name = document.createElement("strong");
            name.textContent = extractionProfileName(profile);
            const summary = document.createElement("span");
            fold.append(name, summary);
            fold.addEventListener("click", () => {
                profile.expanded = !profile.expanded;
                renderExtractionProfiles();
            });

            const chevron = document.createElement("button");
            chevron.type = "button";
            chevron.className = "profile-fold-chevron";
            chevron.textContent = profile.expanded ? "▾" : "▸";
            chevron.title = profile.expanded ? "Collapse profile" : "Expand profile";
            chevron.setAttribute("aria-label", chevron.title);
            chevron.addEventListener("click", () => {
                profile.expanded = !profile.expanded;
                renderExtractionProfiles();
            });

            const removeProfile = document.createElement("button");
            removeProfile.type = "button";
            removeProfile.className = "profile-delete-btn";
            removeProfile.textContent = "Delete";
            removeProfile.disabled = extractionProfileState.profiles.length === 1;
            removeProfile.addEventListener("click", () => deleteExtractionProfile(profile.id));
            header.append(activeChoice, fold, chevron, removeProfile);

            const body = document.createElement("div");
            body.className = "extraction-profile-card-body";
            body.hidden = !profile.expanded;
            const settings = document.createElement("div");
            settings.className = "profile-settings-grid";

            const nameInput = document.createElement("input");
            nameInput.type = "text";
            nameInput.value = profile.name;
            nameInput.addEventListener("input", () => {
                profile.name = nameInput.value;
                name.textContent = extractionProfileName(profile);
                renderProfileAssignments();
                if (profile.id === extractionProfileState.activeProfileId) {
                    updateActiveProfileVisualization();
                }
            });
            const nameField = createProfileField("Profile name", nameInput, `profile${profile.id}Name`);

            const fovInput = document.createElement("input");
            fovInput.type = "number";
            fovInput.min = "10";
            fovInput.max = "160";
            fovInput.step = "1";
            fovInput.value = String(profile.horizontalFov);
            fovInput.addEventListener("input", () => {
                const value = parseFloat(fovInput.value);
                if (!Number.isFinite(value) || value < 10 || value > 160) return;
                profile.horizontalFov = value;
                updateProfileCardStatus(profile, card, summary, validation);
                onPlanChange();
            });
            fovInput.addEventListener("change", () => {
                const parsed = parseFloat(fovInput.value);
                profile.horizontalFov = Math.max(10, Math.min(160,
                    Number.isFinite(parsed) ? parsed : 90));
                fovInput.value = String(profile.horizontalFov);
                updateProfileCardStatus(profile, card, summary, validation);
                onPlanChange();
            });
            const fovField = createProfileField("Horizontal FOV", fovInput, `profile${profile.id}Fov`);

            const aspect = document.createElement("select");
            for (const [value, label] of [[1, "1:1"], [16 / 9, "16:9"], [4 / 3, "4:3"], [3 / 2, "3:2"]]) {
                const option = document.createElement("option");
                option.value = String(value);
                option.textContent = label;
                aspect.appendChild(option);
            }
            aspect.value = String(profile.aspectRatio);
            aspect.addEventListener("change", () => {
                profile.aspectRatio = parseFloat(aspect.value) || 1;
                updateProfileCardStatus(profile, card, summary, validation);
                onPlanChange();
            });
            const aspectField = createProfileField("Aspect ratio", aspect, `profile${profile.id}Aspect`);

            const reset = document.createElement("button");
            reset.type = "button";
            reset.className = "profile-reset-btn";
            reset.textContent = "Reset views";
            reset.addEventListener("click", () => resetExtractionProfile(profile));
            settings.append(nameField, fovField, aspectField, reset);

            const groupList = document.createElement("div");
            groupList.className = "profile-group-list";
            const footer = document.createElement("div");
            footer.className = "profile-card-footer";
            const addGroup = document.createElement("button");
            addGroup.type = "button";
            addGroup.className = "profile-add-btn";
            addGroup.textContent = "Add pitch group";
            addGroup.addEventListener("click", () => addGroupToExtractionProfile(profile));
            const validation = document.createElement("span");
            validation.className = "profile-validation";
            footer.append(addGroup, validation);
            body.append(settings, groupList, footer);
            card.append(header, body);
            els.extractionProfileList.appendChild(card);

            renderProfileGroups(profile, groupList, card, summary, validation);
            updateProfileCardStatus(profile, card, summary, validation);
        });
        updateActiveProfileVisualization();
        syncConversionLockUi();
    }

    function resetExtractionProfileState() {
        extractionProfileState = createExtractionProfileState();
        setProfileEditorMessage("");
        renderExtractionProfiles();
        renderProfileAssignments();
    }

    function ensureSegmentProfileAssignment(segment) {
        if (!extractionProfileState) return null;
        const assigned = extractionProfileState.profiles.find(
            profile => profile.id === segment.profileId
        );
        if (assigned) return assigned;
        const fallback = activeExtractionProfile();
        segment.profileId = fallback ? fallback.id : null;
        return fallback;
    }

    function appendProfileOptions(select) {
        extractionProfileState.profiles.forEach(profile => {
            const option = document.createElement("option");
            option.value = String(profile.id);
            option.textContent = extractionProfileName(profile);
            select.appendChild(option);
        });
    }

    function mediaAssignmentMetadata(file) {
        if (file.kind === "video") {
            if (file.videoError) return `Video error · ${file.videoError}`;
            if (!file.videoMeta) return "Video · inspecting metadata…";
            return `Video · ${formatPlaybackTime(file.videoMeta.duration)} · ` +
                `${file.videoMeta.width}×${file.videoMeta.height}`;
        }
        if (!file.imageMeta) return "Image";
        return `Image · ${file.imageMeta.width}×${file.imageMeta.height}`;
    }

    function renderSegmentAssignments() {
        const segments = getSegmentPreviewFile() ? getSegments() : [];
        els.profileAssignmentTitle.textContent = "Segment profile assignments";
        els.profileAssignmentDescription.textContent =
            "Choose which reusable extraction profile belongs to each marked segment.";
        els.profileAssignmentEmpty.textContent = "Mark a segment to assign an extraction profile.";
        els.profileAssignmentEmpty.style.display = segments.length > 0 ? "none" : "block";

        segments.forEach((segment, index) => {
            const assigned = ensureSegmentProfileAssignment(segment);
            const row = document.createElement("div");
            row.className = "profile-assignment-row";
            const color = document.createElement("span");
            color.className = "segment-color";
            color.style.backgroundColor = SEGMENT_COLORS[(segment.id - 1) % SEGMENT_COLORS.length];
            const details = document.createElement("div");
            details.className = "profile-assignment-details";
            const title = document.createElement("strong");
            title.textContent = `Segment ${index + 1}`;
            const range = document.createElement("span");
            range.textContent = segment.end == null
                ? `${formatSegmentTime(segment.start)} → waiting for end`
                : `${formatSegmentTime(segment.start)} → ${formatSegmentTime(segment.end)}`;
            details.append(title, range);

            const select = document.createElement("select");
            select.className = "profile-assignment-select";
            select.setAttribute("aria-label", `Extraction profile for Segment ${index + 1}`);
            appendProfileOptions(select);
            select.value = assigned ? String(assigned.id) : "";
            select.addEventListener("change", () => {
                segment.profileId = parseInt(select.value, 10);
                onPlanChange();
            });
            row.append(color, details, select);
            els.profileAssignmentList.appendChild(row);
        });
    }

    function renderMediaAssignments() {
        const mode = getWorkflowMode();
        els.profileAssignmentTitle.textContent = mode === "single-image"
            ? "Image profile assignment"
            : mode === "single-video-entire"
                ? "Video profile assignment"
                : "Batch media profile assignments";
        els.profileAssignmentDescription.textContent = mode === "single-image"
            ? "Choose the reusable profile used to render this image."
            : mode === "single-video-entire"
                ? "Choose the reusable profile used across the complete video."
                : "Select media to preview it, then assign one reusable profile to each input.";
        els.profileAssignmentEmpty.textContent = "Add an image or a media batch to assign profiles.";
        els.profileAssignmentEmpty.style.display = getFiles().length > 0 ? "none" : "block";

        getFiles().forEach(file => {
            const assigned = ensureMediaProfileAssignment(file);
            const row = document.createElement("div");
            row.className = "profile-assignment-row";
            if (file === profilePreviewFile) row.classList.add("preview-active");

            const choose = document.createElement("button");
            choose.type = "button";
            choose.className = "profile-assignment-select-media";
            choose.textContent = file === profilePreviewFile ? "✓" : "▶";
            choose.title = `Preview ${file.relPath || file.name}`;
            choose.setAttribute("aria-label", choose.title);
            choose.addEventListener("click", () => selectProfilePreviewMedia(file));

            const details = document.createElement("div");
            details.className = "profile-assignment-details";
            const title = document.createElement("strong");
            title.textContent = file.relPath || file.name;
            const metadata = document.createElement("span");
            metadata.textContent = mediaAssignmentMetadata(file);
            details.append(title, metadata);

            const select = document.createElement("select");
            select.className = "profile-assignment-select";
            select.setAttribute("aria-label", `Extraction profile for ${file.relPath || file.name}`);
            appendProfileOptions(select);
            select.value = assigned ? String(assigned.id) : "";
            select.addEventListener("change", () => {
                file.profileId = parseInt(select.value, 10);
                if (file === profilePreviewFile) {
                    extractionProfileState.activeProfileId = file.profileId;
                    renderExtractionProfiles();
                }
                onPlanChange();
            });

            row.append(choose, details, select);
            row.addEventListener("click", event => {
                if (event.target === select || event.target.closest("select")) return;
                if (event.target !== choose) selectProfilePreviewMedia(file);
            });
            els.profileAssignmentList.appendChild(row);
        });
    }

    function renderProfileAssignments() {
        if (!els.profileAssignmentList || !extractionProfileState) return;
        els.profileAssignmentList.innerHTML = "";
        if (getWorkflowMode() === "segmented-video") renderSegmentAssignments();
        else renderMediaAssignments();
        syncConversionLockUi();
    }

    function setupExtractionProfileEditor() {
        resetExtractionProfileState();
        els.addExtractionProfileBtn.addEventListener("click", createExtractionProfile);
        els.profileMaskToggle.addEventListener("change", scheduleActiveProfileMasks);
        els.profilePreviewVideo.addEventListener("loadedmetadata", scheduleActiveProfileMasks);
        els.profilePreviewImage.addEventListener("load", scheduleActiveProfileMasks);
        els.profilePreviewVideo.addEventListener("play", () => {
            if (!els.previewVideo.paused) els.previewVideo.pause();
        });
        if (window.ResizeObserver) {
            profilePreviewResizeObserver = new ResizeObserver(scheduleActiveProfileMasks);
            profilePreviewResizeObserver.observe(els.profilePreviewStage);
        } else {
            window.addEventListener("resize", scheduleActiveProfileMasks);
        }
        window.addEventListener("beforeunload", () => {
            if (profileMaskRenderRequest != null) cancelAnimationFrame(profileMaskRenderRequest);
            if (profilePreviewObjectUrl) URL.revokeObjectURL(profilePreviewObjectUrl);
        });
    }

    function clearProfilePreviewMedia() {
        els.profilePreviewVideo.pause();
        els.profilePreviewVideo.removeAttribute("src");
        els.profilePreviewVideo.load();
        els.profilePreviewVideo.hidden = true;
        els.profilePreviewImage.removeAttribute("src");
        els.profilePreviewImage.hidden = true;
        if (profilePreviewObjectUrl) URL.revokeObjectURL(profilePreviewObjectUrl);
        profilePreviewObjectUrl = null;
        profilePreviewFile = null;
        els.profilePreviewPlaceholder.style.display = "grid";
        els.profilePreviewMediaName.textContent = "No media selected";
        if (extractionViewOverlay) extractionViewOverlay.clear();
    }

    function selectProfilePreviewMedia(file) {
        if (!file || !getFiles().includes(file)) {
            clearProfilePreviewMedia();
            renderProfileAssignments();
            return;
        }

        if (file !== profilePreviewFile) {
            clearProfilePreviewMedia();
            profilePreviewFile = file;
            profilePreviewObjectUrl = URL.createObjectURL(file);
            els.profilePreviewPlaceholder.style.display = "none";
            els.profilePreviewMediaName.textContent = file.relPath || file.name;
            if (file.kind === "video") {
                els.profilePreviewVideo.hidden = false;
                els.profilePreviewVideo.src = profilePreviewObjectUrl;
                els.profilePreviewVideo.load();
            } else {
                els.profilePreviewImage.hidden = false;
                els.profilePreviewImage.src = profilePreviewObjectUrl;
            }
        }

        const assigned = ensureMediaProfileAssignment(file);
        if (assigned) extractionProfileState.activeProfileId = assigned.id;
        renderExtractionProfiles();
        renderProfileAssignments();
        scheduleActiveProfileMasks();
    }

    return {
        setup: setupExtractionProfileEditor,
        activeProfile: activeExtractionProfile,
        profileById,
        profileSelectedCount,
        buildProfileDefinition: buildExtractionProfileDefinition,
        ensureMediaProfileAssignment,
        renderProfiles: renderExtractionProfiles,
        renderAssignments: renderProfileAssignments,
        clearPreviewMedia: clearProfilePreviewMedia,
        selectPreviewMedia: selectProfilePreviewMedia,
        getPreviewFile: () => profilePreviewFile,
        scheduleMasks: scheduleActiveProfileMasks,
    };
}
