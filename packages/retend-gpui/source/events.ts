import type {
  NativeElementResizeEventPayload,
  NativeEventPayload,
  NativeFileDragEventPayload,
  NativeFocusEventPayload,
  NativeResourceEventPayload,
  NativeKeyboardEventPayload,
  NativeMouseEventPayload,
  NativeScrollEventPayload,
  NativeTextEventPayload,
  NativeTransitionEventPayload,
  NativeWheelEventPayload,
} from './native/addon.js';
import type { GpuiSystemTheme } from './system.js';
import type { GpuiNode } from './tree/nodes.js';

import { NativeEventId } from './native/protocol.generated.js';

export type NativeTransportEventId = NativeEventPayload['eventId'];

export interface GpuiNativeEventMetadata {
  readonly id: NativeTransportEventId;
  readonly bubbles: boolean;
  readonly captures: boolean;
}

type NativeEventKind =
  | 'mouse'
  | 'keyboard'
  | 'text'
  | 'focus'
  | 'scroll'
  | 'wheel'
  | 'transition'
  | 'resource'
  | 'resize'
  | 'files';
type NativeEventDefinition = readonly [
  type: string,
  kind: NativeEventKind,
  bubbles: boolean,
  captures: boolean,
];

const NATIVE_EVENTS = {
  [NativeEventId.Click]: ['click', 'mouse', true, true],
  [NativeEventId.DblClick]: ['dblclick', 'mouse', true, true],
  [NativeEventId.MouseDown]: ['mousedown', 'mouse', true, true],
  [NativeEventId.MouseUp]: ['mouseup', 'mouse', true, true],
  [NativeEventId.MouseEnter]: ['mouseenter', 'mouse', false, true],
  [NativeEventId.MouseLeave]: ['mouseleave', 'mouse', false, true],
  [NativeEventId.MouseMove]: ['mousemove', 'mouse', true, true],
  [NativeEventId.KeyDown]: ['keydown', 'keyboard', true, true],
  [NativeEventId.KeyUp]: ['keyup', 'keyboard', true, true],
  [NativeEventId.Input]: ['input', 'text', true, true],
  [NativeEventId.Change]: ['change', 'text', true, true],
  [NativeEventId.Focus]: ['focus', 'focus', false, true],
  [NativeEventId.Blur]: ['blur', 'focus', false, true],
  [NativeEventId.Scroll]: ['scroll', 'scroll', false, true],
  [NativeEventId.Wheel]: ['wheel', 'wheel', true, true],
  [NativeEventId.MouseDownOutside]: ['mousedownoutside', 'mouse', false, false],
  [NativeEventId.TransitionRun]: ['transitionrun', 'transition', true, true],
  [NativeEventId.TransitionStart]: [
    'transitionstart',
    'transition',
    true,
    true,
  ],
  [NativeEventId.TransitionEnd]: ['transitionend', 'transition', true, true],
  [NativeEventId.TransitionCancel]: [
    'transitioncancel',
    'transition',
    true,
    true,
  ],
  [NativeEventId.Load]: ['load', 'resource', false, true],
  [NativeEventId.Error]: ['error', 'resource', false, true],
  [NativeEventId.ContextMenu]: ['contextmenu', 'mouse', true, true],
  [NativeEventId.Ended]: ['ended', 'resource', false, true],
  [NativeEventId.Resize]: ['resize', 'resize', false, false],
  [NativeEventId.DragEnter]: ['dragenter', 'files', false, false],
  [NativeEventId.DragLeave]: ['dragleave', 'files', false, false],
  [NativeEventId.Drop]: ['drop', 'files', false, false],
} as const satisfies Record<NativeTransportEventId, NativeEventDefinition>;

const EVENT_METADATA = new Map<string, GpuiNativeEventMetadata>(
  Object.entries(NATIVE_EVENTS).map(([id, [type, , bubbles, captures]]) => [
    type,
    { id: Number(id) as NativeTransportEventId, bubbles, captures },
  ])
);

export function nativeEventMetadataByType(
  type: string
): GpuiNativeEventMetadata | undefined {
  return EVENT_METADATA.get(type);
}

export interface ParsedEventProperty {
  type: string;
  modifiers: readonly string[];
}

