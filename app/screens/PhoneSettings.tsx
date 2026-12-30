import { IconTile, KageAvatar, OwnerAvatar } from '../design/Avatar.tsx';
import { FormGroup, FormPage, InfoRow, NavRow } from '../design/Form.tsx';
import { Mark } from '../design/Mark.tsx';
import { Shell } from '../design/Shell.tsx';
import { there } from '../hub-client/computer.ts';
import { throughDoor } from '../hub-client/door.ts';
import { shownName } from '../hub-client/kage-name.ts';
import { AppearanceGroup } from './GeneralSettings.tsx';
import { computerRows, phoneSections, setOnComputer } from './phone-settings.ts';
import { SECTIONS, type Section } from './settings-sections.ts';
import { claudeTrouble, runnerState } from './runner-state.ts';
import { SavedNote, SectionPage, SettingsGate, type SettingsProps } from './Settings.tsx';

type HomeProps = Pick<SettingsProps, 'side' | 'talkBar' | 'settings' | 'runner'> & { onOpen: (section: Section) => void };

function SetOnComputer({ settings, runner }: Pick<SettingsProps, 'settings' | 'runner'>) {
  const { view } = settings, trouble = claudeTrouble(runner, view);
  const state = view.signedIn === false ? 'Signed out' : runnerState(runner, Date.now()).state;
  return (
    <FormGroup title="Set on your computer">
      {computerRows(view, { state, trouble }).map(row => <InfoRow key={row.id} label={row.label} value={<>{row.trouble && <Mark kind="failed" label="Needs a look" />}{row.value}</>} />)}
    </FormGroup>
  );
}

function HereList({ settings, runner, onOpen }: Pick<HomeProps, 'settings' | 'runner' | 'onOpen'>) {
  return (
    <>
      <FormGroup>
        {phoneSections(settings.view.talk.on).map(row => <NavRow key={row.id} lead={<IconTile name={row.icon} />} label={row.label} onSelect={() => onOpen(row.id)} />)}
      </FormGroup>
      <AppearanceGroup />
      <SetOnComputer settings={settings} runner={runner} />
    </>
  );
}

const leadOf = ({ id, icon }: (typeof SECTIONS)[number], owner: string) => (id === 'you' ? <OwnerAvatar name={owner} size={32} /> : id === 'kage' ? <KageAvatar /> : <IconTile name={icon} />);

export function SettingsList({ side, talkBar, settings, runner, onOpen }: HomeProps) {
  const { view } = settings, owner = view.ownerName ?? 'You';
  return (
    <Shell side={side} title="Settings" sub={`${shownName(view.kageName)} on ${there('this Mac')}`} composer={talkBar}>
      <FormPage>
        <SettingsGate settings={settings}>
          {throughDoor ? <HereList settings={settings} runner={runner} onOpen={onOpen} /> : (
            <FormGroup>
              {SECTIONS.map(row => (
                <NavRow key={row.id} lead={leadOf(row, owner)} label={row.label} onSelect={() => onOpen(row.id)}>
                  {row.id === 'kage' && claudeTrouble(runner, view) && <Mark kind="failed" label="Needs a look" />}
                </NavRow>
              ))}
            </FormGroup>
          )}
        </SettingsGate>
      </FormPage>
    </Shell>
  );
}

export function SettingsPage(page: Omit<SettingsProps, 'onSection' | 'onWelcome'>) {
  const { side, talkBar, section, settings, runner } = page, theirs = throughDoor && setOnComputer(section);
  return (
    <Shell side={side} title={theirs ? 'Settings' : SECTIONS.find(s => s.id === section)?.label} composer={talkBar}>
      <FormPage>
        <SettingsGate settings={settings}>
          <SavedNote settings={settings} />
          {theirs ? <>{section === 'you' && <AppearanceGroup />}<SetOnComputer settings={settings} runner={runner} /></> : <SectionPage {...page} />}
        </SettingsGate>
      </FormPage>
    </Shell>
  );
}
