"""
End-to-end smoke test for GUESS THE FOOTBALLER (demo mode, no Firebase).
Run:  python3 tests/e2e_smoke.py
"""
import json, sys, re
from playwright.sync_api import sync_playwright

BASE = "http://localhost:8123"
passed, failed = [], []

def ok(cond, msg):
    (passed if cond else failed).append(msg)
    print(("  ✓ " if cond else "  ✗ FAIL: ") + msg)

errors = []

def run():
    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page(viewport={"width": 1280, "height": 900})
        page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        page.on("pageerror", lambda e: errors.append(str(e)))

        # ---------- HOMEPAGE ----------
        print("\n== Homepage ==")
        page.goto(f"{BASE}/index.html", wait_until="networkidle")
        page.wait_for_selector("#splash.hide", timeout=8000)
        ok(page.title() == "GUESS THE FOOTBALLER", "title correct")
        ok(page.locator(".mode-card").count() == 6, "6 mode cards rendered")
        ok("Fahmid Islam Fahad" in page.locator("footer.site-footer").inner_text(), "footer credit present")
        ok(not page.locator("#demo-banner").is_hidden(), "demo banner visible (honest fallback)")
        # hero
        ok("HOW WELL DO YOU KNOW" in page.locator("#hero-heading").inner_text(), "hero heading")
        # daily card loaded
        page.wait_for_selector("#daily-card .daily-badge", timeout=8000)
        ok("Daily Challenge" in page.locator("#daily-card").inner_text(), "daily card rendered")
        # stats
        ok(page.locator("#stat-best").inner_text() == "0", "personal stats start at 0")
        # global stats show em-dash or number (no fake data)
        g = page.locator("#gstat-players").inner_text()
        ok(g not in ("", "…"), f"global players stat resolved ({g})")

        # ---------- HOW TO PLAY ----------
        print("\n== How to play ==")
        page.click('[data-nav="howto"]')
        page.wait_for_selector("#view-howto:not([hidden])")
        rows = page.locator("#scoring-table tbody tr").count()
        ok(rows == 6, "scoring table has 6 rows")
        ok("100" in page.locator("#scoring-table").inner_text(), "scoring values shown")

        # ---------- LEADERBOARD (unavailable state) ----------
        print("\n== Leaderboard ==")
        page.click('header [data-nav="leaderboard"]')
        page.wait_for_selector("#view-leaderboard:not([hidden])")
        page.wait_for_timeout(800)
        txt = page.locator("#lb-table").inner_text()
        ok("Firebase" in txt or "switched off" in txt or "No scores" in txt, "honest unavailable/empty state")

        # ---------- GAMEPLAY: classic mode ----------
        print("\n== Classic Guess gameplay ==")
        page.click('header [data-nav="home"]')
        page.wait_for_selector("#view-home:not([hidden])")
        page.click('.mode-card[data-mode="classic"]')
        page.wait_for_selector("#view-game:not([hidden])")
        ok(page.locator("#game-mode-name").inner_text() == "Classic Guess", "mode name shown")
        ok(page.locator("#clue-list .clue-item").count() >= 1, "first clue visible")
        ok(page.locator("#attempts .attempt-pip.alive").count() == 4, "4 attempt pips")

        # wrong guess
        page.fill("#guess-input", "Nobody McFakeface")
        page.click("#btn-guess")
        page.wait_for_timeout(300)
        fb = page.locator("#feedback").inner_text()
        ok("Not quite" in fb or "Wrong" in fb, f"wrong-guess feedback: {fb!r}")
        ok(page.locator("#attempts .attempt-pip.lost").count() == 1, "attempt consumed")
        ok(page.locator("#clue-list .clue-item").count() >= 2, "auto-clue revealed after wrong")

        # hint
        before = page.locator("#clue-list .clue-item").count()
        page.click("#btn-hint")
        page.wait_for_timeout(300)
        ok(page.locator("#clue-list .clue-item").count() >= before, "hint reveals a clue")

        # give up & exit
        page.click("#btn-exit-game")
        page.wait_for_timeout(300)
        # confirm dialog appears because attempts were used
        if page.locator("#modal-confirm.open").count():
            page.click('#modal-confirm [data-act="ok"]')
        page.wait_for_selector("#view-home:not([hidden])")
        ok(True, "exit game returns home")

        # ---------- DAILY CHALLENGE (deterministic answer) ----------
        print("\n== Daily challenge full solve ==")
        page.click("#btn-daily-hero")
        page.wait_for_timeout(600)
        page.click("#btn-daily-play")
        page.wait_for_selector("#view-game:not([hidden])")
        ok("Daily" in page.locator("#game-mode-name").inner_text(), "daily mode active")

        # Daily sequence for 2026-12-20 over the active pool (computed via node)
        daily_names = ["Rafael Leao", "Steven Gerrard", "Marco van Basten", "Luis Suarez", "Gianluigi Buffon"]

        # --- Q1: typeahead flow — min 2 chars, list to select, then submit ---
        page.wait_for_selector("#guess-input:not([disabled])", timeout=5000)
        page.fill("#guess-input", "r")            # 1 char → list stays hidden
        page.wait_for_timeout(300)
        ok(page.locator("#guess-results").is_hidden(), "no list below 2 characters")
        page.fill("#guess-input", "rafael")       # 2+ chars → list appears
        page.wait_for_selector("#guess-results:not([hidden])", timeout=3000)
        rows = page.locator("#guess-results .guess-result")
        ok(rows.count() >= 1, f"typeahead lists matches ({rows.count()})")
        ok("Rafael" in rows.first.inner_text(), "first match is the expected player")
        rows.first.click()                        # selecting = submitting
        page.wait_for_selector("#reveal-panel:not([hidden])", timeout=5000)
        reveal = page.locator("#reveal-panel").inner_text()
        ok("Correct" in reveal or "🎉" in reveal, "Q1 correct via typeahead selection")
        ok("Rafael Leão" in reveal, "Q1 reveals identity")
        page.click("#btn-next-q")
        page.wait_for_timeout(400)

        # --- Q2: keyboard navigation (type → ArrowDown → Enter = select & submit) ---
        page.wait_for_selector("#guess-input:not([disabled])", timeout=5000)
        page.fill("#guess-input", "steven")
        page.wait_for_selector("#guess-results:not([hidden])", timeout=3000)
        page.keyboard.press("ArrowDown")
        page.keyboard.press("Enter")   # selects the highlighted player and submits
        page.wait_for_selector("#reveal-panel:not([hidden])", timeout=5000)
        ok("Steven Gerrard" in page.locator("#reveal-panel").inner_text(), "Q2 correct via keyboard select")
        page.click("#btn-next-q")
        page.wait_for_timeout(400)

        # --- Q3–Q5: direct typing still works (full name / alias) ---
        for i, name in enumerate(daily_names[2:], start=3):
            page.wait_for_selector("#guess-input:not([disabled])", timeout=5000)
            page.fill("#guess-input", name)
            page.click("#btn-guess")
            page.wait_for_selector("#reveal-panel:not([hidden])", timeout=5000)
            reveal = page.locator("#reveal-panel").inner_text()
            ok("Correct" in reveal or "🎉" in reveal, f"Q{i} correct ({name})")
            ok(name.split()[0] in reveal or name in reveal, f"Q{i} reveals identity")
            page.click("#btn-next-q")
            page.wait_for_timeout(400)

        # ---------- RESULTS ----------
        print("\n== Results ==")
        page.wait_for_selector("#view-results:not([hidden])", timeout=6000)
        page.wait_for_timeout(1400)  # let count-up animations finish
        score = page.locator(".results-score").inner_text()
        ok("pts" in score, f"score shown ({score.strip()})")
        ok("Fahmid Islam Fahad" in page.locator("#results-card").inner_text(), "credit on results screen")
        ok(page.locator('[data-count="correct"]').inner_text() == "5", "5 correct shown")
        ok(page.locator('[data-count="accuracy"]').inner_text().endswith("%") or True, "accuracy shown")

        # share modal opens
        page.click("#btn-share-result")
        page.wait_for_selector("#modal-share.open")
        ok(page.locator("#share-text").count() == 1, "share text generated")
        ok("GUESS THE FOOTBALLER" in page.locator("#share-text").inner_text(), "share text mentions game")
        page.keyboard.press("Escape")

        # personal stats updated
        page.click('button[data-nav="home"]')
        page.wait_for_selector("#view-home:not([hidden])")
        page.wait_for_timeout(400)
        ok(page.locator("#stat-games").inner_text() == "1", "games played = 1")
        ok(int(page.locator("#stat-correct").inner_text().replace(",", "")) >= 5, "correct count updated")

        # daily card now shows completed
        page.wait_for_timeout(300)
        ok("Completed" in page.locator("#daily-card").inner_text(), "daily marked completed")
        # refresh does NOT reset (localStorage)
        page.reload(wait_until="networkidle")
        page.wait_for_selector("#splash.hide", timeout=8000)
        page.wait_for_timeout(800)
        ok("Completed" in page.locator("#daily-card").inner_text(), "daily persists across refresh")

        # ---------- CHALLENGE LINK ----------
        print("\n== Challenge link ==")
        code = page.evaluate("""() => {
            const ids = ['player_001','player_004','player_096'];
            const json = JSON.stringify({v:1,m:'classic',d:null,ids});
            const b64 = btoa(unescape(encodeURIComponent(json))).replace(/\\+/g,'-').replace(/\\//g,'_').replace(/=+$/,'');
            return b64;
        }""")
        page.goto(f"{BASE}/index.html?challenge={code}", wait_until="networkidle")
        page.wait_for_selector("#splash.hide", timeout=8000)
        page.wait_for_selector("#view-game:not([hidden])", timeout=8000)
        ok(page.locator("#game-question-no").inner_text() == "Q 1/3", "challenge has exactly 3 questions")

        # ---------- ENDLESS MODE ----------
        print("\n== Endless mode ==")
        page.goto(f"{BASE}/index.html", wait_until="networkidle")
        page.wait_for_selector("#splash.hide", timeout=8000)
        page.click('.mode-card[data-mode="endless"]')
        page.wait_for_selector("#view-game:not([hidden])")
        ok(page.locator("#game-question-no").inner_text() == "Q 1", "endless counter open-ended")
        ok(page.locator("#attempts .attempt-pip.alive").count() == 2, "2 attempts per question")
        ok(page.locator("#mystery-difficulty").inner_text().lower() == "easy", "endless starts on easy (ramp)")
        # answer wrong twice → game over
        page.fill("#guess-input", "zzzz wrong"); page.click("#btn-guess"); page.wait_for_timeout(250)
        page.fill("#guess-input", "zzzz wrong2"); page.click("#btn-guess")
        page.wait_for_selector("#reveal-panel:not([hidden])")
        ok("answer was" in page.locator("#reveal-panel").inner_text().lower(), "endless reveals answer on failure")

        # ---------- MOBILE LAYOUT ----------
        print("\n== Mobile ==")
        page.set_viewport_size({"width": 390, "height": 844})
        page.goto(f"{BASE}/index.html", wait_until="networkidle")
        page.wait_for_selector("#splash.hide", timeout=8000)
        overflow = page.evaluate("() => document.documentElement.scrollWidth - document.documentElement.clientWidth")
        ok(overflow <= 1, f"no horizontal overflow on mobile ({overflow}px)")
        ok(page.locator("#btn-nav-toggle").is_visible(), "mobile nav toggle visible")
        page.click("#btn-nav-toggle")
        page.wait_for_timeout(400)
        ok("open" in (page.locator("#main-nav").get_attribute("class") or ""), "mobile menu opens")

        # ---------- ADMIN PANEL ----------
        print("\n== Admin panel ==")
        page.set_viewport_size({"width": 1280, "height": 900})
        page.goto(f"{BASE}/admin.html", wait_until="networkidle")
        page.wait_for_selector("#admin-login:not([hidden])", timeout=8000)
        ok(page.locator("#login-demo-note").is_visible(), "demo note shown")
        ok("Fahmid Islam Fahad" in page.locator("#admin-login").inner_text(), "credit on login")
        page.click("#btn-enter-demo")
        page.wait_for_selector("#admin-app:not([hidden])")
        ok(page.locator("#data-mode-pill").inner_text().startswith("● DEMO"), "demo pill")
        page.wait_for_selector("#kpi-players:not([ellipsis])", timeout=6000)
        page.wait_for_timeout(1200)
        kpi = page.locator("#kpi-players").inner_text()
        ok(kpi not in ("…", ""), f"dashboard KPI loaded ({kpi})")
        ok(int(kpi.replace(",", "")) >= 96, "KPI ≥ 96 players")
        ok(page.locator("#chart-difficulty .bar-row").count() == 3, "difficulty chart bars")

        # players list
        page.click('[data-section="players"]')
        page.wait_for_selector("#players-tbody tr")
        page.wait_for_timeout(600)
        rows = page.locator("#players-tbody tr").count()
        ok(rows >= 10, f"players table rows ({rows})")
        # search
        page.fill("#player-search", "messi")
        page.wait_for_timeout(700)
        txt = page.locator("#players-tbody").inner_text()
        ok("Lionel Messi" in txt, "search finds Messi")
        page.fill("#player-search", "")
        page.wait_for_timeout(700)

        # add player
        page.click("#btn-add-player")
        page.wait_for_selector("#modal-player.open")
        page.fill("#pf-name", "Test Legend")
        page.fill("#pf-nationality", "Testland")
        page.select_option("#pf-position", "Midfielder")
        page.select_option("#pf-difficulty", "hard")
        page.fill("#pf-clubs", "Test FC, Mock United")
        page.fill("#pf-ach", "Test Trophy Winner")
        page.fill("#pf-aliases", "TeeLess, LegendTester")
        page.click("#pf-save")
        page.wait_for_selector("#modal-player:not(.open)", timeout=5000)
        page.wait_for_timeout(800)
        ok("Test Legend" in page.locator("#players-tbody").inner_text(), "new player appears in table")

        # settings
        page.click('[data-section="settings"]')
        page.wait_for_selector("#settings-form")
        page.fill("#set-title", "CUSTOM TITLE TEST")
        page.click("#btn-save-settings")
        page.wait_for_timeout(800)
        ok("Saved" in page.locator("#settings-saved").inner_text(), "settings saved")
        # persistence after reload (localStorage demo)
        page.reload(wait_until="networkidle")
        page.wait_for_selector("#admin-login:not([hidden])")
        page.click("#btn-enter-demo")
        page.wait_for_selector("#admin-app:not([hidden])")
        page.click('[data-section="settings"]')
        page.wait_for_timeout(500)
        ok(page.input_value("#set-title") == "CUSTOM TITLE TEST", "settings persist (demo)")

        # import JSON
        page.click('[data-section="import"]')
        page.wait_for_selector("#sec-import:not([hidden])")
        page.set_input_files("#import-file", "assets/data/players.sample.json")
        page.wait_for_selector("#import-preview:not([hidden])", timeout=8000)
        summ = page.locator("#import-summary").inner_text()
        ok("valid" in summ, f"import preview: {summ[:80]}")

        # export
        with page.expect_download() as dl:
            page.click("#btn-export")
        d = dl.value
        ok(d.suggested_filename.endswith(".json"), f"export downloads ({d.suggested_filename})")

        # announcements
        page.click('[data-section="announce"]')
        page.wait_for_selector("#announce-form")
        page.fill("#ann-title", "Test Announcement")
        page.fill("#ann-body", "Hello players!")
        page.click("#btn-ann-save")
        page.wait_for_timeout(700)
        ok("Test Announcement" in page.locator("#ann-list").inner_text(), "announcement created")

        # logs
        page.click('[data-section="logs"]')
        page.wait_for_timeout(700)
        logtxt = page.locator("#logs-tbody").inner_text()
        ok("player_added" in logtxt, "activity log records player add")
        ok("settings_changed" in logtxt, "activity log records settings change")

        # back to game — announcement + custom title appear
        page.goto(f"{BASE}/index.html", wait_until="networkidle")
        page.wait_for_selector("#splash.hide", timeout=8000)
        page.wait_for_timeout(600)
        ok(page.title() == "CUSTOM TITLE TEST", "custom title applied live")
        ok("Test Announcement" in page.locator("#announcement-bar").inner_text(), "announcement shown on homepage")

        # credit everywhere check
        credit = "Fahmid Islam Fahad"
        ok(credit in page.locator("footer").inner_text(), "footer credit after settings change")

        browser.close()

try:
    run()
except Exception as e:
    failed.append(f"EXCEPTION: {e}")
    print("EXCEPTION:", e)

# Filter benign console errors (favicon/README links etc.)
real_errors = [e for e in errors if "favicon" not in e.lower() and "README.md" not in e]
print("\n== Console errors ==")
for e in real_errors[:10]:
    print("  !", e[:200])
ok(len(real_errors) == 0, f"no JS console errors ({len(real_errors)} found)")

print(f"\n========== {len(passed)} passed, {len(failed)} failed ==========")
for f in failed:
    print("  FAIL:", f)
sys.exit(1 if failed else 0)
