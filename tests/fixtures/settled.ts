/** The menu apps for tests that read whole messages: after each step the message in the box prints to its end. */
import type { AppMessage, AppModel, CreateApp } from '@opensinnoh/contracts';
import { createApp as create } from '../../packages/menus/src/index.ts';

/** The app's message still prints. */
export const printing = (app: AppModel): boolean => {
  const v = app.view() as { message?: AppMessage | null; signing?: { message: AppMessage | null } | null };
  return (v.signing?.message ?? v.message)?.page !== undefined;
};

export const createApp: CreateApp = (request, deps) => {
  const app = create(request, deps);
  return {
    view: () => app.view(),
    step(frame) {
      let result = app.step(frame);
      for (let i = 0; i < 600 && !result && printing(app); i++) result = app.step({ held: [], pressed: [], touch: null });
      return result;
    },
  };
};
