import { DesktopApp } from './DesktopApp.tsx';
import { useAppData } from './useAppData.ts';

export function App() {
  return <DesktopApp data={useAppData()} />;
}
