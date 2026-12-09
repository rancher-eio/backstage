import { useCallback, useEffect, useState } from 'react';
import { useApiHolder } from '@backstage/core-plugin-api';
import IconButton from '@material-ui/core/IconButton';
import Tooltip from '@material-ui/core/Tooltip';
import Typography from '@material-ui/core/Typography';
import RefreshIcon from '@material-ui/icons/Refresh';
import { lookup, LookupResource, LookupResult, reload } from './lookup';

export function useLookup(resource: LookupResource, org?: string) {
  const apis = useApiHolder();
  const [version, setVersion] = useState(0);
  const [state, setState] = useState<{
    result?: LookupResult;
    error?: Error;
    loading: boolean;
  }>({ loading: true });

  useEffect(() => {
    if (resource !== 'orgs' && !org) {
      setState({ loading: false });
      return undefined;
    }
    let live = true;
    setState(previous => ({ ...previous, loading: true }));
    lookup(apis, resource, org).then(
      result => live && setState({ result, loading: false }),
      error => live && setState({ error, loading: false }),
    );
    return () => {
      live = false;
    };
  }, [apis, resource, org, version]);

  const refresh = useCallback(async () => {
    const result = await reload(apis, org!);
    setVersion(v => v + 1);
    return result;
  }, [apis, org]);

  return { ...state, items: state.result?.items ?? [], refresh };
}

export function LookupWarnings(props: { warnings: string[] }) {
  return (
    <>
      {props.warnings.map(warning => (
        <Typography key={warning} variant="caption" color="error" component="div">
          {warning}
        </Typography>
      ))}
    </>
  );
}

export function useReload(props: {
  resource: LookupResource;
  org?: string;
  result?: LookupResult;
  error?: Error;
  refresh: () => Promise<{ reloaded: boolean; retryAfterSeconds: number }>;
}) {
  const { resource, org, result, error, refresh } = props;
  const [message, setMessage] = useState<string>();
  const [busy, setBusy] = useState(false);

  const onReload = async () => {
    setBusy(true);
    try {
      const { reloaded, retryAfterSeconds } = await refresh();
      setMessage(
        reloaded
          ? undefined
          : `Reloaded recently. Try again in ${Math.ceil(retryAfterSeconds / 60)} min.`,
      );
    } catch {
      setMessage('Reload failed.');
    } finally {
      setBusy(false);
    }
  };

  const ready = resource !== 'orgs' && !!org && !!result;
  const synced = result?.syncedAt
    ? `Synced ${new Date(result.syncedAt).toLocaleString(undefined, {
        dateStyle: 'short',
        timeStyle: 'short',
      })}. Reload the list`
    : 'Reload the list';

  const button = ready ? (
    <Tooltip title={synced}>
      <span>
        <IconButton size="small" disabled={busy} onClick={onReload} aria-label={synced}>
          <RefreshIcon fontSize="small" />
        </IconButton>
      </span>
    </Tooltip>
  ) : null;

  let note = message;
  if (error) {
    note = "Couldn't load the list from GitHub, so type the name instead.";
  } else if (ready && !result?.syncedAt && !message) {
    note = 'Not synced yet.';
  }

  return {
    button,
    note: note ? (
      <Typography variant="caption" color="textSecondary" component="div">
        {note}
      </Typography>
    ) : null,
  };
}
