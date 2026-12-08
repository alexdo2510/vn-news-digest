#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Kịch bản tự động thu thập tin tức Chính trị - Xã hội - Pháp luật Việt Nam
từ các nguồn RSS chính thống, gộp tin trùng, tóm tắt bằng Gemini AI (tùy chọn)
và gửi thông báo điểm tin qua Telegram Bot (tùy chọn).

Chỉ dùng thư viện chuẩn của Python 3 (không cần cài thêm pip package).
"""

import datetime
import email.utils
import gzip
import html
import json
import os
import re
import ssl
import sys
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
CONFIG_PATH = ROOT_DIR / "config" / "sources.json"
DATA_DIR = ROOT_DIR / "data"
ARCHIVE_DIR = DATA_DIR / "archive"

VN_TZ = datetime.timezone(datetime.timedelta(hours=7))
USER_AGENT = "Mozilla/5.0 (compatible; VNNewsDigestBot/1.0; +https://github.com)"


def clean_html(raw: str) -> str:
    """Loại bỏ thẻ HTML và chuẩn hóa khoảng trắng."""
    if not raw:
        return ""
    text = html.unescape(raw)
    text = re.sub(r"<script[\s\S]*?</script>", " ", text, flags=re.IGNORECASE)
    text = re.sub(r"<style[\s\S]*?</style>", " ", text, flags=re.IGNORECASE)
    text = re.sub(r"<[^>]+>", " ", text)
    text = re.sub(r"\s+", " ", text).strip()
    return text


def extract_image(item: ET.Element, raw_desc: str) -> str:
    """Tìm ảnh minh họa từ enclosure, media:content hoặc thẻ img trong description."""
    enclosure = item.find("enclosure")
    if enclosure is not None and enclosure.attrib.get("url"):
        return enclosure.attrib["url"].strip()

    for child in item:
        tag = child.tag.lower()
        if tag.endswith("content") or tag.endswith("thumbnail"):
            url = child.attrib.get("url", "").strip()
            if url.startswith("http"):
                return url

    if raw_desc:
        m = re.search(r'<img[^>]+src=["\']([^"\']+)["\']', raw_desc, flags=re.IGNORECASE)
        if m and m.group(1).startswith("http"):
            return m.group(1)

    return ""


def parse_pub_date(raw_date: str) -> datetime.datetime:
    """Chuyển đổi chuỗi pubDate RSS về giờ Việt Nam (UTC+7)."""
    if raw_date:
        try:
            dt = email.utils.parsedate_to_datetime(raw_date.strip())
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=VN_TZ)
            return dt.astimezone(VN_TZ)
        except Exception:
            pass
        try:
            dt = datetime.datetime.fromisoformat(raw_date.strip().replace("Z", "+00:00"))
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=VN_TZ)
            return dt.astimezone(VN_TZ)
        except Exception:
            pass
    return datetime.datetime.now(VN_TZ)


def normalize_title_tokens(title: str) -> set:
    """Tách từ khóa tiêu đề để phát hiện tin trùng giữa nhiều báo."""
    cleaned = re.sub(r"[^\w\s]", " ", title.lower())
    words = [w for w in cleaned.split() if len(w) > 2]
    return set(words)


def is_similar_title(t1: str, t2: str) -> bool:
    s1 = normalize_title_tokens(t1)
    s2 = normalize_title_tokens(t2)
    if not s1 or not s2:
        return False
    inter = len(s1 & s2)
    union = len(s1 | s2)
    return (inter / union) >= 0.58


def fetch_url(url: str, timeout: int = 15) -> bytes:
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": USER_AGENT,
            "Accept-Encoding": "gzip, identity",
        },
    )
    ctx = ssl.create_default_context()
    with urllib.request.urlopen(req, timeout=timeout, context=ctx) as resp:
        raw = resp.read()
        encoding = (resp.headers.get("Content-Encoding") or "").lower()
        if "gzip" in encoding or raw[:2] == b"\x1f\x8b":
            raw = gzip.decompress(raw)
        return raw


def fetch_rss_feed(feed_cfg: dict, max_items: int) -> list:
    """Đọc 1 nguồn RSS và trả về danh sách bài viết chuẩn hóa."""
    url = feed_cfg["url"]
    source = feed_cfg["source"]
    short = feed_cfg.get("short", source[:3].upper())
    category = feed_cfg["category"]
    priority = feed_cfg.get("priority", 2)

    try:
        raw_bytes = fetch_url(url, timeout=15)
        xml_text = raw_bytes.decode("utf-8", errors="replace").strip()
        # Một số RSS có ký tự BOM hoặc khoảng trắng trước <?xml
        xml_start = xml_text.find("<")
        if xml_start > 0:
            xml_text = xml_text[xml_start:]
        root = ET.fromstring(xml_text.encode("utf-8"))
    except Exception as exc:
        print(f"[Cảnh báo] Không đọc được nguồn {source} ({url}): {exc}", file=sys.stderr)
        return []

    items = root.findall(".//item")
    articles = []
    for item in items[:max_items]:
        title = clean_html(item.findtext("title") or "")
        link = (item.findtext("link") or "").strip()
        raw_desc = item.findtext("description") or ""
        desc = clean_html(raw_desc)
        pub_raw = item.findtext("pubDate") or ""

        if not title or not link:
            continue

        # Bỏ hậu tố "- Báo Công an nhân dân..." từ Google News RSS nếu có
        title = re.sub(r"\s*-\s*(Báo Công an nhân dân|CAND).*$", "", title, flags=re.IGNORECASE).strip()

        pub_dt = parse_pub_date(pub_raw)
        img = extract_image(item, raw_desc)

        if len(desc) > 280:
            desc = desc[:277].rstrip() + "..."

        articles.append(
            {
                "id": "",
                "title": title,
                "summary": desc if desc else title,
                "bullets": [],
                "link": link,
                "source": source,
                "short": short,
                "category": category,
                "priority": priority,
                "image": img,
                "published_at": pub_dt.isoformat(),
                "published_label": pub_dt.strftime("%H:%M %d/%m/%Y"),
                "related_sources": [],
            }
        )
    return articles


def deduplicate_and_rank(articles: list, max_total: int) -> list:
    """Gộp tin trùng từ nhiều báo và sắp xếp theo thời gian mới nhất."""
    # Sắp xếp mới nhất trước, cùng thời gian thì ưu tiên nguồn priority nhỏ hơn (Báo Chính phủ, Nhân Dân...)
    articles.sort(key=lambda a: (a["published_at"], -a["priority"]), reverse=True)

    seen_links = set()
    merged = []

    for art in articles:
        norm_link = art["link"].split("?")[0].rstrip("/")
        if norm_link in seen_links:
            continue

        duplicate_of = None
        for existing in merged:
            if is_similar_title(art["title"], existing["title"]):
                duplicate_of = existing
                break

        if duplicate_of is not None:
            # Gắn thêm nguồn liên quan nếu khác tờ báo
            existing_sources = {duplicate_of["source"]} | {r["source"] for r in duplicate_of["related_sources"]}
            if art["source"] not in existing_sources and len(duplicate_of["related_sources"]) < 3:
                duplicate_of["related_sources"].append(
                    {"source": art["source"], "link": art["link"]}
                )
            continue

        seen_links.add(norm_link)
        merged.append(art)

    # Cân bằng bài viết giữa 3 chuyên mục để không chuyên mục nào bị trống
    by_cat = {"chinh-tri": [], "xa-hoi": [], "phap-luat": []}
    for art in merged:
        by_cat.setdefault(art["category"], []).append(art)

    per_cat_limit = max(12, max_total // 3)
    selected = []
    for cat in ("chinh-tri", "xa-hoi", "phap-luat"):
        selected.extend(by_cat.get(cat, [])[:per_cat_limit])

    selected.sort(key=lambda a: a["published_at"], reverse=True)
    selected = selected[:max_total]

    for idx, art in enumerate(selected, start=1):
        art["id"] = f"art-{idx:03d}"

    return selected


def summarize_with_gemini(articles: list) -> dict:
    """
    Gọi Gemini API (nếu có GEMINI_API_KEY) để tạo:
    - Tổng quan điểm tin hôm nay (trung lập, khách quan, bám sát nguồn)
    - 5 tin tiêu biểu nổi bật
    - Gạch đầu dòng tóm tắt cho top 15 bài
    """
    api_key = os.environ.get("GEMINI_API_KEY", "").strip()
    if not api_key or not articles:
        return {}

    top_articles = articles[:15]
    compact_input = [
        {
            "id": a["id"],
            "category": a["category"],
            "source": a["source"],
            "title": a["title"],
            "summary": a["summary"],
        }
        for a in top_articles
    ]

    prompt = (
        "Bạn là biên tập viên điểm tin trung lập, khách quan.\n"
        "Dựa DUY NHẤT vào danh sách tin tức từ báo chí chính thống Việt Nam dưới đây, "
        "không suy diễn hay thêm thông tin ngoài nguồn, hãy trả về ĐÚNG 1 JSON hợp lệ theo mẫu:\n"
        "{\n"
        '  "daily_overview": "Đoạn tổng quan ngắn gọn 2 câu về bức tranh thời sự chính trị - xã hội hôm nay",\n'
        '  "highlight_ids": ["art-001", "art-002", "art-003", "art-004", "art-005"],\n'
        '  "bullets_by_id": {\n'
        '    "art-001": ["Ý chính 1 ngắn gọn", "Ý chính 2 ngắn gọn"]\n'
        "  }\n"
        "}\n\n"
        "Danh sách bài viết:\n"
        + json.dumps(compact_input, ensure_ascii=False)
    )

    endpoint = (
        "https://generativelanguage.googleapis.com/v1beta/models/"
        f"gemini-2.5-flash:generateContent?key={urllib.parse.quote(api_key)}"
    )
    payload = {
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": {
            "temperature": 0.2,
            "responseMimeType": "application/json",
        },
    }

    req = urllib.request.Request(
        endpoint,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json", "User-Agent": USER_AGENT},
        method="POST",
    )

    try:
        ctx = ssl.create_default_context()
        with urllib.request.urlopen(req, timeout=30, context=ctx) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        text = data["candidates"][0]["content"]["parts"][0]["text"]
        parsed = json.loads(text)
        print("[OK] Đã tạo tóm tắt bằng Gemini AI.")
        return parsed
    except Exception as exc:
        print(f"[Cảnh báo] Bỏ qua Gemini AI (dùng chế độ tóm tắt RSS gốc): {exc}", file=sys.stderr)
        return {}


def build_digest(config: dict, articles: list, ai_result: dict) -> dict:
    now = datetime.datetime.now(VN_TZ)
    by_id = {a["id"]: a for a in articles}

    # Gắn gạch đầu dòng từ AI (nếu có)
    bullets_by_id = ai_result.get("bullets_by_id", {}) if isinstance(ai_result, dict) else {}
    for art_id, bullets in bullets_by_id.items():
        if art_id in by_id and isinstance(bullets, list):
            by_id[art_id]["bullets"] = [str(b).strip() for b in bullets if str(b).strip()][:3]

    # Chọn 5 tin nổi bật (ưu tiên kết quả AI, fallback chọn đều các chuyên mục)
    highlight_ids = ai_result.get("highlight_ids", []) if isinstance(ai_result, dict) else []
    highlights = [by_id[i] for i in highlight_ids if i in by_id][:5]

    if len(highlights) < 5:
        picked = {h["id"] for h in highlights}
        for cat in ("chinh-tri", "xa-hoi", "phap-luat"):
            for a in articles:
                if a["category"] == cat and a["id"] not in picked:
                    highlights.append(a)
                    picked.add(a["id"])
                    break
        for a in articles:
            if len(highlights) >= 5:
                break
            if a["id"] not in picked:
                highlights.append(a)
                picked.add(a["id"])

    counts = {
        "total": len(articles),
        "chinh-tri": sum(1 for a in articles if a["category"] == "chinh-tri"),
        "xa-hoi": sum(1 for a in articles if a["category"] == "xa-hoi"),
        "phap-luat": sum(1 for a in articles if a["category"] == "phap-luat"),
    }
    active_sources = sorted({a["source"] for a in articles})

    daily_overview = ""
    if isinstance(ai_result, dict) and ai_result.get("daily_overview"):
        daily_overview = str(ai_result["daily_overview"]).strip()
    else:
        daily_overview = (
            f"Cập nhật tự động {counts['total']} tin tức mới nhất từ {len(active_sources)} cơ quan báo chí chính thống "
            f"gồm {counts['chinh-tri']} tin Chính trị – Chính sách, {counts['xa-hoi']} tin Xã hội – Dân sinh "
            f"và {counts['phap-luat']} tin Pháp luật – An ninh."
        )

    return {
        "site_title": config.get("site_title", "Điểm Tin Việt Nam"),
        "date": now.strftime("%Y-%m-%d"),
        "date_label": now.strftime("%d/%m/%Y"),
        "updated_at": now.isoformat(),
        "updated_label": now.strftime("%H:%M ngày %d/%m/%Y (GMT+7)"),
        "ai_enabled": bool(ai_result),
        "daily_overview": daily_overview,
        "counts": counts,
        "sources": active_sources,
        "categories": config.get("categories", []),
        "highlights": [
            {
                "id": h["id"],
                "title": h["title"],
                "summary": h["summary"],
                "category": h["category"],
                "source": h["source"],
                "link": h["link"],
                "published_label": h["published_label"],
            }
            for h in highlights
        ],
        "articles": articles,
    }


def save_outputs(digest: dict) -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    ARCHIVE_DIR.mkdir(parents=True, exist_ok=True)

    json_str = json.dumps(digest, ensure_ascii=False, indent=2)

    # 1. File JSON chính cho bản deploy online (GitHub Pages / Netlify)
    (DATA_DIR / "latest.json").write_text(json_str, encoding="utf-8")

    # 2. File JS nhúng sẵn giúp mở offline index.html trực tiếp không bị lỗi CORS
    js_str = "window.__VN_DIGEST_DATA__ = " + json_str + ";\n"
    (DATA_DIR / "latest.js").write_text(js_str, encoding="utf-8")

    # 3. Lưu kho theo ngày
    archive_file = ARCHIVE_DIR / f"{digest['date']}.json"
    archive_file.write_text(json_str, encoding="utf-8")

    # 4. Cập nhật mục lục các ngày lưu trữ (giữ tối đa 60 ngày)
    dates = sorted([p.stem for p in ARCHIVE_DIR.glob("*.json")], reverse=True)[:60]
    (DATA_DIR / "archive_index.json").write_text(
        json.dumps({"dates": dates}, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    print(f"[OK] Đã lưu {digest['counts']['total']} bài viết vào data/latest.json và data/archive/{digest['date']}.json")


def send_telegram_notification(digest: dict) -> None:
    """Gửi bản tin tóm tắt tự động về Telegram nếu đã cấu hình BOT_TOKEN & CHAT_ID."""
    bot_token = os.environ.get("TELEGRAM_BOT_TOKEN", "").strip()
    chat_id = os.environ.get("TELEGRAM_CHAT_ID", "").strip()
    site_url = os.environ.get("SITE_URL", "").strip()

    if not bot_token or not chat_id:
        print("[Thông tin] Chưa cấu hình TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID — bỏ qua gửi Telegram.")
        return

    lines = [
        f"📰 <b>ĐIỂM TIN VIỆT NAM — {html.escape(digest['date_label'])}</b>",
        f"🕒 Cập nhật: {html.escape(digest['updated_label'])}",
        "",
        html.escape(digest["daily_overview"]),
        "",
        "🔥 <b>5 TIN NỔI BẬT HÔM NAY:</b>",
    ]

    for idx, item in enumerate(digest.get("highlights", [])[:5], start=1):
        safe_title = html.escape(item["title"])
        safe_src = html.escape(item["source"])
        safe_link = html.escape(item["link"], quote=True)
        lines.append(f'{idx}. <a href="{safe_link}">{safe_title}</a> <i>({safe_src})</i>')

    if site_url:
        lines.append("")
        lines.append(f'👉 <a href="{html.escape(site_url, quote=True)}">Mở trang web đọc đầy đủ &amp; nghe bản tin</a>')

    message_text = "\n".join(lines)
    api_url = f"https://api.telegram.org/bot{bot_token}/sendMessage"
    payload = {
        "chat_id": chat_id,
        "text": message_text,
        "parse_mode": "HTML",
        "disable_web_page_preview": True,
    }

    req = urllib.request.Request(
        api_url,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )

    try:
        ctx = ssl.create_default_context()
        with urllib.request.urlopen(req, timeout=15, context=ctx) as resp:
            if resp.status == 200:
                print("[OK] Đã gửi thông báo điểm tin qua Telegram!")
    except Exception as exc:
        print(f"[Cảnh báo] Lỗi gửi Telegram: {exc}", file=sys.stderr)


def main() -> int:
    config = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
    max_per_feed = int(config.get("max_items_per_feed", 8))
    max_total = int(config.get("max_total_items", 54))

    all_articles = []
    for feed in config.get("feeds", []):
        items = fetch_rss_feed(feed, max_per_feed)
        print(f"  + {feed['source']} ({feed['category']}): {len(items)} tin")
        all_articles.extend(items)

    if not all_articles:
        print("[Lỗi] Không thu thập được bài viết nào.", file=sys.stderr)
        return 1

    ranked = deduplicate_and_rank(all_articles, max_total)
    ai_result = summarize_with_gemini(ranked)
    digest = build_digest(config, ranked, ai_result)
    save_outputs(digest)
    send_telegram_notification(digest)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
