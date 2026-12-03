import { createFormulaSheet } from './engine/sheet';
import { executeFormula } from './worker/formula-protocol';
import type { FormulaCommand, FormulaReply } from './worker/formula-protocol';

let sheet: ReturnType<typeof createFormulaSheet> | undefined;
self.addEventListener('message', ({ data }: MessageEvent<FormulaCommand>) => {
  let reply: FormulaReply;
  try {
    sheet ??= createFormulaSheet(data.initial);
    reply = executeFormula(sheet, data);
  } catch (error) {
    reply = { ok: false, message: error instanceof Error ? error.message : String(error) };
  }
  self.postMessage(reply);
});
