"""Settings from the environment and the fixed addresses of the unit's Google files."""
from __future__ import annotations

import os
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
STATIC = ROOT / "static"

GOOGLE_CLIENT_ID = os.environ.get("GOOGLE_CLIENT_ID", "")
SESSION_SECRET = os.environ.get("SESSION_SECRET", "")
COOKIE_SECURE = os.environ.get("COOKIE_SECURE", "1") == "1"
DB_PATH = os.environ.get("DB_PATH", str(ROOT / "data" / "cockpit.db"))
CACHE_SECONDS = int(os.environ.get("CACHE_SECONDS", "300"))
DEV_LOGIN = os.environ.get("DEV_LOGIN") == "1"
FORUM_ACCOUNT = bool(os.environ.get("FORUM_USER") and os.environ.get("FORUM_PASSWORD"))

# the 4IB vehicle list (which vehicle each position of a company drives) and the RLC presets, both Google Docs
VEHICLE_DOC = os.environ.get("VEHICLE_DOC", "1hR_FzcRtCEHDEwMqbnLI0dXo_dDfQ-fnsL3wSMKi5WA")
PRESETS_DOC = os.environ.get("PRESETS_DOC", "1mQXzCMVT3P5k_FKcMgrLK-TJd7bZLdGtR03osHJ59AA")

# Sheets read through the server: (spreadsheet id, tab gid). Only the ORBAT is public.
SHEETS: dict[str, tuple[str, str]] = {
    "orbat": ("1ALQxRZgGtflI0tm2lSOu5JJpt8fazxEu-Of3Q0TRANk", "1323797389"),
    "ua": ("13GOwG_tfkFuXcJt1tMu4f8RNaGRAvTpKhBbYcAqGZzA", "290771582"),
    "roster": ("1GRENwxiY7DC5fLbue12XAeLsa_wsnKCOy3vvGzcY_Ok", "1766701879"),
    "logi": ("17yeIDGcKKAs13syNLe6sg5K-bp4pAMTe-urv2u-vutk", "0"),
    "reinsert": ("1UoaMaeLbR8tPd2YKGLoAhHnZkDz2YAPpcvuES6SK5xY", "234200102"),
    "receipt": ("17yeIDGcKKAs13syNLe6sg5K-bp4pAMTe-urv2u-vutk", "739710028"),
    "limits": ("17yeIDGcKKAs13syNLe6sg5K-bp4pAMTe-urv2u-vutk", "1903594608"),
    "fillin": ("14LvYdQBTecAh_Gs2LRRQoQU78-PHooocRrLKSZ6YALw", "1763742951"),
}
PUBLIC_SHEETS = {"orbat"}
# Colours from a sheet's legend the page needs: name -> (tab title, legend label). Unit Attendance: a cell painted
# "New Members/Excused" (turquoise) is a night that does not count for that member (e.g. joined the unit after it)
SHEET_MARKS: dict[str, tuple[str, str]] = {"ua": ("JAC", "New Members/Excused")}

# Google Forms the cockpit fills in for a member: field ids per value
FORMS = {
    "fill": {
        "url": "https://docs.google.com/forms/d/e/1FAIpQLSfXKIxywpt97-TY4RPfiEkRkHPpJabPV4M0RmwbuXVIiL7Ifg/formResponse",
        "text": {"name": "1876135253"}, "date": {"date": "1326947495"},
        "choice": {"from": "293136886", "at": "913791023"},
        "sheet": "fillin",
    },
    "casualty": {
        "url": "https://docs.google.com/forms/d/e/1FAIpQLSdHsV35pUvlcA_JDBtQF_2Med0P3qi8ufe6f15LLgDjmTbneQ/formResponse",
        "text": {"reinserts": "1253510634", "extracted": "2053816079"}, "date": {"date": "1126736519"},
        "choice": {"day": "372906925", "call": "532773424"},
        "sheet": "reinsert",
    },
}
FORM_CHOICES = {
    "fill": {
        "from": ["1 Platoon", "2 Platoon", "3 Platoon", "4 Platoon", "5 Platoon", "6 Platoon", "7 Platoon", "1 Troop", "9 Platoon",
                 "JAC", "3 MED", "12 MI", "Coy HQ/BGHQ", "ARC 1/ELOA"],
        "at": ["1 Platoon", "2 Platoon", "3 Platoon", "4 Platoon", "5 Platoon", "6 Platoon", "7 Platoon", "1 Troop", "9 Platoon",
               "JAC", "3 MED", "Coy HQ/BGHQ", "J2 (32 MI)", "12 MI"],
    },
    "casualty": {"day": ["Saturday", "Sunday", "Wednesday"], "call": ["Vortex 1-1", "Vortex 1-2"]},
}
