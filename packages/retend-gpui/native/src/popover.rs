//! Placement, showing and hiding of the tray's popover window.
//!
//! GPUI cannot move or hide a window after opening it, so these go straight to
//! the native window. Those calls make the platform report activation and size
//! changes synchronously, and GPUI handles the reports by borrowing the app.
//! They therefore run in a spawned task, outside every GPUI update.

#[cfg(any(target_os = "macos", target_os = "windows"))]
use gpui::Window;
use gpui::{AnyWindowHandle, App};

use crate::tray::TrayId;

/// Distance between the popover and the tray icon or screen edge.
#[cfg(any(target_os = "macos", target_os = "windows", test))]
const GAP: f64 = 4.0;

/// A screen rectangle whose `y` grows downward.
#[cfg(any(target_os = "macos", target_os = "windows", test))]
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct Rect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

/// Where a popover of `size` opens for a tray icon at `anchor`.
///
/// `work` is the part of the icon's screen that the menu bar and taskbar leave
/// free. The popover opens on the side of the icon that faces it, centered on
/// the icon and kept inside it. Without an icon to open from, the popover goes
/// to the middle of the screen.
#[cfg(any(target_os = "macos", target_os = "windows", test))]
fn place(anchor: Option<Rect>, size: (f64, f64), work: Rect, gap: f64) -> (f64, f64) {
    let (width, height) = size;
    let (right, bottom) = (work.x + work.width, work.y + work.height);
    let (x, y) = match anchor {
        None => (
            work.x + (work.width - width) / 2.0,
            work.y + (work.height - height) / 2.0,
        ),
        Some(anchor) => {
            let center_x = anchor.x + anchor.width / 2.0;
            let center_y = anchor.y + anchor.height / 2.0;
            if center_x >= right {
                (right - width - gap, center_y - height / 2.0)
            } else if center_x < work.x {
                (work.x + gap, center_y - height / 2.0)
            } else if center_y < work.y + work.height / 2.0 {
                let top = (anchor.y + anchor.height).max(work.y);
                (center_x - width / 2.0, top + gap)
            } else {
                let base = anchor.y.min(bottom);
                (center_x - width / 2.0, base - height - gap)
            }
        }
    };
    // A popover larger than the screen keeps its top-left corner visible.
    (
        x.min(right - width).max(work.x),
        y.min(bottom - height).max(work.y),
    )
}

/// Opens the popover beside its tray icon and gives it keyboard focus. `size`
/// is the content size in logical pixels.
pub(crate) fn show(tray_id: TrayId, size: (f32, f32), window: AnyWindowHandle, cx: &mut App) {
    #[cfg(any(target_os = "macos", target_os = "windows"))]
    with_native_window(window, cx, move |native| unsafe {
        imp::show(native, tray_id, size);
    });
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    let _ = (tray_id, size, window, cx);
}

/// Hides the popover without closing it, so its tree and state survive.
pub(crate) fn hide(window: AnyWindowHandle, cx: &mut App) {
    #[cfg(any(target_os = "macos", target_os = "windows"))]
    with_native_window(window, cx, |native| unsafe { imp::hide(native) });
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    let _ = (window, cx);
}

/// Gives a hidden popover its real size, so it is laid out before it opens.
/// Windows applies a window's bounds only when GPUI shows it.
#[cfg(target_os = "windows")]
pub(crate) fn prepare(size: (f32, f32), window: AnyWindowHandle, cx: &mut App) {
    with_native_window(window, cx, move |native| unsafe {
        imp::prepare(native, size);
    });
}

#[cfg(any(target_os = "macos", target_os = "windows"))]
fn with_native_window(window: AnyWindowHandle, cx: &mut App, action: impl FnOnce(isize) + 'static) {
    cx.spawn(async move |cx| {
        // The window can close before this task runs.
        let native = cx
            .update(|cx| window.update(cx, |_, window, _| native_handle(window)))
            .ok()
            .flatten();
        if let Some(native) = native {
            action(native);
        }
    })
    .detach();
}

/// The window's `NSView` or `HWND`.
#[cfg(any(target_os = "macos", target_os = "windows"))]
fn native_handle(window: &Window) -> Option<isize> {
    use raw_window_handle::{HasWindowHandle, RawWindowHandle};

    match HasWindowHandle::window_handle(window).ok()?.as_raw() {
        #[cfg(target_os = "macos")]
        RawWindowHandle::AppKit(handle) => Some(handle.ns_view.as_ptr() as isize),
        #[cfg(target_os = "windows")]
        RawWindowHandle::Win32(handle) => Some(handle.hwnd.get()),
        _ => None,
    }
}

#[cfg(target_os = "macos")]
mod imp {
    use cocoa::{
        base::{id, nil, NO},
        foundation::{NSPoint, NSRect},
    };
    use objc::{class, msg_send, sel, sel_impl};

    use super::{place, Rect, TrayId, GAP};

