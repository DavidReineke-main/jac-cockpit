from server import db
from server.access import (acting_roles, can_edit, only_acting, pos_ranks, roles_for, split_rank, staffing_problems, who_keys)
from conftest import ORBAT


def rows(uid):
    return [p for p in ORBAT if p["uid"] == uid]


def scopes(uid):
    return {r["scope"] for r in roles_for(rows(uid))}


def test_roles_from_the_orbat():
    assert scopes("1") == {"all"}
    assert scopes("2") == {"fl:18C"}
    assert scopes("3") == {"fl:18C"}
    assert scopes("4") == {"crew:18B"}
    assert scopes("6") == {"sq:No. 662"}
    assert scopes("7") == {"night:662"}
    assert scopes("8") == {"night:ALIC"}
    assert scopes("9") == {"self"}


def test_staffing_and_settings_follow_the_post():
    ic = roles_for(rows("2"))
    assert can_edit(ic, "staffing", "2026-12-16|18C")
    assert not can_edit(ic, "staffing", "2026-12-13|18B")
    assert can_edit(ic, "setting", "duty|18C")
    assert not can_edit(ic, "setting", "posranks|18")
    assert not can_edit(ic, "cycle", "cycle")
    assert can_edit(roles_for(rows("1")), "cycle", "cycle")
    gunner = roles_for(rows("7"))
    assert can_edit(gunner, "staffing", "2026-12-12|662") and not can_edit(gunner, "staffing", "2026-12-12|ALIC")


def test_crew_sends_casualty_only_when_given_the_part():
    crew = roles_for(rows("4"))
    assert not can_edit(crew, "check", "casualty")
    db.add_entry("setting", "duty|18B", {"casualty": "Crew"}, "x")
    assert can_edit(crew, "check", "casualty")
    assert not can_edit(crew, "check", "2026-12-13")


def test_night_ic_acts_for_that_night_only():
    from datetime import date
    today = date.today().isoformat()
    db.add_entry("staffing", f"{today}|18C", {"ic": "SAcr. T. Dustan", "crews": []}, "2")
    acting = roles_for(rows("5")) + acting_roles(rows("5"))
    assert {r["scope"] for r in acting} >= {f"act:18C:{today}"}
    assert can_edit(acting, "check", today) and can_edit(acting, "check", "receipt")
    assert not can_edit(acting, "check", "1999-01-01")
    assert not can_edit(acting, "staffing", f"{today}|18C")
    assert only_acting(acting, "fill")


def test_names_with_and_without_rank():
    assert split_rank("AS2. L. Noble") == ("AS2", "L. Noble")
    assert split_rank("L. Noble") == ("", "L. Noble")
    assert who_keys("A/SAcr. L. Noble") == {"asacrlnoble", "lnoble"}


def test_positions_by_rank():
    assert "Pilot" in pos_ranks("18C")
    bad = staffing_problems("2026-12-16|18C", {"crews": [{"slots": [{"role": "Pilot", "who": "T. Dustan"}]}]}, ORBAT)
    assert bad == ["T. Dustan (SAcr) may not be Pilot"]
    # a rank typed for the night counts, names outside the ORBAT pass
    assert staffing_problems("2026-12-16|18C", {"crews": [{"slots": [{"role": "Pilot", "who": "Fg Off. T. Dustan"}]}]}, ORBAT) == []
    assert staffing_problems("2026-12-16|18C", {"crews": [{"slots": [{"role": "Pilot", "who": "X. Nobody"}]}]}, ORBAT) == []
