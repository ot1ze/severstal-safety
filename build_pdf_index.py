# -*- coding: utf-8 -*-
"""
Генератор компактного текстового индекса по всем 15 PDF-инструкциям ИОТ.

Что делает скрипт:
  1. Читает текстовый слой каждого PDF из папки media/docs/.
  2. Чистит мусорные переносы строк, колонтитулы и дубликаты (особенно между
     инструкциями разных разрядов одной профессии, где общие разделы совпадают).
  3. Разбивает страницы на смысловые фрагменты (~750 символов) с привязкой к
     конкретному документу и номеру страницы.
  4. Сохраняет 6 лёгких JSON-файлов (по одному на профессию) в js/data/pdf-index/.

Запуск (если обновили PDF-инструкции):
  python build_pdf_index.py
"""

import hashlib
import json
import os
import re
from pathlib import Path
from pypdf import PdfReader

ROOT = Path(__file__).resolve().parent
OUT_DIR = ROOT / "js" / "data" / "pdf-index"

# Привязка официальных PDF-документов к каждой из 6 профессий портала
PROFESSION_DOCS = {
    "belaz": [
        ("ИОТ-141-09-23 Водитель БелАЗ", "media/docs/belaz_main.pdf"),
        ("Изменение №1 к ИОТ БелАЗ", "media/docs/belaz_chg1.pdf"),
        ("Изменение №2 к ИОТ БелАЗ", "media/docs/belaz_chg2.pdf"),
        ("Изменение №3 к ИОТ БелАЗ", "media/docs/belaz_chg3.pdf"),
        ("Изменение №4 к ИОТ БелАЗ", "media/docs/belaz_chg4.pdf"),
        ("Изменение №5 к ИОТ БелАЗ", "media/docs/belaz_chg5.pdf"),
    ],
    "blast_furnace": [
        ("ИОТ 33-01-24 Горновой доменной печи", "media/docs/blast_furnace.pdf"),
    ],
    "electrician": [
        ("ИОТ 123-76-3-4-5-6-25 Электромонтёр 3–6 р.", "media/docs/electrician_3_6r.pdf"),
    ],
    "mechanic": [
        ("ИОТ-114-48-02-26 Слесарь-ремонтник ГПМ 4–6 р.", "media/docs/mechanic_4_6r.pdf"),
    ],
    "roller": [
        ("ИОТ 17.4.12-23 Вальцовщик ПГА 6 р.", "media/docs/roller_6r.pdf"),
        ("ИОТ 17.4.11-23 Вальцовщик ПГА 5 р.", "media/docs/roller_5r.pdf"),
        ("ИОТ 17.4.10-23 Вальцовщик ПГА 4 р.", "media/docs/roller_4r.pdf"),
    ],
    "steelmaker": [
        ("ИОТ 107-2-02-25 Сталевар конвертера 8 р.", "media/docs/steelmaker_8r.pdf"),
        ("ИОТ-107-2-042-25 Подручный сталевара 7 р.", "media/docs/steelmaker_podruch_7r.pdf"),
        ("ИОТ-107-2-041-25 Подручный сталевара 6 р.", "media/docs/steelmaker_podruch_6r.pdf"),
    ],
}

# Регулярные выражения для очистки типовых колонтитулов из заводских PDF
HEADER_LINE_RE = re.compile(
    r"^(?:Стр\.?\s*\d+\s*(?:из|/)\s*\d+|Страница\s+\d+.*|Лист\s+\d+.*|\d+\s*)$",
    re.IGNORECASE,
)


def clean_page_text(raw: str) -> str:
    if not raw:
        return ""
    lines = []
    for line in raw.splitlines():
        s = line.strip()
        if not s or HEADER_LINE_RE.match(s):
            continue
        lines.append(s)
    text = "\n".join(lines)
    # Склеиваем переносы слов через дефис на конце строки
    text = re.sub(r"([а-яёa-z])-\n([а-яёa-z])", r"\1\2", text, flags=re.IGNORECASE)
    # Превращаем одиночные переносы строк в пробелы, сохраняя разрывы перед пунктами вроде "2.3.1."
    text = re.sub(r"\n(?!(?:\d+\.){1,3}\s)", " ", text)
    text = re.sub(r"[ \t]{2,}", " ", text)
    text = re.sub(r"\n{2,}", "\n", text)
    return text.strip()


