//! Keyboard focus inside modal layers: `<anchored modal>` takes the focus when
//! it opens, keeps Tab inside, and gives the focus back when it closes, as a
//! browser does for `<dialog>.showModal()`.

use gpui::{App, FocusHandle, Window};

use crate::{
    runtime_state::RuntimeStateRegistry,
    tree::{NativeTree, NodeData, NodeId, WindowId},
};

pub(crate) struct OpenModal {
    id: NodeId,
    handle: FocusHandle,
    return_focus: Option<FocusHandle>,
}

pub(crate) fn top_modal(runtime: &RuntimeStateRegistry) -> Option<FocusHandle> {
    runtime.with_modals(|modals| modals.last().map(|modal| modal.handle.clone()))
}

/// Moves the focus to the next or previous element that Tab can reach, inside
/// `modal` if there is one.
pub(crate) fn move_focus(
    modal: Option<FocusHandle>,
    forward: bool,
    window: &mut Window,
    cx: &mut App,
) {
    let start = window.focused(cx).or_else(|| modal.clone());
    let mut first = None;
    loop {
        if forward {
            window.focus_next(cx);
        } else {
            window.focus_prev(cx);
        }
        if modal
            .as_ref()
            .is_none_or(|modal| modal.contains_focused(window, cx))
        {
            return;
        }
        let current = window.focused(cx);
        if current.is_none() || current == first {
            break;
        }
        first = first.or(current);
    }
    match start {
        Some(handle) => handle.focus(window, cx),
        None => window.blur(cx),
    }
}

/// Records modal layers that opened or closed since the last frame.
pub(crate) fn sync_modals(
    tree: &NativeTree,
    runtime: &RuntimeStateRegistry,
    window_id: WindowId,
    window: &mut Window,
    cx: &mut App,
) {
    let is_open = |id: NodeId| {
        tree.nodes.get(&id).is_some_and(|node| match &node.data {
            NodeData::Anchored(config) => {
                let mut needed = std::iter::once(id).chain(config.anchor);
                config.modal && needed.all(|id| tree.is_displayed(window_id, id))
            }
            _ => false,
        })
    };
    let closed = runtime.with_modals(|modals| {
        let (open, closed): (Vec<_>, Vec<_>) = std::mem::take(modals)
            .into_iter()
            .partition(|modal| is_open(modal.id));
        *modals = open;
        closed
    });
    for modal in closed.into_iter().rev() {
        // A modal opened from this one gives the focus back to where this one would.
        runtime.with_modals(|modals| {
            for open in modals {
                let from_closed = |handle: &FocusHandle| modal.handle.contains(handle, window);
                if open.return_focus.as_ref().is_some_and(from_closed) {
                    open.return_focus.clone_from(&modal.return_focus);
                }
            }
        });
        // Focus the application moved elsewhere in the meantime stays there.
        if window.focused(cx).is_none() || modal.handle.contains_focused(window, cx) {
            match modal.return_focus {
                Some(handle) => handle.focus(window, cx),
                None => window.blur(cx),
            }
        }
    }

    let mut opened: Vec<_> = tree
        .nodes
        .keys()
        .copied()
        .filter(|&id| {
            is_open(id) && !runtime.with_modals(|modals| modals.iter().any(|open| open.id == id))
        })
        .collect();
    opened.sort_unstable();
    for id in opened {
        let Some(handle) = runtime.focus_handle(id) else {
            continue;
        };
        let return_focus = window.focused(cx);
        runtime.with_modals(|modals| {
            modals.push(OpenModal {
                id,
                handle: handle.clone(),
                return_focus,
            })
        });
        let runtime = runtime.clone();
        // Tab order is known only once the layer has been painted.
        window.on_next_frame(move |window, cx| {
            let focused = window.focused(cx);
            let focused_inside = focused
                .as_ref()
                .is_some_and(|focused| focused != &handle && handle.contains(focused, window));
            if top_modal(&runtime).as_ref() != Some(&handle) || focused_inside {
                return;
            }
            // From nowhere, so that the first element in tab order gets it.
            window.blur(cx);
            move_focus(Some(handle), true, window, cx);
        });
    }
    focus_top_modal_if_needed(runtime, window, cx);
}

/// Gives the focus to the top modal layer when no node in the tree is focused.
/// That includes focus on nothing in the tree, such as a text selection, which
/// keeps its focus so it can still be copied.
pub(crate) fn focus_top_modal_if_needed(
    runtime: &RuntimeStateRegistry,
    window: &mut Window,
    cx: &mut App,
) {
    let Some(handle) = top_modal(runtime) else {
        return;
    };
    if runtime.focused_node(None, window, cx).is_none()
        && !runtime.text_selection_focused(window, cx)
    {
        handle.focus(window, cx);
    }
}
