use std::collections::HashSet;
use std::sync::{LazyLock, Mutex, PoisonError};

use gpui::Styled;

use crate::motion::TransitionSpec;
use crate::protocol::PropertyValue;
use crate::protocol_generated::PropertyId;

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub enum DisplayValue {
    #[default]
    Block,
    Flex,
    None,
}

pub type FlexDirectionValue = gpui::FlexDirection;
pub type FlexWrapValue = gpui::FlexWrap;
pub type AlignValue = gpui::AlignItems;
pub type ContentAlignValue = gpui::AlignContent;
pub type PositionValue = gpui::Position;

pub type TextAlignValue = gpui::TextAlign;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum WhiteSpaceValue {
    Normal,
    NoWrap,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum UserSelectValue {
    #[default]
    Text,
    None,
}

/// From the least to the most scrolling, so that `max` finds what an element
/// with two different axes needs.
#[derive(Clone, Copy, Debug, Default, Eq, Ord, PartialEq, PartialOrd)]
pub enum OverflowValue {
    #[default]
    Visible,
    Clip,
    Hidden,
    Auto,
    Scroll,
}

impl OverflowValue {
    pub fn is_scroll_container(self) -> bool {
        matches!(self, Self::Hidden | Self::Auto | Self::Scroll)
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum LengthValue {
    Auto,
    Pixels(f32),
    Percent(f32),
}

// Keep each property's storage, parser, and GPUI mapping in one declaration.
macro_rules! native_style {
    (
        direct { $($direct:ident: $direct_type:ty => $direct_id:ident($direct_parse:path);)* }
        methods { $($field:ident: $type:ty => $id:ident($parse:path), $method:ident($convert:path);)* }
        custom { $($custom:ident: $custom_type:ty => $custom_id:ident($custom_parse:path);)* }
    ) => {
        #[derive(Clone, Debug, Default)]
        pub struct NativeStyle {
            /// `None` until the author declares `display`; the renderer supplies
            /// kind-specific defaults before applying author declarations.
            pub display: Option<DisplayValue>,
            pub overflow: OverflowValue,
            pub transition: TransitionSpec,
            $(pub $direct: Option<$direct_type>,)*
            $(pub $field: Option<$type>,)*
            $(pub $custom: Option<$custom_type>,)*
        }

        impl NativeStyle {
            pub fn supports_property(property: PropertyId) -> bool {
                if TransitionSpec::supports_property(property) {
                    return true;
                }
                matches!(
                    property,
                    PropertyId::Display
                        | PropertyId::Overflow
                        $(| PropertyId::$direct_id)*
                        $(| PropertyId::$id)*
                        $(| PropertyId::$custom_id)*
                )
            }

            /// Applies one supported author-style declaration. Invalid semantic values
            /// clear that declaration instead of poisoning the renderer.
            pub fn set_property(&mut self, property: PropertyId, value: &PropertyValue) -> bool {
                if self.transition.set_property(property, value) {
                    return true;
                }
                match property {
                    PropertyId::Display => self.display = parse_display(value),
                    PropertyId::Overflow => self.overflow = parse_overflow(value).unwrap_or_default(),
                    $(PropertyId::$direct_id => self.$direct = $direct_parse(value),)*
                    $(PropertyId::$id => self.$field = $parse(value),)*
                    $(PropertyId::$custom_id => self.$custom = $custom_parse(value),)*
                    _ => return false,
                }
                true
            }

            fn apply_fields<T: Styled>(&self, mut element: T) -> T {
                $(if let Some(value) = self.$direct {
                    element.style().$direct = Some(value);
                })*
                $(if let Some(value) = &self.$field {
                    element = element.$method($convert(value.to_owned()));
                })*
                element
            }
        }
    };
}

native_style! {
    direct {
        border_style: gpui::BorderStyle => BorderStyle(parse_border_style);
        flex_direction: FlexDirectionValue => FlexDirection(parse_flex_direction);
        flex_wrap: FlexWrapValue => FlexWrap(parse_flex_wrap);
        flex_grow: f32 => FlexGrow(parse_nonnegative_number);
        flex_shrink: f32 => FlexShrink(parse_nonnegative_number);
        align_items: AlignValue => AlignItems(parse_align);
        align_self: AlignValue => AlignSelf(parse_align);
        align_content: ContentAlignValue => AlignContent(parse_content_align);
        justify_content: ContentAlignValue => JustifyContent(parse_content_align);
        position: PositionValue => Position(parse_position);
        mouse_cursor: gpui::CursorStyle => Cursor(parse_cursor);
    }
    methods {
        width: LengthValue => Width(parse_nonnegative_length), w(to_gpui_length);
        height: LengthValue => Height(parse_nonnegative_length), h(to_gpui_length);
        min_width: LengthValue => MinWidth(parse_nonnegative_length), min_w(to_gpui_length);
        min_height: LengthValue => MinHeight(parse_nonnegative_length), min_h(to_gpui_length);
        max_width: LengthValue => MaxWidth(parse_nonnegative_length), max_w(to_gpui_length);
        max_height: LengthValue => MaxHeight(parse_nonnegative_length), max_h(to_gpui_length);
        padding: f32 => Padding(parse_nonnegative_number), p(gpui::px);
        padding_inline: f32 => PaddingInline(parse_nonnegative_number), px(gpui::px);
        padding_block: f32 => PaddingBlock(parse_nonnegative_number), py(gpui::px);
        padding_top: f32 => PaddingTop(parse_nonnegative_number), pt(gpui::px);
        padding_right: f32 => PaddingRight(parse_nonnegative_number), pr(gpui::px);
        padding_bottom: f32 => PaddingBottom(parse_nonnegative_number), pb(gpui::px);
        padding_left: f32 => PaddingLeft(parse_nonnegative_number), pl(gpui::px);
        margin: LengthValue => Margin(parse_length), m(to_gpui_length);
        margin_inline: LengthValue => MarginInline(parse_length), mx(to_gpui_length);
        margin_block: LengthValue => MarginBlock(parse_length), my(to_gpui_length);
        margin_top: LengthValue => MarginTop(parse_length), mt(to_gpui_length);
        margin_right: LengthValue => MarginRight(parse_length), mr(to_gpui_length);
        margin_bottom: LengthValue => MarginBottom(parse_length), mb(to_gpui_length);
        margin_left: LengthValue => MarginLeft(parse_length), ml(to_gpui_length);
        top: LengthValue => Top(parse_length), top(to_gpui_length);
        right: LengthValue => Right(parse_length), right(to_gpui_length);
        bottom: LengthValue => Bottom(parse_length), bottom(to_gpui_length);
        left: LengthValue => Left(parse_length), left(to_gpui_length);
        background_color: u32 => BackgroundColor(parse_color), bg(gpui::rgba);
        color: u32 => Color(parse_color), text_color(gpui::rgba);
        opacity: f32 => Opacity(parse_opacity), opacity(std::convert::identity);
        border_width: f32 => BorderWidth(parse_nonnegative_number), border(gpui::px);
        border_color: u32 => BorderColor(parse_color), border_color(gpui::rgba);
        border_top_width: f32 => BorderTopWidth(parse_nonnegative_number), border_t(gpui::px);
        border_right_width: f32 => BorderRightWidth(parse_nonnegative_number), border_r(gpui::px);
        border_bottom_width: f32 => BorderBottomWidth(parse_nonnegative_number), border_b(gpui::px);
        border_left_width: f32 => BorderLeftWidth(parse_nonnegative_number), border_l(gpui::px);
        border_radius: f32 => BorderRadius(parse_nonnegative_number), rounded(gpui::px);
        border_top_left_radius: f32 => BorderTopLeftRadius(parse_nonnegative_number), rounded_tl(gpui::px);
        border_top_right_radius: f32 => BorderTopRightRadius(parse_nonnegative_number), rounded_tr(gpui::px);
        border_bottom_right_radius: f32 => BorderBottomRightRadius(parse_nonnegative_number), rounded_br(gpui::px);
        border_bottom_left_radius: f32 => BorderBottomLeftRadius(parse_nonnegative_number), rounded_bl(gpui::px);
        box_shadow: Vec<gpui::BoxShadow> => BoxShadow(parse_box_shadow), shadow(std::convert::identity);
        outline_width: f32 => OutlineWidth(parse_nonnegative_number), outline_width(gpui::px);
        outline_color: u32 => OutlineColor(parse_color), outline_color(gpui::rgba);
        outline_offset: f32 => OutlineOffset(parse_number), outline_offset(gpui::px);
        font_size: f32 => FontSize(parse_nonnegative_number), text_size(gpui::px);
        font_family: String => FontFamily(parse_string), font_family(std::convert::identity);
        font_weight: f32 => FontWeight(parse_font_weight), font_weight(gpui::FontWeight);
        text_align: TextAlignValue => TextAlign(parse_text_align), text_align(std::convert::identity);
        line_height: f32 => LineHeight(parse_nonnegative_number), line_height(gpui::px);
        text_overflow: gpui::TextOverflow => TextOverflow(parse_text_overflow), text_overflow(std::convert::identity);
        font_variant_numeric: gpui::FontFeatures => FontVariantNumeric(parse_font_variant_numeric), font_features(std::convert::identity);
    }
    custom {
        background_image: crate::gradient::LinearGradient => BackgroundImage(parse_background_image);
        mask_image: crate::gradient::LinearGradient => MaskImage(parse_mask_image);
        scale: [f32; 2] => Scale(crate::transform::parse_scale);
        rotate: f32 => Rotate(crate::transform::parse_rotate);
        translate: crate::transform::Translation => Translate(crate::transform::parse_translate);
        skew: [f32; 2] => Skew(crate::transform::parse_skew);
        transform_origin: crate::transform::TransformOrigin => TransformOrigin(crate::transform::parse_transform_origin);
        gap: f32 => Gap(parse_nonnegative_number);
        row_gap: f32 => RowGap(parse_nonnegative_number);
        column_gap: f32 => ColumnGap(parse_nonnegative_number);
        white_space: WhiteSpaceValue => WhiteSpace(parse_white_space);
        overflow_x: OverflowValue => OverflowX(parse_overflow);
        overflow_y: OverflowValue => OverflowY(parse_overflow);
        scrollbar_hidden: bool => ScrollbarWidth(parse_scrollbar_width);
        pointer_events: bool => PointerEvents(parse_pointer_events);
        user_select: UserSelectValue => UserSelect(parse_user_select);
    }
}

impl NativeStyle {
    pub fn apply<T: Styled>(&self, mut element: T) -> T {
        if let Some(display) = self.display {
            element = match display {
                DisplayValue::Block => element.block(),
                DisplayValue::Flex => element.flex(),
                DisplayValue::None => element.hidden(),
            };
        }
        element = self.apply_fields(element);
        if let Some(gradient) = &self.background_image {
            let background = &mut element.style().background;
            let color = background
                .as_ref()
                .and_then(gpui::Fill::color)
                .and_then(|color| color.as_solid());
            if let Some(fill) = gradient.background(color.map(Into::into)) {
                *background = Some(fill.into());
            }
        }
        if let Some(mask) = self
            .mask_image
            .as_ref()
            .and_then(crate::gradient::LinearGradient::mask)
        {
            // A mask uses the gradient's own alpha; the element's background
            // color does not show through its stops.
            element.style().mask_image = Some(mask);
        }
        if let Some(value) = self.row_gap.or(self.gap) {
            element.style().gap.height = Some(gpui::px(value).into());
        }
        if let Some(value) = self.column_gap.or(self.gap) {
            element.style().gap.width = Some(gpui::px(value).into());
        }
        if let Some(white_space) = self.white_space {
            element = match white_space {
                WhiteSpaceValue::Normal => element.whitespace_normal(),
                WhiteSpaceValue::NoWrap => element.whitespace_nowrap(),
            };
        }
        let style = element.style();
        let (x, y) = self.overflow_axes();
        style.overflow.x = to_gpui_overflow(x);
        style.overflow.y = to_gpui_overflow(y);
        if self.overflow_x.is_some() || self.overflow_y.is_some() {
            // GPUI otherwise turns vertical wheel movement into horizontal
            // scrolling when only one axis scrolls.
            style.restrict_scroll_to_axis = Some(true);
        }
        element
    }

    /// The overflow that decides whether this element scrolls and shows
    /// scrollbars: whichever axis scrolls, or `overflow` itself.
    pub fn scroll_overflow(&self) -> OverflowValue {
        let (x, y) = self.overflow_axes();
        x.max(y)
    }

    /// Horizontal, then vertical.
    fn overflow_axes(&self) -> (OverflowValue, OverflowValue) {
        (
            self.overflow_x.unwrap_or(self.overflow),
            self.overflow_y.unwrap_or(self.overflow),
        )
    }

    /// The scrollbars to show, if any, and when.
    pub fn scrollbars(&self) -> Option<(gpui_base::ScrollbarAxis, gpui_base::ScrollbarMode)> {
        use gpui_base::{ScrollbarAxis, ScrollbarMode};
        if self.scrollbar_hidden == Some(true) {
            return None;
        }
        let (x, y) = self.overflow_axes();
        let axis = match (x >= OverflowValue::Auto, y >= OverflowValue::Auto) {
            (true, true) => ScrollbarAxis::Both,
            (true, false) => ScrollbarAxis::Horizontal,
            (false, true) => ScrollbarAxis::Vertical,
            (false, false) => return None,
        };
        let mode = match x.max(y) {
            OverflowValue::Scroll => ScrollbarMode::Always,
            _ => ScrollbarMode::Scrolling,
        };
        Some((axis, mode))
    }
}

fn to_gpui_overflow(value: OverflowValue) -> Option<gpui::Overflow> {
    match value {
        OverflowValue::Visible => None,
        OverflowValue::Clip | OverflowValue::Hidden => Some(gpui::Overflow::Hidden),
        OverflowValue::Auto | OverflowValue::Scroll => Some(gpui::Overflow::Scroll),
    }
}

fn parse_text_overflow(value: &PropertyValue) -> Option<gpui::TextOverflow> {
    match value {
        PropertyValue::String(value) if value == "ellipsis" => {
            Some(gpui::TextOverflow::Truncate("\u{2026}".into()))
        }
        _ => None,
    }
}

fn parse_font_variant_numeric(value: &PropertyValue) -> Option<gpui::FontFeatures> {
    let features = match value {
        PropertyValue::String(value) if value == "tabular-nums" => vec![("tnum".into(), 1)],
        PropertyValue::String(value) if value == "normal" => Vec::new(),
        _ => return None,
    };
    Some(gpui::FontFeatures(features.into()))
}

fn parse_scrollbar_width(value: &PropertyValue) -> Option<bool> {
    match value {
        PropertyValue::String(value) if value == "none" => Some(true),
        PropertyValue::String(value) if value == "auto" => Some(false),
        _ => None,
    }
}

fn to_gpui_length(value: LengthValue) -> gpui::Length {
    match value {
        LengthValue::Auto => gpui::Length::Auto,
        LengthValue::Pixels(value) => gpui::px(value).into(),
        LengthValue::Percent(value) => gpui::relative(value / 100.0).into(),
    }
}

fn parse_string(value: &PropertyValue) -> Option<String> {
    match value {
        PropertyValue::String(value) if !value.is_empty() => Some(value.clone()),
        _ => None,
    }
}

pub(crate) fn parse_number(value: &PropertyValue) -> Option<f32> {
    let PropertyValue::Number(value) = value else {
        return None;
    };
    let value = *value as f32;
    value.is_finite().then_some(value)
}

fn parse_nonnegative_number(value: &PropertyValue) -> Option<f32> {
    parse_number(value).filter(|value| *value >= 0.0)
}

fn parse_opacity(value: &PropertyValue) -> Option<f32> {
    parse_number(value).filter(|value| (0.0..=1.0).contains(value))
}

fn parse_font_weight(value: &PropertyValue) -> Option<f32> {
    match value {
        PropertyValue::Number(_) => parse_nonnegative_number(value),
        PropertyValue::String(value) => match value.as_str() {
            "normal" => Some(400.0),
            "bold" => Some(700.0),
            _ => None,
        },
        _ => None,
    }
}

macro_rules! string_enum_parser {
    ($name:ident, $type:ty, $($value:literal => $variant:path),+ $(,)?) => {
        fn $name(value: &PropertyValue) -> Option<$type> {
            let PropertyValue::String(value) = value else {
                return None;
            };
            match value.as_str() {
                $($value => Some($variant),)+
                _ => None,
            }
        }
    };
}

string_enum_parser!(
    parse_border_style,
    gpui::BorderStyle,
    "solid" => gpui::BorderStyle::Solid,
    "dashed" => gpui::BorderStyle::Dashed,
);
string_enum_parser!(
    parse_display,
    DisplayValue,
    "block" => DisplayValue::Block,
    "flex" => DisplayValue::Flex,
    "none" => DisplayValue::None,
);
string_enum_parser!(
    parse_flex_direction,
    FlexDirectionValue,
    "row" => FlexDirectionValue::Row,
    "column" => FlexDirectionValue::Column,
    "row-reverse" => FlexDirectionValue::RowReverse,
    "column-reverse" => FlexDirectionValue::ColumnReverse,
);
string_enum_parser!(
    parse_flex_wrap,
    FlexWrapValue,
    "nowrap" => FlexWrapValue::NoWrap,
    "wrap" => FlexWrapValue::Wrap,
    "wrap-reverse" => FlexWrapValue::WrapReverse,
);
string_enum_parser!(
    parse_align,
    AlignValue,
    "start" => AlignValue::Start,
    "end" => AlignValue::End,
    "flex-start" => AlignValue::FlexStart,
    "flex-end" => AlignValue::FlexEnd,
    "center" => AlignValue::Center,
    "baseline" => AlignValue::Baseline,
    "stretch" => AlignValue::Stretch,
);
string_enum_parser!(
    parse_content_align,
    ContentAlignValue,
    "start" => ContentAlignValue::Start,
    "end" => ContentAlignValue::End,
    "flex-start" => ContentAlignValue::FlexStart,
    "flex-end" => ContentAlignValue::FlexEnd,
    "center" => ContentAlignValue::Center,
    "stretch" => ContentAlignValue::Stretch,
    "space-between" => ContentAlignValue::SpaceBetween,
    "space-around" => ContentAlignValue::SpaceAround,
    "space-evenly" => ContentAlignValue::SpaceEvenly,
);
string_enum_parser!(
    parse_position,
    PositionValue,
    "relative" => PositionValue::Relative,
    "absolute" => PositionValue::Absolute,
);
string_enum_parser!(
    parse_text_align,
    TextAlignValue,
    "left" => TextAlignValue::Left,
    "center" => TextAlignValue::Center,
    "right" => TextAlignValue::Right,
);
fn parse_pointer_events(value: &PropertyValue) -> Option<bool> {
    match value {
        PropertyValue::String(value) if value == "auto" => Some(true),
        PropertyValue::String(value) if value == "none" => Some(false),
        _ => None,
    }
}
string_enum_parser!(
    parse_cursor,
    gpui::CursorStyle,
    "auto" => gpui::CursorStyle::Arrow,
    "default" => gpui::CursorStyle::Arrow,
    "pointer" => gpui::CursorStyle::PointingHand,
    "text" => gpui::CursorStyle::IBeam,
    "crosshair" => gpui::CursorStyle::Crosshair,
    "grab" => gpui::CursorStyle::OpenHand,
    "grabbing" => gpui::CursorStyle::ClosedHand,
    "w-resize" => gpui::CursorStyle::ResizeLeft,
    "e-resize" => gpui::CursorStyle::ResizeRight,
    "ew-resize" => gpui::CursorStyle::ResizeLeftRight,
    "n-resize" => gpui::CursorStyle::ResizeUp,
    "s-resize" => gpui::CursorStyle::ResizeDown,
    "ns-resize" => gpui::CursorStyle::ResizeUpDown,
    "nesw-resize" => gpui::CursorStyle::ResizeUpRightDownLeft,
    "nwse-resize" => gpui::CursorStyle::ResizeUpLeftDownRight,
    "col-resize" => gpui::CursorStyle::ResizeColumn,
    "row-resize" => gpui::CursorStyle::ResizeRow,
    "vertical-text" => gpui::CursorStyle::IBeamCursorForVerticalLayout,
    "not-allowed" => gpui::CursorStyle::OperationNotAllowed,
    "alias" => gpui::CursorStyle::DragLink,
    "copy" => gpui::CursorStyle::DragCopy,
    "context-menu" => gpui::CursorStyle::ContextualMenu,
);
string_enum_parser!(
    parse_white_space,
    WhiteSpaceValue,
    "normal" => WhiteSpaceValue::Normal,
    "nowrap" => WhiteSpaceValue::NoWrap,
);
string_enum_parser!(
    parse_user_select,
    UserSelectValue,
    "text" => UserSelectValue::Text,
    "none" => UserSelectValue::None,
);
string_enum_parser!(
    parse_overflow,
    OverflowValue,
    "visible" => OverflowValue::Visible,
    "clip" => OverflowValue::Clip,
    "hidden" => OverflowValue::Hidden,
    "auto" => OverflowValue::Auto,
    "scroll" => OverflowValue::Scroll,
);

fn parse_length(value: &PropertyValue) -> Option<LengthValue> {
    match value {
        PropertyValue::Number(_) => parse_number(value).map(LengthValue::Pixels),
        PropertyValue::String(value) => {
            let value = value.trim();
            if value == "auto" {
                return Some(LengthValue::Auto);
            }
            let (value, unit): (&str, fn(f32) -> LengthValue) =
                if let Some(value) = value.strip_suffix('%') {
                    (value, LengthValue::Percent)
                } else {
                    (value.strip_suffix("px")?, LengthValue::Pixels)
                };
            value
                .trim()
                .parse::<f32>()
                .ok()
                .filter(|value| value.is_finite())
                .map(unit)
        }
        _ => None,
    }
}

fn parse_nonnegative_length(value: &PropertyValue) -> Option<LengthValue> {
    parse_length(value).filter(|value| match value {
        LengthValue::Auto => true,
        LengthValue::Pixels(value) | LengthValue::Percent(value) => *value >= 0.0,
    })
}

pub(crate) fn parse_color(value: &PropertyValue) -> Option<u32> {
    match value {
        PropertyValue::String(value) => parse_color_text(value.trim()),
        _ => None,
    }
}

pub(crate) fn parse_color_text(value: &str) -> Option<u32> {
    if let Some(hex) = value.strip_prefix('#') {
        return parse_hex_color(hex);
    }
    // CSS color keywords are ASCII case-insensitive. `currentcolor` and
    // system colors resolve against element context, so they stay unsupported.
    let keyword = value.to_ascii_lowercase();
    if keyword == "transparent" {
        return Some(0x00000000);
    }
    parse_named_color(&keyword)
}

fn parse_hex_color(hex: &str) -> Option<u32> {
    let byte = |range| u8::from_str_radix(hex.get(range)?, 16).ok();
    let nibble = |index| {
        let value = u8::from_str_radix(hex.get(index..index + 1)?, 16).ok()?;
        Some((value << 4) | value)
    };
    let (r, g, b, a) = match hex.len() {
        3 => (nibble(0)?, nibble(1)?, nibble(2)?, 0xff),
        4 => (nibble(0)?, nibble(1)?, nibble(2)?, nibble(3)?),
        6 => (byte(0..2)?, byte(2..4)?, byte(4..6)?, 0xff),
        8 => (byte(0..2)?, byte(2..4)?, byte(4..6)?, byte(6..8)?),
        _ => return None,
    };
    Some(u32::from_be_bytes([r, g, b, a]))
}

fn parse_named_color(value: &str) -> Option<u32> {
    Some(match value {
        "aliceblue" => 0xf0f8ffff,
        "antiquewhite" => 0xfaebd7ff,
        "aqua" => 0x00ffffff,
        "aquamarine" => 0x7fffd4ff,
        "azure" => 0xf0ffffff,
        "beige" => 0xf5f5dcff,
        "bisque" => 0xffe4c4ff,
        "black" => 0x000000ff,
        "blanchedalmond" => 0xffebcdff,
        "blue" => 0x0000ffff,
        "blueviolet" => 0x8a2be2ff,
        "brown" => 0xa52a2aff,
        "burlywood" => 0xdeb887ff,
        "cadetblue" => 0x5f9ea0ff,
        "chartreuse" => 0x7fff00ff,
        "chocolate" => 0xd2691eff,
        "coral" => 0xff7f50ff,
        "cornflowerblue" => 0x6495edff,
        "cornsilk" => 0xfff8dcff,
        "crimson" => 0xdc143cff,
        "cyan" => 0x00ffffff,
        "darkblue" => 0x00008bff,
        "darkcyan" => 0x008b8bff,
        "darkgoldenrod" => 0xb8860bff,
        "darkgray" => 0xa9a9a9ff,
        "darkgreen" => 0x006400ff,
        "darkgrey" => 0xa9a9a9ff,
        "darkkhaki" => 0xbdb76bff,
        "darkmagenta" => 0x8b008bff,
        "darkolivegreen" => 0x556b2fff,
        "darkorange" => 0xff8c00ff,
        "darkorchid" => 0x9932ccff,
        "darkred" => 0x8b0000ff,
        "darksalmon" => 0xe9967aff,
        "darkseagreen" => 0x8fbc8fff,
        "darkslateblue" => 0x483d8bff,
        "darkslategray" => 0x2f4f4fff,
        "darkslategrey" => 0x2f4f4fff,
        "darkturquoise" => 0x00ced1ff,
        "darkviolet" => 0x9400d3ff,
        "deeppink" => 0xff1493ff,
        "deepskyblue" => 0x00bfffff,
        "dimgray" => 0x696969ff,
        "dimgrey" => 0x696969ff,
        "dodgerblue" => 0x1e90ffff,
        "firebrick" => 0xb22222ff,
        "floralwhite" => 0xfffaf0ff,
        "forestgreen" => 0x228b22ff,
        "fuchsia" => 0xff00ffff,
        "gainsboro" => 0xdcdcdcff,
        "ghostwhite" => 0xf8f8ffff,
        "gold" => 0xffd700ff,
        "goldenrod" => 0xdaa520ff,
        "gray" => 0x808080ff,
        "green" => 0x008000ff,
        "greenyellow" => 0xadff2fff,
        "grey" => 0x808080ff,
        "honeydew" => 0xf0fff0ff,
        "hotpink" => 0xff69b4ff,
        "indianred" => 0xcd5c5cff,
        "indigo" => 0x4b0082ff,
        "ivory" => 0xfffff0ff,
        "khaki" => 0xf0e68cff,
        "lavender" => 0xe6e6faff,
        "lavenderblush" => 0xfff0f5ff,
        "lawngreen" => 0x7cfc00ff,
        "lemonchiffon" => 0xfffacdff,
        "lightblue" => 0xadd8e6ff,
        "lightcoral" => 0xf08080ff,
        "lightcyan" => 0xe0ffffff,
        "lightgoldenrodyellow" => 0xfafad2ff,
        "lightgray" => 0xd3d3d3ff,
        "lightgreen" => 0x90ee90ff,
        "lightgrey" => 0xd3d3d3ff,
        "lightpink" => 0xffb6c1ff,
        "lightsalmon" => 0xffa07aff,
        "lightseagreen" => 0x20b2aaff,
        "lightskyblue" => 0x87cefaff,
        "lightslategray" => 0x778899ff,
        "lightslategrey" => 0x778899ff,
        "lightsteelblue" => 0xb0c4deff,
        "lightyellow" => 0xffffe0ff,
        "lime" => 0x00ff00ff,
        "limegreen" => 0x32cd32ff,
        "linen" => 0xfaf0e6ff,
        "magenta" => 0xff00ffff,
        "maroon" => 0x800000ff,
        "mediumaquamarine" => 0x66cdaaff,
        "mediumblue" => 0x0000cdff,
        "mediumorchid" => 0xba55d3ff,
        "mediumpurple" => 0x9370dbff,
        "mediumseagreen" => 0x3cb371ff,
        "mediumslateblue" => 0x7b68eeff,
        "mediumspringgreen" => 0x00fa9aff,
        "mediumturquoise" => 0x48d1ccff,
        "mediumvioletred" => 0xc71585ff,
        "midnightblue" => 0x191970ff,
        "mintcream" => 0xf5fffaff,
        "mistyrose" => 0xffe4e1ff,
        "moccasin" => 0xffe4b5ff,
        "navajowhite" => 0xffdeadff,
        "navy" => 0x000080ff,
        "oldlace" => 0xfdf5e6ff,
        "olive" => 0x808000ff,
        "olivedrab" => 0x6b8e23ff,
        "orange" => 0xffa500ff,
        "orangered" => 0xff4500ff,
        "orchid" => 0xda70d6ff,
        "palegoldenrod" => 0xeee8aaff,
        "palegreen" => 0x98fb98ff,
        "paleturquoise" => 0xafeeeeff,
        "palevioletred" => 0xdb7093ff,
        "papayawhip" => 0xffefd5ff,
        "peachpuff" => 0xffdab9ff,
        "peru" => 0xcd853fff,
        "pink" => 0xffc0cbff,
        "plum" => 0xdda0ddff,
        "powderblue" => 0xb0e0e6ff,
        "purple" => 0x800080ff,
        "rebeccapurple" => 0x663399ff,
        "red" => 0xff0000ff,
        "rosybrown" => 0xbc8f8fff,
        "royalblue" => 0x4169e1ff,
        "saddlebrown" => 0x8b4513ff,
        "salmon" => 0xfa8072ff,
        "sandybrown" => 0xf4a460ff,
        "seagreen" => 0x2e8b57ff,
        "seashell" => 0xfff5eeff,
        "sienna" => 0xa0522dff,
        "silver" => 0xc0c0c0ff,
        "skyblue" => 0x87ceebff,
        "slateblue" => 0x6a5acdff,
        "slategray" => 0x708090ff,
        "slategrey" => 0x708090ff,
        "snow" => 0xfffafaff,
        "springgreen" => 0x00ff7fff,
        "steelblue" => 0x4682b4ff,
        "tan" => 0xd2b48cff,
        "teal" => 0x008080ff,
        "thistle" => 0xd8bfd8ff,
        "tomato" => 0xff6347ff,
        "turquoise" => 0x40e0d0ff,
        "violet" => 0xee82eeff,
        "wheat" => 0xf5deb3ff,
        "white" => 0xffffffff,
        "whitesmoke" => 0xf5f5f5ff,
        "yellow" => 0xffff00ff,
        "yellowgreen" => 0x9acd32ff,
        _ => return None,
    })
}

fn parse_box_shadow(value: &PropertyValue) -> Option<Vec<gpui::BoxShadow>> {
    parse_or_warn("boxShadow", value, parse_shadow_list)
}

fn parse_background_image(value: &PropertyValue) -> Option<crate::gradient::LinearGradient> {
    parse_or_warn(
        "backgroundImage",
        value,
        crate::gradient::parse_background_image,
    )
}

fn parse_mask_image(value: &PropertyValue) -> Option<crate::gradient::LinearGradient> {
    parse_or_warn("maskImage", value, crate::gradient::parse_background_image)
}

/// Parses text, and reports text that cannot be used, which otherwise just shows
/// nothing. Styles resolve again on every state change, so each text is reported once.
fn parse_or_warn<T>(
    property: &'static str,
    value: &PropertyValue,
    parse: impl FnOnce(&str) -> Option<T>,
) -> Option<T> {
    /// Styles resolve on both the JavaScript and the UI thread.
    static REPORTED: LazyLock<Mutex<HashSet<(&str, String)>>> = LazyLock::new(Mutex::default);
    /// Keeps generated values from growing the list without end.
    const MAX_REPORTS: usize = 100;
    let PropertyValue::String(value) = value else {
        return None;
    };
    let parsed = parse(value);
    if parsed.is_none() {
        let mut reported = REPORTED.lock().unwrap_or_else(PoisonError::into_inner);
        if reported.len() < MAX_REPORTS && reported.insert((property, value.clone())) {
            eprintln!("[retend-gpui] Ignored {property}: '{value}' is not supported.");
        }
    }
    parsed
}

/// Parses CSS `box-shadow` text: `none`, or comma-separated shadows. Colors are
/// required because `currentcolor`, the CSS default, is unsupported.
fn parse_shadow_list(value: &str) -> Option<Vec<gpui::BoxShadow>> {
    if value.trim_ascii().eq_ignore_ascii_case("none") {
        return Some(Vec::new());
    }
    // The first CSS shadow is on top; GPUI paints its list bottom to top.
    // Supported colors never contain commas.
    value.split(',').rev().map(parse_shadow).collect()
}

fn parse_shadow(value: &str) -> Option<gpui::BoxShadow> {
    let mut inset = false;
    let mut color = None;
    // Offset x, offset y, blur, spread.
    let mut lengths = [0.0; 4];
    let mut length_count = 0;
    let mut lengths_ended = false;
    for part in value.split_ascii_whitespace() {
        if let Some(length) = parse_shadow_length(part) {
            if lengths_ended {
                return None;
            }
            *lengths.get_mut(length_count)? = length;
            length_count += 1;
            continue;
        }
        lengths_ended = length_count > 0;
        if part.eq_ignore_ascii_case("inset") {
            if std::mem::replace(&mut inset, true) {
                return None;
            }
        } else if color.replace(parse_color_text(part)?).is_some() {
            return None;
        }
    }
    let [x, y, blur, spread] = lengths;
    (length_count >= 2 && blur >= 0.0).then_some(gpui::BoxShadow {
        color: gpui::rgba(color?).into(),
        offset: gpui::point(gpui::px(x), gpui::px(y)),
        // GPUI uses this as the Gaussian deviation, which CSS defines as half
        // the blur radius.
        blur_radius: gpui::px(blur / 2.0),
        spread_radius: gpui::px(spread),
        inset,
    })
}

fn parse_shadow_length(value: &str) -> Option<f32> {
    let (number, has_unit) = match value.split_at_checked(value.len().saturating_sub(2)) {
        Some((number, unit)) if unit.eq_ignore_ascii_case("px") => (number, true),
        _ => (value, false),
    };
    // Rust reads `1.` as a number; CSS does not.
    if number.ends_with('.') {
        return None;
    }
    number
        .parse::<f32>()
        .ok()
        .filter(|number| number.is_finite() && (has_unit || *number == 0.0))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_supported_lengths_colors_and_keywords() {
        assert_eq!(
            parse_length(&PropertyValue::String("25%".into())),
            Some(LengthValue::Percent(25.0))
        );
        assert_eq!(
            parse_length(&PropertyValue::String("12px".into())),
            Some(LengthValue::Pixels(12.0))
        );
        assert_eq!(
            parse_color(&PropertyValue::String("#f09c".into())),
            Some(0xff0099cc)
        );
        assert_eq!(
            parse_color(&PropertyValue::String("#336699".into())),
            Some(0x336699ff)
        );
        assert_eq!(parse_nonnegative_length(&PropertyValue::Number(-1.0)), None);
        assert_eq!(
            parse_flex_wrap(&PropertyValue::String("wrap-reverse".into())),
            Some(FlexWrapValue::WrapReverse)
        );
        assert_eq!(
            parse_content_align(&PropertyValue::String("space-between".into())),
            Some(ContentAlignValue::SpaceBetween)
        );
        assert_eq!(
            parse_position(&PropertyValue::String("absolute".into())),
            Some(PositionValue::Absolute)
        );
        assert_eq!(
            parse_overflow(&PropertyValue::String("hidden".into())),
            Some(OverflowValue::Hidden)
        );
        assert_eq!(
            parse_font_weight(&PropertyValue::String("500".into())),
            None
        );
        assert_eq!(
            parse_font_weight(&PropertyValue::Number(500.0)),
            Some(500.0)
        );
    }

    #[test]
    fn stores_supported_static_properties_as_parsed_values() {
        let mut style = NativeStyle::default();
        assert!(style.set_property(
            PropertyId::AlignItems,
            &PropertyValue::String("center".into())
        ));
        assert!(style.set_property(PropertyId::Padding, &PropertyValue::Number(12.0)));
        assert!(style.set_property(
            PropertyId::BorderColor,
            &PropertyValue::String("#336699".into())
        ));
        assert!(style.set_property(
            PropertyId::WhiteSpace,
            &PropertyValue::String("nowrap".into())
        ));

        assert_eq!(style.align_items, Some(AlignValue::Center));
        assert_eq!(style.padding, Some(12.0));
        assert_eq!(style.border_color, Some(0x336699ff));
        assert_eq!(style.white_space, Some(WhiteSpaceValue::NoWrap));
        assert!(style.set_property(PropertyId::Cursor, &PropertyValue::String("pointer".into())));
        assert_eq!(style.mouse_cursor, Some(gpui::CursorStyle::PointingHand));
        assert!(style.set_property(
            PropertyId::PointerEvents,
            &PropertyValue::String("none".into())
        ));
        assert_eq!(style.pointer_events, Some(false));
        style.set_property(
            PropertyId::PointerEvents,
            &PropertyValue::String("auto".into()),
        );
        assert_eq!(style.pointer_events, Some(true));
        style.set_property(PropertyId::PointerEvents, &PropertyValue::Null);
        assert_eq!(style.pointer_events, None);
        assert!(style.set_property(
            PropertyId::UserSelect,
            &PropertyValue::String("none".into())
        ));
        assert_eq!(style.user_select, Some(UserSelectValue::None));
        style.set_property(
            PropertyId::UserSelect,
            &PropertyValue::String("text".into()),
        );
        assert_eq!(style.user_select, Some(UserSelectValue::Text));
        style.set_property(PropertyId::UserSelect, &PropertyValue::Null);
        assert_eq!(style.user_select, None);
        style.set_property(
            PropertyId::Cursor,
            &PropertyValue::String("unsupported".into()),
        );
        assert_eq!(style.mouse_cursor, None);
    }

    #[test]
    fn diagonal_cursors_follow_native_directions_and_zoom_is_unsupported() {
        // GPUI's CSS comments swap these diagonals; its platform implementations
        // and variant names agree on the actual native directions.
        for (value, expected) in [
            (
                "nesw-resize",
                Some(gpui::CursorStyle::ResizeUpRightDownLeft),
            ),
            (
                "nwse-resize",
                Some(gpui::CursorStyle::ResizeUpLeftDownRight),
            ),
            ("zoom-in", None),
            ("zoom-out", None),
        ] {
            let mut style = NativeStyle::default();
            style.set_property(PropertyId::Cursor, &PropertyValue::String("pointer".into()));
            assert!(style.set_property(PropertyId::Cursor, &PropertyValue::String(value.into())));
            assert_eq!(style.mouse_cursor, expected, "cursor: {value}");
        }
    }

    #[test]
    fn invalid_semantic_values_are_fail_soft_and_clear_the_declaration() {
        let mut style = NativeStyle::default();
        style.set_property(PropertyId::Opacity, &PropertyValue::Number(0.5));
        assert_eq!(style.opacity, Some(0.5));

        style.set_property(
            PropertyId::Opacity,
            &PropertyValue::String("not-opacity".into()),
        );
        assert_eq!(style.opacity, None);

        style.set_property(
            PropertyId::FlexWrap,
            &PropertyValue::String("not-wrap".into()),
        );
        assert_eq!(style.flex_wrap, None);
    }

    #[test]
    fn background_image_paints_over_the_background_color() {
        let background = |image: Option<&str>| {
            let mut style = NativeStyle::default();
            style.set_property(
                PropertyId::BackgroundColor,
                &PropertyValue::String("#0000ff".into()),
            );
            if let Some(image) = image {
                assert!(style.set_property(
                    PropertyId::BackgroundImage,
                    &PropertyValue::String(image.into())
                ));
            }
            style.apply(gpui::div()).style().background.clone()
        };
        let plain = background(None);
        assert!(plain.is_some());
        assert_ne!(background(Some("linear-gradient(red, blue)")), plain);
        assert_eq!(background(Some("none")), plain);
        assert_eq!(background(Some("linear-gradient(red)")), plain);
    }

    #[test]
    fn mask_image_uses_the_gradient_alpha_and_none_clears_it() {
        let mask = |image: &str| {
            let mut style = NativeStyle::default();
            style.set_property(
                PropertyId::BackgroundColor,
                &PropertyValue::String("#0000ff".into()),
            );
            assert!(style.set_property(PropertyId::MaskImage, &PropertyValue::String(image.into())));
            style.apply(gpui::div()).style().mask_image
        };
        let fade =
            mask("linear-gradient(to bottom, transparent, black 10%, black 90%, transparent)");
        let fade = fade.expect("mask gradient");
        assert_eq!(fade.stops().len(), 4);
        assert_eq!(fade.stops()[0].color.a, 0.0);
        assert_eq!(fade.stops()[1].color.a, 1.0);
        assert_eq!(fade.stops()[3].color.a, 0.0);
        assert_eq!(mask("none"), None);

        let mut style = NativeStyle::default();
        assert!(style.set_property(
            PropertyId::MaskImage,
            &PropertyValue::String("linear-gradient(red)".into())
        ));
        assert_eq!(style.mask_image, None);
        assert_eq!(style.apply(gpui::div()).style().mask_image, None);
    }

    #[test]
    fn border_style_parses_solid_and_dashed() {
        let style = |value: &str| {
            let mut style = NativeStyle::default();
            assert!(style.set_property(
                PropertyId::BorderStyle,
                &PropertyValue::String(value.into())
            ));
            style.apply(gpui::div()).style().border_style
        };
        assert_eq!(style("solid"), Some(gpui::BorderStyle::Solid));
        assert_eq!(style("dashed"), Some(gpui::BorderStyle::Dashed));
        assert_eq!(style("dotted"), None);
    }

    #[test]
    fn outline_width_rejects_negative_values_but_offset_accepts_them() {
        let mut style = NativeStyle::default();
        for property in [PropertyId::OutlineWidth, PropertyId::OutlineOffset] {
            assert!(style.set_property(property, &PropertyValue::Number(-2.0)));
        }
        assert_eq!(style.outline_width, None);
        assert_eq!(style.outline_offset, Some(-2.0));
    }

    /// Sets `value` over an existing shadow, so clearing is observable.
    fn box_shadow(value: &str) -> Option<Vec<gpui::BoxShadow>> {
        let mut style = NativeStyle {
            box_shadow: Some(vec![shadow(0x000000ff, [9.0; 4], false)]),
            ..Default::default()
        };
        assert!(style.set_property(PropertyId::BoxShadow, &PropertyValue::String(value.into())));
        style.box_shadow
    }

    fn shadow(color: u32, lengths: [f32; 4], inset: bool) -> gpui::BoxShadow {
        let [x, y, blur_radius, spread_radius] = lengths.map(gpui::px);
        gpui::BoxShadow {
            color: gpui::rgba(color).into(),
            offset: gpui::point(x, y),
            blur_radius,
            spread_radius,
            inset,
        }
    }

    #[test]
    fn box_shadow_converts_css_blur_and_stacking_to_gpui() {
        // CSS blur is twice the Gaussian deviation GPUI expects, and the first
        // CSS shadow is on top while GPUI paints its list bottom to top.
        assert_eq!(
            box_shadow("0 0 0 1px #d94a00, 0 2px 4px -1px #d94a0061, inset 0 1px 0 #ff7a1a"),
            Some(vec![
                shadow(0xff7a1aff, [0.0, 1.0, 0.0, 0.0], true),
                shadow(0xd94a0061, [0.0, 2.0, 2.0, -1.0], false),
                shadow(0xd94a00ff, [0.0, 0.0, 0.0, 1.0], false),
            ])
        );
    }

    #[test]
    fn box_shadow_accepts_css_component_orders() {
        let expected = Some(vec![shadow(0xff0000ff, [1.0, -2.0, 0.0, 0.0], true)]);
        for value in [
            "inset 1px -2px red",
            "red 1px -2px inset",
            "INSET RED 1PX -2PX",
            "  1px   -2px  0  0  #f00  inset  ",
        ] {
            assert_eq!(box_shadow(value), expected, "box-shadow: {value}");
        }
    }

    #[test]
    fn box_shadow_none_overrides_and_invalid_text_clears() {
        assert_eq!(box_shadow("none"), Some(vec![]));
        for value in [
            "",
            "1px red",
            "1px 1px 1px 1px 1px red",
            "1px 1px",
            "1px 1px -1px red",
            "1px red 1px",
            "1 1px red",
            "1em 1px red",
            "NaNpx 1px red",
            "1.px 1px red",
            "1px\u{a0}1px red",
            "é 1px 1px red",
            "1px 1px red blue",
            "inset inset 1px 1px red",
            "none, 1px 1px red",
            "1px 1px red,",
            "1px 1px red, 1px oops",
        ] {
            assert_eq!(box_shadow(value), None, "box-shadow: {value}");
        }
    }

    #[test]
    fn logical_spacing_shorthands_store_axis_values() {
        let mut style = NativeStyle::default();
        assert!(NativeStyle::supports_property(PropertyId::PaddingInline));
        assert!(NativeStyle::supports_property(PropertyId::PaddingBlock));
        assert!(NativeStyle::supports_property(PropertyId::MarginInline));
        assert!(NativeStyle::supports_property(PropertyId::MarginBlock));

        assert!(style.set_property(PropertyId::PaddingInline, &PropertyValue::Number(12.0)));
        assert!(style.set_property(PropertyId::PaddingBlock, &PropertyValue::Number(8.0)));
        assert!(style.set_property(PropertyId::MarginInline, &PropertyValue::Number(-4.0)));
        assert!(style.set_property(PropertyId::MarginBlock, &PropertyValue::Number(6.0)));
        assert_eq!(style.padding_inline, Some(12.0));
        assert_eq!(style.padding_block, Some(8.0));
        assert_eq!(style.margin_inline, Some(LengthValue::Pixels(-4.0)));
        assert_eq!(style.margin_block, Some(LengthValue::Pixels(6.0)));
    }

    #[test]
    fn logical_padding_rejects_negative_values_fail_soft() {
        let mut style = NativeStyle::default();
        style.set_property(PropertyId::PaddingInline, &PropertyValue::Number(12.0));
        style.set_property(PropertyId::PaddingInline, &PropertyValue::Number(-1.0));
        assert_eq!(style.padding_inline, None);

        style.set_property(PropertyId::PaddingBlock, &PropertyValue::Number(8.0));
        style.set_property(
            PropertyId::PaddingBlock,
            &PropertyValue::String("invalid".into()),
        );
        assert_eq!(style.padding_block, None);
    }

    #[test]
    fn logical_spacing_axes_apply_between_all_and_physical_sides() {
        use gpui::Styled;

        let mut style = NativeStyle::default();
        style.set_property(PropertyId::Padding, &PropertyValue::Number(4.0));
        style.set_property(PropertyId::PaddingInline, &PropertyValue::Number(12.0));
        style.set_property(PropertyId::PaddingBlock, &PropertyValue::Number(8.0));
        style.set_property(PropertyId::PaddingLeft, &PropertyValue::Number(20.0));
        style.set_property(PropertyId::Margin, &PropertyValue::Number(2.0));
        style.set_property(PropertyId::MarginInline, &PropertyValue::Number(10.0));
        style.set_property(PropertyId::MarginBlock, &PropertyValue::Number(6.0));
        style.set_property(PropertyId::MarginTop, &PropertyValue::Number(14.0));

        let mut element = style.apply(gpui::div());
        let mut expected = gpui::div()
            .p(gpui::px(4.0))
            .px(gpui::px(12.0))
            .py(gpui::px(8.0))
            .pl(gpui::px(20.0))
            .m(gpui::px(2.0))
            .mx(gpui::px(10.0))
            .my(gpui::px(6.0))
            .mt(gpui::px(14.0));
        assert_eq!(element.style(), expected.style());
    }

    #[test]
    fn single_sides_corners_and_axes_apply_over_their_shorthands() {
        let string = |value: &str| PropertyValue::String(value.into());
        let mut style = NativeStyle::default();
        for (property, value) in [
            (PropertyId::BorderBottomWidth, PropertyValue::Number(2.0)),
            (PropertyId::BorderWidth, PropertyValue::Number(1.0)),
            (PropertyId::BorderTopLeftRadius, PropertyValue::Number(0.0)),
            (PropertyId::BorderRadius, PropertyValue::Number(8.0)),
            (PropertyId::OverflowX, string("auto")),
            (PropertyId::Overflow, string("hidden")),
        ] {
            style.set_property(property, &value);
        }
        assert_eq!(style.scroll_overflow(), OverflowValue::Auto);
        assert!(matches!(
            style.scrollbars(),
            Some((
                gpui_base::ScrollbarAxis::Horizontal,
                gpui_base::ScrollbarMode::Scrolling
            ))
        ));

        let mut element = style.apply(gpui::div());
        let applied = element.style();
        let length = |value| Some(gpui::px(value).into());
        assert_eq!(applied.border_widths.top, length(1.0));
        assert_eq!(applied.border_widths.bottom, length(2.0));
        assert_eq!(applied.corner_radii.top_left, length(0.0));
        assert_eq!(applied.corner_radii.top_right, length(8.0));
        assert_eq!(applied.overflow.x, Some(gpui::Overflow::Scroll));
        assert_eq!(applied.overflow.y, Some(gpui::Overflow::Hidden));
        assert_eq!(applied.restrict_scroll_to_axis, Some(true));
    }

    #[test]
    fn named_color_keywords_resolve_to_opaque_srgb() {
        assert_eq!(
            parse_color(&PropertyValue::String("rebeccapurple".into())),
            Some(0x663399ff)
        );
        assert_eq!(
            parse_color(&PropertyValue::String("RebeccaPurple".into())),
            Some(0x663399ff)
        );
        assert_eq!(
            parse_color(&PropertyValue::String("transparent".into())),
            Some(0x00000000)
        );
        assert_eq!(
            parse_color(&PropertyValue::String("currentcolor".into())),
            None
        );
    }

    #[test]
    fn display_is_declaration_tracked_and_flex_is_opt_in() {
        let mut style = NativeStyle::default();
        assert_eq!(style.display, None);

        style.set_property(PropertyId::Display, &PropertyValue::String("flex".into()));
        assert_eq!(style.display, Some(DisplayValue::Flex));

        style.set_property(PropertyId::Display, &PropertyValue::Null);
        assert_eq!(style.display, None);
    }
}
