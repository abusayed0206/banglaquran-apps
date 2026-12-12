#!/usr/bin/env python3
"""Screenshot-driven Android QA agent.

The robot in pierridotite/mobile-agent-testers reads the screen through
uiautomator, which shows a Tauri WebView as one empty node: it finds no controls
(see the crawler report next to this agent's output). This agent looks at a
screenshot instead and lets a vision model choose the next tap, the way the
upstream repository's agent does, but through the OpenCode CLI so free models
can be used as a fallback.

Each step: screenshot -> model -> one action -> 1.5 s of settling time.
At the end: crashes and ANRs from logcat, plus a written report.

Usage:
  python3 qa/android_agent.py OUTDIR [--app-id dev.abusayed.quran.debug] [--steps 25]
                               [--width 720] [--model ...] [--serial emulator-5554]
"""
import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

DEFAULT_MODELS = [
    "opencode/gemini-3.5-flash-lite",        # paid: first choice, strong at screenshots
    "opencode/nemotron-3.5-super-vl-free",   # free: vision
    "opencode/mimo-v2.6-flash-free",         # free: vision
]

APP = """The app is "Bangla Quran", an offline-capable Quran reader for Android.
Screens: a home screen with a surah grid and a play button per surah; a reader
page with the ayah text in Arabic and Bangla, ayah images, previous/next surah
buttons and a mini audio player; menu pages (About, Acknowledgments, Settings)
reachable from the top bar; a settings page with theme, font size and text/audio
language switches. Text is Bengali and Arabic, and ayah artwork is loaded from
the network. Audio plays through a background media session."""

PROTOCOL = """Reply with one JSON object and nothing else:
{"observation": "what you see now, one short sentence",
 "issues": ["visible problem, if any"],
 "action": {"type": "tap", "x": 12, "y": 34}}
Allowed actions:
  {"type":"tap","x":X,"y":Y}                        tap a point in the screenshot
  {"type":"swipe","x1":X1,"y1":Y1,"x2":X2,"y2":Y2}  scroll
  {"type":"back"}                                    Android back button
  {"type":"wait","seconds":2}                        wait for a slow screen
  {"type":"done","reason":"..."}                     stop exploring
Coordinates are pixels of the screenshot you were given (top-left is 0,0).
Tap inside a control, not on text you cannot reach. Never open anything that
would delete data, download a whole surah, sign out or leave the app. Report a
tap that does not change the screen as an issue and try a different control.
Keep exploring: aim to open the surah list, one surah in the reader, the audio
player, and each menu page, and to scroll a long surah once."""


def adb_bin():
    return "adb"


def opencode_bin():
    # Windows ships a .cmd shim next to no plain executable.
    return shutil.which("opencode") or "opencode"


def adb(*args, binary=False, serial=None, timeout=120):
    cmd = [adb_bin()]
    if serial:
        cmd += ["-s", serial]
    cmd += list(args)
    done = subprocess.run(cmd, capture_output=True, timeout=timeout)
    if binary:
        return done.stdout
    return (done.stdout + done.stderr).decode("utf-8", "replace")


def screen_size(serial):
    said = adb("shell", "wm", "size", serial=serial)
    found = re.search(r"(?:Override|Physical) size: (\d+)x(\d+)", said)
    if not found:
        raise SystemExit(f"Could not read the screen size from: {said!r}")
    return int(found.group(1)), int(found.group(2))


def screencap(serial, path):
    path.write_bytes(adb("exec-out", "screencap", "-p", binary=True, serial=serial, timeout=180))


def shrink(source, target, width):
    """Model-facing copy of a screenshot: smaller, and the size the coordinates refer to."""
    try:
        from PIL import Image
    except ImportError:  # pillow is optional: the full screenshot is still usable
        target.write_bytes(source.read_bytes())
        return None
    with Image.open(source) as image:
        image = image.convert("RGB")
        if image.width > width:
            image = image.resize((width, round(image.height * width / image.width)), Image.LANCZOS)
        image.save(target, "JPEG", quality=82)
        return image.size


