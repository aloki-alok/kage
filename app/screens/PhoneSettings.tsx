import { IconTile, KageAvatar, OwnerAvatar } from '../design/Avatar.tsx';
import { FormGroup, FormPage, NavRow } from '../design/Form.tsx';
import { Mark } from '../design/Mark.tsx';
import { Shell } from '../design/Shell.tsx';
import { there } from '../hub-client/computer.ts';
import { SECTIONS, type Section } from './settings-sections.ts';
import { SavedNote, SectionPage, SettingsGate, claudeTrouble, type SettingsProps } from './Settings.tsx';

type HomeProps = Pick<SettingsProps, 'side' | 'talkBar' | 'settings' | 'runner'> & { onOpen: (section: Section) => void; onConnectors: () => void };

const ROWS = SECTIONS.filter(s => s.id !== 'you');

export function SettingsList({ side, talkBar, settings, runner, onOpen, onConnectors }: HomeProps) {
  const { view } = settings, owner = view.ownerName ?? 'You';
  return (
    <Shell side={side} title="Settings" sub={`${view.kageName} on ${there('this Mac')}`} composer={talkBar}>
      <FormPage>
        <SettingsGate settings={settings}>
          <FormGroup>
            <NavRow lead={<OwnerAvatar name={owner} size={44} />} label={owner} onSelect={() => onOpen('you')} />
          </FormGroup>
          <FormGroup>
            {ROWS.map(row => (
              <NavRow key={row.id} lead={row.id === 'kage' ? <KageAvatar /> : <IconTile name={row.icon} />} label={row.label} onSelect={() => onOpen(row.id)}>
                {row.id === 'kage' && claudeTrouble(runner, view) && <Mark kind="failed" label="Needs a look" />}
              </NavRow>
            ))}
            <NavRow lead={<IconTile name="plug" />} label="Connectors" onSelect={onConnectors} />
          </FormGroup>
        </SettingsGate>
      </FormPage>
    </Shell>
  );
}

export function SettingsPage(page: Omit<SettingsProps, 'onSection' | 'onWelcome'>) {
  const { side, talkBar, section, settings } = page;
  return (
    <Shell side={side} title={SECTIONS.find(s => s.id === section)?.label} composer={talkBar}>
      <FormPage>
        <SettingsGate settings={settings}>
          <SavedNote settings={settings} />
          <SectionPage {...page} />
        </SettingsGate>
      </FormPage>
    </Shell>
  );
}
