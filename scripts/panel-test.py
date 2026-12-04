"""UI smoke test via actual Chromium; separate from Termux installer tests.
Requires Python Playwright and Chromium, no external services or customer data.
"""
import os, pathlib, tempfile, subprocess, re, shutil
from playwright.sync_api import sync_playwright
root=pathlib.Path(__file__).resolve().parent.parent
token="panel-test-token-123456789012345"
with tempfile.TemporaryDirectory() as tmp:
    shutil.copyfile(root/"panel.html", pathlib.Path(tmp)/"panel.html")
    env={**{k:os.environ[k] for k in ("PATH","HOME","TMPDIR") if k in os.environ},"ADMIN_TOKEN":token,"PORT":"0"}
    process=subprocess.Popen(["node",str(root/"server.mjs")],cwd=tmp,env=env,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
    try:
        address=re.search(r"http://127\.0\.0\.1:\d+",process.stdout.readline()).group()
        with sync_playwright() as pw:
            browser=pw.chromium.launch(executable_path=shutil.which("chromium"),args=["--no-sandbox"])
            page=browser.new_page(viewport={"width":390,"height":844})
            errors=[]
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(address)
            page.locator("#token").fill(token)
            page.locator("#enter").click()
            page.locator("#nav").wait_for()
            names=page.locator("#nav button").all_text_contents()
            assert len(names)==11, names
            for name in names:
                page.locator("#nav button",has_text=name).click()
                assert page.locator("#screen h2").count()>0, name
                assert page.evaluate("document.documentElement.scrollWidth <= innerWidth+1"), name
            page.locator("#nav button",has_text="Precificação").click()
            page.locator("#cost").fill("49")
            page.locator("#margin").fill("50")
            page.locator('[data-act="price"]').click()
            page.wait_for_function("document.querySelector('#result').textContent.includes('98')")
            assert not errors, errors
            browser.close()
            print("PASS: login, 11 abas em tela de celular, cálculo real pela API, sem erros JS")
    finally:
        process.terminate()
        process.wait(timeout=10)
