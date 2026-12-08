"""Check the frontend, login and searches using the deployed application."""

import http.cookiejar
import json
import os
import re
import urllib.parse
import urllib.request


base_url = os.environ["WIKILAW_URL"].rstrip("/")
client = urllib.request.build_opener(
    urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar())
)


def request(path, payload=None, extra_headers=None):
    headers = dict(extra_headers or {})
    body = None
    if payload is not None:
        headers["Content-Type"] = "application/json"
        body = json.dumps(payload).encode()
    with client.open(
        urllib.request.Request(base_url + path, data=body, headers=headers),
        timeout=60,
    ) as response:
        return response.read()


def csrf_headers():
    csrf = json.loads(request("/api/auth/csrf"))
    return {csrf["headerName"]: csrf["token"]}


html = request("/").decode()
script = re.search(r'<script[^>]+src="(/[^"]+\.js)"', html)
if not script or not request(script[1]):
    raise SystemExit("O frontend não serviu o JavaScript da aplicação.")

request(
    "/api/auth/login",
    {"login": os.environ["SMOKE_LOGIN"], "senha": os.environ["SMOKE_PASSWORD"]},
    csrf_headers(),
)
term = os.environ["SMOKE_TERM"]
query = urllib.parse.urlencode({"termo": term, "tamanho": 1})
results = json.loads(request("/api/jurisprudencias?" + query))
if not results["itens"]:
    raise SystemExit("A busca textual não encontrou a jurisprudência de referência.")
similar = json.loads(
    request("/api/pesquisas/similaridade", {"termo": term, "limite": 1}, csrf_headers())
)
if not similar["itens"]:
    raise SystemExit("A busca por similaridade não retornou resultados.")
print("Frontend, login, busca textual e busca por similaridade validados.")