def split_into_chunks(text: str, max_len: int = 820, min_len: int = 120):
    """Разбивает текст одной страницы на аккуратные смысловые фрагменты."""
    if not text:
        return []
    if len(text) <= max_len:
        return [text] if len(text) >= 40 else []

    # Сначала режем по границам пронумерованных пунктов или предложений
    parts = re.split(r"(?<=[.!?])\s+|\n+", text)
    chunks = []
    buf = ""
    for part in parts:
        part = part.strip()
        if not part:
            continue
        if len(buf) + len(part) + 1 <= max_len:
            buf = f"{buf} {part}".strip() if buf else part
        else:
            if len(buf) >= min_len:
                chunks.append(buf)
                buf = part
            elif buf:
                buf = f"{buf} {part}"
                if len(buf) > max_len * 1.35:
                    chunks.append(buf[:max_len].strip())
                    buf = buf[max_len:].strip()
            else:
                # Очень длинное предложение без точек
                for i in range(0, len(part), max_len):
                    piece = part[i : i + max_len].strip()
                    if len(piece) >= 40:
                        chunks.append(piece)
                buf = ""
    if buf and len(buf) >= 40:
        if chunks and len(buf) < min_len and len(chunks[-1]) + len(buf) <= max_len + 180:
            chunks[-1] = f"{chunks[-1]} {buf}"
        else:
            chunks.append(buf)
    return chunks


def dedup_key(chunk_text: str) -> str:
    """Нормализованный хеш текста для отсечения одинаковых абзацев из разных разрядов."""
    norm = re.sub(r"[^а-яёa-z0-9]+", "", chunk_text.lower())
    return hashlib.md5(norm.encode("utf-8")).hexdigest()


def build_all():
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    total_chunks = 0
    total_deduped = 0
    total_bytes = 0

    for prof_id, doc_list in PROFESSION_DOCS.items():
        docs_meta = []
        chunks_out = []
        seen_hashes = set()

        for doc_idx, (title, rel_file) in enumerate(doc_list):
            pdf_path = ROOT / rel_file
            if not pdf_path.exists():
                print(f"[WARN] Файл не найден: {pdf_path}")
                continue
            docs_meta.append({"t": title, "f": rel_file})
            reader = PdfReader(str(pdf_path))

            for page_num, page in enumerate(reader.pages, start=1):
                raw = page.extract_text() or ""
                cleaned = clean_page_text(raw)
                for chunk in split_into_chunks(cleaned):
                    h = dedup_key(chunk)
                    if h in seen_hashes:
                        total_deduped += 1
                        continue
                    seen_hashes.add(h)
                    # Компактный формат: [индекс_документа, номер_страницы, текст]
                    chunks_out.append([len(docs_meta) - 1, page_num, chunk])

        out_path = OUT_DIR / f"{prof_id}.json"
        payload = {"docs": docs_meta, "chunks": chunks_out}
        # ensure_ascii=False сохраняет кириллицу компактно (2 байта вместо 6 \uXXXX)
        serialized = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
        out_path.write_text(serialized, encoding="utf-8")

        size_kb = out_path.stat().st_size / 1024
        total_bytes += out_path.stat().st_size
        total_chunks += len(chunks_out)
        print(
            f"[OK] {prof_id:14s}: docs={len(docs_meta)} chunks={len(chunks_out):4d} size={size_kb:6.1f} KB"
        )

    print("-" * 64)
    print(
        f"Готово! Всего фрагментов: {total_chunks} (убрано дублей: {total_deduped}), "
        f"общий вес: {total_bytes / 1024:.1f} KB ({total_bytes / (1024 * 1024):.2f} MB)"
    )


if __name__ == "__main__":
    build_all()
