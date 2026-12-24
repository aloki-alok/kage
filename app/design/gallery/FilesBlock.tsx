import { Attachments } from '../Chat.tsx';
import { AttachmentChip } from '../AttachmentChip.tsx';
import { FileRow } from '../Files.tsx';
import { Block } from './Block.tsx';
import { chartShot, reportPdf, tallShot, wideShot } from './pictures.ts';
import { title60 } from './fixtures.ts';
import styles from './components.module.css';

const picture = (shot: typeof chartShot) => ({ name: shot.name, picture: shot.src, href: shot.src, width: shot.width, height: shot.height, size: shot.size });

export function FilesBlock() {
  return (
    <>
      <Block title="Pictures at their real shape" wide>
        <Attachments side="start" files={[picture(chartShot)]} />
        <Attachments side="start" files={[picture(wideShot)]} />
      </Block>
      <Block title="A tall screenshot shows its top">
        <Attachments side="start" files={[picture(tallShot)]} />
      </Block>
      <Block title="Files open and save">
        <div className={styles.stack}>
          <FileRow {...reportPdf} />
          <FileRow name={`${title60}.csv`} href={reportPdf.href} size={4_200} />
          <FileRow name="build-logs.zip" size={12_400_000} />
        </div>
      </Block>
      <Block title="Uploads">
        <div className={styles.line}>
          <AttachmentChip name="tuesday-calls.png" detail="212 KB" picture={chartShot.src} upload={0.42} />
          <AttachmentChip name="dialer-incident-report.pdf" detail="184 KB" upload="failed" onRemove={() => undefined} />
          <AttachmentChip name="notes.txt" detail="2 KB" upload={1} />
        </div>
      </Block>
    </>
  );
}
