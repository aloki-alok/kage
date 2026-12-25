import { useEffect, useState } from 'react';
import { fetchConnectors } from '../hub-client/connectors.ts';

export function useConnectorOn(name: string) {
  const [on, setOn] = useState<boolean>();
  useEffect(() => {
    void fetchConnectors().then(rows => { if (rows) setOn(rows.some(row => row.name === name && row.state === 'on')); });
  }, [name]);
  return on;
}
