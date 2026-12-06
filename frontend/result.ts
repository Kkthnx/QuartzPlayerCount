// Turns the JSON string returned by the backend into a safe shape. Pure, so
// node can test it without the host.

import type { Sample } from './logic';

export type Parsed = { count: number | null; samples: Sample[]; error: string | null };

// The backend encodes an empty Lua table as {} rather than [], so anything
// that is not a real array counts as no samples. Bad entries are dropped.
export function normaliseSamples(raw: unknown): Sample[] {
	if (!Array.isArray(raw)) return [];
	const out: Sample[] = [];
	for (const s of raw) {
		if (s && typeof s === 'object' && Number.isFinite((s as Sample).t) && Number.isFinite((s as Sample).n)) {
			out.push({ t: (s as Sample).t, n: (s as Sample).n });
		}
	}
	return out;
}

export function parseResult(raw: unknown): Parsed {
	let data: unknown = raw;
	if (typeof raw === 'string') {
		try {
			data = JSON.parse(raw);
		} catch {
			return { count: null, samples: [], error: 'bad response' };
		}
	}
	if (!data || typeof data !== 'object') return { count: null, samples: [], error: 'bad response' };
	const d = data as { count?: unknown; samples?: unknown; error?: unknown };
	const samples = normaliseSamples(d.samples);
	if (typeof d.error === 'string') return { count: null, samples, error: d.error };
	if (typeof d.count !== 'number' || !Number.isInteger(d.count) || d.count < 0) {
		return { count: null, samples, error: 'bad response' };
	}
	return { count: d.count, samples, error: null };
}