export function parseEventProperty(key: string): ParsedEventProperty | null {
  if (!/^on[A-Z]/.test(key)) return null;
  const [property, ...modifiers] = key.split('--');
  return { type: property.slice(2).toLowerCase(), modifiers };
}

export class GpuiEvent extends Event {
  readonly #timeStamp: number;

  constructor(
    type: string,
    init: EventInit = {},
    timeStamp = performance.now()
  ) {
    super(type, init);
    this.#timeStamp = timeStamp;
  }

  override get timeStamp(): number {
    return this.#timeStamp;
  }

  override get target(): GpuiNode | null {
    return super.target as GpuiNode | null;
  }

  override get currentTarget(): GpuiNode | null {
    return super.currentTarget as GpuiNode | null;
  }
}

export class GpuiInputEvent extends GpuiEvent {
  readonly value: string;

  constructor(type: 'input' | 'change', payload: NativeTextEventPayload) {
    super(type, { bubbles: true, cancelable: false }, payload.timeStamp);
    this.value = payload.value;
  }
}

export class GpuiFocusEvent extends GpuiEvent {
  constructor(type: 'focus' | 'blur', payload: NativeFocusEventPayload) {
    super(type, { bubbles: false, cancelable: false }, payload.timeStamp);
  }
}

export class GpuiScrollEvent extends GpuiEvent {
  readonly scrollX: number;
  readonly scrollY: number;

  constructor(payload: NativeScrollEventPayload) {
    super('scroll', { bubbles: false, cancelable: false }, payload.timeStamp);
    this.scrollX = payload.scrollX;
    this.scrollY = payload.scrollY;
  }
}

export class GpuiResourceEvent extends GpuiEvent {
  constructor(
    type: 'load' | 'error' | 'ended',
    payload: NativeResourceEventPayload
  ) {
    super(type, { bubbles: false, cancelable: false }, payload.timeStamp);
  }
}

/** Fired when an element is first laid out and whenever its size changes. */
export class GpuiElementResizeEvent extends GpuiEvent {
  readonly width: number;
  readonly height: number;

  constructor(payload: NativeElementResizeEventPayload) {
    super('resize', { bubbles: false, cancelable: false }, payload.timeStamp);
    this.width = payload.width;
    this.height = payload.height;
  }
}

/** Files dragged over or dropped on an element from another application. */
export class GpuiFileDragEvent extends GpuiEvent {
  /**
   * Absolute paths of the files and folders. Empty for a `dragleave` caused by
   * the drag leaving the window or ending.
   */
  readonly files: readonly string[];

  constructor(
    type: 'dragenter' | 'dragleave' | 'drop',
    payload: NativeFileDragEventPayload
  ) {
    super(
      type,
      { bubbles: false, cancelable: type !== 'dragleave' },
      payload.timeStamp
    );
    this.files = payload.files;
  }
}

export type GpuiTransitionEventType = Extract<
  (typeof NATIVE_EVENTS)[keyof typeof NATIVE_EVENTS][0],
  `transition${string}`
>;

export class GpuiTransitionEvent extends GpuiEvent {
  readonly propertyName: string;
  readonly elapsedTime: number;
  readonly pseudoElement = '';

  constructor(
    type: GpuiTransitionEventType,
    payload: NativeTransitionEventPayload
  ) {
    super(type, { bubbles: true, cancelable: false }, payload.timeStamp);
    this.propertyName = payload.propertyName;
    this.elapsedTime = payload.elapsedTime;
  }
}

type ModifierPayload = Pick<
  NativeMouseEventPayload,
  'timeStamp' | 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey'
>;

class GpuiModifierEvent extends GpuiEvent {
  readonly altKey: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly shiftKey: boolean;

  constructor(
    type: string,
    payload: ModifierPayload,
    bubbles: boolean,
    cancelable = true
  ) {
    super(type, { bubbles, cancelable }, payload.timeStamp);
    this.altKey = payload.altKey;
    this.ctrlKey = payload.ctrlKey;
    this.metaKey = payload.metaKey;
    this.shiftKey = payload.shiftKey;
  }
}

export class GpuiMouseEvent extends GpuiModifierEvent {
  readonly clientX: number;
  readonly clientY: number;
  readonly button: number;
  readonly buttons: number;
  readonly detail: number;

