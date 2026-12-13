#!/usr/bin/env python3
"""Tidepool 仪表盘 kiosk：在 sway（Wayland）里全屏显示。

- 加载失败每 5 秒重试；
- 每 15 分钟整页重载一次，回收 WebKit 的内存；
- 隐藏光标，不显示任何浏览器界面；
- KIOSK_DEBUG=1 时把视图尺寸写到 /tmp/kiosk-debug.log。
"""

from __future__ import annotations

import os
import sys

import gi

gi.require_version("Gtk", "3.0")
gi.require_version("WebKit2", "4.1")

from gi.repository import Gdk, GLib, Gtk, WebKit2  # noqa: E402

URL = os.environ.get("KIOSK_URL", "http://127.0.0.1:8090/?kiosk=1")

# 全屏 WebKit 没有标签栏/地址栏，DSH 页面自身又没有返回入口：往每个非仪表盘
# 页面注入一个固定的「← 仪表盘」按钮（Esc 同效）。GTK 的浮层压在 WebKit 的
# 原生绘制面上不可靠，所以放在页面内部而不是窗口级。
BACK_HOME = os.environ.get("KIOSK_HOME_URL", "").strip() or (URL.split("?")[0].rstrip("/") + "/?kiosk=1")
BACK_JS = """
(function () {
  if (location.host === new URL(%r).host && location.pathname === "/") return;
  var HOME = %r;
  function mount() {
    if (document.getElementById("tidepool-back")) return;
    var a = document.createElement("a");
    a.id = "tidepool-back";
    a.href = HOME;
    a.textContent = "← 仪表盘";
    a.style.cssText = "position:fixed;top:8px;right:12px;z-index:2147483647;" +
      "background:rgba(12,14,18,.78);color:#fff;border:1px solid rgba(255,255,255,.3);" +
      "border-radius:12px;padding:8px 16px;font:20px/1.2 system-ui,sans-serif;" +
      "text-decoration:none;box-shadow:0 2px 8px rgba(0,0,0,.35)";
    document.documentElement.appendChild(a);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount);
  else mount();
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") { e.preventDefault(); location.href = HOME; }
  }, true);
})();
""" % (BACK_HOME, BACK_HOME)
RELOAD_SECONDS = int(os.environ.get("KIOSK_RELOAD_SECONDS", "900"))
DEBUG = os.environ.get("KIOSK_DEBUG") == "1"
DEBUG_LOG = "/tmp/kiosk-debug.log"


def debug(message: str) -> None:
    if not DEBUG:
        return
    try:
        with open(DEBUG_LOG, "a", encoding="utf-8") as handle:
            handle.write(message + "\n")
    except OSError:
        pass


def hide_cursor(window: Gtk.Window) -> None:
    gdk_window = window.get_window()
    if gdk_window is None:
        return
    try:
        cursor = Gdk.Cursor.new_for_display(gdk_window.get_display(), Gdk.CursorType.BLANK_CURSOR)
        gdk_window.set_cursor(cursor)
    except Exception:  # 光标隐藏失败不影响主功能
        pass


