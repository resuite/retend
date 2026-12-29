import type { GpuiElement } from './tree/nodes.js';

/** Value accepted for native length properties. Numbers are logical pixels. */
export type DimensionValue = number | 'auto' | `${number}px` | `${number}%`;

export type GpuiAlign =
  | 'start'
  | 'end'
  | 'flex-start'
  | 'flex-end'
  | 'center'
  | 'baseline'
  | 'stretch';

export type GpuiContentAlign =
  | 'start'
  | 'end'
  | 'flex-start'
  | 'flex-end'
  | 'center'
  | 'stretch'
  | 'space-between'
  | 'space-around'
  | 'space-evenly';
/**
 * Hex color string in `#rrggbb` or `#rrggbbaa` form, or a CSS named color
 * keyword. Rust parses this into the Retend-owned native color representation.
 */
export type GpuiColor = `#${string}` | GpuiColorKeyword;

/** CSS named color keywords (plus `transparent`) supported by the native parser. */
export type GpuiColorKeyword =
  | 'aliceblue'
  | 'antiquewhite'
  | 'aqua'
  | 'aquamarine'
  | 'azure'
  | 'beige'
  | 'bisque'
  | 'black'
  | 'blanchedalmond'
  | 'blue'
  | 'blueviolet'
  | 'brown'
  | 'burlywood'
  | 'cadetblue'
  | 'chartreuse'
  | 'chocolate'
  | 'coral'
  | 'cornflowerblue'
  | 'cornsilk'
  | 'crimson'
  | 'cyan'
  | 'darkblue'
  | 'darkcyan'
  | 'darkgoldenrod'
  | 'darkgray'
  | 'darkgreen'
  | 'darkgrey'
  | 'darkkhaki'
  | 'darkmagenta'
  | 'darkolivegreen'
  | 'darkorange'
  | 'darkorchid'
  | 'darkred'
  | 'darksalmon'
  | 'darkseagreen'
  | 'darkslateblue'
  | 'darkslategray'
  | 'darkslategrey'
  | 'darkturquoise'
  | 'darkviolet'
  | 'deeppink'
  | 'deepskyblue'
  | 'dimgray'
  | 'dimgrey'
  | 'dodgerblue'
  | 'firebrick'
  | 'floralwhite'
  | 'forestgreen'
  | 'fuchsia'
  | 'gainsboro'
  | 'ghostwhite'
  | 'gold'
  | 'goldenrod'
  | 'gray'
  | 'green'
  | 'greenyellow'
  | 'grey'
  | 'honeydew'
  | 'hotpink'
  | 'indianred'
  | 'indigo'
  | 'ivory'
  | 'khaki'
  | 'lavender'
  | 'lavenderblush'
  | 'lawngreen'
  | 'lemonchiffon'
  | 'lightblue'
  | 'lightcoral'
  | 'lightcyan'
  | 'lightgoldenrodyellow'
  | 'lightgray'
  | 'lightgreen'
  | 'lightgrey'
  | 'lightpink'
  | 'lightsalmon'
  | 'lightseagreen'
  | 'lightskyblue'
  | 'lightslategray'
  | 'lightslategrey'
  | 'lightsteelblue'
  | 'lightyellow'
  | 'lime'
  | 'limegreen'
  | 'linen'
  | 'magenta'
  | 'maroon'
  | 'mediumaquamarine'
  | 'mediumblue'
  | 'mediumorchid'
  | 'mediumpurple'
  | 'mediumseagreen'
  | 'mediumslateblue'
  | 'mediumspringgreen'
  | 'mediumturquoise'
  | 'mediumvioletred'
  | 'midnightblue'
  | 'mintcream'
  | 'mistyrose'
  | 'moccasin'
  | 'navajowhite'
  | 'navy'
  | 'oldlace'
  | 'olive'
  | 'olivedrab'
  | 'orange'
  | 'orangered'
  | 'orchid'
  | 'palegoldenrod'
  | 'palegreen'
  | 'paleturquoise'
  | 'palevioletred'
  | 'papayawhip'
  | 'peachpuff'
  | 'peru'
  | 'pink'
  | 'plum'
  | 'powderblue'
  | 'purple'
  | 'rebeccapurple'
  | 'red'
  | 'rosybrown'
  | 'royalblue'
  | 'saddlebrown'
  | 'salmon'
  | 'sandybrown'
  | 'seagreen'
  | 'seashell'
  | 'sienna'
  | 'silver'
  | 'skyblue'
  | 'slateblue'
  | 'slategray'
  | 'slategrey'
  | 'snow'
  | 'springgreen'
  | 'steelblue'
  | 'tan'
  | 'teal'
  | 'thistle'
  | 'tomato'
  | 'turquoise'
  | 'violet'
  | 'wheat'
  | 'white'
  | 'whitesmoke'
  | 'yellow'
  | 'yellowgreen'
  | 'transparent';

