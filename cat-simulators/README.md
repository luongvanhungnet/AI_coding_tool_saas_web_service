# Cat-running comparison

The same prompt goes to each provider. The visual reference is a side-view illustrated field guide: a cat silhouette against layered scenery, with fixed framing and moving ground detail. The generated Python is the runtime art and animation source. Provider palettes, shapes, and gait can vary.

The gallery starts with all available scenes running on a shared 6-second timeline. Pause holds the frame and Restart returns to the first frame. Each available scene has its own canvas, and failed requests get a labeled panel. The comparison is intentionally silent to focus on motion. Audio is out of scope. Planned weights before integration: Art 25, Animation 25, VFX 20, Presentation 20, Audio 0, Performance 10.

Target: this Windows desktop, Intel i7-1165G7, 1220 × 880 gallery, Tk 8.6. Measure 60 seconds with all available panels running, targeting at least 55 rendered frames per second and p95 between frames at or below 25 ms.

## Run

From the repository root, use `python cat-simulators/gallery.py` with Python and Tk installed. The viewer runs offline. Press Space to pause or resume and R to restart. Use `python cat-simulators/gallery.py --verify` for the full-loop render and control checks or `--benchmark 61` for a timed run.

The prompt is in [prompt.txt](prompt.txt). To regenerate with Node.js 24, run `node cat-simulators/generate.cjs` from the repository root. It reads the repository's .env and makes live inference requests. Pass provider slugs as arguments to limit the requests and use CAT_MODEL_<PROVIDER> to override a model. Review any newly generated Python before launching the gallery.

## Provider results

See [provider results](evidence/providers.json) for the latest request for each provider. OpenRouter's initial Gemma request returned 429, its automatic free route timed out, and two other free-model requests hit the output limit before returning source. GPT-4o mini returned a drawable scene with a detached tail and a position jump at the loop boundary. A follow-up with GPT-4.1 mini produced a fuller gait and dust animation and is the scene included in the gallery. Meta reported team billing verification failure. Mistral reported that a subscription is required after two HTTP 402 responses. Three BytePlus requests returned HTTP 404 because the models were not activated for the account.

The Groq output unpacked two-element tuples into three variables. Its runnable copy adds the missing hill heights and removes the unused loop index. The gallery also translates its integer RGB colors to the string format Tk expects. The other three scenes run as returned, apart from extraction of Markdown fences when present.

## Verification

The functional check exercises 361 samples of the six-second timeline and verifies Pause, Resume and Restart. It passed for DeepSeek, OpenRouter, Groq, and Gemini. The video records an eight-second deterministic playback of the Tk canvases with a silent track. The performance run is captured separately using the normal gallery timer.

Visual acceptance remains open. Several backgrounds reset visibly at the timeline boundary. The OpenRouter silhouette has detached features, and some scenes have incomplete gather/stretch motion or overlapping legs. Three providers supplied no code, so their presentation and motion could not be evaluated.


Performance on Windows 11 build 26300, 1920 × 1080 display, 1220 × 880 client window, Tk 8.6.12 and Tk scaling 1.333: 37.90 FPS over 60.95 seconds, p95 frame interval 35.61 ms, and longest interval 127.67 ms. The run missed both performance thresholds.

Evidence: [screenshot](evidence/gallery.png), [playback video](evidence/gallery.mp4), [functional check](evidence/verification.json), and [performance measurements](evidence/performance.json).
