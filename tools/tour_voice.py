"""Voice-over for the beta tour (tests/e2e/tour.spec.ts), with the free Piper voice "thorsten".
Step 1: python3 tools/tour_voice.py speak MODEL.onnx OUTDIR   -> OUTDIR/<key>.wav, durations.json
Step 2: TOUR=1 TOUR_VOICE=OUTDIR npx playwright test tests/e2e/tour.spec.ts --project=phone
Step 3: python3 tools/tour_voice.py mix VIDEO.webm OUTDIR OUT.mp4 (timings.json from the tour)
"""
import json, subprocess, sys, wave
from pathlib import Path

SCRIPT = Path(__file__).resolve().parent.parent / "tests/e2e/tour-script.json"

def speak(model: str, out: Path) -> None:
    out.mkdir(parents=True, exist_ok=True)
    steps = json.loads(SCRIPT.read_text())["steps"]
    durations = {}
    for key, s in steps.items():
        wav = out / f"{key}.wav"
        subprocess.run([sys.executable, "-m", "piper", "-m", model, "-f", str(wav), "--length-scale", "1.05"], input=s["speech"].encode(), check=True, capture_output=True)
        with wave.open(str(wav)) as w:
            durations[key] = w.getnframes() / w.getframerate()
    (out / "durations.json").write_text(json.dumps(durations, indent=1))
    print(f"{len(durations)} clips, {sum(durations.values()):.0f} s")

def mix(video: str, out_dir: Path, target: str) -> None:
    timings = json.loads((out_dir / "timings.json").read_text())
    inputs, filters = ["-i", video], []
    for i, (key, ms) in enumerate(timings):
        inputs += ["-i", str(out_dir / f"{key}.wav")]
        filters.append(f"[{i + 1}:a]adelay={int(ms)}|{int(ms)}[a{i}]")
    filters.append("".join(f"[a{i}]" for i in range(len(timings))) + f"amix=inputs={len(timings)}:normalize=0[aout]")
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", *inputs, "-filter_complex", ";".join(filters),
                    "-map", "0:v", "-map", "[aout]", "-vf", "scale=720:-2,fps=30", "-c:v", "libx264", "-preset", "slow", "-crf", "26",
                    "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart", "-shortest", target], check=True)

if __name__ == "__main__":
    if sys.argv[1] == "speak":
        speak(sys.argv[2], Path(sys.argv[3]))
    else:
        mix(sys.argv[2], Path(sys.argv[3]), sys.argv[4])
