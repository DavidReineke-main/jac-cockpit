/*
    CEFO Hub — CSM crate.

    The crate offers every CEFO role as an ACE interaction: "CEFO loadouts › <tab> › <unit> › <role>".
    The loadouts come from the CEFO Hub's public feed, so the crate never needs a new mission build.

    Mission (init.sqf or the crate's init field), on every machine:
        [this, "https://cefo.212-132-114-220.sslip.io/public/crate.sqf"] execVM "cefo_crate.sqf";

    Where the data comes from:
      1. With a URL extension on the server: define CEFO_fnc_fetch before this script runs, taking the URL and
         returning the text (for example a wrapper around your extension's callExtension). The server fetches at
         mission start and every 10 minutes, and shares the result with everyone.
      2. Without one: an admin opens the link above in a browser, copies all of it, and runs in the debug console
         (Server Exec):
             CEFO_crateData = <paste here>; publicVariable "CEFO_crateData";
         The crate shows the new loadouts at the next interaction.

    Data format: [[tab, unit, role, key, loadout], …] (getUnitLoadout arrays). parseSimpleArray reads it.
*/
params [["_crate", objNull, [objNull]], ["_url", "", [""]]];
if (isNull _crate) exitWith {};

if (isServer && {_url != ""} && {!isNil "CEFO_fnc_fetch"}) then {
    [_url] spawn {
        params ["_url"];
        while {true} do {
            private _text = [_url] call CEFO_fnc_fetch;
            if (_text isEqualType "" && {_text select [0, 1] == "["}) then {
                private _data = parseSimpleArray _text;
                if (_data isEqualType [] && {!(_data isEqualTo [])}) then {
                    CEFO_crateData = _data;
                    publicVariable "CEFO_crateData";
                };
            };
            sleep 600;
        };
    };
};

if (!hasInterface) exitWith {};

private _take = {
    params ["_target", "_player", "_params"];
    _params params ["_role", "_loadout"];
    if (!isNil "CBA_fnc_setLoadout") then {[_player, _loadout] call CBA_fnc_setLoadout} else {_player setUnitLoadout _loadout};
    hint format ["CEFO loadout: %1", _role];
};

// the children are built when the menu opens, so new data shows without re-adding anything
CEFO_fnc_crateChildren = {
    params ["_target", "_player", "_params"];
    _params params ["_level", "_path", "_take"];
    private _data = missionNamespace getVariable ["CEFO_crateData", []];
    private _out = [];
    private _seen = [];
    {
        _x params ["_tab", "_unit", "_role", "_key", "_loadout"];
        private _here = [_tab, _unit] select [0, _level];
        if (_here isEqualTo _path) then {
            if (_level < 2) then {
                private _name = [_tab, _unit] select _level;
                if !(_name in _seen) then {
                    _seen pushBack _name;
                    private _a = [format ["cefo_%1_%2", _level, count _seen], _name, "", {}, {true}, CEFO_fnc_crateChildren,
                        [_level + 1, _path + [_name], _take]] call ace_interact_menu_fnc_createAction;
                    _out pushBack [_a, [], _target];
                };
            } else {
                private _a = [format ["cefo_r_%1", _forEachIndex], _role, "", _take, {true}, {}, [_role, _loadout]] call ace_interact_menu_fnc_createAction;
                _out pushBack [_a, [], _target];
            };
        };
    } forEach _data;
    _out
};

private _root = ["cefo_root", "CEFO loadouts", "", {}, {!((missionNamespace getVariable ["CEFO_crateData", []]) isEqualTo [])},
    CEFO_fnc_crateChildren, [0, [], _take]] call ace_interact_menu_fnc_createAction;
[_crate, 0, ["ACE_MainActions"], _root] call ace_interact_menu_fnc_addActionToObject;
