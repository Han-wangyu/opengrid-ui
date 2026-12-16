import ReactDOM from 'react-dom';
import { fixture } from './main';
import { attachCompatHost, mountCompatFixture } from './compat';
import { createGrid } from '@opengrid-ui/compat/react17';

ReactDOM.render(fixture, document.getElementById('root'));
mountCompatFixture(attachCompatHost(), createGrid);
