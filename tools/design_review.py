"""Browser smoke and screenshot review for the frontend redesign."""

from __future__ import annotations

import json
import sqlite3
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "artifacts" / "design-review"
BASE_URL = "http://127.0.0.1:5173"
VIEWPORTS = (375, 768, 1024, 1440)


def get_share_code() -> str:
    database = ROOT / "backend" / "data" / "app.db"
    if not database.exists():
        return "ABC123"
    with sqlite3.connect(database) as connection:
        row = connection.execute("SELECT share_code FROM variants ORDER BY id LIMIT 1").fetchone()
    return row[0] if row else "ABC123"


def main() -> None:
    OUTPUT.mkdir(parents=True, exist_ok=True)
    console_errors: list[str] = []
    page_errors: list[str] = []
    http_errors: list[str] = []
    failed_requests: list[str] = []
    overflow: list[dict[str, object]] = []
    narrow_variant_inputs: list[dict[str, object]] = []
    interactions: list[str] = []
    screenshots: list[str] = []
    share_code = get_share_code()

    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            headless=True,
            executable_path=r"C:\Program Files\Google\Chrome\Application\chrome.exe",
        )
        page = browser.new_page(viewport={"width": 1440, "height": 1000}, device_scale_factor=1)
        page.on("console", lambda message: console_errors.append(message.text) if message.type == "error" else None)
        page.on("pageerror", lambda error: page_errors.append(str(error)))
        page.on(
            "response",
            lambda response: http_errors.append(f"{response.status} {response.url}")
            if response.status >= 400 and response.status != 401
            else None,
        )
        page.on("requestfailed", lambda request: failed_requests.append(f"{request.url}: {request.failure}"))

        def open_route(route: str) -> None:
            page.goto(f"{BASE_URL}{route}", wait_until="networkidle")
            page.evaluate("document.fonts.ready")

        def capture(name: str, full_page: bool = False) -> None:
            path = OUTPUT / f"{name}.png"
            page.screenshot(path=str(path), full_page=full_page)
            screenshots.append(str(path.relative_to(ROOT)))

        def check_layout(route: str, width: int) -> None:
            page.set_viewport_size({"width": width, "height": 1000})
            open_route(route)
            dimensions = page.evaluate(
                """() => ({
                    viewport: innerWidth,
                    documentWidth: document.documentElement.scrollWidth,
                    bodyWidth: document.body.scrollWidth
                })"""
            )
            if dimensions["documentWidth"] > width or dimensions["bodyWidth"] > width:
                overflow.append({"route": route, "width": width, **dimensions})

        open_route("/")
        page.get_by_role("heading", level=1).wait_for()
        capture("home-1440", full_page=True)
        page.get_by_role("link", name="Открыть банк заданий", exact=True).click()
        page.wait_for_url("**/bank")
        interactions.append("hero bank CTA")
        open_route("/")
        page.get_by_role("link", name="Собрать вариант", exact=True).click()
        page.wait_for_url("**/builder")
        interactions.append("hero builder CTA")
        open_route("/")
        page.locator('a[href="/bank?subject=physics"]').click()
        page.wait_for_url("**/bank?subject=physics")
        interactions.append("physics subject shortcut")
        open_route("/")
        page.get_by_role("button", name="Открыть вариант", exact=True).click()
        page.get_by_text("Введите код варианта", exact=False).wait_for()
        interactions.append("invalid variant code validation")
        page.get_by_label("Код варианта", exact=True).fill(f" {share_code.lower()} ")
        page.get_by_role("button", name="Открыть вариант", exact=True).click()
        page.wait_for_url(f"**/v/{share_code.upper()}")
        interactions.append("normalized variant code navigation")

        page.set_viewport_size({"width": 375, "height": 812})
        open_route("/")
        page.get_by_role("button", name="Открыть меню", exact=True).click()
        page.get_by_role("navigation", name="Мобильная навигация", exact=True).wait_for()
        capture("home-mobile-menu-375")
        page.get_by_role("navigation", name="Мобильная навигация", exact=True).get_by_role(
            "link", name="Банк заданий", exact=True
        ).click()
        page.wait_for_url("**/bank")
        page.get_by_role("button", name="Открыть меню", exact=True).wait_for()
        interactions.append("mobile menu open and route selection")
        open_route("/")
        capture("home-375", full_page=True)

        for route in ("/bank", "/builder", "/login", "/register", "/profile", "/admin", f"/v/{share_code}"):
            for width in VIEWPORTS:
                check_layout(route, width)

        for width in VIEWPORTS:
            check_layout("/", width)
            input_width = page.get_by_label("Код варианта", exact=True).evaluate("element => element.clientWidth")
            if input_width < 160:
                narrow_variant_inputs.append({"width": width, "inputWidth": input_width})

        page.set_viewport_size({"width": 1440, "height": 1000})
        for route, name in (
            ("/bank", "bank-1440"),
            ("/builder", "builder-1440"),
            ("/login", "login-1440"),
            ("/admin", "admin-1440"),
            (f"/v/{share_code}", "exam-1440"),
        ):
            open_route(route)
            capture(name, full_page=True)

        page.set_viewport_size({"width": 768, "height": 1000})
        open_route("/")
        capture("home-768", full_page=True)
        open_route("/register")
        capture("register-768", full_page=True)

        page.set_viewport_size({"width": 1024, "height": 1000})
        open_route("/")
        capture("home-1024", full_page=True)
        open_route("/bank")
        capture("bank-1024", full_page=True)

        page.set_viewport_size({"width": 375, "height": 812})
        open_route("/profile")
        capture("profile-375", full_page=True)

        browser.close()

    report = {
        "console_errors": console_errors,
        "page_errors": page_errors,
        "http_errors": sorted(set(http_errors)),
        "failed_requests": failed_requests,
        "overflow": overflow,
        "narrow_variant_inputs": narrow_variant_inputs,
        "interactions": interactions,
        "screenshots": screenshots,
        "share_code": share_code,
    }
    (OUTPUT / "report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
