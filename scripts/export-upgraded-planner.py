"""Writes a copy of the poster planner workbook with the upgraded design
details (poster-guide.js) as six extra columns on "Daily Prompts" and
"Extra Posters", so they can be read and edited row by row:

    python scripts/export-upgraded-planner.py Planner.xlsx Planner_upgraded.xlsx

Columns: Square layout, Drawing guidance, Colours, Decorations, Mood and
lighting, Second text, and the month's marketing: Admission tag, Admission
year, Marketing line. poster-planner-to-json.py reads them back; a value
typed there wins over poster-guide.js. The "Final prompt (send this to AI)"
and caption formulas are rewritten for the Instagram square brief using these
columns, and the Settings rows for the poster size, logo, city and classes
are updated.
Open and save the copy in Excel once so its formulas are calculated. Needs
openpyxl and node.
"""
import copy
import datetime
import json
import os
import subprocess
import sys

import openpyxl
from openpyxl.styles import Alignment

HERE = os.path.dirname(os.path.abspath(__file__))
COLUMNS = [
    ("Square layout", "composition"),
    ("Drawing guidance", "rendering"),
    ("Colours", "palette"),
    ("Decorations", "decorations"),
    ("Mood and lighting", "mood"),
    ("Second text", "secondText"),
    ("Admission tag", "admissionTag"),
    ("Admission year", "admissionYear"),
    ("Marketing line", "marketingLine"),
]
HEADER_ROW = 4
CAPTION = "Caption for WhatsApp and Instagram"
SETTINGS = {
    "Poster size": "1080 x 1080 pixels, 1:1 square (Instagram)",
    "Logo method": "The server adds the school logo exactly as supplied, on a white tile in the upper-right corner",
}
# Filled only while the Settings cell still holds a [PLACEHOLDER].
PLACEHOLDERS = {
    "City": "Pune",
    "Classes offered": "Daycare, Playgroup, Nursery, Junior KG and Senior KG",
}


def final_prompt(r, col):
    """The "Final prompt (send this to AI)" formula for row r, following the
    Instagram brief and the upgraded columns. col maps a header to its letter."""
    G, H, I, J, K, L = (f"{col[name]}{r}" for name in ("Occasion / topic", "Headline", "Visual idea", "Style and layout", "Small text", "Poster language"))
    P, R, S, T, U = (f"{col[name]}{r}" for name in ("Square layout", "Colours", "Decorations", "Mood and lighting", "Second text"))
    TAG, YEAR, LINE = (f"{col[name]}{r}" for name in ("Admission tag", "Admission year", "Marketing line"))
    return (
        '="Create a vibrant, eye-catching Instagram square poster ("&PosterSize&") for "&SchoolName&", a preschool in "&SchoolCity&". It is an admissions advertisement for the school that also celebrates the day."'
        '&" Use the attached school logo exactly as supplied (do not redraw, distort or change its mascot, colours, lettering or proportions), placed prominently in the upper-right corner."'
        f'&" First line at the top left: """&{TAG}&""" (on two lines if it is long); directly below it: """&{YEAR}&""". Both large, bold and attractive, placed directly on the background with no board, banner, ribbon, patch, box or container behind them. They must end well before the logo (never under or touching it), and no plant, object or decoration may overlap any text: keep the area around every text clear."'
        f'&IF(ISNUMBER(SEARCH("dignified",{T}))," As this is a day of remembrance, show the admission tag, the year and the marketing line smaller and in calm colours.","")'
        f'&" Occasion: "&{G}&". Main heading: """&{H}&""". Under it, smaller: "&{U}&IF({K}="",""," (context: "&{K}&")")&"."'
        f'&" Just above the footer, an inviting marketing line: """&{LINE}&"""."'
        f'&" Main scene: "&{I}&". Art style: "&LEFT({J},FIND(";",{J}&";")-1)&". Layout below the admission lines: "&{P}&"."'
        f'&" Colours: "&{R}&", with "&SchoolColours&" accents. Decorations: "&{S}&". Mood and lighting: "&{T}&"."'
        f'&IF({L}="English",""," Write the main heading and the smaller text in natural, correctly spelled "&{L}&" in Devanagari script, keeping the meaning; the admission tag, year, marketing line and footer stay in English.")'
        '&" Slim footer: ""Call / WhatsApp "&SchoolPhone&"""."'
        '&" Premium advertising-poster quality: professional lighting, realistic details, bright and child-friendly, strong contrast, clear hierarchy, every text inside the safe margins, not overcrowded."'
        '&" Indian setting; any people shown are friendly fictional characters. Correct spelling, each text shown once, no other text, logos or watermarks."'
    )


