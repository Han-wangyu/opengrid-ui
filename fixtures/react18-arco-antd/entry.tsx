import { createRoot } from 'react-dom/client';
import { fixture } from './main';
import { mountCompatFixture } from './compat';

createRoot(document.getElementById('root')!).render(fixture);
const compatHost = document.createElement('section');
compatHost.setAttribute('data-og-compat', '');
document.getElementById('root')!.append(compatHost);
mountCompatFixture(compatHost);
