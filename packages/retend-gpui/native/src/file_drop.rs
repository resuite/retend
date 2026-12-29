//! Files dragged from other applications: `dragenter`, `dragleave` and `drop`.
//! GPUI delivers them as mouse moves and a release with an active drag.

use gpui::{AnyElement, App, ExternalPaths, FileDropEvent, MouseMoveEvent, MouseUpEvent, Window};

use crate::{
    events::{self, NativeEventPayload},
    hit_area,
    protocol_generated::NativeEventId,
    runtime_state::RuntimeStateRegistry,
    tree::{event_bit, NodeId, WindowId},
};

const EVENTS: u32 = event_bit(NativeEventId::DragEnter)
    | event_bit(NativeEventId::DragLeave)
    | event_bit(NativeEventId::Drop);

/// Only the node's own listeners count: these events have the listening
/// element as their target, like `mouseenter`.
pub(crate) fn has_listener(subscriptions: u32) -> bool {
    subscriptions & EVENTS != 0
}

fn dragged_files(cx: &App) -> Option<Vec<String>> {
    let files = cx.active_drag_value::<ExternalPaths>()?.paths();
    Some(
        files
            .iter()
            .map(|path| path.to_string_lossy().into_owned())
            .collect(),
    )
}

fn listens(window_id: WindowId, id: NodeId, event: NativeEventId) -> bool {
    crate::runtime().lock().is_ok_and(|tree| {
        tree.is_presented(window_id, id) && tree.nodes[&id].subscriptions & event_bit(event) != 0
    })
}

fn emit(window_id: WindowId, id: NodeId, event: NativeEventId, files: Vec<String>) {
    if listens(window_id, id, event) {
        let mut payload = NativeEventPayload::new(event, id);
        payload.files = Some(files);
        events::emit(window_id, payload);
    }
}

pub(crate) fn observe(
    inner: AnyElement,
    window_id: WindowId,
    id: NodeId,
    runtime: RuntimeStateRegistry,
) -> AnyElement {
    hit_area::wrap(inner, move |hitbox, window| {
        window.on_mouse_event({
            let (runtime, hitbox) = (runtime.clone(), hitbox.clone());
            move |_: &MouseMoveEvent, phase, window, cx| {
                if !phase.capture() {
                    return;
                }
                let Some(files) = dragged_files(cx) else {
                    return;
                };
                let inside = hitbox.is_hovered(window);
                if runtime.set_dragged_over(id, inside) {
                    let event = if inside {
                        NativeEventId::DragEnter
                    } else {
                        NativeEventId::DragLeave
                    };
                    emit(window_id, id, event, files);
                }
            }
        });
        window.on_mouse_event(move |_: &MouseUpEvent, phase, window, cx| {
            // Parents come first in the capture phase, so the innermost
            // element that takes files is the last to claim them.
            if phase.capture()
                && cx.active_drag_value::<ExternalPaths>().is_some()
                && hitbox.is_hovered(window)
                && listens(window_id, id, NativeEventId::Drop)
            {
                runtime.set_drop_target(Some(id));
            }
        });
    })
}

/// Ends a drag for the whole window: hands the files to the element that
/// claimed them, and tells the others that the files left. Called after
/// everything in the window is painted, so that its listeners run last.
pub(crate) fn listen_for_end(
    window_id: WindowId,
    runtime: &RuntimeStateRegistry,
    window: &mut Window,
) {
    window.on_mouse_event(|_: &MouseMoveEvent, phase, _, cx| {
        // The pointer drags files, so the content sees no mouse moves.
        if phase.capture() && cx.active_drag_value::<ExternalPaths>().is_some() {
            cx.stop_propagation();
        }
    });
    window.on_mouse_event({
        let runtime = runtime.clone();
        move |_: &MouseUpEvent, phase, _, cx| {
            if !phase.capture() {
                return;
            }
            let Some(files) = dragged_files(cx) else {
                return;
            };
            let target = runtime.set_drop_target(None);
            for id in runtime.take_dragged_over() {
                if Some(id) != target {
                    emit(window_id, id, NativeEventId::DragLeave, files.clone());
                }
            }
            if let Some(id) = target {
                emit(window_id, id, NativeEventId::Drop, files);
            }
            // Nobody released a mouse button over the content.
            cx.stop_propagation();
        }
    });
    let runtime = runtime.clone();
    window.on_mouse_event(move |event: &FileDropEvent, phase, _, _| {
        if phase.capture() && matches!(event, FileDropEvent::Exited | FileDropEvent::Ended) {
            for id in runtime.take_dragged_over() {
                emit(window_id, id, NativeEventId::DragLeave, Vec::new());
            }
        }
    });
}
