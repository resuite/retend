/// <reference types="vite/client" />
/// <reference types="retend-web/jsx-runtime" />
import { renderToDOM } from 'retend-web';

import { App } from './App';

renderToDOM(document.getElementById('app') as HTMLElement, App);
