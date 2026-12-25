import type { PhoneVerb, PhoneView } from '../../src/core/app-contract.ts';
import type { Wrote } from './write.ts';

type Told = Wrote<{ view: PhoneView }>;

type Ways = {
  look: () => Promise<Told>;
  change: (verb: PhoneVerb, fields?: object) => Promise<Told>;
  onView: (view: PhoneView) => void;
  onWhy: (why: string | undefined) => void;
};

export function watchPhones({ look, change, onView, onWhy }: Ways) {
  let changes = 0, changing = 0, troubled = false, refused: string | undefined;
  async function lookNow() {
    if (changing) return;
    const at = changes;
    const got = await look();
    if (at !== changes) return;
    if (got.ok) {
      if (troubled && !got.view.problem) refused = undefined;
      troubled = Boolean(got.view.problem);
      onView(got.view);
    }
    onWhy(got.ok ? refused : got.why);
  }
  async function changeNow(verb: PhoneVerb, fields?: object): Promise<PhoneView | undefined> {
    changes++;
    changing++;
    refused = undefined;
    troubled = false;
    const got = await change(verb, fields).finally(() => changing--);
    if (got.ok) {
      onView(got.view);
      onWhy(undefined);
      return got.view;
    }
    refused = got.why;
    onWhy(refused);
    await lookNow();
    return undefined;
  }
  return { look: lookNow, change: changeNow };
}
