"""Start the packaged Linux app, play a surah, check that images load and the audio really advances,
then run the shared scenarios.

Usage: python3 qa/linux_smoke.py <app binary or AppImage> <screenshot.png>
"""
import base64, json, os, subprocess, sys, time, urllib.request

app, screenshot = os.path.abspath(sys.argv[1]), sys.argv[2]
BASE = "http://127.0.0.1:4444"


def call(method, path, body=None, timeout=60):
    data = None if body is None else json.dumps(body).encode()
    request = urllib.request.Request(BASE + path, data, {"Content-Type": "application/json"}, method=method)
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return json.load(response)["value"]
    except urllib.error.HTTPError as error:
        sys.exit(f"{path}: {error.read().decode()}")


driver = subprocess.Popen(["WebKitWebDriver", "--port=4444"], env={**os.environ, "TAURI_AUTOMATION": "true", "TAURI_WEBVIEW_AUTOMATION": "true"})
try:
    time.sleep(2)
    options = {"webkitgtk:browserOptions": {"binary": app, "args": []}}
    session = "/session/" + call("POST", "/session", {"capabilities": {"alwaysMatch": options}})["sessionId"]
    js = lambda script: call("POST", session + "/execute/sync", {"script": script, "args": []})

    for _ in range(30):
        if js("return !!document.querySelector('.card-play[data-surah=\"112\"]')"):
            break
        time.sleep(1)
    js("document.querySelector('.card-play[data-surah=\"112\"]').click()")

    # Three different clips must each play past their first moment.
    # Without a usable output GStreamer plays into nothing, so also look for a stream at the sound server.
    played, state, sound = set(), None, False
    for _ in range(120):
        state = js("const a = document.getElementById('quran-audio');"
                   "return { src: a.src, time: a.currentTime, error: a.error && a.error.code }")
        if state["time"] > 0.3:
            played.add(state["src"])
            sound = sound or bool(subprocess.check_output(["pactl", "list", "short", "sink-inputs"]).strip())
        if len(played) == 3:
            break
        time.sleep(0.5)
    with open(screenshot, "wb") as file:
        file.write(base64.b64decode(call("GET", session + "/screenshot")))
    images = js("return { loaded: document.querySelectorAll('img.ayah-img.loaded').length,"
                " failed: document.querySelectorAll('.img-error').length }")
    # Says whether linuxAudioUrl() in src/main.ts is still needed
    direct = js("window.probe = new Audio(); const T = window.__TAURI__.core;"
                "T.invoke('cache_ayah_media', { surahId: 112, ayah: 1, variant: 'arabic' }).then(p => { probe.src = T.convertFileSrc(p); });"
                "return null") or time.sleep(5) or js("return { ready: probe.readyState, error: probe.error && probe.error.code }")
    print("last state:", state, "clips played:", len(played), "sound stream:", sound, "images:", images, "direct asset:// audio:", direct)
    call("POST", session + "/timeouts", {"script": 600000})
    with open(os.path.join(os.path.dirname(__file__), "scenarios.js"), encoding="utf8") as file:
        script = file.read() + "\nconst done = arguments[0]; scenarios().then(done, e => done([{ name: 'scenarios', ok: false, detail: String(e) }]));"
    results = call("POST", session + "/execute/async", {"script": script, "args": []}, timeout=620)
    for result in results:
        print("ok  " if result["ok"] else "FAIL", result["name"], f"({result['detail']})")
    call("DELETE", session)
    if len(played) < 3 or not sound:
        sys.exit("Audio did not play")
    if images["failed"] or not images["loaded"]:
        sys.exit("Images did not load")
    if not results or not all(result["ok"] for result in results):
        sys.exit("Scenarios failed")
finally:
    driver.terminate()