export type GpuiTransitionProperty =
  | 'width'
  | 'height'
  | 'top'
  | 'right'
  | 'bottom'
  | 'left'
  | 'opacity'
  | 'borderRadius'
  | 'backgroundColor'
  | 'color'
  | 'borderColor'
  | 'scale'
  | 'rotate'
  | 'translate'
  | 'skew'
  | 'transformOrigin';

export type GpuiTransitionTimingFunction =
  | 'linear'
  | 'ease'
  | 'ease-in'
  | 'ease-out'
  | 'ease-in-out'
  | `cubic-bezier(${string})`;

export type GpuiAngle =
  | `${number}deg`
  | `${number}rad`
  | `${number}grad`
  | `${number}turn`
  | '0';
type ScaleComponent = `${number}` | `${number}%`;
type TranslationComponent = `${number}px` | `${number}%` | '0';
export type GpuiScale =
  | number
  | 'none'
  | ScaleComponent
  | `${ScaleComponent} ${ScaleComponent}`;
export type GpuiTranslate =
  | number
  | 'none'
  | TranslationComponent
  | `${TranslationComponent} ${TranslationComponent}`;
export type GpuiSkew =
  | number
  | 'none'
  | GpuiAngle
  | `${GpuiAngle} ${GpuiAngle}`;

type GpuiTransformOriginLength = `${number}px` | `${number}%` | '0';
type GpuiTransformOriginX =
  | 'left'
  | 'center'
  | 'right'
  | GpuiTransformOriginLength;
type GpuiTransformOriginY =
  | 'top'
  | 'center'
  | 'bottom'
  | GpuiTransformOriginLength;
type GpuiTransformOriginYKeyword = 'top' | 'center' | 'bottom';
export type GpuiTransformOrigin =
  | number
  | GpuiTransformOriginX
  | GpuiTransformOriginY
  | `${GpuiTransformOriginX} ${GpuiTransformOriginY}`
  | `${GpuiTransformOriginYKeyword} ${GpuiTransformOriginX}`;

export type GpuiOverflow = 'visible' | 'clip' | 'hidden' | 'auto' | 'scroll';

/** Author-style surface implemented by the Retend-owned native renderer. */
export interface GpuiStyleDeclarations {
  display?: 'block' | 'flex' | 'none';
  flexDirection?: 'row' | 'column' | 'row-reverse' | 'column-reverse';
  flexWrap?: 'nowrap' | 'wrap' | 'wrap-reverse';
  flexGrow?: number;
  flexShrink?: number;
  alignItems?: GpuiAlign;
  alignSelf?: GpuiAlign;
  alignContent?: GpuiContentAlign;
  justifyContent?: GpuiContentAlign;
  gap?: number;
  rowGap?: number;
  columnGap?: number;

  width?: DimensionValue;
  height?: DimensionValue;
  minWidth?: DimensionValue;
  minHeight?: DimensionValue;
  maxWidth?: DimensionValue;
  maxHeight?: DimensionValue;

  padding?: number;
  paddingTop?: number;
  paddingRight?: number;
  paddingBottom?: number;
  paddingLeft?: number;
  paddingInline?: number;
  paddingBlock?: number;

  margin?: DimensionValue;
  marginTop?: DimensionValue;
  marginRight?: DimensionValue;
  marginBottom?: DimensionValue;
  marginLeft?: DimensionValue;
  marginInline?: DimensionValue;
  marginBlock?: DimensionValue;

