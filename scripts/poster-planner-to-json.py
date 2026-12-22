"""Turns the poster planner workbook into data/poster-planner.json.gz for the
daily AI poster (poster-ai.js).

    python scripts/poster-planner-to-json.py Vellora_Poster_Planner_2027.xlsx

Reads the sheets "Settings", "Daily Prompts" (10 options for every date) and
"Extra Posters" (10 options for dates with a second occasion). Needs openpyxl.
For a new year's planner, run it again and deploy; dates the planner does not
cover use the same day and month from it.
"""
import datetime
import gzip
import json
import os
import sys

import openpyxl

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data", "poster-planner.json.gz")


def day(value):
    if isinstance(value, (datetime.datetime, datetime.date)):
        return value.strftime("%Y-%m-%d")
    return str(value)[:10]


def table(sheet):
    data = list(sheet.iter_rows(values_only=True))
    head = [str(cell or "").strip() for cell in data[3]]
    for row in data[4:]:
        if row and row[0] is not None:
            yield dict(zip(head, row))


def main(path):
    book = openpyxl.load_workbook(path, read_only=True, data_only=True)
    settings = {}
    for row in book["Settings"].iter_rows(min_row=5, values_only=True):
        if row and row[0] and row[1] is not None:
            settings[str(row[0]).strip()] = str(row[1]).strip()
    items = []
    for name, extra in (("Daily Prompts", 0), ("Extra Posters", 1)):
        for row in table(book[name]):
            items.append({
                "date": day(row["Date"]),
                "extra": extra,
                "option": int(row["Option (1-10)"]),
                "theme": str(row.get("Month theme") or ""),
                "category": str(row.get("Category") or ""),
                "occasion": str(row.get("Occasion / topic") or ""),
                "headline": str(row.get("Headline") or ""),
                "visual": str(row.get("Visual idea") or ""),
                "style": str(row.get("Style and layout") or ""),
                "small": str(row.get("Small text") or ""),
                "language": str(row.get("Poster language") or "English"),
                "caption": str(row.get("Caption for WhatsApp and Instagram") or ""),
            })
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with gzip.open(OUT, "wt", encoding="utf-8") as out:
        json.dump({"settings": settings, "items": items}, out, ensure_ascii=False, separators=(",", ":"))
    dates = sorted({item["date"] for item in items})
    print(f"{len(items)} prompts for {len(dates)} dates ({dates[0]} to {dates[-1]}) -> {os.path.normpath(OUT)}")


if __name__ == "__main__":
    main(sys.argv[1])
