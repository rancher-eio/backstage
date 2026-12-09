import {
  ApiHolder,
  discoveryApiRef,
  fetchApiRef,
} from '@backstage/core-plugin-api';
import { JsonObject } from '@backstage/types';

export type LookupResource = 'orgs' | 'repos' | 'teams' | 'members';
export type LookupResult = { items: string[]; syncedAt: string | null };
export type LookupOptions = {
  resource: LookupResource;
  org?: string;
  orgField?: string;
  allowNew?: boolean;
  createField?: string;
};

const cache = new Map<string, Promise<LookupResult>>();

async function request(apis: ApiHolder, path: string, init?: RequestInit) {
  const discovery = apis.get(discoveryApiRef);
  const fetchApi = apis.get(fetchApiRef);
  if (!discovery || !fetchApi) {
    throw new Error('GitHub lookup is unavailable');
  }
  const base = await discovery.getBaseUrl('github-lookup');
  const response = await fetchApi.fetch(`${base}${path}`, init);
  if (!response.ok) {
    throw new Error(`GitHub lookup failed with ${response.status}`);
  }
  return response.json();
}

export function lookup(
  apis: ApiHolder,
  resource: LookupResource,
  org?: string,
): Promise<LookupResult> {
  const key = `${resource}:${org ?? ''}`;
  let result = cache.get(key);
  if (!result) {
    result = request(
      apis,
      resource === 'orgs'
        ? '/orgs'
        : `/${resource}?org=${encodeURIComponent(org ?? '')}`,
    );
    result.then(
      ({ syncedAt }) => {
        if (resource !== 'orgs' && !syncedAt) {
          cache.delete(key);
        }
      },
      () => cache.delete(key),
    );
    cache.set(key, result);
  }
  return result;
}

export async function reload(
  apis: ApiHolder,
  org: string,
): Promise<{ reloaded: boolean; retryAfterSeconds: number }> {
  const result = await request(apis, '/reload', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ org }),
  });
  for (const key of [...cache.keys()]) {
    if (key.endsWith(`:${org}`)) {
      cache.delete(key);
    }
  }
  return result;
}

export function resolveOrg(
  options: LookupOptions | undefined,
  formData: JsonObject | undefined,
): string | undefined {
  if (options?.org) {
    return options.org;
  }
  const value = formData?.[options?.orgField ?? 'org'];
  return typeof value === 'string' && value ? value : undefined;
}

export function canonical(items: string[], name: string) {
  const lower = name.toLowerCase();
  return items.find(item => item.toLowerCase() === lower);
}

export function unknownWarnings(
  resource: LookupResource,
  result: LookupResult | undefined,
  names: string[],
  org?: string,
) {
  if (!result || (resource !== 'orgs' && !result.syncedAt)) {
    return [];
  }
  return names
    .filter(name => !canonical(result.items, name))
    .map(name => notFound(resource, name, org));
}

export function notFound(resource: LookupResource, name: string, org?: string) {
  switch (resource) {
    case 'members':
      return `${name} isn't a member of ${org}. Check the username, or ask EIO to add them.`;
    case 'teams':
      return `${org} has no team called ${name}.`;
    case 'repos':
      return `${org} has no repository called ${name}.`;
    default:
      return `${name} isn't a known GitHub organization.`;
  }
}

export function splitUsernames(text: string | undefined) {
  return (text ?? '')
    .split(/[\s,;]+/)
    .map(name => name.replace(/^@/, ''))
    .filter(Boolean);
}
