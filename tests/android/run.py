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
    """Taps something in Firefox's own interface, found by its text or description (the lowest match)."""
    for _ in range(4):
        tree = adb("exec-out", "uiautomator", "dump", "/dev/tty").decode(errors="replace")
        for node in reversed(re.findall(r"<node [^>]*>", tree)):
            if re.search(rf'(text|content-desc)="{label}"', node):
                x1, y1, x2, y2 = map(int, re.search(r'bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', node).groups())
                adb("shell", "input", "tap", str((x1 + x2) // 2), str((y1 + y2) // 2))
                time.sleep(1.5)
                return True
        time.sleep(1)
    print("  not on screen:", label, sorted(set(re.findall(r'(?:text|content-desc)="([^"]+)"', tree)))[:40])
    return False


def settle():
    """Closes the emulator's own 'isn't responding' windows, which would swallow every tap."""
    for _ in range(6):
        try:
            tree = adb("exec-out", "uiautomator", "dump", "/dev/tty").decode(errors="replace")
        except subprocess.CalledProcessError:
            time.sleep(3)
            continue
        if "responding" not in tree:
            return
        print("  closing an emulator error window")
        press("Wait")
        time.sleep(4)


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
time.sleep(20)
settle()
adb("reverse", f"tcp:{PORT}", f"tcp:{PORT}")
o = webdriver.FirefoxOptions()
o.enable_mobile(android_package="org.mozilla.firefox", device_serial="emulator-5554")
# Firefox's own test mode: starts without the welcome screens.
o.mobile_options["androidIntentArguments"] = [
    "-a", "android.intent.action.VIEW", "-d", "about:blank", "--ez", "performancetest", "true"]
o.set_preference("extensions.webextensions.uuids", json.dumps({"favourites-grid@andreasbraun.lu": UUID}))
o.set_preference("network.dns.localDomains", ",".join(h + ".test" for h in HOSTS))
driver_path = os.path.join(os.environ.get("GECKOWEBDRIVER", "/usr/local/share/gecko_driver"), "geckodriver")
for attempt in range(4):
    try:
        d = webdriver.Firefox(options=o, service=webdriver.FirefoxService(driver_path, service_args=["--allow-system-access", "--websocket-port", "9333", "--android-storage", "internal", "--log", "debug"], log_output="screens/driver.log"))
        break
    except Exception as e:  # a freshly started emulator is sometimes too busy
        print("  start failed:", str(e).splitlines()[0], flush=True)
        if attempt == 3:
            raise
        time.sleep(15)
try:
    print("Firefox", d.capabilities["browserVersion"], d.capabilities["platformName"])
    d.install_addon(os.path.abspath("addon"), temporary=True)
    time.sleep(4)
    settle()
    press("OK")
    time.sleep(1)
    shot("01-welcome")
    # Stay on the tab that is on screen, which is the add-on's welcome page.
    for handle in d.window_handles:
        d.switch_to.window(handle)
        seen = d.execute_script("return document.visibilityState")
        print("  tab", d.current_url, seen)
        if seen == "visible":
            break
    check(not d.execute_script("return document.querySelector('#empty').hidden"), "welcome page explains how to start")

    def store(k):
        return d.execute_async_script("browser.storage.local.get(arguments[0]).then(r=>arguments[1](r[arguments[0]]))", k)

    def titles():
        """Reads the favourites from the add-on's own page in the visible tab."""
        d.get(PANEL)
        time.sleep(1)
        return [i["title"] for i in store("items")]

    text = "\n".join(f"{h.title()} | http://{h}.test:{PORT}/" for h in HOSTS)
    d.execute_async_script("browser.runtime.sendMessage({t:'import',view:'page',text:arguments[0]}).then(arguments[1])", text)
    time.sleep(4)
    items = store("items")
    check(len(items) == 4 and bool(items[0].get("icon")), "list imported and icon fetched")

    box = None

    def look():
        global box
        box = d.execute_script("return [mozInnerScreenX,mozInnerScreenY,devicePixelRatio,innerWidth,innerHeight,visualViewport.scale,visualViewport.width,visualViewport.height]")
        x0, y0, dpr, iw, ih, scale, vw, vh = box
        return (iw, ih) if abs(scale - 1) < .05 else (vw * scale, vh * scale)

    def px(x, y):
        x0, y0, dpr, scale = box[0], box[1], box[2], box[5]
        ratio = dpr if abs(scale - 1) < .05 else DPR
        return [str(int(x * ratio)), str(int(TOP + y * ratio))]

    look()
    DPR, TOP = box[2], box[1] * box[2]
    print("  screen", box)

    def tap(x, y):
        adb("shell", "input", "tap", *px(x, y))

    def button():
        w, h = look()
        tap(w - 36, h * .84 - 24)
        time.sleep(2)
        return w, h

    for path in ("/", "/strict", "/wide"):
        name = path.strip("/") or "plain"
        d.get(f"http://alpha.test:{PORT}{path}")
        time.sleep(2)
        shot(f"02-{name}-page")
        w, h = button()
        shot(f"03-{name}-grid")
        tap(22 + (w - 44) * .3, 136)
        time.sleep(3)
        check("beta.test" in d.current_url, f"{name}: button, then favourite -> {d.current_url}")

    # Android's back button while the grid is open
    d.get(f"http://alpha.test:{PORT}/a")
    d.get(f"http://alpha.test:{PORT}/b")
    time.sleep(1)
    w, h = button()
    adb("shell", "input", "keyevent", "4")
    time.sleep(2)
    shot("04-back")
    check(d.current_url.endswith("/b"), f"back closes the grid and stays on the page -> {d.current_url}")
    w, h = button()
    tap(w - 50, 14 + 54 + 14 + 24 + 54 + 8 + 21 + 14 + 24)
    time.sleep(1)
    adb("shell", "input", "keyevent", "4")
    time.sleep(1)
    shot("04b-back-from-edit")
    adb("shell", "input", "keyevent", "4")
    time.sleep(1)
    shot("04c-back-again")
    check(d.current_url.endswith("/b"), f"back leaves editing first, then the grid -> {d.current_url}")
    w, h = button()
    tap(22 + (w - 44) * .3, 136)
    time.sleep(3)
    adb("shell", "input", "keyevent", "4")
    time.sleep(2)
    check(d.current_url.endswith("/b"), f"back from a favourite returns to the page -> {d.current_url}")

    # typing in the search field
    d.get(f"http://alpha.test:{PORT}/")
    time.sleep(1)
    w, h = button()
    tap(150, 41)
    time.sleep(2)
    shot("05-keyboard")
    adb("shell", "input", "text", f"http://gamma.test:{PORT}/typed")
    time.sleep(1)
    shot("06-typed")
    adb("shell", "input", "keyevent", "66")
    time.sleep(4)
    shot("06b-typed-opened")
    check("gamma.test" in d.current_url and "gamma" in d.page_source, f"typing an address goes there -> {d.current_url}")

    # reorder with a finger, inside a web page
    d.get(f"http://alpha.test:{PORT}/")
    time.sleep(1)
    w, h = button()
    foot = 14 + 54 + 14 + 24 + 54 + 8 + 21 + 14 + 24
    tap(w - 50, foot)
    time.sleep(1)
    shot("07-edit")
    col = (w - 44) / 5
    a1, b1 = px(22 + col / 2, 134), px(22 + col * 2.5, 134)
    adb("shell", "input", "swipe", *a1, *b1, "900")
    time.sleep(1.5)
    shot("08-dragged")
    order = titles()
    check(order == ["Beta", "Gamma", "Alpha", "Delta"], f"dragging reorders -> {order}")

    # from Firefox's own menu
    d.get(f"http://alpha.test:{PORT}/")
    time.sleep(1)
    press("(More options|Menu|Main menu).*")
    press("Extensions.*")
    press("Favourites Grid")
    time.sleep(2)
    shot("11-from-menu")
    tap(22 + col * .5, 136)
    time.sleep(3)
    shot("12-opened")
    check("beta.test" in d.current_url, f"menu, then favourite -> {d.current_url}")

    # On Firefox's start page the menu leads to the add-on's entry; "Settings" there opens the grid as a tab.
    press("(New tab|Open a new tab|Add tab).*")
    time.sleep(1)
    press("(More options|Menu|Main menu).*")
    press("Extensions.*")
    press("Favourites Grid")
    press("Settings")
    time.sleep(3)
    shot("14-start-page-grid")
    tap(22 + col * 1.5, 136)
    time.sleep(3)
    shot("15-start-page-opened")
    check(b"gamma.test" in adb("exec-out", "uiautomator", "dump", "/dev/tty"), "start page, add-on settings, then favourite")

    # Icons and names from real websites. Shown for information; other people's servers don't decide the result.
    d.get(PANEL)
    time.sleep(1)
    d.execute_async_script("browser.runtime.sendMessage({t:'import',view:'page',text:arguments[0]}).then(arguments[1])",
                           "wikipedia.org\nopenstreetmap.org\nmozilla.org\ngithub.com\nbbc.com\narchive.org\npython.org\nnasa.gov")
    time.sleep(20)
    print("  real sites:", [(i["title"], bool(i.get("icon"))) for i in store("items")[4:]])
    shot("16-real-sites")
finally:
    shot("99-end")
    d.quit()
sys.exit(bool(failed))
