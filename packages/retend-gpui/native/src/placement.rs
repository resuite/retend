//! `<anchored>`: a layer placed next to an element, its parent, or a point.

use gpui::{
    point, px, AnyElement, App, Bounds, Element, ElementId, GlobalElementId, InspectorElementId,
    IntoElement, LayoutId, Pixels, Point, Size, Style, Window,
};

use crate::{
    runtime_state::RuntimeStateRegistry,
    tree::{AnchoredAlign, AnchoredConfig, AnchoredFit, AnchoredSide},
};

/// The top-left corner for a layer of `layer` size next to `anchor`.
fn place(
    anchor: Bounds<Pixels>,
    layer: Size<Pixels>,
    window: Bounds<Pixels>,
    config: &AnchoredConfig,
) -> Point<Pixels> {
    let gap = px(config.gap);
    let margin = px(config.snap_margin);
    let room = |side| {
        let edge = match side {
            AnchoredSide::Top => anchor.top() - window.top(),
            AnchoredSide::Bottom => window.bottom() - anchor.bottom(),
            AnchoredSide::Left => anchor.left() - window.left(),
            AnchoredSide::Right => window.right() - anchor.right(),
        };
        edge - gap - margin
    };
    let (opposite, extent) = match config.side {
        AnchoredSide::Top => (AnchoredSide::Bottom, layer.height),
        AnchoredSide::Bottom => (AnchoredSide::Top, layer.height),
        AnchoredSide::Left => (AnchoredSide::Right, layer.width),
        AnchoredSide::Right => (AnchoredSide::Left, layer.width),
    };
    let flip = config.fit == AnchoredFit::Switch
        && room(config.side) < extent
        && room(opposite) > room(config.side);
    let side = if flip { opposite } else { config.side };
    let aligned = |start: Pixels, length: Pixels, own: Pixels| match config.align {
        AnchoredAlign::Start => start,
        AnchoredAlign::Center => start + (length - own) / 2.0,
        AnchoredAlign::End => start + length - own,
    };
    let across = aligned(anchor.left(), anchor.size.width, layer.width);
    let down = aligned(anchor.top(), anchor.size.height, layer.height);
    let origin = match side {
        AnchoredSide::Top => point(across, anchor.top() - gap - layer.height),
        AnchoredSide::Bottom => point(across, anchor.bottom() + gap),
        AnchoredSide::Left => point(anchor.left() - gap - layer.width, down),
        AnchoredSide::Right => point(anchor.right() + gap, down),
    } + point(px(config.offset.0), px(config.offset.1));
    // Only a layer that would leave the window moves, so one that covers the
    // whole window can. A layer with no room for the margins gets none, and one
    // larger than the window shows its start.
    let inside = |mut position: Pixels, own: Pixels, start: Pixels, end: Pixels| {
        let fits = own + margin * 2.0 <= end - start;
        let margin = if fits { margin } else { px(0.0) };
        if position + own > end {
            position = end - margin - own;
        }
        if position < start {
            position = start + margin;
        }
        position.round()
    };
    point(
        inside(origin.x, layer.width, window.left(), window.right()),
        inside(origin.y, layer.height, window.top(), window.bottom()),
    )
}

pub(crate) struct FloatingLayer {
    pub layer: AnyElement,
    pub config: AnchoredConfig,
    pub runtime: RuntimeStateRegistry,
}

impl IntoElement for FloatingLayer {
    type Element = Self;

    fn into_element(self) -> Self {
        self
    }
}

impl Element for FloatingLayer {
    type RequestLayoutState = LayoutId;
    /// Whether there is something on screen to place the layer next to.
    type PrepaintState = bool;

    fn id(&self) -> Option<ElementId> {
        None
    }

    fn source_location(&self) -> Option<&'static std::panic::Location<'static>> {
        None
    }

