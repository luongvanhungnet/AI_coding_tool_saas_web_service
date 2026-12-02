"""Run the generated cat scenes side by side in one Python/Tk window."""
import argparse
import importlib
import json
import math
import statistics
import time
import tkinter as tk
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PROVIDERS = {
    "deepseek": "DeepSeek", "openrouter": "OpenRouter", "meta": "Meta",
    "mistral": "Mistral", "groq": "Groq", "byteplus": "BytePlus", "gemini": "Gemini",
}
BACKGROUND = "#10151d"
PANEL = "#1a2330"
INK = "#eef4fb"
MUTED = "#a9b9ca"


class SceneCanvas(tk.Canvas):
    """Map integer RGB colors used in one source to Tk color strings."""

    def _create(self, item_type, args, options):
        for key in ("fill", "outline"):
            if isinstance(options.get(key), int):
                options[key] = f"#{options[key]:06x}"
        return super()._create(item_type, args, options)


class Gallery:
    def __init__(self, root):
        self.root = root
        self.started = time.perf_counter()
        self.paused_at = None
        self.scenes = {}
        self.frame_times = None
        self.faults = {}
        root.title("Cat Run Gallery")
        root.geometry("1220x880")
        root.configure(bg=BACKGROUND)
        root.minsize(1180, 864)

        header = tk.Frame(root, bg=BACKGROUND)
        header.pack(fill="x", padx=24, pady=(15, 10))
        tk.Label(header, text="Cat Run Gallery", bg=BACKGROUND, fg=INK,
                 font=("Segoe UI", 23, "bold")).pack(side="left")
        self.pause_button = tk.Button(header, text="Pause", width=10, command=self.toggle_pause)
        self.pause_button.pack(side="right", padx=(8, 0))
        tk.Button(header, text="Restart", width=10, command=self.restart).pack(side="right")
        root.bind("<space>", self.toggle_pause)
        root.bind("<KeyPress-r>", lambda event: self.restart())

        grid = tk.Frame(root, bg=BACKGROUND)
        grid.pack(expand=True)
        results = json.loads((ROOT / "evidence" / "providers.json").read_text(encoding="utf-8"))
        for index, (key, name) in enumerate(PROVIDERS.items()):
            result = results.get(key, {})
            card = tk.Frame(grid, bg=PANEL, padx=8, pady=5)
            card.grid(row=index // 3, column=index % 3, padx=5, pady=4, sticky="nw")
            tk.Label(card, text=name, bg=PANEL, fg=INK,
                     font=("Segoe UI", 13, "bold")).pack(anchor="w")
            tk.Label(card, text=result.get("model", ""), bg=PANEL, fg=MUTED,
                     font=("Segoe UI", 9)).pack(anchor="w", pady=(0, 3))
            canvas = SceneCanvas(card, width=360, height=200, highlightthickness=0, bg="#202c3a")
            canvas.pack()
            if result.get("error") or not (ROOT / "generated" / f"{key}.py").exists():
                reason = str(result.get("error") or "No source was returned")
                status = result.get("http")
                title = f"Generation unavailable (HTTP {status})" if status else "Generation unavailable"
                self.show_status(canvas, title, reason)
                continue
            try:
                module = importlib.import_module(f"generated.{key}")
                module.math = math
                self.scenes[key] = (canvas, module.draw)
            except (ImportError, SyntaxError, AttributeError) as error:
                self.faults[key] = str(error)
                self.show_status(canvas, "Scene unavailable", str(error))
        self.tick()

    @staticmethod
    def show_status(canvas, title, reason):
        canvas.delete("all")
        canvas.create_text(18, 72, anchor="nw", width=324, text=title, fill=INK,
                           font=("Segoe UI", 11, "bold"))
        canvas.create_text(18, 104, anchor="nw", width=324, text=reason, fill=MUTED,
                           font=("Segoe UI", 10))

    def render(self, seconds):
        for key, (canvas, draw) in list(self.scenes.items()):
            canvas.delete("all")
            try:
                draw(canvas, seconds % 6)
            except Exception as error:
                self.faults[key] = str(error)
                del self.scenes[key]
                self.show_status(canvas, "Scene stopped", str(error))

    def tick(self):
        now = time.perf_counter()
        if self.paused_at is None:
            self.render(now - self.started)
            if self.frame_times is not None:
                self.frame_times.append(now)
        elapsed_ms = (time.perf_counter() - now) * 1000
        self.root.after(max(1, round(1000 / 60 - elapsed_ms)), self.tick)

    def toggle_pause(self, event=None):
        now = time.perf_counter()
        if self.paused_at is None:
            self.paused_at = now
            self.pause_button.configure(text="Resume")
        else:
            self.started += now - self.paused_at
            self.paused_at = None
            self.pause_button.configure(text="Pause")
        return "break"

    def restart(self):
        self.started = time.perf_counter()
        if self.paused_at is not None:
            self.paused_at = self.started
        self.render(0)


def verify(gallery):
    """Exercise each scene across the loop and verify playback controls."""
    expected = set(gallery.scenes)
    assert expected, "No playable scenes"
    for frame in range(361):
        gallery.render(frame / 60)
    assert set(gallery.scenes) == expected and not gallery.faults, gallery.faults
    assert all(canvas.find_all() for canvas, _ in gallery.scenes.values())
    gallery.toggle_pause()
    assert gallery.paused_at is not None
    gallery.restart()
    assert gallery.started == gallery.paused_at
    gallery.toggle_pause()
    assert gallery.paused_at is None
    return sorted(expected)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--verify", action="store_true")
    parser.add_argument("--benchmark", type=int, metavar="SECONDS")
    args = parser.parse_args()
    root = tk.Tk()
    gallery = Gallery(root)
    if args.verify:
        print(json.dumps({"verified": verify(gallery), "faults": gallery.faults}))
        if not args.benchmark:
            root.destroy()
            return
    if args.benchmark:
        gallery.frame_times = []

        def finish():
            times = gallery.frame_times
            gaps = [(end - start) * 1000 for start, end in zip(times, times[1:])]
            print(json.dumps({
                "scenes": sorted(gallery.scenes), "faults": gallery.faults,
                "seconds": round(times[-1] - times[0], 2),
                "fps": round(len(gaps) / (times[-1] - times[0]), 2),
                "p95_ms": round(statistics.quantiles(gaps, n=100)[94], 2),
                "max_ms": round(max(gaps), 2),
                "screen": [root.winfo_screenwidth(), root.winfo_screenheight()],
                "window": [root.winfo_width(), root.winfo_height()],
                "tk": root.tk.call("info", "patchlevel"),
                "tk_scaling": round(root.tk.call("tk", "scaling"), 3),
            }))
            root.destroy()

        root.after(args.benchmark * 1000, finish)
    root.mainloop()


if __name__ == "__main__":
    main()




