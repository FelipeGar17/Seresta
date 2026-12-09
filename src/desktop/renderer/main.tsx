import 'notyf/notyf.min.css';
import 'sweetalert2/dist/sweetalert2.min.css';
import 'driver.js/dist/driver.css';
import './styles/tokens.css';
import './styles/layout.css';
import './styles/views.css';
import './styles/animations.css';

import { render } from 'preact';
import { App } from './App.js';

const root = document.getElementById('app');
if (!root) {
  throw new Error('No se encontró el contenedor #app en index.html.');
}

render(<App />, root);
