import { usePhone } from '../design/phone.ts';
import { DesktopApp } from './DesktopApp.tsx';
import { PhoneApp } from './PhoneApp.tsx';
import { useAppData } from './useAppData.ts';

export function App() {
  const data = useAppData();
  return usePhone() ? <PhoneApp data={data} /> : <DesktopApp data={data} />;
}
