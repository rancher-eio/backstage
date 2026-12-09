import TextField from '@material-ui/core/TextField';
import Autocomplete, {
  createFilterOptions,
} from '@material-ui/lab/Autocomplete';
import { FieldExtensionComponentProps } from '@backstage/plugin-scaffolder-react';
import { ScaffolderField } from '@backstage/plugin-scaffolder-react/alpha';
import {
  canonical,
  LookupOptions,
  notFound,
  resolveOrg,
  unknownWarnings,
} from './lookup';
import { LookupWarnings, useLookup, useReload } from './useLookup';

type Value = string | string[] | undefined;

const filterOptions = createFilterOptions<string>({ limit: 50 });

export const GithubLookupField = (
  props: FieldExtensionComponentProps<Value, LookupOptions>,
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
  const options = uiSchema['ui:options'] ?? ({} as LookupOptions);
  const org = resolveOrg(options, formContext?.formData);
  const { items, result, error, loading, refresh } = useLookup(
    options.resource,
    org,
  );
  const reload = useReload({
    resource: options.resource,
    org,
    result,
    error,
    refresh,
  });
  const multiple = schema.type === 'array';
  const names = (Array.isArray(formData) ? formData : [formData]).filter(
    (n): n is string => !!n,
  );
  const toCanonical = (name: string) =>
    canonical(items, name.trim()) ?? name.trim();
  const creating =
    !options.createField ||
    formContext?.formData?.[options.createField] === true;
  const warnings = options.allowNew
    ? newNameWarnings()
    : unknownWarnings(options.resource, result, names, org);

  function newNameWarnings() {
    if (typeof formData !== 'string' || !formData || !result?.syncedAt) {
      return [];
    }
    const existing = canonical(items, formData);
    if (creating) {
      return existing ? [`${existing} already exists in ${org}.`] : [];
    }
    return existing ? [] : [notFound(options.resource, formData, org)];
  }

  return (
    <ScaffolderField
      rawErrors={rawErrors}
      rawDescription={uiSchema['ui:description'] ?? schema.description}
      rawHelp={uiSchema['ui:help']}
      required={required}
      disabled={disabled}
      errors={errors}
    >
      <Autocomplete<string, boolean, false, true>
        id={idSchema?.$id}
        multiple={multiple}
        freeSolo
        autoSelect
        disabled={disabled}
        loading={loading}
        options={items}
        filterOptions={filterOptions}
        value={
          (multiple
            ? (formData as string[]) ?? []
            : (formData as string) ?? null) as any
        }
        onChange={(_, value) => {
          if (Array.isArray(value)) {
            onChange([...new Set(value.map(toCanonical).filter(Boolean))]);
          } else {
            onChange(value ? toCanonical(value) : undefined);
          }
        }}
        renderInput={params => (
          <TextField
            {...params}
            label={schema.title}
            required={required}
            margin="dense"
            error={!!rawErrors?.length}
            InputProps={{
              ...params.InputProps,
              endAdornment: (
                <>
                  {reload.button}
                  {params.InputProps.endAdornment}
                </>
              ),
            }}
          />
        )}
      />
      <LookupWarnings warnings={warnings} />
      {reload.note}
    </ScaffolderField>
  );
};
