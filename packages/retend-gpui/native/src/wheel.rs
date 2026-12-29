use std::cell::RefCell;

use gpui::{AnyElement, ScrollWheelEvent};

use crate::{
    events, hit_area,
    tree::{NodeId, WindowId},
};

type WheelTarget = (WindowId, events::NativeEventPayload);

thread_local! {
    // GPUI flushes deferred work at the end of each platform input update.
    static PENDING: RefCell<Option<WheelTarget>> = const { RefCell::new(None) };
}

pub(crate) fn observe(inner: AnyElement, window_id: WindowId, id: NodeId) -> AnyElement {
    hit_area::wrap(inner, move |hitbox, window| {
        // Capture visits parents before children and back layers before front
        // layers. The last hit is the native target; Retend handles bubbling.
        window.on_mouse_event(move |event: &ScrollWheelEvent, phase, window, cx| {
            if phase.capture() && hitbox.should_handle_scroll(window) {
                let payload = events::in_window(events::wheel(id, event), window);
                if PENDING.replace(Some((window_id, payload))).is_none() {
                    // Flush after all capture listeners, including deferred
                    // overlays, without interrupting native scroll handling.
                    cx.defer(|_| {
                        if let Some((window_id, payload)) = PENDING.take() {
                            events::emit(window_id, payload);
                        }
                    });
                }
            }
        });
    })
}
