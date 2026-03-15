from __future__ import annotations

import json
import math
import os
import re
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, quote, unquote, urljoin, urlparse

import requests
import urllib3

urllib3.disable_warnings(urllib3.exceptions.InsecureRequestWarning)

ROOT = Path(__file__).resolve().parent
DATA_FILE = ROOT / "data" / "demo-cms.json"
PORT = int(os.environ.get("PORT", "8787"))
REQUEST_TIMEOUT = (10, 30)


def load_demo_catalog() -> dict[str, Any]:
    with DATA_FILE.open("r", encoding="utf-8") as file:
        data = json.load(file)
    data["items"] = sorted(data.get("items", []), key=lambda item: item.get("vod_time", ""), reverse=True)
    return data


CATALOG = load_demo_catalog()
SESSION = requests.Session()
DEFAULT_HEADERS = {
    "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
    "Accept": "*/*",
}


def build_classes(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    seen: dict[str, dict[str, Any]] = {}
    for item in items:
        key = str(item.get("type_id", ""))
        if not key or key in seen:
            continue
        seen[key] = {
            "type_id": item.get("type_id"),
            "type_name": item.get("type_name", "未分类"),
        }
    return list(seen.values())


def list_payload(origin: str, query: dict[str, list[str]]) -> dict[str, Any]:
    items = CATALOG.get("items", [])
    keyword = query.get("wd", [""])[0].strip().lower()
    type_id = query.get("t", [""])[0].strip()
    page = max(1, int(query.get("pg", ["1"])[0] or 1))
    page_size = int(CATALOG.get("page_size", 8))

    filtered = []
    for item in items:
        if type_id and str(item.get("type_id")) != type_id:
            continue

        if keyword:
            haystack = " ".join([
                str(item.get("vod_name", "")),
                str(item.get("vod_actor", "")),
                str(item.get("vod_director", "")),
                str(item.get("vod_content", "")),
            ]).lower()
            if keyword not in haystack:
                continue

        filtered.append(item)

    total = len(filtered)
    page_count = max(1, math.ceil(total / page_size)) if total else 1
    safe_page = min(page, page_count)
    start = (safe_page - 1) * page_size
    end = start + page_size
    page_items = filtered[start:end]

    list_data = [
        {
            "vod_id": item.get("vod_id"),
            "vod_name": item.get("vod_name"),
            "type_id": item.get("type_id"),
            "type_name": item.get("type_name"),
            "vod_time": item.get("vod_time"),
            "vod_remarks": item.get("vod_remarks"),
            "vod_play_from": item.get("vod_play_from"),
        }
        for item in page_items
    ]

    return {
        "code": 1,
        "msg": "数据列表",
        "page": safe_page,
        "pagecount": page_count,
        "limit": str(page_size),
        "total": total,
        "list": list_data,
        "class": build_classes(items),
    }


def detail_payload(origin: str, query: dict[str, list[str]]) -> dict[str, Any]:
    ids = [item_id for item_id in query.get("ids", [""])[0].split(",") if item_id.strip()]
    if not ids:
        return {"code": 0, "msg": "缺少 ids 参数", "list": []}

    items = []
    for item in CATALOG.get("items", []):
        if str(item.get("vod_id")) not in ids:
            continue
        detail = dict(item)
        if str(detail.get("vod_pic", "")).startswith("/"):
            detail["vod_pic"] = f"{origin}{detail['vod_pic']}"
        items.append(detail)

    if not items:
        return {"code": 0, "msg": "没有找到影片详情", "list": []}

    return {"code": 1, "msg": "详情数据", "list": items}


def is_manifest(target_url: str, content_type: str) -> bool:
    lowered = f"{target_url} {content_type}".lower()
    return ".m3u8" in lowered or "mpegurl" in lowered or "vnd.apple.mpegurl" in lowered


def is_textual_response(content_type: str) -> bool:
    lowered = (content_type or "").lower()
    return (
        lowered.startswith("text/")
        or "json" in lowered
        or "javascript" in lowered
        or "xml" in lowered
        or "html" in lowered
    )


def rewrite_manifest(text: str, base_url: str) -> str:
    def proxy_target(url: str) -> str:
        absolute = urljoin(base_url, url)
        return f"/proxy?url={quote(absolute, safe='')}"

    def rewrite_attribute_uris(line: str) -> str:
        return re.sub(r'URI="([^"]+)"', lambda match: f'URI="{proxy_target(match.group(1))}"', line)

    lines = []
    for raw_line in text.splitlines():
        line = raw_line.strip()
        if not line:
            lines.append(raw_line)
            continue

        rewritten = rewrite_attribute_uris(raw_line)
        if line.startswith("#"):
            lines.append(rewritten)
            continue

        lines.append(proxy_target(line))

    if text.endswith("\n"):
        return "\n".join(lines) + "\n"
    return "\n".join(lines)


class TvBrowserHandler(SimpleHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def __init__(self, *args: Any, **kwargs: Any) -> None:
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def end_headers(self) -> None:
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Range, Accept")
        super().end_headers()

    def do_OPTIONS(self) -> None:
        self.send_response(HTTPStatus.NO_CONTENT)
        self.end_headers()

    def do_GET(self) -> None:
        parsed = urlparse(self.path)

        if parsed.path in {"/proxy", "/proxy/"}:
            self.handle_proxy(head_only=False)
            return

        if parsed.path in {"/mock-cms", "/mock-cms/"}:
            self.handle_mock_cms()
            return

        if parsed.path == "/health":
            self.send_json({"ok": True, "port": PORT})
            return

        if parsed.path == "/":
            self.path = "/index.html"

        super().do_GET()

    def do_HEAD(self) -> None:
        parsed = urlparse(self.path)
        if parsed.path in {"/proxy", "/proxy/"}:
            self.handle_proxy(head_only=True)
            return
        if parsed.path in {"/mock-cms", "/mock-cms/"}:
            self.handle_mock_cms(head_only=True)
            return
        if parsed.path == "/":
            self.path = "/index.html"
        super().do_HEAD()

    def current_origin(self) -> str:
        host = self.headers.get("Host") or f"127.0.0.1:{PORT}"
        return f"http://{host}"

    def send_json(self, payload: dict[str, Any], status: int = 200, head_only: bool = False) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if not head_only:
            self.wfile.write(body)

    def handle_mock_cms(self, head_only: bool = False) -> None:
        parsed = urlparse(self.path)
        query = parse_qs(parsed.query)
        action = query.get("ac", ["list"])[0]

        if action == "detail":
            payload = detail_payload(self.current_origin(), query)
            self.send_json(payload, status=200 if payload.get("code") == 1 else 404, head_only=head_only)
            return

        payload = list_payload(self.current_origin(), query)
        self.send_json(payload, head_only=head_only)

    def handle_proxy(self, head_only: bool = False) -> None:
        parsed = urlparse(self.path)
        target = parse_qs(parsed.query).get("url", [""])[0]
        target_url = unquote(target).strip()

        if not target_url:
            self.send_json({"code": 0, "msg": "缺少 url 参数"}, status=400, head_only=head_only)
            return

        if not target_url.startswith(("http://", "https://")):
            self.send_json({"code": 0, "msg": "仅支持代理 http/https 目标地址"}, status=400, head_only=head_only)
            return

        manifest_by_url = ".m3u8" in target_url.lower()
        target_parts = urlparse(target_url)
        target_origin = f"{target_parts.scheme}://{target_parts.netloc}"
        request_headers = dict(DEFAULT_HEADERS)
        request_headers["Referer"] = f"{target_origin}/"
        request_headers["Origin"] = target_origin

        for header in ("Accept",):
            value = self.headers.get(header)
            if value:
                request_headers[header] = value

        if not manifest_by_url:
            range_header = self.headers.get("Range")
            if range_header:
                request_headers["Range"] = range_header

        try:
            response = SESSION.get(
                target_url,
                headers=request_headers,
                allow_redirects=True,
                timeout=REQUEST_TIMEOUT,
                verify=False,
                stream=True,
            )
        except requests.RequestException as error:
            self.send_json({"code": 0, "msg": f"代理请求失败：{error}"}, status=502, head_only=head_only)
            return

        content_type = response.headers.get("Content-Type", "application/octet-stream")
        final_url = response.url or target_url

        if is_manifest(final_url, content_type):
            try:
                response.encoding = response.encoding or "utf-8"
                manifest_text = response.text
                rewritten = rewrite_manifest(manifest_text, final_url)
                body = rewritten.encode("utf-8")
            finally:
                response.close()

            self.send_response(HTTPStatus.OK)
            self.send_header("Content-Type", "application/vnd.apple.mpegurl; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("Connection", "close")
            self.close_connection = True
            self.end_headers()
            if not head_only:
                self.wfile.write(body)
            return

        if is_textual_response(content_type):
            try:
                body = response.content
            finally:
                response.close()

            self.send_response(response.status_code)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(body)))
            cache_control = response.headers.get("Cache-Control")
            if cache_control:
                self.send_header("Cache-Control", cache_control)
            self.send_header("Connection", "close")
            self.close_connection = True
            self.end_headers()

            if not head_only:
                self.wfile.write(body)
            return

        self.send_response(response.status_code)
        for key in ("Content-Type", "Content-Length", "Content-Range", "Accept-Ranges", "Cache-Control", "ETag", "Last-Modified"):
            value = response.headers.get(key)
            if value:
                self.send_header(key, value)
        self.send_header("Connection", "close")
        self.close_connection = True
        self.end_headers()

        if head_only:
            response.close()
            return

        try:
            for chunk in response.iter_content(chunk_size=64 * 1024):
                if chunk:
                    self.wfile.write(chunk)
        finally:
            response.close()


def run() -> None:
    server = ThreadingHTTPServer(("0.0.0.0", PORT), TvBrowserHandler)
    print(f"Star browser is running on http://127.0.0.1:{PORT}")
    server.serve_forever()


if __name__ == "__main__":
    run()
