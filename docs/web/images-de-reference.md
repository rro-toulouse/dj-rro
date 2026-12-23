# Rendering reference images and performance measurement (PRD M14)

## Reference images (CA-4)

`web/e2e/rendu-reference.e2e.ts` compares the rendering of the game page with reference images (Playwright's `toHaveScreenshot`):

- **Frozen position**: the `instant` setting (`/?instant=8.25`) freezes the demonstration at that time from the start of playback, on the demonstration Timeline (`web/src/scene/timelines/demo.json`). The Song Position and the animation clock stop moving.
- **HUD**: the demonstration has no Judge; it shows a written HUD, the same every time, so the images cover its look.
- **Fixed camera**: the M8 camera, in a 1280 × 720 window at a pixel density of 1.
- **Software rendering**: WebGL is forced onto SwiftShader (`--use-angle=swiftshader`), so it does not depend on the GPU.
- **Sharpness**: High, the default of the demonstration, and nothing is ever dropped (4 MSAA samples, the most SwiftShader offers). `nettete=basse`, `moyenne` or `haute` in the URL changes it. `web/e2e/nettete.e2e.ts` checks that the edge of an oblique Wire is smooth in High; Medium is only checked on the 2 samples it requests.
- **Tolerance**: 0.2 per pixel and at most 1 % of differing pixels (`web/playwright.config.ts`).
- **Location**: `web/e2e/__images__/rendu-reference.e2e.ts/<name>-linux.png`. The suffix is the platform of the runner that produced them: the GitHub Linux runners (ADR 0020).

The CI (`.github/workflows/ci.yml`, on `ubuntu-latest`) checks them with `npm run e2e`.

### Producing or updating the images

The images are produced by a GitHub Linux runner, never on a dev machine: an image made elsewhere would not match the runner's rendering pixel for pixel.

1. Add the `images-de-reference` label to the PR. The `Images de référence` workflow (`.github/workflows/images-de-reference.yml`, on `ubuntu-latest`) runs `playwright test rendu-reference --update-snapshots=all`, commits the images to the PR branch ("web: rendering reference images (CI)"), then removes the label.
2. **Re-run the CI**: a commit pushed by a workflow does not trigger other workflows (GitHub rule for `GITHUB_TOKEN`). Pull the branch, then push a commit, empty if need be (`git commit --allow-empty -m "web: re-run CI"`).
3. Look at the images in the PR diff before merging: they become the reference.

Without a PR, the workflow can be run by hand (`gh workflow run images-de-reference.yml --ref <branch>`), on a branch other than `main`.

Redo them when the rendering changes on purpose: the test fails, and the Playwright report (`web/test-results/`, uploaded as the `playwright-test-results` artifact of the CI) shows the expected image, the actual one and their difference.

### Keeping a frozen instant stable

Eight images: seven instants of the demonstration, and an eighth in Euphoria (`/?instant=8.25&euphorie`: the `euphorie` setting plays the demonstration in Euphoria). For the same instant to give the same image:

- the sparks are drawn from a seed;
- the afterglow, which depends on the previous frames, is off when the `instant` setting is used;
- the Euphoria filter and the Rewind tint take their state on the first frame as it is, so the filter is fully open, with no ring.

The feel of the effects cannot be measured: it is checked by the author, under the `manuel` label.

## Performance measurement (CA-5)

`npm run perf`, from `web/`, on a dev machine only:

1. generates the 64 s Mix used for the measurement in `target/mix-perf` (`gen-test-mix perf`, never committed);
2. opens the installed Chrome, with a display and the machine's GPU (`web/playwright.perf.config.ts`);
3. plays a scripted 60 s Performance in 1080p, then in 4K, with Euphoria turned on in every 8 s block, and reads the debug overlay (`?debug`): p50, p99, frames over 16.7 ms, dropped Engine Events and quality steps dropped. Sharpness is forced to High (`nettete=haute`): a drop would hide that this level is too heavy;
4. prints a table to copy into the PR, and writes `web/test-results/perf.json`.

Do not hide or minimise Chrome during the measurement: a hidden tab slows down `requestAnimationFrame`. The 1080p target (60 frames per second, p99 under 16.7 ms) is checked without stopping the run; 4K is only recorded. If the target is missed, look first at what the game drops on a slow machine (ADR 0022): the last column says how many of its steps were dropped. A run that meets the target with dropped steps has not measured the full rendering. The script turns Euphoria on after each Euphoria Phrase, since it is the most expensive moment. The screen's refresh rate caps the frame rate: on a 144 Hz screen, `requestAnimationFrame` gives 144.

The CI measures no performance: its runners have no GPU.
