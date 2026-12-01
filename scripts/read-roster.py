#!/usr/bin/env python3
"""
Turn the college roster spreadsheet into the local JSON the loader reads.

    python scripts/read-roster.py [xlsx] [json]

Defaults to `student_list_with_gender_and_email.xlsx` -> `supabase/roster.local.json`.

Both the spreadsheet and the JSON are gitignored: they contain real student
addresses and genders, and this repository is public. Only this script (which
describes the *rules*) is committed.

Rules applied to the sheet's "Predicted Gender" column:
  Likely Male    -> boy
  Likely Female  -> girl
  Uncertain      -> the owner confirmed 026, 110 and 112 are boys; every other
                    uncertain row is a girl.
"""
import json
import sys

import openpyxl

SRC = sys.argv[1] if len(sys.argv) > 1 else "student_list_with_gender_and_email.xlsx"
DEST = sys.argv[2] if len(sys.argv) > 2 else "supabase/roster.local.json"

BOY_UNCERTAIN = {"026", "110", "112"}

# Rolls the owner confirmed outside the sheet. 000 exists and is female.
EXTRA = {"25cs000@rmkec.ac.in": "girl"}


def roll_of(email: str):
    local, _, domain = email.partition("@")
    if domain != "rmkec.ac.in" or not local.startswith("25cs") or len(local) != 7:
        return None
    return local[4:] if local[4:].isdigit() else None


def main() -> int:
    wb = openpyxl.load_workbook(SRC, data_only=True)
    ws = wb["Student List"]
    rows = list(ws.iter_rows(values_only=True))
    header_idx = next(
        (i for i, r in enumerate(rows) if r and str(r[0]).strip() == "Student ID"), None
    )
    if header_idx is None:
        print("could not find the 'Student ID' header", file=sys.stderr)
        return 1

    headers = [str(c).strip() if c is not None else "" for c in rows[header_idx]]
    col = {h: i for i, h in enumerate(headers)}

    roster, skipped = {}, []
    for r in rows[header_idx + 1:]:
        if not r or all(c is None for c in r):
            continue
        email = str(r[col["Email Address"]] or "").strip().lower()
        roll = roll_of(email)
        if roll is None:
            if email:
                skipped.append(email)
            continue

        predicted = str(r[col["Predicted Gender"]] or "").strip()
        if predicted == "Likely Male":
            gender = "boy"
        elif predicted == "Likely Female":
            gender = "girl"
        elif predicted == "Uncertain":
            gender = "boy" if roll in BOY_UNCERTAIN else "girl"
        else:
            skipped.append(f"{email} ({predicted})")
            continue

        roster[email] = gender

    roster.update(EXTRA)

    out = [{"email": email, "gender": gender} for email, gender in sorted(roster.items())]
    with open(DEST, "w", encoding="utf-8") as f:
        json.dump(out, f, indent=1)

    boys = sum(1 for r in out if r["gender"] == "boy")
    girls = len(out) - boys
    print(f"read {len(rows)} sheet rows -> {len(out)} students ({boys} boys, {girls} girls)")
    print(f"wrote {DEST}")
    if skipped:
        print(f"skipped {len(skipped)}: {', '.join(skipped[:10])}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
