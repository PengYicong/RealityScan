This tool was created by Epic Games Slovakia, who doesn't carry any liability in case issues related to the sample occur.

© 2026 Epic Games, Inc. RealityScan® is a trademark of Epic Games, Inc. This tool is provided under the RealityScan End User License Agreement: https://www.realityscan.com/eula

---

# pano2views

Browser-based converter from 360 equirectangular images and videos to configurable flat perspective views.

Drop 2:1 equirectangular JPG/PNG images (from any 360 camera — Insta360, GoPro Max, Ricoh Theta, etc.), media folders, or equirectangular MP4/MOV videos. Assign reusable extraction profiles to images, batch items, or marked video segments, then export the rendered views as ZIP files. Everything runs in the user's browser; no media are uploaded anywhere.

## Features

- **Adaptive image, video, and batch workflows** — one image receives a profile directly; one video processes its complete duration by default; multiple or mixed inputs enter batch mode and receive one profile per media item.
- **Batch image and video extraction** — assign reusable profiles independently to every image or video. Images render once; batch videos are sampled across their complete duration. Already-stitched equirect videos only; raw `.insv` / `.360` files aren't supported.
- **Time-interval or source-cadence sampling** — keep the default seconds-per-frame interval, or extract at the full, half, or quarter measured cadence of each source video. Mixed-rate batches use each video's own detected rate.
- **Advanced segment-based extraction** — switch a single video from the original whole-video workflow to marked segments under Advanced video settings. Each segment uses its assigned extraction profile.
- **Interactive previews** — play, pause, seek, and scrub a single video. Select an image or batch item to show it in the raw 2:1 equirectangular preview with the active profile's masks.
- **Active-video segment markers** — mark start/end timestamps from the preview playhead. Segments appear as color-coded ranges on the timeline, allow partial overlaps, and reject reversed, nested, or duplicate ranges.
- **Reusable extraction profiles** — create multiple collapsible view configurations, each with a shared horizontal FOV and aspect ratio plus pitch groups containing selectable, evenly spaced yaw candidates. Assign profiles to media or marked segments and visualize the active profile over the selected image or video. Groups at ±90° pitch are fixed to one yaw-0 polar view.
- **JPEG or PNG output** — choose high-quality JPEG for smaller ZIPs or lossless PNG for maximum rendered-pixel fidelity.
- **Match source resolution** by default — preserves the original angular detail. Or choose a fixed output width; profile aspect ratio determines height.
- **Auto-batching for huge jobs** — a long video or massive image folder is automatically split into multiple ~800 MB ZIPs so the browser tab doesn't run out of memory.
- **Protected conversion jobs** — media, profiles, assignments, and output settings are temporarily locked while rendering so a running export cannot be changed or started twice.
- **Privacy:** WebGL processes images and video locally on the user's GPU. Pull the network cable after page load and it still works.

## How it works

A WebGL2 fragment shader does the per-pixel work: for each output pixel, compute the camera-space ray from the profile FOV and aspect ratio, rotate by the view yaw/pitch, convert to spherical coordinates, and sample the equirect texture with bilinear filtering. JSZip packages the rendered views into a download.

The conversion is a standard equirectangular-to-perspective projection applied once per selected profile view.

For source-cadence sampling, the browser measures decoded presentation timing during a short muted probe. Constant-frame-rate videos align to that source-frame grid. Variable-frame-rate videos use their dominant measured cadence; use time-interval sampling when exact irregular presentation timestamps are required.

## Output

Still images use their assigned profile. They retain their source-relative parent and are organized by media identifier, profile group, and candidate-view index. A unique source stem remains unchanged. When stems collide, the source extension is appended (for example, `scene_jpg` and `scene_png`); remaining collisions receive `_002`, `_003`, and so on. The page shows every adjusted identifier before conversion. The selected output extension is `.jpg` or `.png`:
```
pano2views_views_jpeg.zip
└── <original-folder-path>/
    └── <image-id>/
        └── group_001/
            ├── view_001/<image-id>.<ext>
            ├── view_002/<image-id>.<ext>
            └── ...
```

