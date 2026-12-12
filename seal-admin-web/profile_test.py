"""构建后使用本地浏览器与隔离接口验证后台布局和管理员表单。"""
import re
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect

dist = Path(__file__).resolve().parent / "dist"
admin = dict(id="admin", username="admin", nickname="管理员", avatar="", enabled=True,
             builtin=True, roleIds=[], roleNames=["超级管理员"], is_super=1)
menus = [dict(path="/seal/" + key, title=title, sort=i, icon="")
         for i, (key, title) in enumerate([("overview", "数据概览"), ("admins", "管理员管理")])]
requests = []


def serve(route):
    req = route.request
    path = urlparse(req.url).path
    if path.startswith("/admin/"):
        resource = dist / path.removeprefix("/admin/")
        route.fulfill(path=resource if resource.is_file() else dist / "index.html")
    elif path.endswith("/session"):
        route.fulfill(json=dict(user=admin, roles=[], menus=menus, permissions=["admins:read", "admins:write"]))
    elif path.endswith("/admins") and req.method == "GET":
        route.fulfill(json=dict(items=[admin]))
    elif path.endswith("/profile") and req.method == "POST":
        admin.update(req.post_data_json)
        route.fulfill(json=dict(item=dict(user=admin)))
    elif path.endswith("/roles"):
        route.fulfill(json=dict(items=[]))
    elif path.endswith("/admins/admin") and req.method == "PATCH":
        requests.append(req.post_data_json)
        admin.update(req.post_data_json)
        route.fulfill(json=dict(item=admin))
    else:
        route.fulfill(json={})


with sync_playwright() as runner:
    browser = runner.chromium.launch(channel="chrome")
    page = browser.new_page(viewport={"width": 1366, "height": 768})
    page.route("**/*", serve)
    page.add_init_script("sessionStorage.setItem('seal-admin-token', 'test')")
    page.goto("http://localhost/admin/overview")
    expect(page.get_by_label("账号菜单")).to_be_visible()
    expect(page.get_by_label("刷新当前页")).to_have_count(0)
    page.get_by_label("切换到暗黑模式").click()
    page.get_by_label("折叠侧栏").click()
    page.reload()
    expect(page.get_by_label("切换到浅色模式")).to_be_visible()
    expect(page.get_by_label("展开侧栏")).to_be_visible()
    page.get_by_label("展开侧栏").click()
    page.get_by_text("管理员管理", exact=True).first.click()
    expect(page.get_by_label("刷新当前页")).to_have_count(0)
    page.get_by_role("button", name="编辑", exact=True).first.click()
    dialog = page.get_by_role("dialog")
    expect(dialog.locator("input[type=password]")).to_have_count(0)
    expect(dialog.get_by_text("分配角色")).to_have_count(0)
    dialog.get_by_label("昵称").fill("值班主任")
    dialog.get_by_role("button", name="保存管理员").click()
    expect(page.locator(".username")).to_have_text("值班主任")
    assert requests == [dict(nickname="值班主任", avatar="")]
    page.get_by_role("button", name="新增管理员").first.click()
    expect(dialog.get_by_text("上传头像")).to_be_visible()
    dialog.locator("input[type=file]").set_input_files(str(dist / "seal-logo.png"))
    expect(dialog.locator(".el-avatar img")).to_have_attribute("src", re.compile("^data:image/jpeg;base64,"))
    dialog.get_by_role("button", name="取消").click()
    page.set_viewport_size({"width": 375, "height": 812})
    expect(page.get_by_label("打开导航菜单")).to_be_visible()
    expect(page.get_by_label("折叠侧栏")).to_be_hidden()
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    page.get_by_label("账号菜单").click()
    expect(page.get_by_text("个人资料", exact=True)).to_be_visible()
    expect(page.get_by_text("修改密码", exact=True)).to_be_visible()
    page.get_by_text("个人资料", exact=True).click()
    dialog.get_by_label("昵称").fill("新昵称")
    dialog.get_by_role("button", name="保存", exact=True).click()
    expect(page.locator(".record-card__title")).to_have_text("新昵称")
    browser.close()
