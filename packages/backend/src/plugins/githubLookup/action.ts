import { createBackendModule } from '@backstage/backend-plugin-api';
import {
  createTemplateAction,
  scaffolderActionsExtensionPoint,
} from '@backstage/plugin-scaffolder-node';
import { githubLookupStoreRef, GithubLookupStore, Resource } from './store';

const MESSAGES: Record<Resource, (name: string, org: string) => string> = {
  members: (name, org) =>
    `${name} isn't a member of ${org}. Check the username, or ask EIO to add them.`,
  teams: (name, org) => `${org} has no team called ${name}.`,
  repos: (name, org) => `${org} has no repository called ${name}.`,
};

export function createLookupCheckAction(store: GithubLookupStore) {
  return createTemplateAction({
    id: 'github:lookup:check',
    description:
      'Warns about members, teams and repositories that the GitHub lookup does not know. Never fails the task.',
    schema: {
      input: {
        org: z => z.string().describe('GitHub organization'),
        members: z =>
          z.array(z.string()).optional().describe('Usernames to check'),
        teams: z =>
          z.array(z.string()).optional().describe('Team slugs to check'),
        repos: z =>
          z.array(z.string()).optional().describe('Repository names to check'),
      },
      output: {
        members: z => z.array(z.string()),
        teams: z => z.array(z.string()),
        repos: z => z.array(z.string()),
        warnings: z => z.array(z.string()),
      },
    },
    async handler(ctx) {
      const { org } = ctx.input;
      const synced =
        store.orgs.includes(org) && store.list(org, 'repos').syncedAt !== null;
      const warnings = synced
        ? []
        : [`The GitHub lookup has no data for ${org}, so nothing was checked.`];
      for (const resource of ['members', 'teams', 'repos'] as const) {
        const names = (ctx.input[resource] ?? []).filter(Boolean);
        if (!synced) {
          ctx.output(resource, [...new Set(names)]);
          continue;
        }
        const { found, unknown } = store.check(org, resource, names)!;
        warnings.push(...unknown.map(n => MESSAGES[resource](n, org)));
        ctx.output(resource, [...new Set([...found, ...unknown])]);
      }
      for (const warning of warnings) {
        ctx.logger.warn(warning);
      }
      ctx.output('warnings', warnings);
    },
  });
}

export const scaffolderModuleGithubLookup = createBackendModule({
  pluginId: 'scaffolder',
  moduleId: 'github-lookup',
  register(env) {
    env.registerInit({
      deps: {
        scaffolder: scaffolderActionsExtensionPoint,
        store: githubLookupStoreRef,
      },
      async init({ scaffolder, store }) {
        scaffolder.addActions(createLookupCheckAction(store));
      },
    });
  },
});
