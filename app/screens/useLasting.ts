import { useEffect, useState } from 'react';

export function useLasting(value: string | undefined, ms: number): string | undefined {
  const [lasted, setLasted] = useState<string>();
  useEffect(() => {
    if (!value) return setLasted(undefined);
    const timer = setTimeout(() => setLasted(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return value && lasted;
}
