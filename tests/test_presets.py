from server.presets import guess_col, parse_rlc, preset_id


def test_parse_rlc():
    assert parse_rlc("RLC-presets!^Chinook!ACE_fieldDressing!20!^Empty!") == [
        {"name": "Chinook", "items": [["ACE_fieldDressing", 20]]}, {"name": "Empty", "items": []}]


def test_preset_ids_are_unique():
    taken = set()
    assert [preset_id(n, taken) for n in ("A/B Coy", "A/B Coy", "")] == ["a-b-coy", "a-b-coy-2", "preset"]


def test_guess_col():
    cols = [("1|0|A/B Coy / Platoon Sgt", "A/B Coy Stores Platoon Sgt"), ("2|0|JAC / Chinook", "JAC & 3 MED STORES Chinook")]
    assert guess_col("A/B COY PLT SGT", cols) == "1|0|A/B Coy / Platoon Sgt"
    assert guess_col("Chinook", cols) == "2|0|JAC / Chinook"
    assert guess_col("Something else", cols) is None
