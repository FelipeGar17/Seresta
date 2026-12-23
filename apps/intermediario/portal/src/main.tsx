import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles/tokens.css';
import './styles/skeleton.css';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('No se encontró el nodo #root para montar el portal Seresta.');
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
