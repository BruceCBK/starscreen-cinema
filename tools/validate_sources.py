from __future__ import annotations

import json
import urllib.parse
from itertools import islice

import requests
import urllib3

urllib3.disable_warnings(urllib3.exceptions.InsecureRequestWarning)

PROXY_ROOT = "http://127.0.0.1:8787"
HEADERS = {"User-Agent": "Mozilla/5.0"}

DOC_CONFIG_URLS = {
    "肥猫主页": "http://肥猫.com",
    "hello肥猫": "http://hello.肥猫.com",
    "饭太硬": "http://www.饭太硬.com/tv",
    "饭太硬备用": "http://www.饭太硬.net/tv",
    "王小二": "http://tvbox.王二小放牛娃.top",
    "小米": "http://miqk.cc/小米/DEMO.json",
    "潇洒": "https://9877.kstore.space/AnotherD/api.json",
    "巧技": "http://cdn.qiaoji8.com/tvbox.json",
    "南风": "https://gh-proxy.com/https://raw.githubusercontent.com/yoursmile66/TVBox/main/XC.json",
    "香雅情": "https://gh-proxy.com/https://raw.githubusercontent.com/xyq254245/xyqonlinerule/main/XYQTVBox.json",
    "盒子迷": "https://盒子迷.top/禁止贩卖",
}

CMS_SOURCES = {
    "量子资源": "https://cj.lziapi.com/api.php/provide/vod/",
    "百度资源": "https://api.apibdzy.com/api.php/provide/vod/",
    "无尽资源": "https://api.wujinapi.me/api.php/provide/vod/",
    "魔都资源": "https://caiji.moduapi.cc/api.php/provide/vod/",
    "360资源": "https://360zy.com/api.php/provide/vod/",
    "非凡资源": "https://cj.ffzyapi.com/api.php/provide/vod/",
    "索尼资源": "https://suoniapi.com/api.php/provide/vod/",
    "电影天堂资源": "http://caiji.dyttzyapi.com/api.php/provide/vod/from/dyttm3u8/at/m3u8/",
}


def get_json(session: requests.Session, url: str) -> dict:
    response = session.get(url, timeout=20, verify=False, headers=HEADERS)
    response.raise_for_status()
    return response.json()


def parse_m3u8_urls(detail: dict) -> list[dict[str, str]]:
    play_from = str(detail.get("vod_play_from") or "").split("$$$")
    play_url = str(detail.get("vod_play_url") or "").split("$$$")
    results: list[dict[str, str]] = []

    for line_index, group in enumerate(play_url):
      line_name = play_from[line_index] if line_index < len(play_from) else f"线路{line_index + 1}"
      for entry in group.split("#"):
          if "$" not in entry:
              continue
          episode_name, url = entry.rsplit("$", 1)
          if ".m3u8" not in url.lower():
              continue
          results.append({
              "line": line_name,
              "episode": episode_name.strip() or "正片",
              "url": url.strip(),
          })

    return results


def validate_proxy_manifest(session: requests.Session, m3u8_url: str) -> bool:
    proxied = f"{PROXY_ROOT}/proxy?url={urllib.parse.quote(m3u8_url, safe='')}"
    response = session.get(proxied, timeout=25, headers=HEADERS)
    response.raise_for_status()
    body = response.text
    if "#EXTM3U" not in body:
        return False

    nested = next((line for line in body.splitlines() if line.startswith("/proxy?url=")), "")
    if not nested:
        return True

    nested_response = session.get(f"{PROXY_ROOT}{nested}", timeout=25, headers=HEADERS)
    nested_response.raise_for_status()
    nested_body = nested_response.text
    return "#EXTM3U" in nested_body or "/proxy?url=" in nested_body


def validate_config_urls(session: requests.Session) -> list[dict]:
    results = []
    for name, url in DOC_CONFIG_URLS.items():
        row = {"name": name, "url": url}
        try:
            response = session.get(url, timeout=20, verify=False, headers=HEADERS)
            row["ok"] = response.ok
            row["status"] = response.status_code
            row["content_type"] = response.headers.get("Content-Type")
            row["length"] = len(response.text)
        except Exception as error:  # noqa: BLE001
            row["ok"] = False
            row["error"] = repr(error)
        results.append(row)
    return results


def validate_cms_sources(session: requests.Session) -> list[dict]:
    results = []
    for name, base in CMS_SOURCES.items():
        row = {"name": name, "base": base}
        try:
            list_data = get_json(session, f"{base}?ac=list&pg=1")
            row["list_ok"] = True
            row["class_count"] = len(list_data.get("class") or [])
            row["page_items"] = len(list_data.get("list") or [])
            row["detail_ok"] = False
            row["play_ok"] = False

            for item in islice(list_data.get("list") or [], 0, 6):
                vod_id = item.get("vod_id")
                if not vod_id:
                    continue
                try:
                    detail = get_json(session, f"{base}?ac=detail&ids={vod_id}").get("list", [])[0]
                    row["detail_ok"] = True
                    for candidate in parse_m3u8_urls(detail)[:4]:
                        if validate_proxy_manifest(session, candidate["url"]):
                            row["play_ok"] = True
                            row["sample"] = {
                                "vod_id": vod_id,
                                "vod_name": detail.get("vod_name"),
                                **candidate,
                            }
                            raise StopIteration
                except StopIteration:
                    raise
                except Exception:  # noqa: BLE001
                    continue
        except StopIteration:
            pass
        except Exception as error:  # noqa: BLE001
            row["error"] = repr(error)
        results.append(row)
    return results


def main() -> None:
    session = requests.Session()
    config_results = validate_config_urls(session)
    cms_results = validate_cms_sources(session)
    print(json.dumps({
        "config_results": config_results,
        "cms_results": cms_results,
    }, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
