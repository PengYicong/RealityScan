(function exposeDomainCases(root, factory) {
    const register = factory();
    if (typeof module === "object" && module.exports) module.exports = register;
    if (root) root.registerPanoDomainTests = register;
})(typeof globalThis !== "undefined" ? globalThis : this, function createDomainCases() {
    "use strict";

    return function registerDomainTests(test, assert, domain) {
        test("default profile generates the original six views", () => {
            const profile = domain.createDefaultExtractionProfile();
            const definition = domain.buildExtractionProfileDefinition(profile);
            assert.equal(domain.profileCandidateCount(profile), 6);
            assert.equal(domain.profileSelectedCount(profile), 6);
            assert.deepEqual(
                definition.views.map(view => [view.name, view.yaw, view.pitch]),
                [
                    ["front", 0, 0],
                    ["right", 90, 0],
                    ["back", 180, 0],
                    ["left", 270, 0],
                    ["up", 0, 90],
                    ["down", 0, -90],
                ]
            );
        });

        test("view labels retain candidate positions when views are excluded", () => {
            const profile = domain.createDefaultExtractionProfile();
            profile.groups[0].selected = [true, false, true, false];
            const definition = domain.buildExtractionProfileDefinition(profile);
            assert.deepEqual(
                definition.views.map(view => view.displayLabel),
                ["1", "3", "5", "6"]
            );
        });

        test("polar profile groups normalize to one yaw-zero candidate", () => {
            const group = {
                pitch: 90,
                count: 4,
                selected: [false, true, true, true],
                viewNames: ["a", "b", "c", "d"],
            };
            assert.equal(domain.constrainPolarProfileGroup(group), true);
            assert.equal(group.count, 1);
            assert.deepEqual(group.selected, [false]);
            assert.equal(group.viewNames, null);
        });

        test("resizing a yaw group preserves selections at matching angles", () => {
            const group = {
                count: 4,
                selected: [true, false, true, false],
                viewNames: ["front", "right", "back", "left"],
            };
            domain.resizeProfileHorizontalViews(group, 8);
            assert.deepEqual(
                group.selected,
                [true, true, false, true, true, true, false, true]
            );
            assert.equal(group.viewNames, null);
        });

        test("segment validation rejects reverse, nested, and duplicate ranges", () => {
            const state = { segments: [{ id: 1, start: 1, end: 3 }] };
            assert.match(
                domain.validateCompletedSegment({ id: 2, start: 3, end: 2 }, state),
                /cannot come before/
            );
            assert.match(
                domain.validateCompletedSegment({ id: 2, start: 1.5, end: 2 }, state),
                /nest/
            );
            assert.match(
                domain.validateCompletedSegment({ id: 2, start: 0, end: 4 }, state),
                /nest/
            );
            assert.match(
                domain.validateCompletedSegment({ id: 2, start: 1, end: 3 }, state),
                /nest/
            );
        });

        test("segment validation permits partial overlap and boundary contact", () => {
            const state = { segments: [{ id: 1, start: 1, end: 3 }] };
            assert.equal(
                domain.validateCompletedSegment({ id: 2, start: 2, end: 4 }, state),
                null
            );
            assert.equal(
                domain.validateCompletedSegment({ id: 2, start: 3, end: 4 }, state),
                null
            );
        });

        test("frame interval normalization applies defaults and limits", () => {
            assert.equal(domain.normalizeFrameInterval(""), 1);
            assert.equal(domain.normalizeFrameInterval(0.01), 0.1);
            assert.equal(domain.normalizeFrameInterval(2.5), 2.5);
            assert.equal(domain.normalizeFrameInterval(120), 60);
        });

        test("whole-video interval scheduling preserves existing boundaries", () => {
            assert.deepEqual(
                domain.scheduleWholeVideoFrameTimes(
                    { duration: 1.101, frameRate: 30 },
                    { mode: "interval", interval: 0.5 }
                ),
                [0, 0.5, 1]
            );
        });

        test("segment interval scheduling includes the marked endpoint", () => {
            assert.deepEqual(
                domain.scheduleSegmentFrameTimes(
                    { duration: 2, frameRate: 30 },
                    { start: 0.2, end: 1.2 },
                    { mode: "interval", interval: 0.5 }
                ),
                [0.2, 0.7, 1.2]
            );
        });

        test("source cadence schedules full, half, and quarter rates", () => {
            const metadata = { duration: 1.001, frameRate: 4 };
            assert.deepEqual(
                domain.scheduleWholeVideoFrameTimes(metadata, { mode: "source-full" }),
                [0, 0.25, 0.5, 0.75]
            );
            assert.deepEqual(
                domain.scheduleWholeVideoFrameTimes(metadata, { mode: "source-half" }),
                [0, 0.5]
            );
            assert.deepEqual(
                domain.scheduleWholeVideoFrameTimes(metadata, { mode: "source-quarter" }),
                [0]
            );
        });

        test("segment source cadence stays on the global frame grid", () => {
            const metadata = { duration: 2, frameRate: 4 };
            assert.deepEqual(
                domain.scheduleSegmentFrameTimes(
                    metadata,
                    { start: 0.26, end: 0.76 },
                    { mode: "source-full" }
                ),
                [0.5, 0.75]
            );
            assert.deepEqual(
                domain.scheduleSegmentFrameTimes(
                    metadata,
                    { start: 0.1, end: 0.2 },
                    { mode: "source-full" }
                ),
                [0.1]
            );
        });

        test("source cadence without a measured rate creates no schedule", () => {
            assert.deepEqual(
                domain.scheduleWholeVideoFrameTimes(
                    { duration: 2, frameRate: null },
                    { mode: "source-full" }
                ),
                []
            );
        });

        test("invalid scheduling timestamps terminate without producing frames", () => {
            assert.deepEqual(
                domain.scheduleWholeVideoFrameTimes(
                    { duration: Number.NaN, frameRate: 30 },
                    { mode: "source-full" }
                ),
                []
            );
            assert.deepEqual(
                domain.scheduleSegmentFrameTimes(
                    { duration: 2, frameRate: 30 },
                    { start: Number.NaN, end: 1 },
                    { mode: "source-full" }
                ),
                []
            );
            assert.match(
                domain.validateCompletedSegment(
                    { id: 1, start: Number.NaN, end: 1 },
                    { segments: [] }
                ),
                /finite numbers/
            );
        });

        test("output sanitization preserves Unicode and blocks unsafe names", () => {
            assert.equal(domain.sanitizeName("场景?.jpg"), "场景_.jpg");
            assert.equal(domain.sanitizeName("CON"), "_CON");
            assert.equal(domain.sanitizeName("name.  "), "name");
            assert.equal(domain.sanitizeName(".."), "");
        });

        test("media output allocation resolves extensions and exact duplicates", () => {
            const mov = { name: "clip.mov", relPath: "set/clip.mov", kind: "video" };
            const mp4a = { name: "clip.mp4", relPath: "set/clip.mp4", kind: "video" };
            const mp4b = { name: "clip.mp4", relPath: "set/clip.mp4", kind: "video" };
            const plan = domain.allocateMediaOutputLocations([mov, mp4a, mp4b]);
            assert.equal(plan.locations.get(mov).mediaId, "clip_mov");
            assert.equal(plan.locations.get(mp4a).mediaId, "clip_mp4");
            assert.equal(plan.locations.get(mp4b).mediaId, "clip_mp4_002");
            assert.equal(plan.adjustments.length, 3);
        });

        test("output paths discard traversal components and retain Unicode folders", () => {
            assert.deepEqual(
                domain.baseMediaOutputLocation({
                    name: "scene.jpg",
                    relPath: "../旅行/scene.jpg",
                    kind: "image",
                }),
                { parent: "旅行/", mediaStem: "scene", sourceExtension: "jpg" }
            );
            assert.equal(
                domain.deriveBaseName([
                    { name: "a.jpg", relPath: "旅行/a.jpg" },
                    { name: "b.jpg", relPath: "旅行/b.jpg" },
                ]),
                "旅行"
            );
        });

        test("ZIP planning honors its budget without splitting a source unit", () => {
            const profileDefinition = {
                horizontalFov: 90,
                aspectRatio: 1,
                views: [{ yaw: 0, pitch: 0 }],
            };
            const units = Array.from({ length: 3 }, (_unused, index) => ({
                kind: "frame",
                file: { videoMeta: { width: 40 }, name: `v${index}.mp4` },
                profileDefinition,
            }));
            const format = { value: "jpeg", bytesPerPixel: 0.5 };
            const chunks = domain.planChunks(units, "10", format, 100);
            assert.deepEqual(chunks.map(chunk => chunk.length), [2, 1]);

            const oversized = domain.planChunks(units.slice(0, 1), "100", format, 100);
            assert.deepEqual(oversized.map(chunk => chunk.length), [1]);
        });

        test("output dimension estimates apply profile FOV and aspect ratio", () => {
            assert.deepEqual(
                domain.estimateOutputDimensions(
                    4000,
                    "match",
                    { horizontalFov: 90, aspectRatio: 2 }
                ),
                { width: 1000, height: 500 }
            );
        });
    };
});
