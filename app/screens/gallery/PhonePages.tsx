import { useState, type ReactNode } from 'react';
import { Dialog } from '../../design/Dialog.tsx';
import { STEPS_WITH_PHONE } from '../../design/firstrun.ts';
import { phoneScreen, type PhoneFacts } from '../../hub-client/phone-arrive.ts';
import { computerScreen, type ComputerFacts, type ComputerScreen } from '../../hub-client/phone-setup.ts';
import { FirstRunCard } from '../FirstRun.tsx';
import { PhoneArrive } from '../PhoneArrive.tsx';
import { PhoneSetup } from '../PhoneSetup.tsx';
import { computerAfter, computerStates, phoneAfter, phoneStates } from './phone-states.ts';
import { useGallerySide } from './side.tsx';
import { Shell } from '../../design/Shell.tsx';

const none = () => undefined;
const params = new URLSearchParams(location.search);

const hinted = <T extends { hint?: ComputerScreen['hint'] }>(screen: T): T => (params.has('hint') && screen.hint ? { ...screen, hint: { ...screen.hint, afterMs: 0 } } : screen);

function InFirstRun({ children }: { children: ReactNode }) {
  return <FirstRunCard steps={STEPS_WITH_PHONE} step={STEPS_WITH_PHONE.indexOf('phone')} dir={1} preview finishing={false} onBack={none} onSkip={none}>{children}</FirstRunCard>;
}

function Computer({ start }: { start: ComputerFacts }) {
  const [facts, setFacts] = useState(start);
  return <InFirstRun><PhoneSetup screen={hinted(computerScreen(facts))} onAct={action => setFacts(computerAfter(facts, action))} onLeave={() => setFacts(start)} /></InFirstRun>;
}

function FromNudge({ start }: { start: ComputerFacts }) {
  const side = useGallerySide();
  const [facts, setFacts] = useState(start);
  return (
    <Shell side={side} title="Kage">
      <Dialog open title="Kage on your phone">
        <PhoneSetup inDialog screen={computerScreen(facts)} onAct={action => setFacts(computerAfter(facts, action))} onLeave={none} />
      </Dialog>
    </Shell>
  );
}

function Phone({ start }: { start: PhoneFacts }) {
  const [facts, setFacts] = useState(start);
  return <PhoneArrive screen={hinted(phoneScreen(facts))} onAct={action => setFacts(phoneAfter(facts, action))} />;
}

const long = params.has('long');

export const PHONE_PAGES: Record<string, () => ReactNode> = {
  ...Object.fromEntries(Object.entries(computerStates(long)).map(([name, facts]) => [`pc-${name}`, () => <Computer start={facts} />])),
  ...Object.fromEntries(Object.entries(phoneStates).map(([name, facts]) => [`ph-${name}`, () => <Phone start={facts} />])),
  'pc-from-nudge': () => <FromNudge start={computerStates(long).intro} />,
};
