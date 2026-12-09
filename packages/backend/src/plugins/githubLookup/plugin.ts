import {
  coreServices,
  createBackendPlugin,
  HttpAuthService,
} from '@backstage/backend-plugin-api';
import { InputError } from '@backstage/errors';
import express, { Request } from 'express';
import Router from 'express-promise-router';
import { githubLookupStoreRef, GithubLookupStore, RESOURCES, Resource } from './store';

async function requireUser(httpAuth: HttpAuthService, req: Request) {
  const { principal } = await httpAuth.credentials(req, { allow: ['user'] });
  return principal.userEntityRef;
}

function requireOrg(store: GithubLookupStore, org: unknown) {
  if (typeof org !== 'string' || !store.orgs.includes(org)) {
    throw new InputError('Unknown org');
  }
  return org;
}

export function createRouter(store: GithubLookupStore, httpAuth: HttpAuthService) {
  const router = Router();
  router.use(express.json({ limit: '1kb' }));

  router.get('/orgs', async (req, res) => {
    await requireUser(httpAuth, req);
    res.json({ items: store.orgs, syncedAt: null });
  });

  router.get('/:resource', async (req, res) => {
    await requireUser(httpAuth, req);
    const resource = req.params.resource as Resource;
    if (!RESOURCES.includes(resource)) {
      throw new InputError('Unknown resource');
    }
    res.json(store.list(requireOrg(store, req.query.org), resource));
  });

  router.post('/reload', async (req, res) => {
    const user = await requireUser(httpAuth, req);
    res.json(await store.reload(requireOrg(store, req.body?.org), user));
  });

  return router;
}

export const githubLookupPlugin = createBackendPlugin({
  pluginId: 'github-lookup',
  register(env) {
    env.registerInit({
      deps: {
        store: githubLookupStoreRef,
        httpRouter: coreServices.httpRouter,
        httpAuth: coreServices.httpAuth,
        scheduler: coreServices.scheduler,
      },
      async init({ store, httpRouter, httpAuth, scheduler }) {
        await scheduler.scheduleTask({
          id: 'github-lookup-sync',
          frequency: { hours: 6 },
          timeout: { minutes: 15 },
          scope: 'local',
          fn: () => store.syncAll(),
        });
        httpRouter.use(createRouter(store, httpAuth));
      },
    });
  },
});
