import { useEffect } from 'react';
import { copyText } from '../host/prefs.ts';
import { Copier } from '../design/copier.ts';
import { Named } from '../design/named.ts';
import { usePhone } from '../design/phone.ts';
import { DesktopApp } from './DesktopApp.tsx';
import { PhoneApp } from './PhoneApp.tsx';
import { useAppData } from './useAppData.ts';
import { isShut } from '../hub-client/health.ts';

export function App({ onShut }: { onShut?: () => void }) {
  const phone = usePhone(), data = useAppData({ keep: phone });
  useEffect(() => { if (isShut(data.health)) onShut?.(); }, [data.health, onShut]);
  useEffect(() => { document.title = data.name; }, [data.name]);
  return <Named.Provider value={data.name}><Copier.Provider value={copyText}>{phone ? <PhoneApp data={data} /> : <DesktopApp data={data} />}</Copier.Provider></Named.Provider>;
}