def main() -> int:
    window = Gtk.Window()
    window.set_title("Tidepool")
    window.set_decorated(False)
    window.set_default_size(2160, 1080)

    content = WebKit2.UserContentManager()
    content.add_script(
        WebKit2.UserScript.new(
            BACK_JS,
            WebKit2.UserContentInjectedFrames.TOP_FRAME,
            WebKit2.UserScriptInjectionTime.END,
            None,
            None,
        )
    )
    view = WebKit2.WebView.new_with_user_content_manager(content)
    view.set_hexpand(True)
    view.set_vexpand(True)
    view.load_uri(URL)

    window.add(view)

    def on_js(webview: WebKit2.WebView, result: object, _data: object) -> None:
        try:
            value = webview.evaluate_javascript_finish(result)
            debug("viewport " + value.to_string())
        except Exception as exc:  # noqa: BLE001
            debug(f"js error {exc}")

    def on_mem_js(webview: WebKit2.WebView, result: object, _data: object) -> None:
        try:
            debug("memory " + webview.evaluate_javascript_finish(result).to_string())
        except Exception as exc:  # noqa: BLE001
            debug(f"memory js error {exc}")

    def probe_memory(webview: WebKit2.WebView) -> bool:
        webview.evaluate_javascript(
            "JSON.stringify({len:(document.getElementById('memory')||{}).textContent.length,"
            "btn:(document.getElementById('memoryExpand')||{}).textContent})",
            -1, None, None, None, on_mem_js, None,
        )
        return False

    def click_memory(webview: WebKit2.WebView) -> bool:
        webview.evaluate_javascript(
            "(document.getElementById('memoryExpand')||{click:function(){}}).click()",
            -1, None, None, None, None, None,
        )
        return False

    def probe(webview: WebKit2.WebView) -> bool:
        webview.evaluate_javascript(
            "JSON.stringify({vp:[innerWidth,innerHeight],h:document.body.scrollHeight,"
            "panes:[...document.querySelectorAll('.pane')].map(function(e){"
            "var r=e.getBoundingClientRect();"
            "return [e.dataset.pane,getComputedStyle(e).display,e.hidden,Math.round(r.top),Math.round(r.height)]}),"
            "img:(function(){var i=document.querySelector('.char-img');if(!i)return null;var r=i.getBoundingClientRect();return [Math.round(r.top),Math.round(r.height),i.complete,i.naturalWidth]})(),"
            "greet:(function(){var e=document.getElementById('greet');if(!e)return null;var r=e.getBoundingClientRect();return [e.textContent,Math.round(r.top),Math.round(r.height)]})(),"
            "row:(function(){var e=document.getElementById('cottageForm');if(!e)return null;var r=e.getBoundingClientRect();return [Math.round(r.top),Math.round(r.height)]})(),"
            "tabs:(function(){var e=document.querySelector('.char-nav');if(!e)return null;var r=e.getBoundingClientRect();return [Math.round(r.top),Math.round(r.height)]})(),"
            "banner:(function(){var e=document.getElementById('qqBanner');return e?[e.hidden,e.textContent]:null})(),privacy:(function(){var e=document.getElementById('privacy');return e?[e.className,getComputedStyle(e).opacity]:null})(),"
            "back:(function(){var e=document.getElementById('tidepool-back');if(!e)return null;var r=e.getBoundingClientRect();return [e.textContent,Math.round(r.top),Math.round(r.left),Math.round(r.width),Math.round(r.height),getComputedStyle(e).zIndex]})(),"
            "href:location.href})",
            -1,
            None,
            None,
            None,
            on_js,
            None,
        )
        return False

    def on_console(_view: WebKit2.WebView, message: str, line: int, source: str) -> bool:
        debug(f"console {source}:{line} {message}")
        return False

    def log_load(webview: WebKit2.WebView, event: WebKit2.LoadEvent) -> None:
        if DEBUG:
            names = {
                WebKit2.LoadEvent.STARTED: "started",
                WebKit2.LoadEvent.REDIRECTED: "redirected",
                WebKit2.LoadEvent.COMMITTED: "committed",
                WebKit2.LoadEvent.FINISHED: "finished",
            }
            debug(
                f"load {names.get(event, event)} title={webview.get_title()!r} "
                f"view={webview.get_allocated_width()}x{webview.get_allocated_height()}"
            )
        if event == WebKit2.LoadEvent.FINISHED:
            GLib.timeout_add_seconds(6, probe, webview)
            if os.environ.get("KIOSK_PROBE_MEMORY") == "1":
                GLib.timeout_add_seconds(8, click_memory, webview)
                GLib.timeout_add_seconds(16, probe_memory, webview)

    def retry(webview: WebKit2.WebView, _event: object, _uri: str, error: object) -> bool:
        print(f"[kiosk] load failed: {error}; retry in 5s", file=sys.stderr, flush=True)
        GLib.timeout_add_seconds(5, lambda: (webview.load_uri(URL), False)[1])
        return False

    def reload(webview: WebKit2.WebView) -> bool:
        current = webview.get_uri() or ""
        if current.split("?", 1)[0].split("#", 1)[0] == BACK_HOME.split("?", 1)[0]:
            webview.reload()
        return True

    def log_size(_widget: object, _allocation: object) -> None:
        debug(f"window {window.get_allocated_width()}x{window.get_allocated_height()} scale={window.get_scale_factor()}")

    view.connect("load-changed", log_load)
    view.connect("load-failed", retry)
    view.connect("size-allocate", log_size)
    window.connect("realize", hide_cursor)
    window.connect("destroy", Gtk.main_quit)

    window.show_all()
    window.fullscreen()
    GLib.timeout_add_seconds(RELOAD_SECONDS, reload, view)

    print(f"[kiosk] showing {URL}", flush=True)
    Gtk.main()
    return 0


if __name__ == "__main__":
    sys.exit(main())
