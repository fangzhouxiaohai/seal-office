"""构建后使用本地浏览器验证版本管理显示下载次数（桌面、详情与移动卡片）。"""
import re
from pathlib import Path
from urllib.parse import urlparse

from playwright.sync_api import expect, sync_playwright

dist = Path(__file__).resolve().parent / "dist"
admin = dict(id="admin", username="admin", nickname="管理员", avatar="", enabled=True,
             builtin=True, roleIds=[], roleNames=["超级管理员"], is_super=1)
menus = [dict(path="/seal/releases", title="版本管理", sort=1, icon="")]


def release(release_id, platform, version, published_at, count, filename, size):
    asset_id = "a-" + release_id
    url = f"https://seal.xingmasoft.com/api/v1/release-assets/{asset_id}/{filename}"
    return dict(id=release_id, platform=platform, version=version, channel="stable", mandatory=False,
                withdrawn=False, publishedAt=published_at, notes=version + " 更新说明", bytes=size, url=url,
                downloadCount=count,
                asset=dict(id=asset_id, platform=platform, version=version, filename=filename,
                           sha256="a" * 64, bytes=size, url=url))


releases = [
    release("r284-win", "windows", "2.8.4", 1765872463000, 1280, "seal-office-setup-2.8.4.exe", 190325166),
    release("r284-android", "android", "2.8.4", 1765872400000, 720, "seal-office-2.8.4-android.apk", 56841861),
    release("r283-win", "windows", "2.8.3", 1765500000000, 321, "seal-office-setup-2.8.3.exe", 572287039),
    release("r282-win", "windows", "2.8.2", 1733000000000, 0, "seal-office-setup-2.8.2.exe", 560000000),
]


def serve(route):
    req = route.request
    path = urlparse(req.url).path
    if path.startswith("/admin/"):
        resource = dist / path.removeprefix("/admin/")
        route.fulfill(path=resource if resource.is_file() else dist / "index.html")
    elif path.endswith("/session"):
        route.fulfill(json=dict(user=admin, roles=[], menus=menus,
                                permissions=["releases:read", "releases:write"]))
    elif path.endswith("/releases") and req.method == "GET":
        route.fulfill(json=dict(items=releases, statistics=dict(all=3, published=3, withdrawn=0)))
    else:
        route.fulfill(json={})


with sync_playwright() as runner:
    browser = runner.chromium.launch(channel="chrome")
    page = browser.new_page(viewport={"width": 1366, "height": 768})
    page.route("**/*", serve)
    page.add_init_script("sessionStorage.setItem('seal-admin-token', 'test')")
    page.goto("http://localhost/admin/releases")

    expect(page.get_by_role("columnheader", name="下载次数")).to_be_visible()
    row_284 = page.locator(".el-table__row").filter(has_text="2.8.4")
    expect(row_284).to_have_count(1)
    expect(row_284).to_contain_text("2,000")
    row_283 = page.locator(".el-table__row").filter(has_text="2.8.3")
    expect(row_283).to_contain_text("321")
    row_282 = page.locator(".el-table__row").filter(has_text="2.8.2")
    expect(row_282).to_contain_text("0")

    row_284.get_by_role("button", name="编辑").click()
    dialog = page.get_by_role("dialog")
    expect(dialog).to_contain_text("2.8.4 平台发布管理")
    expect(dialog).to_contain_text("下载次数：1,280")
    expect(dialog).to_contain_text("下载次数：720")
    dialog.locator(".el-dialog__headerbtn").click()
    expect(dialog).to_be_hidden()

    page.set_viewport_size({"width": 375, "height": 812})
    expect(page.locator(".mobile-record-list")).to_be_visible()
    card = page.locator(".record-card").filter(has_text="2.8.4")
    expect(card).to_contain_text("下载次数")
    expect(card).to_contain_text("2,000")
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    browser.close()