Whole videos, whether selected alone or in a batch, omit the segment level and use a one-based frame index:
```
pano2views_views_jpeg.zip
└── <original-folder-path>/
    └── <video-id>/
        └── group_001/
            ├── view_001/frame_000001.jpg
            ├── view_001/frame_000002.jpg
            └── ...
```

Segmented video views add the displayed segment index. Excluded profile views do not receive folders:
```
pano2views_views_png.zip
└── <video-id>/
    └── segment_001/
        └── group_001/
            ├── view_001/
            │   ├── frame_000001.png
            │   ├── frame_000002.png
            │   └── ...
            ├── view_002/
            │   └── ...
            └── ...
```

For loose media, `<original-folder-path>` is omitted. Unicode names are preserved and normalized; only cross-platform unsafe characters are replaced. Windows-reserved names are prefixed with `_`. Media identifiers are allocated case-insensitively so the ZIP also extracts safely on common macOS and Windows filesystems. Candidate view indices remain stable when views are deselected, so folder numbers may contain intentional gaps.

If **Write RealityScan XMP sidecars** is ticked (default), each output image ships with a matching `.xmp` carrying fixed calibration — focal derived from its profile's horizontal FOV, principal point `(0, 0)`, square pixels, no distortion, and `CalibrationPrior="exact"`. No pose is written, so alignment is still free.

## Files

```
index.html                         UI, styles, and the native-module entry point
src/main.js                        application composition and startup
src/domain/                        pure profile, segment, sampling, and output rules
src/media/                         file collection, metadata probes, and video lifecycle
src/rendering/                     WebGL shaders, perspective renderer, and view overlay
src/extraction/                    job planning, output paths, conversion, and ZIP download
src/ui/                            profile, video, file-summary, and lock controllers
tests/                             deterministic domain tests for Node and browsers
```

Internal code uses native ES modules. The dependency direction is deliberately
one-way: pure domain rules are consumed by media/rendering services; those
services are composed into UI and extraction controllers by `src/main.js`.
Mutable profile, segment, and media-queue state is private to the controller that
owns it instead of being shared as page globals.

The application still has no build step, package dependencies, or framework.
JSZip remains the only browser dependency and is loaded directly from its CDN.
Node is only used for the optional automated test command.

## Tests

Run the pure domain suite with Node's built-in test runner (Node 18 or newer):

```
npm test
```

The same cases can run without Node by serving the repository and opening `tests/domain-tests.html` in a browser. The page reports each assertion and exposes its result through `document.documentElement.dataset.testStatus` for browser automation.

## Run locally

```
cd pano2views
python -m http.server 8000
```

Open `http://localhost:8000` in any modern browser. (`file://` won't work — image decoding has cross-origin restrictions.)

## Deploy

GitHub Pages from the repo root, `main` branch. After pushing, go to Settings → Pages → set Source = "Deploy from branch" / Branch = `main` / `(root)`. Site is live in ~30 seconds at `https://<username>.github.io/pano2views/`.

While the repo is private, the published URL is still publicly reachable but unindexed — anyone with the URL can use the tool. Repo + Pages access control behind GitHub login requires a GitHub Enterprise Cloud plan.

## Browser support

Anything with WebGL2 (Chrome 56+, Firefox 51+, Edge 79+, Safari 15+) — ~96% of installed browsers.

Mobile works but is capped by the device's `MAX_TEXTURE_SIZE` (typically 4096–8192). Insta360 X3 11968×5984 equirects exceed that on most phones — use desktop for max-resolution sources.

## Extraction profile architecture

The profile editor creates view groups directly; it does not discover predefined layouts. The default six-view profile and profile-to-view generation live in `src/domain/profiles.js`. Changes to profile normalization or generated yaw/pitch views should be covered in `tests/domain-cases.js`.
