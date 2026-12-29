import type { GpuiSystemOptions } from '../system.js';
import type { GpuiTrayConfig } from '../tray.js';
import type { GpuiWindowOptions } from '../window.js';

export interface DevRuntimeInitMessage {
  channel: 'retend-gpui';
  type: 'init';
  appName: string;
  icon: string | null;
  /** Reverse-DNS identifier; used as the Windows AppUserModelID in development. */
  identifier: string;
  /** Vite root; the asset base falls back to it when `publicDir` is null. */
  root: string;
  /**
   * Resolved Vite `publicDir` in development. Root-relative asset URLs
   * resolve against it to match browser serving. Null when Vite's public
   * directory is disabled.
   */
  publicDir: string | null;
  application: string;
  entry: string;
  system: GpuiSystemOptions;
  /** Null when the application has no tray icon. */
  tray: GpuiTrayConfig | null;
  options: GpuiWindowOptions &
    Required<Pick<GpuiWindowOptions, 'title' | 'initialPath'>>;
}

export type DevRuntimeConfig = Omit<DevRuntimeInitMessage, 'channel' | 'type'>;

export type GpuiControlMessage =
  | DevRuntimeInitMessage
  | {
      channel: 'retend-gpui';
      type: 'close-application' | 'application-ready';
    }
  | {
      channel: 'retend-gpui';
      type: 'application-startup-error';
      message: string;
    };

export interface ViteIpcMessage {
  channel: 'vite';
  payload: unknown;
}

export function isGpuiControlMessage(
  value: unknown
): value is GpuiControlMessage {
  return (
    typeof value === 'object' &&
    value !== null &&
    Reflect.get(value, 'channel') === 'retend-gpui' &&
    typeof Reflect.get(value, 'type') === 'string'
  );
}

export function isDevRuntimeInitMessage(
  value: unknown
): value is DevRuntimeInitMessage {
  return isGpuiControlMessage(value) && value.type === 'init';
}

export function isViteIpcMessage(value: unknown): value is ViteIpcMessage {
  return (
    typeof value === 'object' &&
    value !== null &&
    Reflect.get(value, 'channel') === 'vite' &&
    'payload' in value
  );
}
