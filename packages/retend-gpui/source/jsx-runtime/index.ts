import type { AsyncDerivedCell, Cell, SourceCell } from 'retend';
import type { JSX as RetendJSX } from 'retend/jsx-runtime';

import type {
  GpuiElementResizeEvent,
  GpuiFileDragEvent,
  GpuiFocusEvent,
  GpuiResourceEvent,
  GpuiInputEvent,
  GpuiKeyboardEvent,
  GpuiMouseEvent,
  GpuiScrollEvent,
  GpuiTransitionEvent,
  GpuiWheelEvent,
} from '../events.js';
import type {
  GpuiAnchoredElement,
  GpuiAudioElement,
  GpuiButtonElement,
  GpuiDivElement,
  GpuiImageElement,
  GpuiInputElement,
  GpuiSvgElement,
  GpuiTextareaElement,
} from '../gpui-renderer.js';
import type {
  GpuiAccessibilityProps,
  GpuiAnchoredCustomProps,
  GpuiAudioCustomProps,
  GpuiButtonCustomProps,
  GpuiImgCustomProps,
  GpuiInputCustomProps,
  GpuiSvgCustomProps,
  GpuiTextareaCustomProps,
  GpuiStyleDeclarations,
} from '../types.js';

// Author-facing helpers: applications annotate their own style objects and
// component props with these before handing them to GPUI intrinsics.
export type ReactiveValue<Value> =
  | Value
  | Cell<Value>
  | AsyncDerivedCell<Value>;
/** An event listener. A Cell can hold `undefined` while there is nothing to listen for. */
export type ReactiveHandler<EventType extends Event> = ReactiveValue<
  ((event: EventType) => void) | undefined
>;
export type ReactiveProps<Props> = {
  [Key in keyof Props]?: ReactiveValue<Props[Key]>;
};
export type ReactiveStyleDeclarations = {
  [Key in keyof GpuiStyleDeclarations]?: ReactiveValue<
    GpuiStyleDeclarations[Key]
  >;
};
export type ReactiveStyle = ReactiveStyleDeclarations & {
  hover?: ReactiveStyleDeclarations;
  focused?: ReactiveStyleDeclarations;
  focusVisible?: ReactiveStyleDeclarations;
  active?: ReactiveStyleDeclarations;
};
export type ReactiveTextControlStyle = ReactiveStyle & {
  /** Placeholder text color for input and textarea. */
  placeholder?: Pick<ReactiveStyleDeclarations, 'color'>;
};
type GpuiEventModifier = 'self' | 'prevent' | 'once' | 'passive' | 'stop';
type GpuiEventModifierHandlers<Events extends object> = {
  [Key in keyof Events as Key extends string
    ? `${Key}--${GpuiEventModifier}`
    : never]?: Events[Key];
};

interface GpuiInputNativeEvents {
  onInput?: ReactiveHandler<GpuiInputEvent>;
  onChange?: ReactiveHandler<GpuiInputEvent>;
}

type GpuiInputNativeEventModifiers =
  GpuiEventModifierHandlers<GpuiInputNativeEvents>;

/** Native media/resource events. */
interface GpuiImageNativeEvents {
  onLoad?: ReactiveHandler<GpuiResourceEvent>;
  onError?: ReactiveHandler<GpuiResourceEvent>;
}

type GpuiImageNativeEventModifiers =
  GpuiEventModifierHandlers<GpuiImageNativeEvents>;

interface GpuiAudioNativeEvents {
  onEnded?: ReactiveHandler<GpuiResourceEvent>;
  onError?: ReactiveHandler<GpuiResourceEvent>;
}
type GpuiAudioNativeEventModifiers =
  GpuiEventModifierHandlers<GpuiAudioNativeEvents>;
export type ReactiveGpuiAudioCustomProps = ReactiveProps<GpuiAudioCustomProps>;
export type ReactiveGpuiAnchoredCustomProps =
  ReactiveProps<GpuiAnchoredCustomProps>;
export type ReactiveGpuiButtonCustomProps =
  ReactiveProps<GpuiButtonCustomProps>;
export type ReactiveGpuiImgCustomProps = ReactiveProps<GpuiImgCustomProps>;
export type ReactiveGpuiInputCustomProps = ReactiveProps<GpuiInputCustomProps>;
export type ReactiveGpuiSvgCustomProps = ReactiveProps<GpuiSvgCustomProps>;
export type ReactiveGpuiTextareaCustomProps =
  ReactiveProps<GpuiTextareaCustomProps>;

