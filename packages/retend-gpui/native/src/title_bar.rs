//! The title bar of a Linux window whose desktop draws none. On Wayland that is
//! the application's own task unless the compositor offers to do it, which
//! GNOME never does.
//!
//! The bar takes the top of the GPUI window. Applications do not see it: their
//! coordinates and window sizes start below it.

use std::{cell::RefCell, collections::HashMap};

use gpui::{
    canvas, deferred, div, point, prelude::*, px, rgb, AnyElement, App, Bounds, Context,
    CursorStyle, Decorations, MouseButton, MouseDownEvent, PathBuilder, Pixels, ResizeEdge, Rgba,
    Role, SharedString, Window, WindowAppearance, WindowButton, WindowButtonLayout,
};

use crate::{
    events::NativeEventPayload,
    platform::RetendRootView,
    protocol_generated::NativeEventId,
    tree::{event_bit, WindowId},
};

const HEIGHT: Pixels = px(36.0);
/// How far from the edge of the window a press resizes it.
const EDGE: Pixels = px(4.0);
const CORNER: Pixels = px(12.0);

/// For desktops that do not say which buttons the user wants.
const DEFAULT_LAYOUT: WindowButtonLayout = WindowButtonLayout {
    left: [None; 3],
    right: [
        Some(WindowButton::Minimize),
        Some(WindowButton::Maximize),
        Some(WindowButton::Close),
    ],
};

const POINTER_EVENTS: u32 = event_bit(NativeEventId::Click)
    | event_bit(NativeEventId::DblClick)
    | event_bit(NativeEventId::MouseDown)
    | event_bit(NativeEventId::MouseUp)
    | event_bit(NativeEventId::MouseEnter)
    | event_bit(NativeEventId::MouseLeave)
    | event_bit(NativeEventId::MouseMove)
    | event_bit(NativeEventId::MouseDownOutside)
    | event_bit(NativeEventId::ContextMenu)
    | event_bit(NativeEventId::Wheel);

