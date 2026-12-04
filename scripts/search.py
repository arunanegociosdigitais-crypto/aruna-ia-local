"""Public web and supplier research. No login, anti-bot bypass or hidden endpoints."""
import json, sys, re
from urllib.parse import urlparse
from ddgs import DDGS

kind, query = sys.argv[1:3]
def search(q):
    return DDGS(timeout=12).text(q, region="br-pt", max_results=8)
def valid(url):
    h = (urlparse(url).hostname or "").lower()
    return urlparse(url).scheme == "https" and (h == "shopee.com.br" or h.endswith(".shopee.com.br"))
if kind == "web":
    print(json.dumps([{"title": x.get("title"), "url": x.get("href"), "content": x.get("body")} for x in search(query)], ensure_ascii=False))
else:
    from playwright.sync_api import sync_playwright
    results = []
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path="/usr/bin/chromium", args=["--no-sandbox", "--disable-dev-shm-usage"])
        for x in search("site:shopee.com.br " + query):
            u = x.get("href", "")
            if not valid(u) or not re.search(r"(?:-i\.\d+\.\d+|/product/\d+/\d+)", u):
                continue
            row = {"title": x.get("title"), "url": u, "cost": None, "freight": None, "availability": "não confirmada", "reviewPhotos": [], "source": "resultado público"}
            page = browser.new_page()
            try:
                resp = page.goto(u, timeout=20000, wait_until="domcontentloaded")
                if not resp or resp.status >= 400 or not valid(page.url):
                    raise ValueError("acesso público indisponível")
                body = page.locator("body").inner_text(timeout=5000)
                if re.search(r"captcha|access denied|verificação de segurança|verifique se você é humano", body, re.I):
                    raise ValueError("página requer verificação")
                for raw in page.locator('script[type="application/ld+json"]').all_text_contents():
                    try:
                        data = json.loads(raw)
                        nodes = data if isinstance(data, list) else data.get("@graph", [data])
                        for n in nodes:
                            if n.get("@type") != "Product": continue
                            row["title"] = n.get("name") or row["title"]
                            offer = n.get("offers", {})
                            if isinstance(offer, dict) and offer.get("priceCurrency") == "BRL":
                                try: row["cost"] = float(offer["price"])
                                except (ValueError, KeyError, TypeError): pass
                                row["availability"] = "informação pública; confirmar variante e estoque"
                            row["ratings"] = n.get("aggregateRating")
                    except (ValueError, TypeError, AttributeError): pass
                row["reviewPhotos"] = [{"url": i, "authorized": False} for i in page.locator('[class*="rating"] img, [class*="review"] img').evaluate_all("(els) => [...new Set(els.map(e => e.currentSrc || e.src).filter(u => u.startsWith('https://')))].slice(0,20)")]
                row["source"] = "página pública; imagens candidatas precisam de verificação e autorização"
            except Exception as e: row["error"] = str(e)[:200]
            finally: page.close()
            results.append(row)
            if len(results) >= 3: break
        browser.close()
    print(json.dumps(results, ensure_ascii=False))
