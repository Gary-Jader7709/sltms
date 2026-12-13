# QA 驗收：極端情境與相容性 E2E
import json, re, sys
from playwright.sync_api import sync_playwright
BASE = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:4173/"  # 先執行 npm run build && npx vite preview --port 4173
OUT = sys.argv[2] if len(sys.argv) > 2 else "docs/screenshots/qa"
results, errors = [], []
def check(n, c, d=""): results.append((n, bool(c))); print("PASS" if c else "FAIL", n, d)
PAGES = ['dashboard','shipments','dispatch','fleet','tracking','exceptions','analytics','demo','data']
with sync_playwright() as p:
    b = p.chromium.launch(args=["--no-sandbox"])
    def ctx(**kw):
        c = b.new_context(locale="zh-TW", timezone_id="Asia/Taipei", accept_downloads=True, **kw)
        c.route(re.compile(r".*(tile\.openstreetmap|google).*"), lambda r: r.abort())
        return c
    def page(c):
        pg = c.new_page()
        pg.on("pageerror", lambda e: errors.append(f"pageerror {e}"))
        pg.on("console", lambda m: m.type == "error" and "ERR_FAILED" not in m.text and "net::" not in m.text and errors.append(m.text))
        return pg

    # 1. LocalStorage 損毀
    c = ctx(viewport={"width":1440,"height":900}); pg = page(c)
    pg.goto(BASE); pg.wait_for_timeout(800)
    pg.evaluate("localStorage.setItem('sltms:state:v1','{bad json')"); pg.reload(); pg.wait_for_timeout(1000)
    check("資料損毀：系統仍可開啟", pg.locator("h1:has-text('營運儀表板')").count() == 1)
    pg.click("button[aria-label='通知']"); pg.wait_for_timeout(200)
    check("資料損毀：顯示損毀通知", pg.locator("text=偵測到本機資料損毀").count() > 0)
    pg.keyboard.press("Escape")
    # 結構正確但內容不合法（例如車輛缺少服務區域）→ 不應白畫面
    pg.evaluate("""() => { const s = JSON.parse(localStorage.getItem('sltms:state:v1')); delete s.vehicles[0].regions; localStorage.setItem('sltms:state:v1', JSON.stringify(s)); }""")
    pg.reload(); pg.wait_for_timeout(1000)
    check("欄位缺漏的本機資料：不會白畫面", pg.locator("h1").count() == 1)
    c.close()

    # 2. 儲存空間不可用 / 已滿
    c = ctx(viewport={"width":1440,"height":900})
    c.add_init_script("Storage.prototype.setItem = function(){ const e = new Error('quota'); e.name='QuotaExceededError'; throw e; };")
    pg = page(c); pg.goto(BASE + "#/shipments"); pg.wait_for_timeout(1200)
    check("儲存空間已滿：系統可運作", pg.locator("h1:has-text('貨物管理')").count() == 1)
    check("儲存空間已滿：提示使用者", pg.locator("text=儲存空間已滿").count() > 0)
    c.close()
    c = ctx(viewport={"width":1440,"height":900})
    c.add_init_script("Object.defineProperty(window,'localStorage',{get(){throw new DOMException('denied','SecurityError')}});")
    pg = page(c); pg.goto(BASE + "#/dashboard"); pg.wait_for_timeout(1200)
    check("LocalStorage 完全無法存取（隱私模式）：可開啟", pg.locator("h1:has-text('營運儀表板')").count() == 1)
    c.close()

    # 3. 匯入錯誤 / 不完整 JSON、沒有任何貨物
    c = ctx(viewport={"width":1440,"height":900}); pg = page(c)
    pg.goto(BASE + "#/data"); pg.wait_for_timeout(800)
    with pg.expect_download() as d: pg.click("button:has-text('下載備份')")
    good = json.load(open(d.value.path()))
    cases = {
      "not_json": "{oops", "array": "[]", "missing_vehicles": json.dumps({**good, "vehicles": None}),
      "bad_region": json.dumps({**good, "vehicles": [{**good["vehicles"][0], "regions": ["XX"]}] + good["vehicles"][1:]}),
      "overload": json.dumps({**good, "shipments": [{**s, "weightKg": 99999} if s["status"] == "已派單" else s for s in good["shipments"]]}),
      "orphan_driver": json.dumps({**good, "shipments": [{**s, "driverId": "D999"} if s["status"] == "已派單" else s for s in good["shipments"]]}),
    }
    for name, content in cases.items():
        f = f"/tmp/bad_{name}.json"; open(f, "w").write(content)
        pg.set_input_files("input[type=file]", f); pg.wait_for_timeout(300)
        check(f"匯入不合法 JSON 被拒（{name}）", pg.locator("text=匯入失敗").count() > 0 and pg.locator("text=匯入並覆蓋").count() == 0)
        pg.wait_for_timeout(100)
    empty = {**good, "shipments": [], "exceptions": [], "dispatchLogs": []}
    open("/tmp/empty.json", "w").write(json.dumps(empty))
    pg.set_input_files("input[type=file]", "/tmp/empty.json"); pg.wait_for_timeout(300)
    pg.click("button:has-text('匯入並覆蓋')"); pg.wait_for_timeout(500)
    for h in PAGES + ['tracking?id=SHP-NONE']:
        pg.goto(BASE + "#/" + h); pg.wait_for_timeout(500)
        check(f"沒有任何貨物：{h} 正常顯示", pg.locator("h1").count() == 1 and pg.locator("text=NaN").count() == 0)
    pg.goto(BASE + "#/analytics"); pg.click("button:has-text('執行比較')"); pg.wait_for_timeout(500)
    check("沒有貨物時仍可執行比較（固定樣本）", pg.locator("text=派單時間").count() > 0)
    pg.screenshot(path=f"{OUT}/qa_empty_dashboard.png")
    c.close()

    # 4. 重複點擊、刪除關聯異常貨物、僅結案限制
    c = ctx(viewport={"width":1440,"height":900}); pg = page(c)
    pg.goto(BASE + "#/dispatch"); pg.wait_for_timeout(800)
    n_pending = int(re.search(r"全部智慧自動派單（(\d+)）", pg.locator("button:has-text('全部智慧自動派單')").inner_text()).group(1))
    pg.click("button:has-text('全部智慧自動派單')"); pg.wait_for_timeout(500)
    btn = pg.locator("button:has-text('確認派單（')")
    btn.dblclick(); pg.wait_for_timeout(600)
    check("批次確認連點兩次：只派單一次、無驗證失敗訊息", pg.locator("text=驗證失敗").count() == 0 and pg.locator("text=批次派單完成").count() == 1)
    st = pg.evaluate("JSON.parse(localStorage.getItem('sltms:state:v1'))")
    loads = {}
    for s in st["shipments"]:
        if s["status"] in ["已派單","配送中","配送延遲","異常處理中"]: loads[s["vehicleId"]] = loads.get(s["vehicleId"],0) + s["weightKg"]
    check("連點後無超載", all(loads.get(v["id"],0) <= v["maxLoadKg"] + 1e-6 for v in st["vehicles"]))
    # 單筆推薦連點
    pg.goto(BASE + "#/shipments"); pg.wait_for_timeout(400)
    pg.click("button:has-text('新增貨物')"); pg.click("button:has-text('填入範例資料')"); pg.click("button:has-text('建立貨物')"); pg.wait_for_timeout(400)
    nid = re.search(r"SHP-\d{6}-\d{4}", pg.locator("text=已新增貨物").first.inner_text()).group(0)
    pg.goto(BASE + f"#/dispatch?id={nid}"); pg.wait_for_timeout(600)
    pg.locator("button:text-is('確認派單')").first.dblclick(); pg.wait_for_timeout(500)
    st = pg.evaluate("JSON.parse(localStorage.getItem('sltms:state:v1'))")
    logs = [l for l in st["dispatchLogs"] if l["shipmentId"] == nid]
    check("單筆確認派單連點：只產生一筆派單紀錄", len(logs) == 1, f"{len(logs)}")
    # 異常 → 刪除被擋 → 僅結案被擋 → 退回待派單
    pg.goto(BASE + "#/exceptions"); pg.wait_for_timeout(500)
    pg.click("button:has-text('回報異常')"); pg.wait_for_timeout(200)
    pg.locator("label:has-text('關聯貨物') select").select_option(nid)
    pg.locator("label:has-text('異常說明') textarea").fill("QA 測試：收件人不在")
    pg.click("button:has-text('送出回報')"); pg.wait_for_timeout(500)
    pg.goto(BASE + "#/shipments"); pg.fill("input[aria-label='搜尋貨物']", nid); pg.wait_for_timeout(300)
    pg.click("button[aria-label='刪除']"); pg.click("button:text-is('刪除')"); pg.wait_for_timeout(300)
    check("屬於未結案異常的貨物不可刪除", pg.locator("text=尚有未結案的異常事件").count() > 0)
    pg.goto(BASE + "#/exceptions"); pg.wait_for_timeout(500)
    pg.locator("li button:has-text('收件人不在')").first.click(); pg.wait_for_timeout(300)
    pg.locator("label:has-text('結案方式') select").select_option("僅結案")
    pg.fill("textarea[aria-label='處理結果']", "QA 結案"); pg.click("button:text-is('結案')"); pg.wait_for_timeout(300)
    check("貨物仍異常處理中時不可「僅結案」", pg.locator("text=仍在異常處理中").count() > 0)
    pg.locator("label:has-text('結案方式') select").select_option("退回待派單")
    pg.click("button:text-is('結案')"); pg.wait_for_timeout(300)
    st = pg.evaluate("JSON.parse(localStorage.getItem('sltms:state:v1'))")
    s = next(x for x in st["shipments"] if x["id"] == nid)
    check("退回待派單後狀態與車輛正確", s["status"] == "待派單" and not s.get("vehicleId"))
    # 多車同時故障
    pg.goto(BASE + "#/exceptions")
    for i in range(3):
        pg.click("button:has-text('模擬車輛故障')"); pg.wait_for_timeout(200)
        sel = pg.locator("label:has-text('故障車輛') select")
        opts = [o for o in sel.locator("option").all_inner_texts() if "任務" in o and "選擇" not in o]
        sel.select_option(label=opts[0]); pg.click("button:has-text('送出回報')"); pg.wait_for_timeout(500)
        b2 = pg.locator("button:has-text('確認貨物轉移')")
        if b2.count() and b2.is_enabled(): b2.click(); pg.wait_for_timeout(400)
    st = pg.evaluate("JSON.parse(localStorage.getItem('sltms:state:v1'))")
    loads = {}
    for s in st["shipments"]:
        if s["status"] in ["已派單","配送中","配送延遲","異常處理中"]: loads[s["vehicleId"]] = loads.get(s["vehicleId"],0) + s["weightKg"]
    broken = [v["id"] for v in st["vehicles"] if v["status"] == "維修中"]
    check("連續 3 輛車故障：無超載", all(loads.get(v["id"],0) <= v["maxLoadKg"] + 1e-6 for v in st["vehicles"]), f"維修中 {len(broken)} 輛")
    check("故障車輛不再有新派單", not any(s["status"] == "已派單" and s["vehicleId"] in broken for s in st["shipments"]))
    pg.screenshot(path=f"{OUT}/qa_multi_breakdown.png", full_page=True)
    # 離線地圖替代
    pg.goto(BASE + "#/tracking"); pg.wait_for_timeout(400)
    pg.locator("ul li button").first.click(); pg.wait_for_timeout(1500)
    check("地圖服務無法載入：顯示替代說明", pg.locator("text=底圖無法載入").count() > 0)
    pg.screenshot(path=f"{OUT}/qa_offline_map.png")
    c.close()

    # 5. 全頁面 深色／手機 溢出與 Console
    for mode, vp in [("desktop-dark", {"width":1440,"height":900}), ("mobile", {"width":375,"height":812}), ("tablet", {"width":768,"height":1024})]:
        c = ctx(viewport=vp, is_mobile=(mode=="mobile")); pg = page(c)
        pg.goto(BASE); pg.wait_for_timeout(500)
        if "dark" in mode: pg.evaluate("localStorage.setItem('sltms:theme','dark')"); pg.reload(); pg.wait_for_timeout(500)
        bad = []
        for h in PAGES:
            pg.goto(BASE + "#/" + h); pg.wait_for_timeout(700)
            sw = pg.evaluate("document.documentElement.scrollWidth"); cw = pg.evaluate("document.documentElement.clientWidth")
            if sw > cw + 1: bad.append(f"{h}:{sw}")
        check(f"{mode}：所有頁面無水平溢出", not bad, ",".join(bad))
        clip = []
        for h in ['dashboard', 'analytics']:
            pg.goto(BASE + "#/" + h); pg.wait_for_timeout(700)
            if h == 'analytics': pg.click("button:has-text('執行比較')"); pg.wait_for_timeout(500)
            n = pg.evaluate("""() => [...document.querySelectorAll('section, button.flex, div.rounded-xl')].filter(c => { const r = c.getBoundingClientRect(); return [...c.querySelectorAll('p,span,td')].some(t => { if (t.closest('.overflow-x-auto,.overflow-auto')) return false; const q = t.getBoundingClientRect(); return q.width && q.right > r.right + 2; }); }).length""")
            if n: clip.append(f"{h}:{n}")
        check(f"{mode}：卡片內文字未超出卡片邊界", not clip, ",".join(clip))
        if mode == "desktop-dark": pg.goto(BASE + "#/analytics"); pg.wait_for_timeout(700); pg.screenshot(path=f"{OUT}/qa_dark_analytics.png")
        if mode == "mobile": pg.goto(BASE + "#/exceptions"); pg.wait_for_timeout(600); pg.screenshot(path=f"{OUT}/qa_mobile_exceptions.png", full_page=True)
        c.close()
    # 司機角色在手機
    c = ctx(viewport={"width":375,"height":812}, is_mobile=True); pg = page(c)
    pg.goto(BASE); pg.wait_for_timeout(500); pg.evaluate("localStorage.setItem('sltms:role','配送司機')"); pg.goto(BASE + "#/driver"); pg.reload(); pg.wait_for_timeout(800)
    check("司機角色手機版工作台", pg.locator("text=的工作台").count() > 0)
    pg.screenshot(path=f"{OUT}/qa_mobile_driver.png", full_page=True)
    c.close()
    b.close()

check("極端情境過程中無 Console 錯誤／未捕捉例外", not errors, "; ".join(errors[:4]))
print(f"\n{sum(r[1] for r in results)}/{len(results)} passed")
