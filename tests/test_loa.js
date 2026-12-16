/* node tests/test_loa.js: reading the dates out of LOA posts */
'use strict';
const assert = require('assert');
const { loaRanges, loaCovers } = require('../static/js/loa.js');

const P = '2026-12-14'; // posted Monday 14 Dec 2026
const r = t => loaRanges(t, P);
const covers = (t, d) => loaCovers(r(t), d);

assert.deepStrictEqual(r('LOA - Flt Lt Smith - 16/12'), [['2026-12-16', '2026-12-16']]);
assert.deepStrictEqual(r('LOA 16.12.2026'), [['2026-12-16', '2026-12-16']]);
assert.deepStrictEqual(r('Away 19th December'), [['2026-12-19', '2026-12-19']]);
assert.deepStrictEqual(r('LOA Dec 20th'), [['2026-12-20', '2026-12-20']]);
assert.deepStrictEqual(r('LOA 16/12 - 23/12'), [['2026-12-16', '2026-12-23']]);
assert.deepStrictEqual(r('Away 19th to 27th December, family'), [['2026-12-19', '2026-12-27']]);
assert.deepStrictEqual(r('LOA 28 Dec - 3 Jan'), [['2026-12-28', '2027-01-03']]);
assert.deepStrictEqual(r('Can\'t make Wednesday, work'), [['2026-12-16', '2026-12-16']]);
assert.deepStrictEqual(r('LOA tonight'), [['2026-12-14', '2026-12-14']]);
assert.deepStrictEqual(r('LOA tomorrow'), [['2026-12-15', '2026-12-15']]);
assert.deepStrictEqual(r('Saturday 19th December LOA'), [['2026-12-19', '2026-12-19']]);
assert.deepStrictEqual(r('LOA until 20/12'), [['2026-12-14', '2026-12-20']]);
assert.deepStrictEqual(r('Back on 20/12'), [['2026-12-14', '2026-12-19']]);
assert.deepStrictEqual(r('LOA until further notice'), [['2026-12-14', null]]);
assert.deepStrictEqual(r('LOA, step off is 19.00Z'), []);
assert.deepStrictEqual(r('LOA'), []);
assert.ok(covers('LOA 16/12 - 23/12', '2026-12-20'));
assert.ok(!covers('LOA 16/12 - 23/12', '2026-12-27'));
assert.ok(covers('LOA until further notice', '2027-02-01'));
// year turn: posted in late December, a date in early January is next year
assert.deepStrictEqual(loaRanges('LOA 3/1', '2026-12-28'), [['2027-01-03', '2027-01-03']]);
console.log('loa: ok');
