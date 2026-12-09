import { scaffolderPlugin } from '@backstage/plugin-scaffolder';
import { createScaffolderFieldExtension } from '@backstage/plugin-scaffolder-react';
import { GithubLookupField } from './GithubLookupField';
import { GithubUsernamesField } from './GithubUsernamesField';

export const GithubLookupFieldExtension = scaffolderPlugin.provide(
  createScaffolderFieldExtension({
    name: 'GithubLookup',
    component: GithubLookupField,
  }),
);

export const GithubUsernamesFieldExtension = scaffolderPlugin.provide(
  createScaffolderFieldExtension({
    name: 'GithubUsernames',
    component: GithubUsernamesField,
  }),
);