def ask(models, prompt, files=(), timeout=75, rounds=2, scratch=None):
    """One model turn, falling through the list on any failure (balance, quota, outage),
    then waiting and trying the whole list once more: free tiers have short rate limits."""
    scratch = scratch or tempfile.mkdtemp(prefix="opencode-scratch-")
    trouble = "no model tried"
    for attempt in range(rounds):
        if attempt:
            print("  .. every model refused; waiting 30 s and trying again", flush=True)
            time.sleep(30)
        for model in models:
            args = [opencode_bin(), "run", "--format", "json", "--model", model]
            for path in files:
                args += ["--file", str(path)]
            args += ["--", prompt]
            started = time.monotonic()
            try:
                done = subprocess.run(args, stdin=subprocess.DEVNULL, capture_output=True,
                                      text=True, encoding="utf-8",
                                      errors="replace", timeout=timeout, cwd=scratch,
                                      env={k: v for k, v in os.environ.items() if k != "PWD"})
            except subprocess.TimeoutExpired:
                trouble = f"{model}: no answer within {timeout}s"
                print(f"  ! {trouble}", flush=True)
                continue
            texts, errors = [], []
            for line in done.stdout.splitlines():
                line = line.strip()
                if not line.startswith("{"):
                    continue
                try:
                    event = json.loads(line)
                except json.JSONDecodeError:
                    continue
                if event.get("type") == "text":
                    texts.append((event.get("part") or {}).get("text") or "")
                elif event.get("type") == "error":
                    detail = (event.get("error") or {}).get("data") or {}
                    errors.append(str(detail.get("message") or event.get("error"))[:160])
            if texts and not errors:
                print(f"  . {model} answered in {time.monotonic() - started:.1f}s", flush=True)
                return "".join(texts), model
            trouble = f"{model}: {'; '.join(errors) or done.stderr.strip()[-200:] or 'empty answer'}"
            print(f"  ! {trouble}", flush=True)
    raise SystemExit(f"No model answered. Last trouble: {trouble}")


def decision(text):
    """The JSON object a model meant to send, even when it wrapped it in prose or a fence."""
    candidates = [text.strip()]
    fenced = re.search(r"```(?:json)?\s*([\s\S]*?)```", text)
    if fenced:
        candidates.insert(0, fenced.group(1).strip())
    for blob in re.findall(r"\{[\s\S]*\}", text):
        candidates.append(blob)
    for blob in candidates:
        try:
            parsed = json.loads(blob)
        except json.JSONDecodeError:
            continue
        if isinstance(parsed, dict) and isinstance(parsed.get("action"), dict):
            return parsed
    return None


def perform(serial, action, scale_x, scale_y):
    kind = action.get("type")
    if kind == "tap":
        x, y = round(float(action["x"]) * scale_x), round(float(action["y"]) * scale_y)
        adb("shell", "input", "tap", str(x), str(y), serial=serial)
        return f"tap {x},{y}"
    if kind == "swipe":
        points = [round(float(action[key]) * (scale_x if key.startswith("x") else scale_y))
                  for key in ("x1", "y1", "x2", "y2")]
        adb("shell", "input", "swipe", *map(str, points), "300", serial=serial)
        return "swipe " + ",".join(map(str, points))
    if kind == "back":
        adb("shell", "input", "keyevent", "KEYCODE_BACK", serial=serial)
        return "back"
    if kind == "wait":
        seconds = min(float(action.get("seconds") or 2), 10)
        time.sleep(seconds)
        return f"wait {seconds}s"
    if kind == "done":
        return "done"
    return "ignored an unknown action"