declare module 'retend/jsx-runtime' {
  namespace JSX {
    interface GpuiNativeEvents {
      onClick?: ReactiveHandler<GpuiMouseEvent>;
      onDblClick?: ReactiveHandler<GpuiMouseEvent>;
      onMouseDown?: ReactiveHandler<GpuiMouseEvent>;
      onMouseUp?: ReactiveHandler<GpuiMouseEvent>;
      onMouseEnter?: ReactiveHandler<GpuiMouseEvent>;
      onMouseLeave?: ReactiveHandler<GpuiMouseEvent>;
      onMouseMove?: ReactiveHandler<GpuiMouseEvent>;
      onMouseDownOutside?: ReactiveHandler<GpuiMouseEvent>;
      onContextMenu?: ReactiveHandler<GpuiMouseEvent>;
      onKeyDown?: ReactiveHandler<GpuiKeyboardEvent>;
      onKeyUp?: ReactiveHandler<GpuiKeyboardEvent>;
      onFocus?: ReactiveHandler<GpuiFocusEvent>;
      onBlur?: ReactiveHandler<GpuiFocusEvent>;
      onScroll?: ReactiveHandler<GpuiScrollEvent>;
      onWheel?: ReactiveHandler<GpuiWheelEvent>;
      onResize?: ReactiveHandler<GpuiElementResizeEvent>;
      onDragEnter?: ReactiveHandler<GpuiFileDragEvent>;
      onDragLeave?: ReactiveHandler<GpuiFileDragEvent>;
      onDrop?: ReactiveHandler<GpuiFileDragEvent>;
      onTransitionRun?: ReactiveHandler<GpuiTransitionEvent>;
      onTransitionStart?: ReactiveHandler<GpuiTransitionEvent>;
      onTransitionEnd?: ReactiveHandler<GpuiTransitionEvent>;
      onTransitionCancel?: ReactiveHandler<GpuiTransitionEvent>;
    }

    type GpuiNativeEventModifiers = GpuiEventModifierHandlers<GpuiNativeEvents>;

    interface GpuiRefAttributes<Element> {
      ref?: SourceCell<Element | null> | ((node: Element | null) => void);
    }

    /**
     * Props shared by all GPUI intrinsic elements.
     */
    interface GpuiElementProps
      extends
        IntrinsicAttributes,
        GpuiNativeEvents,
        GpuiNativeEventModifiers,
        ReactiveProps<GpuiAccessibilityProps> {
      /**
       * Retend GPUI author style. Individual properties may be `Cell`s for
       * reactive updates before the resolved snapshot crosses the native bridge.
       */
      style?: ValueOrCell<ReactiveStyle>;
      /** Native tab order. Negative values remain programmatically focusable. */
      tabIndex?: ReactiveValue<number | null>;
      /**
       * After a press on this element, keeps sending it `mousemove` and
       * `mouseup` until the release, wherever the pointer goes.
       */
      capturePointer?: ReactiveValue<boolean>;
      /**
       * Keeps presses, hover, and wheel scrolling on this element from
       * reaching what is behind it or its parents. True by default on
       * `<anchored>`, false on every other element.
       */
      occlude?: ReactiveValue<boolean>;
    }

    interface GpuiLeafProps<Element>
      extends GpuiElementProps, GpuiRefAttributes<Element> {
      children?: never;
    }

    interface GpuiDivProps
      extends GpuiElementProps, GpuiRefAttributes<GpuiDivElement> {}

    interface GpuiAnchoredProps
      extends
        GpuiElementProps,
        GpuiRefAttributes<GpuiAnchoredElement>,
        ReactiveGpuiAnchoredCustomProps {}

    interface GpuiImageProps
      extends
        GpuiLeafProps<GpuiImageElement>,
        GpuiImageNativeEvents,
        GpuiImageNativeEventModifiers,
        ReactiveGpuiImgCustomProps {}

    interface GpuiAudioProps
      extends
        GpuiLeafProps<GpuiAudioElement>,
        GpuiAudioNativeEvents,
        GpuiAudioNativeEventModifiers,
        ReactiveGpuiAudioCustomProps {}

    interface GpuiSvgProps
      extends GpuiLeafProps<GpuiSvgElement>, ReactiveGpuiSvgCustomProps {}

    interface GpuiTextControlProps<Element>
      extends
        GpuiLeafProps<Element>,
        GpuiInputNativeEvents,
        GpuiInputNativeEventModifiers {
      style?: ValueOrCell<ReactiveTextControlStyle>;
    }

    interface GpuiInputProps
      extends
        GpuiTextControlProps<GpuiInputElement>,
        ReactiveGpuiInputCustomProps {}

    interface GpuiTextareaProps
      extends
        GpuiTextControlProps<GpuiTextareaElement>,
        ReactiveGpuiTextareaCustomProps {}

    interface GpuiButtonProps
      extends
        GpuiElementProps,
        GpuiRefAttributes<GpuiButtonElement>,
        ReactiveGpuiButtonCustomProps {}

    /**
     * Intrinsic element map for GPUI JSX. Augments `retend/jsx-runtime`
     * with the Retend GPUI v1 intrinsic set.
     * Import `"retend-gpui/jsx-runtime"` in your `tsconfig.json` types to enable.
     */
    interface IntrinsicElements extends RetendJSX.IntrinsicElements {
      div: GpuiDivProps;
      anchored: GpuiAnchoredProps;
      img: GpuiImageProps;
      svg: GpuiSvgProps;
      audio: GpuiAudioProps;
      input: GpuiInputProps;
      textarea: GpuiTextareaProps;
      button: GpuiButtonProps;
    }
  }
}
