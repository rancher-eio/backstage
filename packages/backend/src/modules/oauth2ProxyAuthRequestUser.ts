import { createBackendModule } from '@backstage/backend-plugin-api';
import {
  SignInResolver,
  authProvidersExtensionPoint,
  commonSignInResolvers,
  createProxyAuthProviderFactory,
  createSignInResolverFactory,
} from '@backstage/plugin-auth-node';
import {
  OAuth2ProxyResult,
  oauth2ProxyAuthenticator,
} from '@backstage/plugin-auth-backend-module-oauth2-proxy-provider';

/**
 * Signs the user in from `x-auth-request-user`.
 *
 * The upstream module's own resolvers read `x-forwarded-user`, which never
 * reaches us: oauth2-proxy only sets that when it proxies traffic itself, and
 * we run it as Traefik forwardAuth, which copies only the `/oauth2/auth`
 * response headers -- the `--set-xauthrequest` ones. With `--provider=github`
 * the value is the GitHub login, which is what the scaffolder templates need
 * for "Requested by @<name>" to be a real mention.
 *
 * Takes no options, so the config entry must be a bare
 * `- resolver: authRequestUserMatchingUserEntityName`. A factory built without
 * an `optionsSchema` throws `sign-in resolver does not accept options` as soon
 * as config passes it anything, which fails the whole auth plugin at startup
 * and turns every `/api/auth/*` call into a 503. Adding a schema is not an
 * option either -- threading zod through this factory's generics makes tsc
 * recurse until it dies -- so the catalog fallback below is unconditional
 * rather than configurable. Nothing ingests User entities yet, so requiring a
 * catalog hit would lock everyone out.
 */
const authRequestUserMatchingUserEntityName = createSignInResolverFactory({
  create(): SignInResolver<OAuth2ProxyResult> {
    return async (info, ctx) => {
      const name = info.result.getHeader('x-auth-request-user');
      if (!name) {
        throw new Error(
          'Request did not contain a user. Expected x-auth-request-user from ' +
            'oauth2-proxy (--set-xauthrequest=true), forwarded by the Traefik ' +
            'oauth-auth middleware via authResponseHeaders.',
        );
      }

      return ctx.signInWithCatalogUser(
        { entityRef: { name } },
        { dangerousEntityRefFallback: { entityRef: { name } } },
      );
    };
  },
});

/**
 * Replaces `@backstage/plugin-auth-backend-module-oauth2-proxy-provider`. Both
 * register the `oauth2Proxy` provider id, so only one may be installed; we
 * still use its authenticator.
 */
export const authModuleOauth2ProxyAuthRequestUser = createBackendModule({
  pluginId: 'auth',
  moduleId: 'oauth2-proxy-auth-request-user',
  register(reg) {
    reg.registerInit({
      deps: { providers: authProvidersExtensionPoint },
      async init({ providers }) {
        providers.registerProvider({
          providerId: 'oauth2Proxy',
          factory: createProxyAuthProviderFactory({
            authenticator: oauth2ProxyAuthenticator,
            // Same reason as above: the default transform reads
            // x-forwarded-*, so without this the signed-in user shows up in
            // the UI with no name and no email.
            profileTransform: async result => ({
              profile: {
                email: result.getHeader('x-auth-request-email'),
                displayName: result.getHeader('x-auth-request-user'),
              },
            }),
            signInResolverFactories: {
              ...commonSignInResolvers,
              authRequestUserMatchingUserEntityName,
            },
          }),
        });
      },
    });
  },
});

export default authModuleOauth2ProxyAuthRequestUser;
