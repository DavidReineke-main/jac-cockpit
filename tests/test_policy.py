import pytest
from fastapi import HTTPException

from server import db
from server.access import roles_for
from server.policy import can_set_policy, clean_policy, may_preview, policy_for
from conftest import ORBAT


def roles(uid):
    return roles_for([p for p in ORBAT if p["uid"] == uid])


def test_only_higher_posts_set_rules():
    assert can_set_policy(roles("1"), "self")
    assert can_set_policy(roles("2"), "self:18C")
    assert not can_set_policy(roles("2"), "self:18B")
    assert not can_set_policy(roles("2"), "fl:18C")
    assert not can_set_policy(roles("1"), "fl:XX")
    assert may_preview(roles("2"), "self", {"18C"}) and not may_preview(roles("2"), "sq", set())


def test_clean_policy_keeps_only_known_things():
    p = clean_policy({"deny": ["receipt", "nuke"], "hide": ["loa", "x"], "note": " hi ",
                      "tasks": [{"id": "T 1!", "title": "Do it", "url": "javascript:x", "every": "daily"}]})
    assert p["deny"] == ["receipt"] and p["hide"] == ["loa"] and p["note"] == "hi"
    assert p["tasks"] == [{"id": "t1", "title": "Do it", "note": "", "integration": "", "url": "", "every": "week", "required": False}]
    with pytest.raises(HTTPException):
        clean_policy({"integrations": [{"kind": "form", "url": "https://evil.example/form"}]})


def test_rules_merge_tier_then_unit():
    db.add_entry("policy", "self", {"deny": ["receipt"], "note": "all"}, "1")
    db.add_entry("policy", "self:18C", {"deny": ["staffing"], "hide": ["loa"]}, "2")
    p = policy_for({"self"}, {"18C"})
    assert p["deny"] == ["receipt", "staffing"] and p["hide"] == ["loa"] and p["note"] == "all"
