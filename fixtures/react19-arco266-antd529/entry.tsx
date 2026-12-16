import '@arco-design/web-react/es/_util/react-19-adapter';
import '@ant-design/v5-patch-for-react-19';
import { createRoot } from 'react-dom/client';
import { createGrid } from '@opengrid-ui/compat';
import { fixture } from './main';
import { attachCompatHost, mountCompatFixture } from './compat';

createRoot(document.getElementById('root')!).render(fixture);
mountCompatFixture(attachCompatHost(), createGrid);
