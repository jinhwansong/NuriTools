import React from 'react';
import {createRoot,hydrateRoot} from 'react-dom/client';
import '@nuritools/ui/styles.css';
import './portal.css';
import './tools.css';
import {Portal} from './Portal';

const root=document.getElementById('root')!;
const portal=<Portal path={location.pathname}/>;
if(root.querySelector('main')) hydrateRoot(root,portal);
else createRoot(root).render(portal);

if (
  import.meta.env.PROD &&
  'serviceWorker' in navigator &&
  (location.protocol === 'https:' || location.hostname === '127.0.0.1' || location.hostname === 'localhost')
) {
  const registerSw = () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  };
  if (document.readyState === 'complete') registerSw();
  else window.addEventListener('load', registerSw, { once: true });
}