def crashes(serial, app_id):
    log = adb("logcat", "-d", "-t", "6000", serial=serial)
    found = []
    for line in log.splitlines():
        if "FATAL EXCEPTION" in line or "ANR in " in line or ("beginning of crash" in line and app_id in line):
            found.append(line.strip()[:300])
        elif app_id in line and re.search(r"\b(E/|F/)(AndroidRuntime|flutter|chromium|WebView)", line):
            found.append(line.strip()[:300])
    return found, log


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("out")
    parser.add_argument("--app-id", default="dev.abusayed.quran.debug")
    parser.add_argument("--steps", type=int, default=35)
    parser.add_argument("--width", type=int, default=720)
    parser.add_argument("--serial", default=None)
    parser.add_argument("--model", action="append", default=None,
                        help="Model to try; repeat to set the fallback order")
    args = parser.parse_args(argv)

    models = args.model or DEFAULT_MODELS
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    real_w, real_h = screen_size(args.serial)
    print(f"Screen {real_w}x{real_h}; models: {', '.join(models)}", flush=True)

    adb("logcat", "-c", serial=args.serial)
    history, observations, issues = [], [], []
    last_action = None
    repeated = 0

    for step in range(1, args.steps + 1):
        full = out / f"step-{step:02d}.png"
        small = out / f"step-{step:02d}.jpg"
        screencap(args.serial, full)
        size = shrink(full, small, args.width) or (real_w // 2, real_h // 2)
        shown_w, shown_h = size
        scale_x, scale_y = real_w / shown_w, real_h / shown_h

        recent = "\n".join(f"{n}. {text}" for n, text in history[-5:]) or "(nothing yet)"
        prompt = (f"{APP}\n\nYou are driving a real Android phone, step {step} of {args.steps}. "
                  f"The screenshot is {shown_w}x{shown_h}.\n\nWhat you have done so far:\n{recent}\n\n"
                  f"{PROTOCOL}")
        if repeated >= 2:
            prompt += ("\n\nYour last actions repeated without changing the screen. Do something "
                       "clearly different this time.")
        try:
            reply, used = ask(models, prompt, files=[small])
        except SystemExit as trouble:
            issues.append(f"step {step}: no model answered ({trouble})")
            print(f"  ! no model answered: {trouble}", flush=True)
            break
        plan = decision(reply)
        if plan is None:
            print(f"  ? {used} sent no usable action: {reply[:200]!r}", flush=True)
            issues.append(f"step {step}: model sent no usable action")
            time.sleep(1.5)
            continue

        action = plan.get("action") or {}
        said = str(plan.get("observation") or "").strip()
        if said:
            observations.append(f"{step}. {said}")
        for item in plan.get("issues") or []:
            if isinstance(item, str) and item.strip():
                issues.append(f"step {step}: {item.strip()}")

        done = perform(args.serial, action, scale_x, scale_y)
        print(f"{step:02d} {used.split('/')[-1]}: {said[:90]} -> {done}", flush=True)
        history.append((step, f"{said or '(no observation)'} -> {done}"))
        signature = json.dumps(action, sort_keys=True)
        repeated = repeated + 1 if signature == last_action else 0
        last_action = signature
        if done == "done":
            break
        time.sleep(1.5)

    found, log = crashes(args.serial, args.app_id)
    (out / "logcat.txt").write_text(log, encoding="utf-8", errors="replace")
    (out / "findings.json").write_text(json.dumps({
        "mode": "agent", "robot": False, "steps": len(history), "models": models,
        "observations": observations, "issues": issues, "crashes": found,
    }, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    shots = sorted(out.glob("step-*.jpg"))
    shown = [shots[i] for i in sorted({0, len(shots) // 3, 2 * len(shots) // 3, len(shots) - 1})] if shots else []
    prompt = (f"{APP}\n\nYou watched a robot use this app on Android. Its notes:\n"
              + ("\n".join(observations) or "(none)")
              + "\n\nProblems it recorded:\n" + ("\n".join(issues) or "(none)")
              + "\n\nCrashes in logcat:\n" + ("\n".join(found[:10]) or "(none)")
              + "\n\nWrite report.md in Markdown: a short 'what worked' list, then the issues "
                "worst first, each with what you saw and how to reproduce it. Say plainly when "
                "something is only suspected. Do not invent behaviour the screenshots do not show.")
    try:
        report, used = ask(models, prompt, files=shown)
        report = report.strip() + "\n"
    except SystemExit as trouble:
        used = "none"
        report = ("# Android exploratory QA\n\nNo model answered the review request "
                  f"({trouble}).\n\nThe robot's notes are in findings.json and the "
                  "screenshots next to it.\n")
    (out / "report.md").write_text(report, encoding="utf-8")
    (out / "review-model.txt").write_text(used + "\n", encoding="utf-8")
    print(report)
    return 0 if history else 1


if __name__ == "__main__":
    sys.exit(main())
