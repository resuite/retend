import { onSetup } from 'retend';
import { attachRouter, useWindow } from 'retend-gpui';
import { defineRoutes, Outlet, Router, RouterProvider } from 'retend/router';

import App from './app';
import TrayPanel from './tray-panel';

const routes = defineRoutes([
  { path: '/', component: App, title: 'Example' },
  { path: '/tray', component: TrayPanel, title: 'Tray panel' },
]);

export default function Root() {
  const window = useWindow();
  const router = new Router({ routes, linkTag: 'div' });

  onSetup(() => attachRouter(router, window));

  return (
    <RouterProvider router={router}>
      <Outlet />
    </RouterProvider>
  );
}