  position?: 'relative' | 'absolute';
  top?: DimensionValue;
  right?: DimensionValue;
  bottom?: DimensionValue;
  left?: DimensionValue;

  backgroundColor?: GpuiColor;
  /**
   * CSS `linear-gradient()` text, painted over `backgroundColor`, such as
   * `linear-gradient(to right, #ff7a1a, #f05a00 52%, #d94a00)`. Takes two to
   * four {@link GpuiColor}s, positions in `%`, and an angle or `to` a side.
   */
  backgroundImage?: 'none' | `linear-gradient(${string})`;
  /**
   * CSS `mask-image` linear gradient. Everything in the element is painted as
   * one picture, then faded by the gradient's alpha. Geometry is the element's
   * border box and nothing shows outside it. `'none'` removes the mask.
   */
  maskImage?: 'none' | `linear-gradient(${string})`;
  color?: GpuiColor;
  opacity?: number;

  /** Uniform scale, or space-separated x/y factors. Percentages are supported. */
  scale?: GpuiScale;
  /** Clockwise 2D rotation. Numbers are degrees. */
  rotate?: number | GpuiAngle | 'none';
  /** Numbers are x pixels; strings accept x/y px or border-box percentages. */
  translate?: GpuiTranslate;
  /** Retend extension: x/y skew angles. Numbers are x degrees. */
  skew?: GpuiSkew;
  /**
   * Transform origin relative to the border box. Accepts CSS-style
   * `transform-origin` values: keywords (`left`, `center`, `right`, `top`,
   * `bottom`), `px`/percentage lengths, or two space-separated `x y` values.
   * A `y x` swap is only accepted for keyword-led pairs such as `top left`.
   * Numbers are x pixels with y defaulting to 50%. Defaults to `50% 50%`.
   */
  transformOrigin?: GpuiTransformOrigin;

  borderWidth?: number;
  /** Border line style. Defaults to `'solid'`. */
  borderStyle?: 'solid' | 'dashed';
  /** One side's width, over `borderWidth`. Every side has the same color. */
  borderTopWidth?: number;
  borderRightWidth?: number;
  borderBottomWidth?: number;
  borderLeftWidth?: number;
  borderColor?: GpuiColor;
  borderRadius?: number;
  /** One corner's radius, over `borderRadius`. */
  borderTopLeftRadius?: number;
  borderTopRightRadius?: number;
  borderBottomRightRadius?: number;
  borderBottomLeftRadius?: number;
  /**
   * CSS `box-shadow` text: `none`, or comma-separated shadows such as
   * `0 1px 2px #0000000d, inset 0 1px 0 white`. Lengths are `px` or `0`, and
   * every shadow needs a {@link GpuiColor}.
   */
  boxShadow?: string;
  /** A line around the element that takes no layout space. */
  outlineWidth?: number;
  outlineColor?: GpuiColor;
  /** Gap between the element and its outline. Negative values move it inside. */
  outlineOffset?: number;

  fontSize?: number;
  fontFamily?: string;
  fontWeight?: number | 'normal' | 'bold';
  /** Has no effect on the text in a `textarea`. */
  textAlign?: 'left' | 'center' | 'right';
  lineHeight?: number;
  /** `ellipsis` ends text that does not fit with `…`. Needs `overflow: 'hidden'`. */
  textOverflow?: 'clip' | 'ellipsis';
  /** `tabular-nums` gives every digit the same width. */
  fontVariantNumeric?: 'normal' | 'tabular-nums';
  /** Native cursor shown over this element. */
  cursor?:
    | 'auto'
    | 'default'
    | 'pointer'
    | 'text'
    | 'crosshair'
    | 'grab'
    | 'grabbing'
    | 'w-resize'
    | 'e-resize'
    | 'ew-resize'
    | 'n-resize'
    | 's-resize'
    | 'ns-resize'
    | 'nesw-resize'
    | 'nwse-resize'
    | 'col-resize'
    | 'row-resize'
    | 'vertical-text'
    | 'not-allowed'
    | 'alias'
    | 'copy'
    | 'context-menu';
  /** Subtree pointer targeting. `none` passes through; descendant `auto` does not opt back in. Keyboard focus is unaffected. */
  pointerEvents?: 'auto' | 'none';
  /** Whether ordinary rendered text can be selected. Inherited by descendants. */
  userSelect?: 'text' | 'none';
  whiteSpace?: 'normal' | 'nowrap';
  overflow?: GpuiOverflow;
  /** One axis, over `overflow`. */
  overflowX?: GpuiOverflow;
  overflowY?: GpuiOverflow;
  /** `none` hides the scrollbars of an element that still scrolls. */
  scrollbarWidth?: 'auto' | 'none';

