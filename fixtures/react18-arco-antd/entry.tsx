import { createRoot } from 'react-dom/client';
import { createGrid } from '@opengrid-ui/compat';
import { fixture } from './main';
import { attachCompatHost, mountCompatFixture } from './compat';

createRoot(document.getElementById('root')!).render(fixture);
mountCompatFixture(attachCompatHost(), createGrid);