def year_formula(date):
    """The admissions year from the row's date, as poster-guide.js works it
    out: the session of this year's April, next year's in December."""
    start = f"YEAR({date})+IF(MONTH({date})=12,1,0)"
    return f'={start}&"–"&RIGHT({start}+1,2)'


def caption(r, col, extra):
    """The caption formula for row r: the planner's, with the month's admission
    tag, year and marketing line (the same text poster-ai.js captionFor builds)."""
    H, K, TAG, YEAR, LINE = (f"{col[name]}{r}" for name in ("Headline", "Small text", "Admission tag", "Admission year", "Marketing line"))
    greeting = "Warm wishes to every family." if extra else "Visit us and see the school with your child."
    return (
        f'={H}&CHAR(10)&IF({K}="","",{K}&CHAR(10))&{TAG}&" "&{YEAR}&": "&{LINE}&CHAR(10)'
        f'&"{greeting}"&CHAR(10)&SchoolName&", "&SchoolCity&CHAR(10)'
        '&"Classes: "&SchoolClasses&CHAR(10)&"Call or WhatsApp: "&SchoolPhone'
    )


def day(value):
    if isinstance(value, (datetime.datetime, datetime.date)):
        return value.strftime("%Y-%m-%d")
    return str(value)[:10]


def main(source, target):
    upgrades = json.loads(subprocess.run(
        ["node", os.path.join(HERE, "planner-upgrades.js")], check=True, capture_output=True, text=True, encoding="utf-8"
    ).stdout)
    by_key = {(row["date"], row["extra"], row["option"]): row for row in upgrades}

    book = openpyxl.load_workbook(source)
    filled = 0
    for name, extra in (("Daily Prompts", 0), ("Extra Posters", 1)):
        sheet = book[name]
        head = {str(cell.value or "").strip(): cell.column for cell in sheet[HEADER_ROW]}
        date_col, option_col = head["Date"], head["Option (1-10)"]
        last = max(head.values())
        model = sheet.cell(row=HEADER_ROW, column=last)
        for offset, (title, _key) in enumerate(COLUMNS, start=1):
            column = head.get(title) or last + offset
            cell = sheet.cell(row=HEADER_ROW, column=column, value=title)
            cell.font, cell.fill, cell.border, cell.alignment = (copy.copy(model.font), copy.copy(model.fill), copy.copy(model.border), copy.copy(model.alignment))
            sheet.column_dimensions[openpyxl.utils.get_column_letter(column)].width = 46
            head[title] = column
        for row in range(HEADER_ROW + 1, sheet.max_row + 1):
            date = sheet.cell(row=row, column=date_col).value
            option = sheet.cell(row=row, column=option_col).value
            if date is None or option is None:
                continue
            upgrade = by_key.get((day(date), extra, int(option)))
            if not upgrade:
                continue
            letters = {title: openpyxl.utils.get_column_letter(column) for title, column in head.items()}
            for title, key in COLUMNS:
                value = year_formula(f"{letters['Date']}{row}") if key == "admissionYear" else upgrade[key]
                cell = sheet.cell(row=row, column=head[title], value=value)
                cell.alignment = Alignment(wrap_text=True, vertical="top")
            if "Final prompt (send this to AI)" in head:
                sheet.cell(row=row, column=head["Final prompt (send this to AI)"], value=final_prompt(row, letters))
            if CAPTION in head:
                sheet.cell(row=row, column=head[CAPTION], value=caption(row, letters, extra))
            filled += 1

    settings = book["Settings"]
    for row in settings.iter_rows(min_row=5):
        label = str(row[0].value or "").strip()
        if label in SETTINGS:
            row[1].value = SETTINGS[label]
        elif label in PLACEHOLDERS and str(row[1].value or "").strip().startswith("["):
            row[1].value = PLACEHOLDERS[label]

    book.save(target)
    print(f"{filled} rows upgraded of {len(upgrades)} -> {target}")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
