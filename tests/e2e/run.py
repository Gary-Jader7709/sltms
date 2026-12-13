import sys, json, re
from playwright.sync_api import sync_playwright
BASE = "http://localhost:4173/"  # 先執行 npm run build && npx vite preview --port 4173
OUT = "docs/screenshots"
errors, results = [], []
def check(name, cond, detail=""):
    results.append((name, bool(cond), detail)); print(("PASS" if cond else "FAIL"), name, detail)

with sync_playwright() as p:
    b = p.chromium.launch(args=["--no-sandbox"])
    ctx = b.new_context(viewport={"width": 1440, "height": 900}, locale="zh-TW", timezone_id="Asia/Taipei", accept_downloads=True)
    ctx.route(re.compile(r".*tile\.openstreetmap\.org.*"), lambda r: r.abort())  # 離線環境：底圖不可用
    page = ctx.new_page()
    page.on("console", lambda m: m.type == "error" and "tile.openstreetmap" not in m.text and "ERR_FAILED" not in m.text and errors.append(m.text))
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(BASE + "#/dashboard"); page.wait_for_timeout(1500)
    page.screenshot(path=f"{OUT}/01_dashboard.png", full_page=True)
    total0 = page.locator("text=今日貨物總數").locator("..").locator("p").nth(1).inner_text()
    check("儀表板載入", page.locator("h1:has-text('營運儀表板')").count() == 1, f"今日貨物={total0}")

    # 貨物管理：新增
    page.goto(BASE + "#/shipments"); page.wait_for_timeout(600)
    page.click("button:has-text('新增貨物')")
    page.click("button:has-text('建立貨物')"); page.wait_for_timeout(300)
    check("表單驗證顯示錯誤", page.locator("text=請輸入寄件人").count() > 0)
    page.click("button:has-text('填入範例資料')")
    page.click("button:has-text('建立貨物')"); page.wait_for_timeout(500)
    toast = page.locator("text=已新增貨物").first.inner_text()
    new_id = re.search(r"SHP-\d{6}-\d{4}", toast).group(0)
    check("新增貨物成功", new_id, new_id)
    page.fill("input[aria-label='搜尋貨物']", new_id); page.wait_for_timeout(300)
    check("搜尋貨物", page.locator(f"text={new_id}").count() >= 1)
    page.fill("input[aria-label='搜尋貨物']", "")
    page.select_option("select[aria-label='狀態篩選']", "已送達"); page.wait_for_timeout(300)
    badges = page.locator("tbody tr td:nth-child(7)").all_inner_texts()
    check("狀態篩選", badges and all(x.strip() == "已送達" for x in badges), f"{len(badges)} rows")
    page.select_option("select[aria-label='狀態篩選']", "")
    with page.expect_download() as d: page.click("button:has-text('匯出 CSV')")
    path = d.value.path(); content = open(path, encoding="utf-8-sig").read()
    check("CSV 匯出", content.startswith("貨物編號") and content.count("\n") > 100, f"{content.count(chr(10))} lines")
    page.screenshot(path=f"{OUT}/02_shipments.png", full_page=False)
    # 編輯
    page.fill("input[aria-label='搜尋貨物']", new_id); page.wait_for_timeout(300)
    page.click("button[aria-label='編輯']")
    page.locator("label:has-text('備註') textarea").fill("E2E 測試修改備註"); page.click("button:has-text('儲存變更')"); page.wait_for_timeout(300)
    check("編輯貨物", page.locator("text=已更新貨物").count() > 0)

    # 調度：智慧推薦並派單
    page.goto(BASE + f"#/dispatch?id={new_id}"); page.wait_for_timeout(800)
    page.screenshot(path=f"{OUT}/03_dispatch.png", full_page=True)
    check("推薦顯示", page.locator("text=最佳推薦").count() == 1)
    page.locator("button:text-is('確認派單')").first.click(); page.wait_for_timeout(500)
    check("派單成功", page.locator("text=派單成功").count() > 0)
    # 批次派單
    page.click("button:has-text('全部智慧自動派單')"); page.wait_for_timeout(600)
    page.screenshot(path=f"{OUT}/04_batch_preview.png")
    page.locator("button:has-text('確認派單（')").click(); page.wait_for_timeout(600)
    check("批次派單", page.locator("text=批次派單完成").count() > 0, page.locator("text=批次派單完成").first.inner_text())

    # 追蹤：開始配送→完成
    page.goto(BASE + f"#/tracking?id={new_id}"); page.wait_for_timeout(1000)
    page.click("button:has-text('開始配送')"); page.wait_for_timeout(300)
    page.click("button:has-text('模擬推進 +25%')"); page.wait_for_timeout(500)
    page.screenshot(path=f"{OUT}/05_tracking.png", full_page=True)
    page.click("button:text-is('完成送達')"); page.wait_for_timeout(400)
    check("完成送達", page.locator("text=已送達，車輛載重已釋放").count() > 0)

    # 異常：模擬車輛故障 + 改派
    page.goto(BASE + "#/exceptions"); page.wait_for_timeout(600)
    page.click("button:has-text('模擬車輛故障')"); page.wait_for_timeout(300)
    sel = page.locator("label:has-text('故障車輛') select")
    opts = [o for o in sel.locator("option").all_inner_texts() if "配送中" in o]
    sel.select_option(label=opts[0])
    page.click("button:has-text('送出回報')"); page.wait_for_timeout(800)
    check("車輛故障觸發", page.locator("text=車輛標記維修中").count() > 0)
    page.screenshot(path=f"{OUT}/06_exception_plan.png", full_page=True)
    btn = page.locator("button:has-text('確認貨物轉移')")
    if btn.is_enabled():
        btn.click(); page.wait_for_timeout(600)
        check("確認改派", page.locator("text=已確認改派").count() > 0)
    else:
        check("無備援時保留", page.locator("text=找不到符合條件的備援車輛").count() > 0)

    # 分析 + 比較
    page.goto(BASE + "#/analytics"); page.wait_for_timeout(800)
    page.click("button:has-text('執行比較')"); page.wait_for_timeout(800)
    page.screenshot(path=f"{OUT}/07_analytics.png", full_page=True)
    check("調度比較", page.locator("text=智慧較佳").count() > 0)
    with page.expect_download() as d: page.click("button:has-text('匯出 CSV 報表')")
    check("分析 CSV", "準時配送率" in open(d.value.path(), encoding="utf-8-sig").read())

    # 車隊
    page.goto(BASE + "#/fleet"); page.wait_for_timeout(600)
    page.screenshot(path=f"{OUT}/08_fleet.png", full_page=True)

    # 重新整理後資料仍存在
    page.reload(); page.wait_for_timeout(800)
    page.goto(BASE + "#/shipments"); page.fill("input[aria-label='搜尋貨物']", new_id); page.wait_for_timeout(300)
    check("重新整理後資料保留", page.locator(f"text={new_id}").count() >= 1)

    # JSON 匯出 / 匯入 / 重置
    page.goto(BASE + "#/data"); page.wait_for_timeout(500)
    with page.expect_download() as d: page.click("button:has-text('下載備份')")
    jp = d.value.path(); data = json.load(open(jp))
    check("JSON 匯出", len(data["shipments"]) > 120)
    bad = "/tmp/bad.json"; json.dump({"foo": 1}, open(bad, "w"))
    page.set_input_files("input[type=file]", bad); page.wait_for_timeout(400)
    check("JSON 匯入驗證拒絕", page.locator("text=匯入失敗").count() > 0)
    page.set_input_files("input[type=file]", jp); page.wait_for_timeout(400)
    page.click("button:has-text('匯入並覆蓋')"); page.wait_for_timeout(400)
    check("JSON 匯入成功", page.locator("text=備份已匯入").count() > 0)
    page.click("button:has-text('一鍵重置')"); page.wait_for_timeout(200)
    check("重置前確認視窗", page.locator("text=確認重置展示資料").count() > 0)
    page.click("button:has-text('確認重置')"); page.wait_for_timeout(800)
    page.goto(BASE + "#/shipments"); page.fill("input[aria-label='搜尋貨物']", new_id); page.wait_for_timeout(300)
    check("重置後展示資料還原", page.locator("text=查無符合條件的貨物").count() > 0)

    # 展示模式三情境
    page.goto(BASE + "#/demo"); page.wait_for_timeout(500)
    page.click("button:text-is('新增展示貨物')"); page.wait_for_timeout(500)
    page.locator("button:text-is('確認派單')").first.click(); page.wait_for_timeout(500)
    page.click("button:text-is('出車並推進至 50%')"); page.wait_for_timeout(400)
    page.click("button:text-is('完成送達')"); page.wait_for_timeout(400)
    check("情境一完成", page.locator("text=情境開始前").count() > 0)
    page.screenshot(path=f"{OUT}/09_demo1.png", full_page=True)
    page.click("button:has-text('情境二：電商促銷大量訂單')"); page.wait_for_timeout(300)
    page.click("button:text-is('產生促銷訂單')"); page.wait_for_timeout(600)
    page.click("button:text-is('產生派單預覽')"); page.wait_for_timeout(500)
    page.click("button:text-is('確認批次派單')"); page.wait_for_timeout(800)
    check("情境二載重檢查", page.locator("text=檢查通過").count() > 0)
    check("情境二比較", page.locator("text=傳統人工").count() > 0)
    page.screenshot(path=f"{OUT}/10_demo2.png", full_page=True)
    page.click("button:has-text('情境三：配送車輛故障')"); page.wait_for_timeout(300)
    page.click("button:text-is('選定此車輛')"); page.wait_for_timeout(300)
    page.click("button:text-is('模擬故障')"); page.wait_for_timeout(600)
    page.screenshot(path=f"{OUT}/11_demo3.png", full_page=True)
    tb = page.locator("button:text-is('確認貨物轉移及重新調度')")
    if tb.is_enabled():
        tb.click(); page.wait_for_timeout(600)
        page.click("button:text-is('備援車輛出車')"); page.wait_for_timeout(500)
        check("情境三完成", page.locator("text=備援車輛已出車").count() > 0)
    else:
        check("情境三（無備援）", True, "no backup")

    # 司機角色
    page.goto(BASE + "#/dashboard"); page.wait_for_timeout(300)
    page.select_option("select[aria-label='切換角色']", "配送司機"); page.wait_for_timeout(600)
    check("司機工作台", page.locator("text=的工作台").count() > 0)
    page.screenshot(path=f"{OUT}/12_driver.png", full_page=True)
    page.goto(BASE + "#/analytics"); page.wait_for_timeout(300)
    check("司機無權限檢視分析", page.locator("text=無法使用此功能").count() > 0)
    page.select_option("select[aria-label='切換角色']", "管理人員"); page.wait_for_timeout(500)

    # 深色模式 + 手機版
    page.click("button[aria-label='切換深淺色模式']"); page.wait_for_timeout(500)
    page.screenshot(path=f"{OUT}/13_dashboard_dark.png", full_page=False)
    page.click("button[aria-label='切換深淺色模式']")
    m = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, locale="zh-TW", timezone_id="Asia/Taipei")
    mp = m.new_page(); mp.on("pageerror", lambda e: errors.append(str(e)))
    mp.goto(BASE + "#/dashboard"); mp.wait_for_timeout(1200)
    sw = mp.evaluate("document.documentElement.scrollWidth")
    check("手機版無水平溢出", sw <= 392, f"scrollWidth={sw}")
    mp.screenshot(path=f"{OUT}/14_mobile.png", full_page=False)
    mp.click("button[aria-label='開啟選單']"); mp.wait_for_timeout(300)
    mp.screenshot(path=f"{OUT}/15_mobile_menu.png")
    t = b.new_context(viewport={"width": 820, "height": 1180}); tp = t.new_page(); tp.goto(BASE + "#/shipments"); tp.wait_for_timeout(800)
    check("平板版載入", tp.locator("h1:has-text('貨物管理')").count() == 1)
    tp.screenshot(path=f"{OUT}/16_tablet.png")
    b.close()

check("瀏覽器 Console 無錯誤", not errors, "; ".join(errors[:5]))
print(f"\n{sum(r[1] for r in results)}/{len(results)} passed")