    /// AppKit measures `y` upward from the primary screen's bottom edge.
    /// Negating it is all that placement needs, since only relations matter.
    pub(crate) fn from_appkit(rect: NSRect) -> Rect {
        Rect {
            x: rect.origin.x,
            y: -(rect.origin.y + rect.size.height),
            width: rect.size.width,
            height: rect.size.height,
        }
    }

    pub(super) unsafe fn show(view: isize, tray_id: TrayId, _size: (f32, f32)) {
        unsafe {
            let window: id = msg_send![view as id, window];
            if window == nil {
                return;
            }
            let anchor = crate::tray::anchor(tray_id);
            let screen: id = match anchor {
                Some((_, screen)) => screen,
                None => msg_send![class!(NSScreen), mainScreen],
            };
            if screen != nil {
                let work: NSRect = msg_send![screen, visibleFrame];
                let frame: NSRect = msg_send![window, frame];
                let (x, y) = place(
                    anchor.map(|(rect, _)| from_appkit(rect)),
                    (frame.size.width, frame.size.height),
                    from_appkit(work),
                    GAP,
                );
                let _: () = msg_send![window, setFrameTopLeftPoint: NSPoint::new(x, -y)];
            }
            // The popover takes the keyboard without activating the app, so
            // the app must not have to be active for it to stay visible.
            let _: () = msg_send![window, setHidesOnDeactivate: NO];
            let _: () = msg_send![window, orderFrontRegardless];
            let _: () = msg_send![window, makeKeyWindow];
        }
    }

    pub(super) unsafe fn hide(view: isize) {
        unsafe {
            let window: id = msg_send![view as id, window];
            let _: () = msg_send![window, orderOut: nil];
        }
    }
}

#[cfg(target_os = "windows")]
mod imp {
    use std::{ffi::c_void, mem::size_of};

    use windows::Win32::{
        Foundation::{HWND, POINT, RECT},
        Graphics::Gdi::{
            ClientToScreen, GetMonitorInfoW, MonitorFromPoint, MonitorFromRect, MONITORINFO,
            MONITOR_DEFAULTTONEAREST, MONITOR_DEFAULTTOPRIMARY,
        },
        UI::{
            HiDpi::GetDpiForWindow,
            WindowsAndMessaging::{
                GetClientRect, GetWindowRect, SetForegroundWindow, SetWindowPos, ShowWindow,
                HWND_TOPMOST, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER, SWP_SHOWWINDOW,
                SW_HIDE,
            },
        },
    };

    use super::{place, Rect, TrayId, GAP};

    fn from_win32(rect: RECT) -> Rect {
        Rect {
            x: f64::from(rect.left),
            y: f64::from(rect.top),
            width: f64::from(rect.right - rect.left),
            height: f64::from(rect.bottom - rect.top),
        }
    }

    /// A window's position and size, in physical pixels, for content of a
    /// given logical size. Popups keep an invisible resize border around their
    /// content, which must not shift it.
    struct Frame {
        scale: f64,
        content: (i32, i32),
        inset: (i32, i32),
        outer: (i32, i32),
    }

    unsafe fn frame(hwnd: HWND, size: (f32, f32)) -> windows::core::Result<Frame> {
        unsafe {
            let scale = f64::from(GetDpiForWindow(hwnd)) / 96.0;
            let (mut window, mut client) = (RECT::default(), RECT::default());
            let mut origin = POINT::default();
            GetWindowRect(hwnd, &mut window)?;
            GetClientRect(hwnd, &mut client)?;
            ClientToScreen(hwnd, &mut origin).ok()?;
            let content = (
                (f64::from(size.0) * scale).round() as i32,
                (f64::from(size.1) * scale).round() as i32,
            );
            Ok(Frame {
                scale,
                content,
                inset: (origin.x - window.left, origin.y - window.top),
                outer: (
                    content.0 + (window.right - window.left) - client.right,
                    content.1 + (window.bottom - window.top) - client.bottom,
                ),
            })
        }
    }

    unsafe fn try_show(hwnd: HWND, tray_id: TrayId, size: (f32, f32)) -> windows::core::Result<()> {
        unsafe {
            let anchor = crate::tray::anchor(tray_id);
            let monitor = match &anchor {
                Some(anchor) => MonitorFromRect(anchor, MONITOR_DEFAULTTONEAREST),
                None => MonitorFromPoint(POINT::default(), MONITOR_DEFAULTTOPRIMARY),
            };
            let mut info = MONITORINFO {
                cbSize: size_of::<MONITORINFO>() as u32,
                ..Default::default()
            };
            GetMonitorInfoW(monitor, &mut info).ok()?;
            // Move to the icon's monitor first, so that the scale factor and
            // the border read below are that monitor's.
            SetWindowPos(
                hwnd,
                None,
                info.rcWork.left,
                info.rcWork.top,
                0,
                0,
                SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE,
            )?;
            let frame = frame(hwnd, size)?;
            let (x, y) = place(
                anchor.map(from_win32),
                (f64::from(frame.content.0), f64::from(frame.content.1)),
                from_win32(info.rcWork),
                GAP * frame.scale,
            );
            SetWindowPos(
                hwnd,
                Some(HWND_TOPMOST),
                x.round() as i32 - frame.inset.0,
                y.round() as i32 - frame.inset.1,
                frame.outer.0,
                frame.outer.1,
                SWP_SHOWWINDOW,
            )?;
            let _ = SetForegroundWindow(hwnd);
            Ok(())
        }
    }