  constructor(
    type: string,
    payload: NativeMouseEventPayload,
    bubbles: boolean
  ) {
    super(type, payload, bubbles);
    this.clientX = payload.clientX;
    this.clientY = payload.clientY;
    this.button = payload.button;
    this.buttons = payload.buttons;
    this.detail = payload.detail;
  }
}

export class GpuiKeyboardEvent extends GpuiModifierEvent {
  readonly key: string;
  readonly keyChar?: string;
  readonly repeat: boolean;

  constructor(
    type: string,
    payload: NativeKeyboardEventPayload,
    bubbles: boolean
  ) {
    super(type, payload, bubbles);
    this.key = payload.key;
    this.keyChar = payload.keyChar;
    this.repeat = payload.repeat;
  }
}

/** Raw wheel input; native scrolling runs independently of JS delivery. */
export class GpuiWheelEvent extends GpuiModifierEvent {
  readonly clientX: number;
  readonly clientY: number;
  readonly deltaX: number;
  readonly deltaY: number;
  /** 0 for pixels, 1 for lines. Positive deltas scroll right or down. */
  readonly deltaMode: NativeWheelEventPayload['deltaMode'];
  readonly touchPhase: NativeWheelEventPayload['touchPhase'];

  constructor(payload: NativeWheelEventPayload) {
    super('wheel', payload, true, false);
    this.clientX = payload.clientX;
    this.clientY = payload.clientY;
    this.deltaX = payload.deltaX;
    this.deltaY = payload.deltaY;
    this.deltaMode = payload.deltaMode;
    this.touchPhase = payload.touchPhase;
  }
}

export function createNativeEvent(payload: NativeEventPayload): Event {
  const definition = NATIVE_EVENTS[payload.eventId] as
    | NativeEventDefinition
    | undefined;
  if (!definition) {
    throw new Error(`Unknown Retend GPUI native event ID: ${payload.eventId}`);
  }

  const [type, kind, bubbles] = definition;
  switch (kind) {
    case 'mouse':
      return new GpuiMouseEvent(
        type,
        payload as NativeMouseEventPayload,
        bubbles
      );
    case 'keyboard':
      return new GpuiKeyboardEvent(
        type,
        payload as NativeKeyboardEventPayload,
        bubbles
      );
    case 'text':
      return new GpuiInputEvent(
        type as 'input' | 'change',
        payload as NativeTextEventPayload
      );
    case 'focus':
      return new GpuiFocusEvent(
        type as 'focus' | 'blur',
        payload as NativeFocusEventPayload
      );
    case 'scroll':
      return new GpuiScrollEvent(payload as NativeScrollEventPayload);
    case 'wheel':
      return new GpuiWheelEvent(payload as NativeWheelEventPayload);
    case 'resource':
      return new GpuiResourceEvent(
        type as 'load' | 'error' | 'ended',
        payload as NativeResourceEventPayload
      );
    case 'resize':
      return new GpuiElementResizeEvent(
        payload as NativeElementResizeEventPayload
      );
    case 'files':
      return new GpuiFileDragEvent(
        type as 'dragenter' | 'dragleave' | 'drop',
        payload as NativeFileDragEventPayload
      );
    case 'transition':
      return new GpuiTransitionEvent(
        type as GpuiTransitionEventType,
        payload as NativeTransitionEventPayload
      );
  }
}

/** Dispatched by a window host when the native content size changes. */
export class GpuiResizeEvent extends Event {
  readonly width: number;
  readonly height: number;

  constructor(width: number, height: number) {
    super('resize');
    this.width = width;
    this.height = height;
  }
}

/** Dispatched when tracked operating-system preferences change. */
export class GpuiSystemPreferencesEvent extends Event {
  readonly theme: GpuiSystemTheme;
  readonly accentColor: string | null;

  constructor(theme: GpuiSystemTheme, accentColor: string | null) {
    super('systempreferences');
    this.theme = theme;
    this.accentColor = accentColor;
  }
}

/** Dispatched when a recoverable application error reaches a window host. */
export class GpuiApplicationErrorEvent extends Event {
  readonly error: unknown;

  constructor(error: unknown) {
    super('applicationerror');
    this.error = error;
  }
}
