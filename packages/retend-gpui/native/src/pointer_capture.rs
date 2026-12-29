//! `capturePointer`: an element that was pressed keeps receiving mouse moves
//! and the release, wherever the pointer goes.

use gpui::{AnyElement, MouseButton, MouseDownEvent, MouseMoveEvent, MouseUpEvent, Window};

use crate::{
    hit_area,
    runtime_state::RuntimeStateRegistry,
    tree::{NodeId, WindowId},
};

/// The capture phase visits parents before children, so the innermost capturing
/// element under the press wins. While the pointer is over the element, its
/// ordinary listeners report the events.
pub(crate) fn observe(
    inner: AnyElement,
    window_id: WindowId,
    id: NodeId,
    runtime: RuntimeStateRegistry,
) -> AnyElement {
    hit_area::wrap(inner, move |hitbox, window| {
        window.on_mouse_event({
            let (runtime, hitbox) = (runtime.clone(), hitbox.clone());
            move |event: &MouseDownEvent, phase, window, _| {
                if phase.capture()
                    && event.button == MouseButton::Left
                    && hitbox.is_hovered(window)
                    && crate::runtime()
                        .lock()
                        .is_ok_and(|tree| !tree.is_inside_disabled_control(window_id, id))
                {
                    runtime.set_captured_pointer(Some(id));
                }
            }
        });
        window.on_mouse_event({
            let (runtime, hitbox) = (runtime.clone(), hitbox.clone());
            move |event: &MouseMoveEvent, phase, window, cx| {
                if !phase.capture() || runtime.captured_pointer() != Some(id) {
                    return;
                }
                if event.pressed_button != Some(MouseButton::Left) {
                    runtime.set_captured_pointer(None);
                } else if !hitbox.is_hovered(window) {
                    crate::render::emit_mouse_move(window_id, id, event, window, cx);
                    // Nothing under the pointer reacts to a captured drag.
                    cx.stop_propagation();
                }
            }
        });
        window.on_mouse_event(move |event: &MouseUpEvent, phase, window, cx| {
            if !phase.capture()
                || event.button != MouseButton::Left
                || runtime.captured_pointer() != Some(id)
            {
                return;
            }
            runtime.set_captured_pointer(None);
            if !hitbox.is_hovered(window) {
                crate::render::emit_mouse_up(window_id, id, event, window, cx);
                runtime.set_released_outside(true);
                // Emitting stopped it, but `listen_for_end` has to do that.
                cx.propagate();
            }
        });
    })
}

/// Keeps a release that a capturing element got from the elements under the
/// pointer. Called after everything in the window is painted, because GPUI
/// first has to end the press everywhere, in the capture phase.
pub(crate) fn listen_for_end(runtime: &RuntimeStateRegistry, window: &mut Window) {
    let runtime = runtime.clone();
    window.on_mouse_event(move |_: &MouseUpEvent, phase, _, cx| {
        if phase.capture() && runtime.set_released_outside(false) {
            cx.stop_propagation();
        }
    });
}
