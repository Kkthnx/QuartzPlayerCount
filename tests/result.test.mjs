import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseResult, normaliseSamples } from '../frontend/result.ts';
import { appIdFromPath } from '../frontend/logic.ts';

test('success parses count and samples', () => {
	const r = parseResult('{"count":42,"samples":[{"n":40,"t":100},{"n":42,"t":400}]}');
	assert.equal(r.count, 42);
	assert.equal(r.error, null);
	assert.deepEqual(r.samples, [{ n: 40, t: 100 }, { n: 42, t: 400 }]);
});

test('zero is a count, not a failure', () => {
	assert.equal(parseResult('{"count":0,"samples":{}}').count, 0);
});

test('an empty samples object from the backend becomes an empty array', () => {
	assert.deepEqual(parseResult('{"count":5,"samples":{}}').samples, []);
	assert.deepEqual(normaliseSamples({}), []);
	assert.deepEqual(normaliseSamples(undefined), []);
});

test('failure keeps the error and any samples', () => {
	const r = parseResult('{"error":"http 503","samples":[{"n":1,"t":2}]}');
	assert.equal(r.count, null);
	assert.equal(r.error, 'http 503');
	assert.equal(r.samples.length, 1);
});

test('garbage is a bad response', () => {
	for (const bad of ['', 'not json', '[]', 'null', '{"count":-1}', '{"count":1.5}', '{"count":"7"}', '{}', 5, null, undefined]) {
		const r = parseResult(bad);
		assert.equal(r.count, null, String(bad));
		assert.equal(r.error, 'bad response', String(bad));
	}
});

test('bad sample entries are dropped', () => {
	assert.deepEqual(normaliseSamples([{ n: 1, t: 2 }, null, { n: 'x', t: 3 }, { n: 4 }, 7, { n: 5, t: 6 }]), [
		{ n: 1, t: 2 },
		{ n: 5, t: 6 },
	]);
});

test('appIdFromPath reads game page routes only', () => {
	assert.equal(appIdFromPath('/library/app/730'), 730);
	assert.equal(appIdFromPath('/library/app/730/achievements'), 730);
	assert.equal(appIdFromPath('/library/home'), null);
	assert.equal(appIdFromPath('/library/app/'), null);
	assert.equal(appIdFromPath('/library/app/abc'), null);
	assert.equal(appIdFromPath('/library/app/0'), null);
	assert.equal(appIdFromPath('/library/app/3000000000'), null);
	assert.equal(appIdFromPath('/library/app/12345678901'), null);
	assert.equal(appIdFromPath('/browser/'), null);
	assert.equal(appIdFromPath(undefined), null);
});
