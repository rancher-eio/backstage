import TextField from '@material-ui/core/TextField';
import { FieldExtensionComponentProps } from '@backstage/plugin-scaffolder-react';
import { ScaffolderField } from '@backstage/plugin-scaffolder-react/alpha';
import {
  canonical,
  LookupOptions,
  resolveOrg,
  splitUsernames,
  unknownWarnings,
} from './lookup';
import { LookupWarnings, useLookup, useReload } from './useLookup';

type UsernamesOptions = Pick<LookupOptions, 'org' | 'orgField'> & {
  rows?: number;
};

export const GithubUsernamesField = (
  props: FieldExtensionComponentProps<string, UsernamesOptions>,
) => {
  const {
    formData,
    onChange,
    schema,
    uiSchema,
    rawErrors,
    errors,
    required,
    disabled,
    idSchema,
    formContext,
  } = props;
  const options = uiSchema['ui:options'];
  const org = resolveOrg(
    { resource: 'members', ...options },
    formContext?.formData,
  );
  const { items, result, error, refresh } = useLookup('members', org);
  const reload = useReload({
    resource: 'members',
    org,
    result,
    error,
    refresh,
  });
  const warnings = unknownWarnings(
    'members',
    result,
    splitUsernames(formData),
    org,
  );

  const tidy = () => {
    const names = splitUsernames(formData).map(n => canonical(items, n) ?? n);
    const unique = names.filter(
      (n, i) => names.findIndex(m => m.toLowerCase() === n.toLowerCase()) === i,
    );
    onChange(unique.length > 0 ? unique.join('\n') : undefined);
  };

  return (
    <ScaffolderField
      rawErrors={rawErrors}
      rawDescription={uiSchema['ui:description'] ?? schema.description}
      rawHelp={uiSchema['ui:help']}
      required={required}
      disabled={disabled}
      errors={errors}
    >
      <TextField
        id={idSchema?.$id}
        label={schema.title}
        required={required}
        disabled={disabled}
        multiline
        minRows={options?.rows ?? 4}
        fullWidth
        margin="dense"
        value={formData ?? ''}
        error={!!rawErrors?.length}
        onChange={e => onChange(e.target.value || undefined)}
        onBlur={tidy}
        InputProps={{ endAdornment: reload.button }}
      />
      <LookupWarnings warnings={warnings} />
      {reload.note}
    </ScaffolderField>
  );
};
