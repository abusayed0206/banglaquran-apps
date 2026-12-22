"""Start the packaged Linux app, play a surah and check that the audio really advances.

Usage: python3 qa/linux_smoke.py <app binary or AppImage> <screenshot.png>
"""
import base64, json, os, subprocess, sys, time, urllib.request

app, screenshot = os.path.abspath(sys.argv[1]), sys.argv[2]
BASE = "http://127.0.0.1:4444"


def call(method, path, body=None):
    data = None if body is None else json.dumps(body).encode()
    request = urllib.request.Request(BASE + path, data, {"Content-Type": "application/json"}, method=method)
    try:
        with urllib.request.urlopen(request, timeout=60) as response:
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
    played, state = set(), None
    for _ in range(120):
        state = js("const a = document.getElementById('quran-audio');"
                   "return { src: a.src, time: a.currentTime, error: a.error && a.error.code }")
        if state["time"] > 0.3:
            played.add(state["src"])
        if len(played) == 3:
            break
        time.sleep(0.5)
    with open(screenshot, "wb") as file:
        file.write(base64.b64decode(call("GET", session + "/screenshot")))
    print("last state:", state, "clips played:", len(played))
    if len(played) < 3:
        sys.exit("Audio did not play")
finally:
    driver.terminate()
