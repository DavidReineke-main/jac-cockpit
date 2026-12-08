import json
from pathlib import Path

import pytest

from server import loadout as L
from server import sheet as S

RIFLEMAN = (Path(__file__).parent / "rifleman.json").read_text()


def test_tab_slots_units_and_lines():
    rows = [
        ["", "", "", "", "", "", "📋 Copy for ACE", "", "", "", "📋 Copy for ACE", ""],
        ["", "", "", "", "", "", "Infantry Platoon", "", "", "", "", "Company Sergeant Major"],
        ["", "", "", "", "", "", "Platoon Sergeant", "", "", "", "Husky Logi", ""],
        ["", "IMPORTANT INFORMATION", "", "", "", "", "3x NLAW", "", "", "", "3x NLAW", ""],
        ["", "- read this", "", "", "", "", "2x M67 Fragmentation Grenade", "", "", "", "1 x Toolkit", ""],
        ["", "", "", "", "", "", "", "", "", "", "", ""],
    ]
    t = S.parse_tab(rows, "1", "A/B Coy Stores", "stores")
    assert [(s["unit"], s["role"], s["col"], s["first_row"]) for s in t["slots"]] == [
        ("Infantry Platoon", "Platoon Sergeant", "G", 4), ("Company Sergeant Major", "Husky Logi", "K", 4)]
    assert t["slots"][1]["lines"][1] == {"raw": "1 x Toolkit", "qty": 1, "label": "Toolkit"}
    assert t["info"][0] == ["IMPORTANT INFORMATION", ""]


def test_master_classes():
    rows = [["EQUIPMENT", "", "", "Classes"], ["Weapons", "L85A3", "0", "UK3CB_BAF_L85A3, UK3CB_BAF_L85A3_Grippod_T"]]
    m = S.parse_master(rows)
    assert m["uk3cb_baf_l85a3_grippod_t"]["label"] == "L85A3"


def test_items_of_export():
    lo, raw = L.parse_export(RIFLEMAN)
    assert isinstance(raw, list) and len(raw) == 2
    items = {i["c"]: i for i in L.items_of(lo)}
    assert items["UK3CB_BAF_556_30Rnd"]["n"] == 6 and items["UK3CB_BAF_556_30Rnd"]["kind"] == "magazine"
    assert items["UK3CB_BAF_L85A3_Grippod_T"]["kind"] == "weapon"
    assert items["UK3CB_BAF_B_Bergen_MTP_Rifleman_L_A"]["kind"] == "backpack"
    assert "" not in items


def test_bad_export():
    with pytest.raises(L.BadInput):
        L.parse_export("hello")


def test_lines_follow_sheet_order_and_choose():
    items = [{"c": "a", "n": 2}, {"c": "earplugs", "n": 1}, {"c": "b", "n": 1}]
    names = {"a": "Mag", "b": "L85A3", "earplugs": "Earplugs"}
    current = [{"label": "L85A3", "qty": 1}, {"label": "Choose: Earplugs or Electronic Hearing Protection", "qty": 1}, {"label": "Mag", "qty": 4}]
    lines = L.lines_from(items, names.get, current)
    assert [(x["qty"], x["label"]) for x in lines] == [(1, "L85A3"), (1, "Choose: Earplugs or Electronic Hearing Protection"), (2, "Mag")]
    d = L.diff_lines(current, lines)
    assert d == [{"kind": "chg", "label": "Mag", "qty": 2, "was": 4}]


def test_stores_inputs():
    assert L.parse_stores("RLC-presets!^Chinook!A!2!B!3") == [{"c": "A", "n": 2, "kind": "cargo"}, {"c": "B", "n": 3, "kind": "cargo"}]
    assert [(i["c"], i["n"]) for i in L.parse_stores("A, 2\n3x B\nC")] == [("A", 2), ("B", 3), ("C", 1)]
    with pytest.raises(L.BadInput):
        L.parse_stores("RLC-presets!^One!A!1!^Two!B!1")


def test_rlc_and_sqf():
    items = [{"c": "SmokeShellGreen", "n": 20}]
    assert L.rlc_presets([("Chinook", items), ("Chinook", items)]) == "RLC-presets!^Chinook!SmokeShellGreen!20!^Chinook 2!SmokeShellGreen!20"
    assert '["SmokeShellGreen", 20]' in L.stores_sqf("Chinook", items)
    assert L.diff_items([{"c": "A", "n": 1}], [{"c": "a", "n": 2}, {"c": "B", "n": 1}]) == [
        {"kind": "chg", "c": "a", "n": 2, "was": 1}, {"kind": "add", "c": "B", "n": 1}]
