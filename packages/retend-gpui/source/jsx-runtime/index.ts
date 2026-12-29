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
  onInput?: ReactiveValue<(event: GpuiInputEvent) => void>;
  onChange?: ReactiveValue<(event: GpuiInputEvent) => void>;
}

type GpuiInputNativeEventModifiers =
  GpuiEventModifierHandlers<GpuiInputNativeEvents>;

/** Native media/resource events. */
interface GpuiImageNativeEvents {
  onLoad?: ReactiveValue<(event: GpuiResourceEvent) => void>;
  onError?: ReactiveValue<(event: GpuiResourceEvent) => void>;
}

type GpuiImageNativeEventModifiers =
  GpuiEventModifierHandlers<GpuiImageNativeEvents>;

interface GpuiAudioNativeEvents {
  onEnded?: ReactiveValue<(event: GpuiResourceEvent) => void>;
  onError?: ReactiveValue<(event: GpuiResourceEvent) => void>;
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
      onClick?: ReactiveValue<(event: GpuiMouseEvent) => void>;
      onDblClick?: ReactiveValue<(event: GpuiMouseEvent) => void>;
      onMouseDown?: ReactiveValue<(event: GpuiMouseEvent) => void>;
      onMouseUp?: ReactiveValue<(event: GpuiMouseEvent) => void>;
      onMouseEnter?: ReactiveValue<(event: GpuiMouseEvent) => void>;
      onMouseLeave?: ReactiveValue<(event: GpuiMouseEvent) => void>;
      onMouseMove?: ReactiveValue<(event: GpuiMouseEvent) => void>;
      onMouseDownOutside?: ReactiveValue<(event: GpuiMouseEvent) => void>;
      onContextMenu?: ReactiveValue<(event: GpuiMouseEvent) => void>;
      onKeyDown?: ReactiveValue<(event: GpuiKeyboardEvent) => void>;
      onKeyUp?: ReactiveValue<(event: GpuiKeyboardEvent) => void>;
      onFocus?: ReactiveValue<(event: GpuiFocusEvent) => void>;
      onBlur?: ReactiveValue<(event: GpuiFocusEvent) => void>;
      onScroll?: ReactiveValue<(event: GpuiScrollEvent) => void>;
      onWheel?: ReactiveValue<(event: GpuiWheelEvent) => void>;
      onResize?: ReactiveValue<(event: GpuiElementResizeEvent) => void>;
      onDragEnter?: ReactiveValue<(event: GpuiFileDragEvent) => void>;
      onDragLeave?: ReactiveValue<(event: GpuiFileDragEvent) => void>;
      onDrop?: ReactiveValue<(event: GpuiFileDragEvent) => void>;
      onTransitionRun?: ReactiveValue<(event: GpuiTransitionEvent) => void>;
      onTransitionStart?: ReactiveValue<(event: GpuiTransitionEvent) => void>;
      onTransitionEnd?: ReactiveValue<(event: GpuiTransitionEvent) => void>;
      onTransitionCancel?: ReactiveValue<(event: GpuiTransitionEvent) => void>;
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
