import {useEffect, useState} from 'react';

// shortcut: polls every 2s, live push arrives with log streaming (ticket 05).
export function usePoll<T>(path: string, onSignedOut: () => void, every = 2000) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState('');

  useEffect(() => {
    let isCurrent = true;
    setData(undefined);
    const load = () =>
      fetch(path)
        .then(async response => {
          if (response.status === 401) return onSignedOut();
          const body = await response.json();
          if (!isCurrent) return;
          if (response.ok) setData(body);
          setError(response.ok ? '' : body.msg);
        })
        .catch(() => isCurrent && setError('Cannot reach the Procpulse server. Data may be old.'));
    load();
    const timer = setInterval(load, every);
    return () => {
      isCurrent = false;
      clearInterval(timer);
    };
  }, [path, onSignedOut, every]);

  return {data, error};
}