  transitionProperty?: GpuiTransitionProperty | GpuiTransitionProperty[];
  transitionDuration?: string;
  transitionDelay?: string;
  transitionTimingFunction?: GpuiTransitionTimingFunction;
}

export interface GpuiStyle extends GpuiStyleDeclarations {
  hover?: GpuiStyleDeclarations;
  focused?: GpuiStyleDeclarations;
  /** Focus while the user is navigating by keyboard, as CSS `:focus-visible`. */
  focusVisible?: GpuiStyleDeclarations;
  active?: GpuiStyleDeclarations;
}

export interface GpuiTextControlStyle extends GpuiStyle {
  /** Placeholder text color for native input and textarea controls. */
  placeholder?: Pick<GpuiStyleDeclarations, 'color'>;
}

/** Logical scroll offset of a native scroll container. */
export interface GpuiScrollOffset {
  x: number;
  y: number;
}

export interface GpuiMeasurement {
  /** Left edge of the transformed border box, in window coordinates. */
  x: number;
  /** Top edge of the transformed border box, in window coordinates. */
  y: number;
  /** Width of the transformed border box's axis-aligned bounds. */
  width: number;
  /** Height of the transformed border box's axis-aligned bounds. */
  height: number;
  /** Width of the element's scrollable content extent; ignores descendant transforms. */
  scrollWidth: number;
  /** Height of the element's scrollable content extent; ignores descendant transforms. */
  scrollHeight: number;
}

/** Native intrinsic tag names. Text remains ordinary JSX content. */
export const GPUI_ELEMENT_TYPES = [
  'div',
  'img',
  'input',
  'textarea',
  'anchored',
  'button',
  'svg',
  'audio',
] as const;

/** Union of currently supported intrinsic element tag names. */
export type GpuiElementType = (typeof GPUI_ELEMENT_TYPES)[number];

/**
 * Custom props for `<img>`.
 */
export interface GpuiImgCustomProps {
  /** Image source: an HTTP(S) URL, a `file:` URL, or an imported asset. */
  src?: string;
  /** How the image should scale within its bounds. */
  objectFit?: 'fill' | 'contain' | 'cover' | 'scaleDown' | 'none';
  /** Accessible text announced for the image. */
  alt?: string;
}

/**
 * Custom props for `<svg>`: a monochrome vector icon painted in the
 * inherited text `color`, like CSS `currentColor`. Full-color SVG artwork
 * belongs in `<img>`.
 */
export interface GpuiSvgCustomProps {
  /**
   * Inline SVG markup, such as a string from `import icon from './icon.svg?raw'`.
   * Takes precedence over `src` when both are set.
   */
  content?: string;
  /** Local SVG file: a root-relative path, an imported asset, or a `file:` URL. */
  src?: string;
  /** Accessible text announced for the icon. */
  alt?: string;
}

/** Non-visual native audio playback. */
export interface GpuiAudioCustomProps {
  /** Local file URL, absolute path, or imported audio asset. */
  src?: string;
  autoPlay?: boolean;
  loop?: boolean;
  muted?: boolean;
  /** Playback volume between 0 and 1. */
  volume?: number;
}

/** Props that change how the user may edit a text control. */
interface GpuiTextEditingProps {
  /** Ignores all input, and Tab skips the control. */
  disabled?: boolean | null;
  /** Lets the user select and copy the text, but not change it. */
  readOnly?: boolean | null;
}

