// An in-memory stand-in for the Devvit server SDK, with Redis WATCH
// semantics, for the Tournament checks. Nothing reaches Reddit.
import { build } from 'rolldown';

export async function loadTournament(out) {
  const state = {
    name: 'alice',
    context: { postId: 't3_tour', subredditName: 'test', postData: {} },
    values: new Map(),
    hashes: new Map(),
    boards: new Map(),
    versions: new Map(),
    comments: [],
  };
  globalThis.tournamentTest = state;
  await build({
    input: {
      api: 'src/server/routes/tournament.ts',
      core: 'src/server/core/tournament.ts',
      match: 'src/shared/tournament.ts',
      erase: 'src/server/core/privacyData.ts',
    },
    platform: 'node',
    output: { dir: out, format: 'esm', entryFileNames: '[name].mjs' },
    plugins: [
      {
        name: 'mock-sdk',
        resolveId(id) {
          if (id === '@devvit/web/server') return '\0mock-sdk';
        },
        load(id) {
          if (id !== '\0mock-sdk') return;
          return `
const s = globalThis.tournamentTest;
const bump = (k) => s.versions.set(k, (s.versions.get(k) ?? 0) + 1);
const map = (all, k) => all.get(k) ?? all.set(k, new Map()).get(k);
export const context = s.context;
export const redis = {
  get: async (k) => s.values.get(k),
  set: async (k, v) => { s.values.set(k, v); bump(k); },
  del: async (...keys) => { for (const k of keys) { s.values.delete(k); s.hashes.delete(k); s.boards.delete(k); bump(k); } },
  expire: async () => {},
  hGet: async (k, f) => s.hashes.get(k)?.get(f),
  hGetAll: async (k) => Object.fromEntries(s.hashes.get(k) ?? []),
  hSet: async (k, fields) => { for (const [f, v] of Object.entries(fields)) map(s.hashes, k).set(f, v); bump(k); },
  hDel: async (k, fields) => { for (const f of fields) s.hashes.get(k)?.delete(f); bump(k); },
  zAdd: async (k, v) => { map(s.boards, k).set(v.member, v.score); bump(k); },
  zRem: async (k, members) => { for (const m of members) s.boards.get(k)?.delete(m); bump(k); },
  zRemRangeByScore: async (k, min, max) => { let n = 0; for (const [member, score] of s.boards.get(k) ?? []) if (score >= min && score <= max) { s.boards.get(k).delete(member); n++; } bump(k); return n; },
  zCard: async (k) => s.boards.get(k)?.size ?? 0,
  zRange: async (k) => [...(s.boards.get(k) ?? [])].map(([member, score]) => ({ member, score })),
  watch: async (...keys) => {
    const seen = keys.map((k) => s.versions.get(k) ?? 0);
    const ops = [];
    const tx = {
      multi: async () => {},
      unwatch: async () => {},
      discard: async () => { ops.length = 0; },
      exec: async () => {
        if (keys.some((k, i) => (s.versions.get(k) ?? 0) !== seen[i])) return [];
        for (const op of ops) await op();
        return ops.map(() => 'OK');
      },
    };
    for (const name of ['set', 'del', 'expire', 'hSet', 'zAdd'])
      tx[name] = async (...args) => { ops.push(() => redis[name](...args)); };
    return tx;
  },
};
export const reddit = {
  getCurrentUsername: async () => s.name,
  submitComment: async (input) => { if (s.commentError) throw Error('Reddit unavailable'); s.comments.push(input); return { id: 't1_winner' }; },
};
`;
        },
      },
    ],
  });
  const load = (name) =>
    import(new URL(`../${out}/${name}.mjs`, import.meta.url));
  return {
    state,
    api: (await load('api')).tournamentApi,
    core: await load('core'),
    match: await load('match'),
    erase: await load('erase'),
  };
}