    /// The element itself covers its parent. The layer lives in a box of the
    /// content's size inside it, so its text wraps and its percentages resolve
    /// as with `position: fixed` in a browser.
    fn request_layout(
        &mut self,
        _: Option<&GlobalElementId>,
        _: Option<&InspectorElementId>,
        window: &mut Window,
        cx: &mut App,
    ) -> (LayoutId, LayoutId) {
        let layer = self.layer.request_layout(window, cx);
        let absolute = Style {
            position: gpui::Position::Absolute,
            ..Style::default()
        };
        let viewport = Style {
            size: crate::title_bar::content_area(window).size.map(Into::into),
            ..absolute.clone()
        };
        let viewport = window.request_layout(viewport, [layer], cx);
        let parent = Style {
            inset: gpui::Edges::all(px(0.0).into()),
            ..absolute
        };
        (window.request_layout(parent, [viewport], cx), layer)
    }

    fn prepaint(
        &mut self,
        _: Option<&GlobalElementId>,
        _: Option<&InspectorElementId>,
        parent: Bounds<Pixels>,
        layer: &mut LayoutId,
        window: &mut Window,
        cx: &mut App,
    ) -> bool {
        // A layer inside a transformed element is transformed with it.
        let from_window = crate::render::window_transform(window)
            .inverse()
            .unwrap_or_default();
        let anchor = if let Some(anchor) = self.config.anchor {
            let Some(bounds) = self.runtime.anchor_bounds(anchor) else {
                return false;
            };
            from_window.transform_bounds(bounds)
        } else if let Some((x, y)) = self.config.position {
            let area = crate::title_bar::content_area(window);
            let position = Bounds::new(area.origin + point(px(x), px(y)), Size::default());
            from_window.transform_bounds(position)
        } else {
            parent
        };
        let area = crate::title_bar::content_area(window);
        let layer = window.layout_bounds(*layer);
        let origin = place(
            anchor,
            layer.size,
            from_window.transform_bounds(area),
            &self.config,
        );
        window.with_element_offset(origin - layer.origin, |window| {
            self.layer.prepaint(window, cx)
        });
        true
    }

    fn paint(
        &mut self,
        _: Option<&GlobalElementId>,
        _: Option<&InspectorElementId>,
        _: Bounds<Pixels>,
        _: &mut LayoutId,
        visible: &mut bool,
        window: &mut Window,
        cx: &mut App,
    ) {
        if *visible {
            self.layer.paint(window, cx);
        }
    }
}

#[cfg(test)]
mod tests {
    use gpui::size;

    use super::*;

    fn placed(anchor: (f32, f32), config: AnchoredConfig) -> (f32, f32) {
        let anchor = Bounds::new(point(px(anchor.0), px(anchor.1)), size(px(100.0), px(20.0)));
        let origin = place(
            anchor,
            size(px(60.0), px(80.0)),
            Bounds::new(Point::default(), size(px(400.0), px(300.0))),
            &config,
        );
        (origin.x.into(), origin.y.into())
    }

    fn config(side: AnchoredSide, align: AnchoredAlign, fit: AnchoredFit) -> AnchoredConfig {
        AnchoredConfig {
            side,
            align,
            fit,
            gap: 4.0,
            ..AnchoredConfig::default()
        }
    }

    #[test]
    fn places_each_side_and_alignment() {
        use {AnchoredAlign::*, AnchoredSide::*};
        let at = |side, align| placed((150.0, 120.0), config(side, align, AnchoredFit::Switch));
        assert_eq!(at(Bottom, Start), (150.0, 144.0));
        assert_eq!(at(Bottom, Center), (170.0, 144.0));
        assert_eq!(at(Top, End), (190.0, 36.0));
        assert_eq!(at(Right, Start), (254.0, 120.0));
        assert_eq!(at(Left, Center), (86.0, 90.0));
    }

    #[test]
    fn switches_only_to_a_side_with_more_room() {
        use {AnchoredAlign::*, AnchoredSide::*};
        let near_bottom = (150.0, 260.0);
        assert_eq!(
            placed(near_bottom, config(Bottom, Start, AnchoredFit::Switch)),
            (150.0, 176.0)
        );
        // `snap` keeps the side and stays inside the window margin instead.
        assert_eq!(
            placed(near_bottom, config(Bottom, Start, AnchoredFit::Snap)),
            (150.0, 212.0)
        );
        assert_eq!(
            placed((345.0, 10.0), config(Bottom, Start, AnchoredFit::Switch)),
            (332.0, 34.0)
        );
    }
}