thread_local! {
    /// The windows that have a bar now, on the thread that emits their events.
    static SHOWN: RefCell<HashMap<WindowId, Pixels>> = RefCell::new(HashMap::new());
    #[cfg(test)]
    static TEST_DECORATED: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

#[cfg(test)]
pub(crate) fn set_test_decorated(decorated: bool) {
    TEST_DECORATED.with(|value| value.set(decorated));
}

fn decorations(window: &Window) -> Decorations {
    #[cfg(test)]
    if TEST_DECORATED.with(std::cell::Cell::get) {
        return Decorations::Client {
            tiling: Default::default(),
        };
    }
    window.window_decorations()
}

/// The height of the bar, which is zero when the desktop draws one.
pub(crate) fn height(window: &Window) -> Pixels {
    match decorations(window) {
        Decorations::Client { .. } if !window.is_fullscreen() => HEIGHT,
        _ => px(0.0),
    }
}

/// The part of the window that belongs to the application.
pub(crate) fn content_area(window: &Window) -> Bounds<Pixels> {
    let height = height(window);
    let mut size = window.viewport_size();
    size.height -= height;
    Bounds::new(point(px(0.0), height), size)
}

pub(crate) fn set_shown(window_id: WindowId, height: Pixels) {
    SHOWN.with(|shown| {
        if height > px(0.0) {
            shown.borrow_mut().insert(window_id, height);
        } else {
            shown.borrow_mut().remove(&window_id);
        }
    });
}

/// Moves a pointer position from the window to the application's part of it.
pub(crate) fn to_content(window_id: WindowId, payload: &mut NativeEventPayload) {
    let is_pointer = NativeEventId::try_from(payload.event_id)
        .is_ok_and(|event| event_bit(event) & POINTER_EVENTS != 0);
    if !is_pointer {
        return;
    }
    if let Some(height) = SHOWN.with(|shown| shown.borrow().get(&window_id).copied()) {
        payload.client_y -= f64::from(f32::from(height));
    }
}

#[derive(Clone, Copy)]
struct Colors {
    background: Rgba,
    line: Rgba,
    text: Rgba,
    hover: Rgba,
}

fn colors(window: &Window) -> Colors {
    match window.appearance() {
        WindowAppearance::Light | WindowAppearance::VibrantLight => Colors {
            background: rgb(0xebebeb),
            line: rgb(0xcfcfcf),
            text: rgb(0x2e2e2e),
            hover: rgb(0xd8d8d8),
        },
        WindowAppearance::Dark | WindowAppearance::VibrantDark => Colors {
            background: rgb(0x2e2e2e),
            line: rgb(0x454545),
            text: rgb(0xf0f0f0),
            hover: rgb(0x454545),
        },
    }
}

/// Places `content` below a title bar if this window needs one.
pub(crate) fn frame(
    content: AnyElement,
    title: SharedString,
    window_id: WindowId,
    window: &mut Window,
    cx: &mut Context<RetendRootView>,
) -> AnyElement {
    let height = height(window);
    set_shown(window_id, height);
    if height == px(0.0) {
        return content;
    }
    div()
        .size_full()
        .flex()
        .flex_col()
        .child(bar(title, window_id, window, cx))
        .child(div().w_full().flex_1().min_h_0().relative().child(content))
        .children(resize_edges(window))
        .into_any_element()
}

fn bar(
    title: SharedString,
    window_id: WindowId,
    window: &Window,
    cx: &mut Context<RetendRootView>,
) -> impl IntoElement {
    let colors = colors(window);
    let controls = window.window_controls();
    let layout = cx.button_layout().unwrap_or(DEFAULT_LAYOUT);
    let side = |buttons: &[Option<WindowButton>]| {
        div()
            .flex()
            .flex_1()
            .gap_1()
            .px_2()
            .children(buttons.iter().flatten().filter_map(|&button| {
                let available = match button {
                    WindowButton::Minimize => controls.minimize && window.is_minimizable(),
                    WindowButton::Maximize => controls.maximize && window.is_resizable(),
                    WindowButton::Close => true,
                };
                available.then(|| control(button, window_id, colors, window))
            }))
    };
    let can_zoom = controls.maximize && window.is_resizable();
    let has_menu = controls.window_menu;

    div()
        .id("retend-title-bar")
        .flex_none()
        .w_full()
        .h(HEIGHT)
        .flex()
        .items_center()
        .bg(colors.background)
        .border_b_1()
        .border_color(colors.line)
        .text_color(colors.text)
        .text_size(px(13.0))
        // A press here must not take the focus from the application's content.
        .on_mouse_down(
            MouseButton::Left,
            cx.listener(move |view, event: &MouseDownEvent, window, _| {
                window.prevent_default();
                if event.click_count == 2 && can_zoom {
                    view.moves_window = false;
                    window.zoom_window();
                } else {
                    view.moves_window = true;
                }
            }),
        )
        // The compositor takes the pointer over once the window moves, so that
        // waits for the pointer to move, or no double click would arrive.
        .on_mouse_move(cx.listener(|view, _, window, _| {
            if std::mem::take(&mut view.moves_window) {
                window.start_window_move();
            }
        }))
        .on_mouse_up(
            MouseButton::Left,
            cx.listener(|view, _, _, _| view.moves_window = false),
        )
        .on_mouse_up_out(
            MouseButton::Left,
            cx.listener(|view, _, _, _| view.moves_window = false),
        )
        .on_mouse_down(MouseButton::Right, move |event, window, _| {
            window.prevent_default();
            if has_menu {
                window.show_window_menu(event.position);
            }
        })
        .child(side(&layout.left))
        .child(
            div()
                .min_w_0()
                .overflow_hidden()
                .whitespace_nowrap()
                .text_ellipsis()
                .when(!window.is_window_active(), |title| title.opacity(0.5))
                .child(title),
        )
        .child(side(&layout.right).justify_end())
}

fn control(
    button: WindowButton,
    window_id: WindowId,
    colors: Colors,
    window: &Window,
) -> impl IntoElement {
    let (id, label) = match button {
        WindowButton::Minimize => ("retend-minimize", "Minimize"),
        WindowButton::Maximize if window.is_maximized() => ("retend-maximize", "Restore"),
        WindowButton::Maximize => ("retend-maximize", "Maximize"),
        WindowButton::Close => ("retend-close", "Close"),
    };
    div()
        .id(id)
        .role(Role::Button)
        .aria_label(label)
        .size(px(24.0))
        .flex_none()
        .rounded_full()
        .hover(|style| style.bg(colors.hover))
        .on_mouse_down(MouseButton::Left, |_, window, cx| {
            window.prevent_default();
            cx.stop_propagation();
        })
        .on_click(move |_, window, cx| {
            cx.stop_propagation();
            match button {
                WindowButton::Minimize => window.minimize_window(),
                WindowButton::Maximize => window.zoom_window(),
                WindowButton::Close => crate::platform::close_from_title_bar(window_id, window),
            }
        })
        .child(
            canvas(
                |_, _, _| (),
                move |bounds, _, window, _: &mut App| paint_icon(button, bounds, colors, window),
            )
            .size_full(),
        )
}

fn paint_icon(button: WindowButton, bounds: Bounds<Pixels>, colors: Colors, window: &mut Window) {
    let center = bounds.center();
    let at = |x: f32, y: f32| point(center.x + px(x), center.y + px(y));
    let lines: &[&[(f32, f32)]] = match button {
        WindowButton::Minimize => &[&[(-4.5, 3.5), (4.5, 3.5)]],
        WindowButton::Maximize => &[&[
            (-4.5, -4.5),
            (4.5, -4.5),
            (4.5, 4.5),
            (-4.5, 4.5),
            (-4.5, -5.0),
        ]],
        WindowButton::Close => &[&[(-4.0, -4.0), (4.0, 4.0)], &[(4.0, -4.0), (-4.0, 4.0)]],
    };
    for line in lines {
        let mut path = PathBuilder::stroke(px(1.2));
        path.move_to(at(line[0].0, line[0].1));
        for &(x, y) in &line[1..] {
            path.line_to(at(x, y));
        }
        if let Ok(path) = path.build() {
            window.paint_path(path, colors.text);
        }
    }
}

/// Strips along the edges that resize the window, on top of the content.
fn resize_edges(window: &Window) -> Vec<AnyElement> {
    let Decorations::Client { tiling } = decorations(window) else {
        return Vec::new();
    };
    if !window.is_resizable() || window.is_maximized() {
        return Vec::new();
    }
    let strip = |id: &'static str, edge: ResizeEdge, cursor: CursorStyle| {
        div()
            .id(id)
            .absolute()
            .cursor(cursor)
            .occlude()
            .on_mouse_down(MouseButton::Left, move |_, window, cx| {
                window.prevent_default();
                cx.stop_propagation();
                window.start_window_resize(edge);
            })
    };
    let column = CursorStyle::ResizeLeftRight;
    let row = CursorStyle::ResizeUpDown;
    let falling = CursorStyle::ResizeUpLeftDownRight;
    let rising = CursorStyle::ResizeUpRightDownLeft;
    let zero = px(0.0);
    // Corners come last, to lie on top of the sides.
    [
        (!tiling.top).then(|| {
            let top = strip("retend-resize-n", ResizeEdge::Top, row);
            top.top(zero).left(zero).w_full().h(EDGE)
        }),
        (!tiling.bottom).then(|| {
            let bottom = strip("retend-resize-s", ResizeEdge::Bottom, row);
            bottom.bottom(zero).left(zero).w_full().h(EDGE)
        }),
        (!tiling.left).then(|| {
            let left = strip("retend-resize-w", ResizeEdge::Left, column);
            left.left(zero).top(zero).h_full().w(EDGE)
        }),
        (!tiling.right).then(|| {
            let right = strip("retend-resize-e", ResizeEdge::Right, column);
            right.right(zero).top(zero).h_full().w(EDGE)
        }),
        (!tiling.top && !tiling.left).then(|| {
            let corner = strip("retend-resize-nw", ResizeEdge::TopLeft, falling);
            corner.top(zero).left(zero).w(CORNER).h(EDGE)
        }),
        (!tiling.top && !tiling.right).then(|| {
            let corner = strip("retend-resize-ne", ResizeEdge::TopRight, rising);
            corner.top(zero).right(zero).w(CORNER).h(EDGE)
        }),
        (!tiling.bottom && !tiling.left).then(|| {
            let corner = strip("retend-resize-sw", ResizeEdge::BottomLeft, rising);
            corner.bottom(zero).left(zero).w(CORNER).h(EDGE)
        }),
        (!tiling.bottom && !tiling.right).then(|| {
            let corner = strip("retend-resize-se", ResizeEdge::BottomRight, falling);
            corner.bottom(zero).right(zero).w(CORNER).h(EDGE)
        }),
    ]
    .into_iter()
    .flatten()
    // Dialogs and menus are drawn after the rest, and the edges after those.
    .map(|strip| deferred(strip).with_priority(usize::MAX).into_any_element())
    .collect()
}
