"""Installs the add-on in Firefox for Android on an emulator and uses it with real taps."""
import json, os, re, subprocess, sys, time
from selenium import webdriver
from selenium.webdriver.common.by import By

sys.path.insert(0, os.path.dirname(__file__))
import site_server

PORT = 8099
UUID = "11111111-2222-3333-4444-555555555555"
PANEL = f"moz-extension://{UUID}/panel.html?view=page"
HOSTS = ["alpha", "beta", "gamma", "delta"]
os.makedirs("screens", exist_ok=True)
failed = []


def adb(*a):
    return subprocess.run(["adb", *a], check=True, capture_output=True).stdout


def shot(name):
    with open(f"screens/{name}.png", "wb") as f:
        f.write(adb("exec-out", "screencap", "-p"))


def press(label):
    """Taps something in Firefox's own interface, found by its text or description."""
    for _ in range(4):
        tree = adb("exec-out", "uiautomator", "dump", "/dev/tty").decode(errors="replace")
        for node in re.findall(r"<node [^>]*>", tree):
            if re.search(rf'(text|content-desc)="{label}"', node):
                x1, y1, x2, y2 = map(int, re.search(r'bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', node).groups())
                adb("shell", "input", "tap", str((x1 + x2) // 2), str((y1 + y2) // 2))
                time.sleep(1.5)
                return True
        time.sleep(1)
    print("  not on screen:", label, sorted(set(re.findall(r'(?:text|content-desc)="([^"]+)"', tree)))[:40])
    return False


def check(good, text):
    print(("PASS " if good else "FAIL ") + text, flush=True)
    if not good:
        failed.append(text)


site_server.start(PORT)
adb("root")  # the test profile can only be written as root on current Android versions
time.sleep(3)
adb("wait-for-device")
adb("shell", "settings", "put", "global", "hide_error_dialogs", "1")
adb("shell", "dumpsys", "battery", "set", "ac", "1")
adb("reverse", f"tcp:{PORT}", f"tcp:{PORT}")
o = webdriver.FirefoxOptions()
o.enable_mobile(android_package="org.mozilla.firefox", device_serial="emulator-5554")
# Firefox's own test mode: starts without the welcome screens.
o.mobile_options["androidIntentArguments"] = [
    "-a", "android.intent.action.VIEW", "-d", "about:blank", "--ez", "performancetest", "true"]
o.set_preference("extensions.webextensions.uuids", json.dumps({"favourites-grid@andreasbraun.lu": UUID}))
o.set_preference("network.dns.localDomains", ",".join(h + ".test" for h in HOSTS))
driver_path = os.path.join(os.environ.get("GECKOWEBDRIVER", "/usr/local/share/gecko_driver"), "geckodriver")
d = webdriver.Firefox(options=o, service=webdriver.FirefoxService(driver_path, service_args=["--allow-system-access", "--websocket-port", "9333", "--android-storage", "internal", "--log", "debug"], log_output="screens/driver.log"))
try:
    print("Firefox", d.capabilities["browserVersion"], d.capabilities["platformName"])
    d.install_addon(os.path.abspath("addon"), temporary=True)
    time.sleep(4)
    shot("1-installed")
    press("OK")
    d.get(PANEL)
    time.sleep(1)
    text = "\n".join(f"{h.title()} | http://{h}.test:{PORT}/" for h in HOSTS)
    d.execute_async_script("browser.runtime.sendMessage({t:'import',view:'page',text:arguments[0]}).then(arguments[1])", text)
    time.sleep(4)
    shot("2-page")
    items = d.execute_async_script("browser.storage.local.get('items').then(r=>arguments[0](r.items))")
    check(len(items) == 4 and bool(items[0].get("icon")), "list imported and icon fetched")

    for path in ("/", "/strict", "/wide"):
        d.get(f"http://alpha.test:{PORT}{path}")
        time.sleep(2)
        shot("3-button" + path.replace("/", "-"))
        # Where web content starts on the screen, and how many screen pixels a CSS pixel has.
        g = d.execute_script("return [mozInnerScreenX,mozInnerScreenY,devicePixelRatio,innerWidth,innerHeight,visualViewport.scale,visualViewport.width,visualViewport.height]")
        print("  geometry", g)
        x0, y0, dpr, iw, ih, scale, vw, vh = g
        plain = abs(scale - 1) < .05
        w, h = (iw, ih) if plain else (vw * scale, vh * scale)

        def tap(x, y):
            adb("shell", "input", "tap", str(int((x0 * scale + x) * dpr)), str(int((y0 * scale + y) * dpr)))

        tap(w - 36, h * .84 - 24)
        time.sleep(2.5)
        shot("4-open" + path.replace("/", "-"))
        tap(22 + (w - 44) * .3, 136)
        time.sleep(3)
        check("beta.test" in d.current_url, f"{path}: button, then favourite -> {d.current_url}")
finally:
    shot("9-end")
    d.quit()
sys.exit(bool(failed))
