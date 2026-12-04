import React, { useState } from 'react';
import { createRecoveringWorkerEngine } from '@opengrid-ui/core';

export function WorkerCheckpointFixture() {
  const [report, setReport] = useState('');

  async function checkRecovery() {
    const engine = createRecoveringWorkerEngine();
    const score = Int32Array.of(10, 20, 30);
    const values = [5];
    const sort = { id: 'score', desc: false };
    const plan = { viewId: 'scores', revision: 1, rowRange: [0, 3], columnIds: ['score'] } as const;

    try {
      setReport('Checking');
      await engine.reset({ length: score.length, schemaVersion: 1, columns: { score } });
      await engine.view('scores', { sort: [sort] });
      await engine.edit({ txId: 'paste', baseRevision: 0, schemaVersion: 1, mode: 'columnar-patch', changes: [
        { columnId: 'score', rowIds: ['2'], values },
      ] });
      const before = await engine.window(plan);

      score[0] = 90;
      values[0] = 100;
      sort.desc = true;
      await engine.restart();
      const after = await engine.window(plan);

      setReport(JSON.stringify([before.columns.score, after.columns.score]));
    } catch (error) {
      setReport(String(error));
    } finally {
      engine.dispose();
    }
  }

  return <div>
    <button type="button" disabled={report === 'Checking'} onClick={() => { void checkRecovery(); }}>
      Reuse host inputs and restart Worker
    </button>
    <output aria-label="Recovery result">{report}</output>
  </div>;
}
