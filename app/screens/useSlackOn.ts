import { useEffect, useState } from 'react';
import { fetchConnectors } from '../hub-client/connectors.ts';

export function useSlackOn() {
  const [on, setOn] = useState<boolean>();
  useEffect(() => {
    void fetchConnectors().then(rows => { if (rows) setOn(rows.some(row => row.name === 'slack' && row.state === 'on')); });
  }, []);
  return on;
}
