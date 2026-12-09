# EIO's [Backstage](https://backstage.io)

EIO's internal developer portal built on [Backstage](https://github.com/backstage/backstage).

## Requirements
```bash
$ brew install nvm
$ nvm install 20
$ nvm use v20
$ corepack enable
```

## Local Development
```bash
# Install dependencies
$ yarn install

# Start backend and frontend
$ yarn start
```

Visit http://localhost:3000

## Adding New Plugins

Backstage has an extensive list of [existing plugins](https://backstage.io/plugins/) and each with its directions on how to install and configure it in backstage.
The first plugin added to our app is the kubernetes plugin following the instructions [here](https://backstage.io/docs/features/kubernetes/installation) and modifying the code accordingly.

## Building & Deploying

### Dockerfile Customizations (Yarn 4 Fixes)

The [standard Backstage Dockerfile](https://backstage.io/docs/deployment/docker/) failed to build so it was modified to support Yarn 4 (modern yarn). These were added to handle the modern package manager and resolve "permission denied" errors:

- Corepack: Enabled to automatically detect and use the specific Yarn version defined in package.json.

- Permission Fix: Explicitly defined COREPACK_HOME so the node user can download and execute Yarn binaries without `EACCES` errors.

- Unified Cache: Optimized the build cache to speed up dependency installation.

```

# Define cache location for Yarn 4 binaries
ENV COREPACK_HOME=/home/node/.cache/corepack

# Enable corepack (must be run as root)
RUN corepack enable

# switch to node user and ensure cache directory exists
USER node
RUN mkdir -p /home/node/.cache/corepack

```

The image is built, tagged and pushed to the rancherlabs dockerhub repo:

```bash
$ docker build -t rancherlabs/custom-backstage:v1.0.0 .
$ docker push rancherlabs/custom-backstage:v1.0.0
```

This image is referenced in the backstage helmrelease in the cluster's repository.

## Upgrading Backstage

### Prerequisites

Ensure you're using Node 18 or 20:
```bash
$ nvm use 20
$ node --version  # should show v20.x.x
```

### Update Backstage Packages

Use Backstage's official upgrade tool to update all `@backstage/*` packages:

```bash
$ npx @backstage/cli versions:bump
```

This command will:

- Check for updates to all Backstage packages
- Update `package.json` and workspace packages
- Show you the version changes
- Provide a link to the upgrade helper for breaking changes

### Install and Verify

```bash
# Install updated dependencies
$ yarn install

#  Verify TypeScript compiles
$ yarn tsc

# Start backend and frontend
$ yarn start
```

Check [upgrade helper](https://backstage.github.io/upgrade-helper/) for breaking changes.

### After every upgrade

`versions:bump` only touches `@backstage/*` packages, so update the `@backstage-community/*` plugins and `@octokit/rest` by hand.

Then make sure there's only one version of `@backstage/plugin-auth-node`:

```bash
$ yarn why @backstage/plugin-auth-node | grep -oE 'plugin-auth-node@npm:[0-9.]+' | sort -u
```

If you see two, the oauth2-proxy sign-in quietly stops working and every scaffolder run shows up as `@unknown`. Running `yarn dedupe` usually fixes it.

Finally, look over `resolutions` in `package.json` and remove any entry that upstream has already caught up with.

## Building & Deploying

The multi-arch image build and push is driven by [`just`](https://github.com/casey/just),
reading the target repository and tag from `config.yaml`. To build and push in one step:

```bash
$ just
```

This runs `docker buildx build` for `linux/arm64,linux/amd64`, tags the image as
`<target.repository>:<target.tag>` from `config.yaml`, and pushes it to the registry.

To bump the version, edit `config.yaml`:

```yaml
target:
  repository: docker.io/rancherlabs/custom-backstage
  tag: v1.0.1
```

You can also override without editing the file:

```bash
$ TARGET_TAG=v1.0.2 just
```

Update the image tag in `infrastructure/backstage/helmrelease.yaml` to deploy.

### Manual build & push (equivalent)

```bash
# Build backend
$ yarn workspace backend build

# Build and push Docker image
$ docker buildx build --platform=linux/arm64,linux/amd64 \
    -t rancherlabs/custom-backstage:v1.0.1 --push .
```

## Upgrading Backstage
```bash
# Update packages
$ npx @backstage/cli versions:bump

# Install and verify
$ yarn install
$ yarn tsc
$ yarn workspace backend build

# Test locally before deploying
$ yarn start
```

Check [upgrade helper](https://backstage.github.io/upgrade-helper/) for breaking changes.

## Plugins

- **Kubernetes**: View deployment status and pod information
- **Catalog**: Service catalog with GitHub integration
- **TechDocs**: Documentation site generator
- **Scaffolder**: Software templates for self-service

See [Backstage plugins](https://backstage.io/plugins/) for available integrations.

## Custom features

These are things we've built on top of stock Backstage, so you won't find them in the upstream docs.

### Signing in through oauth2-proxy

In production, oauth2-proxy sits in front of Backstage and handles the GitHub login. It passes the username along in the `X-Auth-Request-User` header, and Backstage signs you in as that user. That's how scaffolder templates know who ran them.

We use our own module for this, [`oauth2ProxyAuthRequestUser.ts`](packages/backend/src/modules/oauth2ProxyAuthRequestUser.ts), because the upstream one looks for a different header that our setup never sends. Locally (`yarn start`) there's no proxy, so you're signed in as a guest instead.

The config needs to look exactly like this. Adding options to the resolver stops the auth plugin from starting:

```yaml
auth:
  providers:
    oauth2Proxy:
      signIn:
        resolvers:
          - resolver: authRequestUserMatchingUserEntityName
```

Since Backstage trusts that header, it should only ever be reachable through oauth2-proxy.

### GitHub lookup

This gives scaffolder templates dropdowns for picking GitHub members, teams and repos, and an action that double-checks those names before a template uses them.

Every 6 hours the backend pulls the repos, teams and members for each org in the config. If something's missing, users can hit the reload button next to the field (once every 15 minutes per org). If GitHub is down, the last good copy is kept.

To add an org, add it to the list, make sure the GitHub App is installed on it, and restart Backstage. You don't need to rebuild the image.

```yaml
githubLookup:
  orgs: [rancherlabs, rancher]
```

In a template you can use two fields:

- `GithubLookup` with `ui:options.resource` set to `orgs`, `teams`, `repos` or `members`. Make it `type: array` to allow picking more than one. Set `allowNew: true` when the user is naming something new, such as a repo; the field then warns if the name is already taken.
- `GithubUsernames`, a text box where people can paste a list of usernames. It flags anyone who isn't in the org.

The `github:lookup:check` action takes an `org` plus lists of `members`, `teams` and `repos`. It returns the names with GitHub's capitalization, plus any warnings. It never fails a run; unknown names are passed through and reported.

There's a working example in [`examples/github-lookup/template.yaml`](examples/github-lookup/template.yaml).