export interface GpuiInputCustomProps extends GpuiTextEditingProps {
  /** `password` hides the characters. */
  type?: 'text' | 'password';
  /** Longest text the user can type. A paste that would exceed it is refused. */
  maxLength?: number | null;
  /** Controlled single-line native value. */
  value?: string;
  /** Text shown while the control is empty. */
  placeholder?: string;
}

export interface GpuiTextareaCustomProps extends GpuiTextEditingProps {
  /** Controlled multi-line native value. */
  value?: string;
  /** Text shown while the control is empty. */
  placeholder?: string;
  /** Minimum visible row count while auto-sizing. */
  minRows?: number;
  /** Maximum visible row count while auto-sizing. */
  maxRows?: number;
}

export interface GpuiButtonCustomProps {
  /** When true, the button ignores pointer and keyboard activation and is skipped by Tab. */
  disabled?: boolean | null;
}

export interface GpuiPoint {
  x: number;
  y: number;
}

/** The ARIA roles that reach screen readers. */
export type GpuiRole =
  | 'alert'
  | 'alertdialog'
  | 'article'
  | 'button'
  | 'cell'
  | 'checkbox'
  | 'columnheader'
  | 'combobox'
  | 'dialog'
  | 'form'
  | 'grid'
  | 'gridcell'
  | 'group'
  | 'heading'
  | 'img'
  | 'link'
  | 'list'
  | 'listbox'
  | 'listitem'
  | 'main'
  | 'menu'
  | 'menubar'
  | 'menuitem'
  | 'menuitemcheckbox'
  | 'menuitemradio'
  | 'navigation'
  | 'option'
  | 'progressbar'
  | 'radio'
  | 'radiogroup'
  | 'region'
  | 'row'
  | 'rowgroup'
  | 'rowheader'
  | 'search'
  | 'searchbox'
  | 'separator'
  | 'slider'
  | 'spinbutton'
  | 'status'
  | 'switch'
  | 'tab'
  | 'table'
  | 'tablist'
  | 'tabpanel'
  | 'textbox'
  | 'toolbar'
  | 'tooltip'
  | 'tree'
  | 'treeitem';

/** What screen readers are told about an element. */
export interface GpuiAccessibilityProps {
  role?: GpuiRole | null;
  ariaLabel?: string | null;
  ariaDescription?: string | null;
  ariaSelected?: boolean | null;
  ariaExpanded?: boolean | null;
  ariaChecked?: boolean | 'mixed' | null;
  ariaLevel?: number | null;
  ariaPosInSet?: number | null;
  ariaSetSize?: number | null;
  ariaOrientation?: 'horizontal' | 'vertical' | null;
  ariaValueNow?: number | null;
  ariaValueMin?: number | null;
  ariaValueMax?: number | null;
  ariaValueText?: string | null;
}

/** Native anchored/deferred floating-layer configuration. */
export interface GpuiAnchoredCustomProps {
  /**
   * Element to place the layer next to, wherever the layer is in the tree. The
   * layer follows it, and is hidden while the element is not on screen.
   */
  anchor?: GpuiElement | null;
  /**
   * Keeps keyboard focus inside the layer while it is on screen, and gives the
   * focus back afterwards, as `showModal()` does for `<dialog>`.
   */
  modal?: boolean;
  /** Explicit anchor position in window coordinates. Omit to anchor at this element's parent-relative slot. */
  position?: GpuiPoint | null;
  /** Side of the local trigger edge to place the floating content on. */
  side?: 'top' | 'right' | 'bottom' | 'left';
  /** Alignment along the selected side. */
  align?: 'start' | 'center' | 'end';
  /** Distance from the selected side in logical pixels. */
  gap?: number;
  /** Additional x/y adjustment after side positioning. */
  offset?: GpuiPoint | null;
  /** Collision policy when the layer would overflow the window. */
  fit?: 'switch' | 'snap';
  /** Distance to keep from the window edge when the layer is moved back inside. @default 8 */
  snapMargin?: number;
  /** Paint in GPUI's deferred layer so the content floats above normal content. */
  deferred?: boolean;
  /** Deferred-layer ordering priority. */
  priority?: number;
}

export interface GpuiSelection {
  start: number;
  end: number;
}
