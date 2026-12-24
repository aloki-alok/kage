import { Named } from '../design/named.ts';
import { usePhone } from '../design/phone.ts';
import { DesktopApp } from './DesktopApp.tsx';
import { PhoneApp } from './PhoneApp.tsx';
import { useAppData } from './useAppData.ts';

export function App() {
  const data = useAppData(), phone = usePhone();
  return <Named.Provider value={data.name}>{phone ? <PhoneApp data={data} /> : <DesktopApp data={data} />}</Named.Provider>;
}
