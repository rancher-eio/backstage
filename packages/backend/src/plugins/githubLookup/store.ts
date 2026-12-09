import {
  coreServices,
  createServiceFactory,
  createServiceRef,
  LoggerService,
} from '@backstage/backend-plugin-api';
import {
  DefaultGithubCredentialsProvider,
  ScmIntegrations,
} from '@backstage/integration';
import { Octokit } from '@octokit/rest';

export const RESOURCES = ['repos', 'teams', 'members'] as const;
export type Resource = (typeof RESOURCES)[number];

export type OrgData = Record<Resource, string[]>;
type Snapshot = OrgData & { syncedAt: string };

export const RELOAD_COOLDOWN_MS = 15 * 60 * 1000;

export class GithubLookupStore {
  private readonly snapshots = new Map<string, Snapshot>();
  private readonly inflight = new Map<string, Promise<void>>();
  private readonly lastReload = new Map<string, number>();

  constructor(
    readonly orgs: string[],
    private readonly fetchOrg: (org: string) => Promise<OrgData>,
    private readonly logger: LoggerService,
    private readonly now: () => number = Date.now,
  ) {}

  async syncAll() {
    await Promise.all(
      this.orgs.map(org =>
        this.syncOrg(org).catch(error =>
          this.logger.error(`GitHub lookup sync failed for ${org}`, error),
        ),
      ),
    );
  }

  syncOrg(org: string): Promise<void> {
    const running = this.inflight.get(org);
    if (running) {
      return running;
    }
    const sync = this.fetchOrg(org)
      .then(data => {
        this.snapshots.set(org, {
          ...data,
          syncedAt: new Date(this.now()).toISOString(),
        });
        this.logger.info(
          `GitHub lookup synced ${org}: ${data.repos.length} repos, ${data.teams.length} teams, ${data.members.length} members`,
        );
      })
      .finally(() => this.inflight.delete(org));
    this.inflight.set(org, sync);
    return sync;
  }

  async reload(org: string, user: string) {
    const last = this.lastReload.get(org) ?? 0;
    const wait = last + RELOAD_COOLDOWN_MS - this.now();
    if (wait > 0) {
      return { reloaded: false, retryAfterSeconds: Math.ceil(wait / 1000) };
    }
    this.lastReload.set(org, this.now());
    this.logger.info(`GitHub lookup reload of ${org} requested by ${user}`);
    try {
      await this.syncOrg(org);
    } catch (error) {
      this.lastReload.delete(org);
      throw error;
    }
    return { reloaded: true, retryAfterSeconds: 0 };
  }

  list(org: string, resource: Resource) {
    const snapshot = this.snapshots.get(org);
    return {
      items: snapshot?.[resource] ?? [],
      syncedAt: snapshot?.syncedAt ?? null,
    };
  }

  check(org: string, resource: Resource, names: string[]) {
    const snapshot = this.snapshots.get(org);
    if (!snapshot) {
      return undefined;
    }
    const known = new Map(snapshot[resource].map(n => [n.toLowerCase(), n]));
    const found: string[] = [];
    const unknown: string[] = [];
    for (const name of names) {
      const canonical = known.get(name.toLowerCase());
      if (canonical) {
        found.push(canonical);
      } else {
        unknown.push(name);
      }
    }
    return { found, unknown };
  }
}

function byName(a: string, b: string) {
  return a.localeCompare(b, 'en', { sensitivity: 'base' });
}

export function createGithubFetcher(
  integrations: ScmIntegrations,
): (org: string) => Promise<OrgData> {
  const credentials =
    DefaultGithubCredentialsProvider.fromIntegrations(integrations);
  const host = integrations.github.byHost('github.com')?.config;

  return async org => {
    const { token } = await credentials.getCredentials({
      url: `https://github.com/${org}`,
    });
    const octokit = new Octokit({
      auth: token,
      baseUrl: host?.apiBaseUrl,
      request: { timeout: 30_000 },
    });
    const list = <T>(route: string) =>
      octokit.paginate(route, { org, per_page: 100 }) as Promise<T[]>;
    const [repos, teams, members] = await Promise.all([
      list<{ name: string }>('GET /orgs/{org}/repos'),
      list<{ slug: string; privacy?: string }>('GET /orgs/{org}/teams'),
      list<{ login: string }>('GET /orgs/{org}/members'),
    ]);

    return {
      repos: repos.map(r => r.name).sort(byName),
      teams: teams
        .filter(t => t.privacy !== 'secret')
        .map(t => t.slug)
        .sort(byName),
      members: members.map(m => m.login).sort(byName),
    };
  };
}

export const githubLookupStoreRef = createServiceRef<GithubLookupStore>({
  id: 'github-lookup.store',
  scope: 'root',
  defaultFactory: async service =>
    createServiceFactory({
      service,
      deps: {
        config: coreServices.rootConfig,
        logger: coreServices.rootLogger,
      },
      factory({ config, logger }) {
        return new GithubLookupStore(
          config.getStringArray('githubLookup.orgs'),
          createGithubFetcher(ScmIntegrations.fromConfig(config)),
          logger.child({ plugin: 'github-lookup' }),
        );
      },
    }),
});
