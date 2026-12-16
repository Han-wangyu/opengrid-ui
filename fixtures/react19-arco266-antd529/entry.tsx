import '@arco-design/web-react/es/_util/react-19-adapter';
import '@ant-design/v5-patch-for-react-19';
import { createRoot } from 'react-dom/client';
import { fixture } from './main';
import { mountCompatFixture } from './compat';

createRoot(document.getElementById('root')!).render(fixture);
const compatHost = document.createElement('section');
compatHost.setAttribute('data-og-compat', '');
document.getElementById('root')!.append(compatHost);
mountCompatFixture(compatHost);