    pub(super) unsafe fn show(hwnd: isize, tray_id: TrayId, size: (f32, f32)) {
        if let Err(error) = unsafe { try_show(HWND(hwnd as *mut c_void), tray_id, size) } {
            eprintln!("[retend-gpui] could not show the tray popover: {error}");
        }
    }

    pub(super) unsafe fn prepare(hwnd: isize, size: (f32, f32)) {
        let hwnd = HWND(hwnd as *mut c_void);
        let result = unsafe {
            frame(hwnd, size).and_then(|frame| {
                SetWindowPos(
                    hwnd,
                    None,
                    0,
                    0,
                    frame.outer.0,
                    frame.outer.1,
                    SWP_NOMOVE | SWP_NOZORDER | SWP_NOACTIVATE,
                )
            })
        };
        if let Err(error) = result {
            eprintln!("[retend-gpui] could not size the tray popover: {error}");
        }
    }

    pub(super) unsafe fn hide(hwnd: isize) {
        let _ = unsafe { ShowWindow(HWND(hwnd as *mut c_void), SW_HIDE) };
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SIZE: (f64, f64) = (380.0, 520.0);

    fn rect(x: f64, y: f64, width: f64, height: f64) -> Rect {
        Rect {
            x,
            y,
            width,
            height,
        }
    }

    #[test]
    fn opens_below_an_icon_in_a_menu_bar() {
        let work = rect(0.0, 25.0, 1440.0, 875.0);
        assert_eq!(
            place(Some(rect(900.0, 0.0, 30.0, 25.0)), SIZE, work, GAP),
            (725.0, 29.0)
        );
    }

    #[test]
    fn opens_on_the_free_side_of_a_taskbar_on_any_edge() {
        let icon = |x, y| Some(rect(x, y, 24.0, 40.0));
        // Bottom.
        let work = rect(0.0, 0.0, 1920.0, 1040.0);
        assert_eq!(
            place(icon(1500.0, 1040.0), SIZE, work, GAP),
            (1322.0, 516.0)
        );
        // Left.
        let work = rect(60.0, 0.0, 1860.0, 1080.0);
        assert_eq!(place(icon(18.0, 700.0), SIZE, work, GAP), (64.0, 460.0));
        // Right.
        let work = rect(0.0, 0.0, 1860.0, 1080.0);
        assert_eq!(place(icon(1878.0, 700.0), SIZE, work, GAP), (1476.0, 460.0));
    }

    #[test]
    fn stays_inside_the_screen_near_a_corner() {
        let work = rect(0.0, 0.0, 1920.0, 1040.0);
        assert_eq!(
            place(Some(rect(1890.0, 1040.0, 24.0, 40.0)), SIZE, work, GAP),
            (1540.0, 516.0)
        );
        // A second screen left of and above the first has negative coordinates.
        let work = rect(-1280.0, -695.0, 1280.0, 695.0);
        assert_eq!(
            place(Some(rect(-1275.0, -720.0, 30.0, 25.0)), SIZE, work, GAP),
            (-1280.0, -691.0)
        );
    }

    #[test]
    fn opens_beside_an_icon_that_is_not_in_a_bar() {
        // The Windows overflow flyout floats above the taskbar.
        let work = rect(0.0, 0.0, 1920.0, 1040.0);
        assert_eq!(
            place(Some(rect(1500.0, 900.0, 40.0, 40.0)), SIZE, work, GAP),
            (1330.0, 376.0)
        );
        // An auto-hidden menu bar covers the work area.
        let work = rect(0.0, 0.0, 1440.0, 900.0);
        assert_eq!(
            place(Some(rect(900.0, 0.0, 30.0, 25.0)), SIZE, work, GAP),
            (725.0, 29.0)
        );
    }

    #[test]
    fn without_an_icon_opens_in_the_middle_of_the_screen() {
        let work = rect(0.0, 0.0, 1920.0, 1040.0);
        assert_eq!(place(None, SIZE, work, GAP), (770.0, 260.0));
    }

    #[test]
    fn keeps_the_top_left_corner_visible_when_larger_than_the_screen() {
        let work = rect(0.0, 25.0, 300.0, 400.0);
        assert_eq!(
            place(Some(rect(100.0, 0.0, 30.0, 25.0)), SIZE, work, GAP),
            (0.0, 25.0)
        );
    }
}
