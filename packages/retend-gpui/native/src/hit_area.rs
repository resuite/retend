//! An element with a hitbox around another one, for mouse listeners that
//! GPUI's own elements do not offer.

use gpui::{
    AnyElement, App, Bounds, Element, ElementId, GlobalElementId, Hitbox, HitboxBehavior,
    InspectorElementId, IntoElement, LayoutId, Pixels, Window,
};

type Listen = Box<dyn FnOnce(Hitbox, &mut Window)>;

struct HitArea {
    inner: AnyElement,
    behavior: HitboxBehavior,
    listen: Option<Listen>,
}

/// `listen` runs on each paint, before `inner` paints, so its listeners come
/// before those of `inner` in the capture phase.
pub(crate) fn wrap(
    inner: AnyElement,
    listen: impl FnOnce(Hitbox, &mut Window) + 'static,
) -> AnyElement {
    HitArea {
        inner,
        behavior: HitboxBehavior::Normal,
        listen: Some(Box::new(listen)),
    }
    .into_any_element()
}

/// Keeps the pointer from what is behind `inner`. It has to go around every
/// other hit area of the same element, which it would cover otherwise.
pub(crate) fn occlude(inner: AnyElement) -> AnyElement {
    HitArea {
        inner,
        behavior: HitboxBehavior::BlockMouse,
        listen: None,
    }
    .into_any_element()
}

impl IntoElement for HitArea {
    type Element = Self;

    fn into_element(self) -> Self {
        self
    }
}

impl Element for HitArea {
    type RequestLayoutState = ();
    type PrepaintState = Hitbox;

    fn id(&self) -> Option<ElementId> {
        None
    }

    fn source_location(&self) -> Option<&'static std::panic::Location<'static>> {
        None
    }

    fn request_layout(
        &mut self,
        _: Option<&GlobalElementId>,
        _: Option<&InspectorElementId>,
        window: &mut Window,
        cx: &mut App,
    ) -> (LayoutId, ()) {
        (self.inner.request_layout(window, cx), ())
    }

    fn prepaint(
        &mut self,
        _: Option<&GlobalElementId>,
        _: Option<&InspectorElementId>,
        bounds: Bounds<Pixels>,
        _: &mut (),
        window: &mut Window,
        cx: &mut App,
    ) -> Hitbox {
        // First, because later hitboxes are in front, and those of `inner` are.
        let hitbox = window.insert_hitbox(bounds, self.behavior);
        self.inner.prepaint(window, cx);
        hitbox
    }

    fn paint(
        &mut self,
        _: Option<&GlobalElementId>,
        _: Option<&InspectorElementId>,
        _: Bounds<Pixels>,
        _: &mut (),
        hitbox: &mut Hitbox,
        window: &mut Window,
        cx: &mut App,
    ) {
        if let Some(listen) = self.listen.take() {
            listen(hitbox.clone(), window);
        }
        self.inner.paint(window, cx);
    }
}
