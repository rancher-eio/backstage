import { GithubLookupStore, OrgData, RELOAD_COOLDOWN_MS } from './store';
import { createLookupCheckAction } from './action';

const data: OrgData = {
  repos: ['org', 'Rancher'],
  teams: ['eio'],
  members: ['Alice', 'bob'],
};

function setup(orgs = ['rancher']) {
  let now = 1_000_000;
  const fetchOrg = jest.fn(async (_org: string) => data);
  const store = new GithubLookupStore(
    orgs,
    fetchOrg,
    { info: jest.fn(), error: jest.fn() } as any,
    () => now,
  );
  return { store, fetchOrg, advance: (ms: number) => (now += ms) };
}

describe('GithubLookupStore', () => {
  it('lists nothing before the first sync', () => {
    const { store } = setup();
    expect(store.list('rancher', 'teams')).toEqual({ items: [], syncedAt: null });
    expect(store.check('rancher', 'teams', ['eio'])).toBeUndefined();
  });

  it('checks names case-insensitively and returns the canonical case', async () => {
    const { store } = setup();
    await store.syncAll();
    expect(store.check('rancher', 'members', ['alice', 'BOB', 'carol'])).toEqual({
      found: ['Alice', 'bob'],
      unknown: ['carol'],
    });
  });

  it('merges concurrent syncs into one GitHub fetch', async () => {
    const { store, fetchOrg } = setup();
    await Promise.all([store.syncOrg('rancher'), store.syncOrg('rancher')]);
    expect(fetchOrg).toHaveBeenCalledTimes(1);
  });

  it('keeps the last snapshot when a sync fails', async () => {
    const { store, fetchOrg } = setup();
    await store.syncAll();
    fetchOrg.mockRejectedValueOnce(new Error('boom'));
    await store.syncAll();
    expect(store.list('rancher', 'teams').items).toEqual(['eio']);
  });

  it('syncs the other orgs when one fails', async () => {
    const { store, fetchOrg } = setup(['rancher', 'harvester']);
    fetchOrg.mockRejectedValueOnce(new Error('boom'));
    await store.syncAll();
    expect(store.list('rancher', 'teams').syncedAt).toBeNull();
    expect(store.list('harvester', 'teams').items).toEqual(['eio']);
  });

  it('frees the cooldown when a reload fails', async () => {
    const { store, fetchOrg } = setup();
    fetchOrg.mockRejectedValueOnce(new Error('boom'));
    await expect(store.reload('rancher', 'user:default/a')).rejects.toThrow('boom');
    expect((await store.reload('rancher', 'user:default/a')).reloaded).toBe(true);
  });

  it('only reloads once per cooldown', async () => {
    const { store, fetchOrg, advance } = setup();
    expect(await store.reload('rancher', 'user:default/a')).toEqual({
      reloaded: true,
      retryAfterSeconds: 0,
    });
    advance(60_000);
    expect(await store.reload('rancher', 'user:default/b')).toEqual({
      reloaded: false,
      retryAfterSeconds: RELOAD_COOLDOWN_MS / 1000 - 60,
    });
    advance(RELOAD_COOLDOWN_MS);
    expect((await store.reload('rancher', 'user:default/b')).reloaded).toBe(true);
    expect(fetchOrg).toHaveBeenCalledTimes(2);
  });
});

describe('github:lookup:check', () => {
  function context(input: Record<string, unknown>) {
    const output = jest.fn();
    const ctx = { input, output, logger: { warn: jest.fn() } } as any;
    return { ctx, output };
  }

  it('outputs canonical names and no warnings when everything exists', async () => {
    const { store } = setup();
    await store.syncAll();
    const { ctx, output } = context({
      org: 'rancher',
      members: ['alice', 'Alice'],
      teams: ['eio'],
    });
    await createLookupCheckAction(store).handler(ctx);
    expect(output).toHaveBeenCalledWith('members', ['Alice']);
    expect(output).toHaveBeenCalledWith('teams', ['eio']);
    expect(output).toHaveBeenCalledWith('repos', []);
    expect(output).toHaveBeenCalledWith('warnings', []);
  });

  it('warns about unknown names but keeps them', async () => {
    const { store } = setup();
    await store.syncAll();
    const { ctx, output } = context({
      org: 'rancher',
      members: ['carol'],
      repos: ['nope'],
    });
    await createLookupCheckAction(store).handler(ctx);
    expect(output).toHaveBeenCalledWith('members', ['carol']);
    expect(output).toHaveBeenCalledWith('repos', ['nope']);
    expect(output).toHaveBeenCalledWith('warnings', [
      "carol isn't a member of rancher. Check the username, or ask EIO to add them.",
      'rancher has no repository called nope.',
    ]);
  });

  it.each(['rancher', 'evil'])('passes names through when %s has no data', async org => {
    const { store } = setup();
    const { ctx, output } = context({ org, teams: ['eio'] });
    await createLookupCheckAction(store).handler(ctx);
    expect(output).toHaveBeenCalledWith('teams', ['eio']);
    expect(output).toHaveBeenCalledWith('warnings', [
      `The GitHub lookup has no data for ${org}, so nothing was checked.`,
    ]);
  });
});
