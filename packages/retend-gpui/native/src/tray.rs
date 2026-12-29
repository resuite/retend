//! The system tray: an `NSStatusItem` on macOS, a notification-area icon on
//! Windows.
//!
//! Trays are kept by ID, though the JavaScript API exposes one per
//! application. All of this runs on GPUI's UI thread; what the user does with
//! an icon reaches JavaScript through the callback registered for its ID.

use std::{
    collections::HashMap,
    sync::{Arc, Mutex, OnceLock},
};
#[cfg(any(target_os = "macos", target_os = "windows", test))]
use std::time::Duration;

use napi::{
    bindgen_prelude::Function, threadsafe_function::ThreadsafeFunction, Error, Result, Status,
};
use napi_derive::napi;

use crate::native_menu::MenuItem;

pub(crate) type TrayId = u32;

/// What an icon shows: one image file, or several in turn.
#[napi(object)]
#[derive(Clone)]
pub struct NativeTrayImage {
    pub frames: Vec<String>,
    /// How long all frames take together, in milliseconds.
    pub duration: f64,
}

#[napi(object)]
#[derive(Clone)]
pub struct NativeTrayOptions {
    pub icon: NativeTrayImage,
    /// macOS only: draw the icon as a template image.
    pub template: Option<bool>,
    pub tooltip: String,
    /// macOS only: text beside the icon.
    pub title: String,
    pub visible: bool,
    /// Whether clicking the icon opens a popover. If not, it opens the menu.
    pub popover: bool,
}

/// `press` when a button goes down on the icon, `click` when the icon is
/// activated, and `menu` with the ID of a chosen menu item.
#[napi(object)]
pub struct NativeTrayEventPayload {
    pub kind: String,
    pub id: Option<String>,
}

// Only macOS uses every operation.
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
pub(crate) enum TrayOperation {
    SetIcon(NativeTrayImage),
    SetTooltip(String),
    SetTitle(String),
    SetVisible(bool),
    /// An empty menu removes it.
    SetMenu(Vec<MenuItem>),
}

/// Frames are not changed more often than a common display can show them.
#[cfg(any(target_os = "macos", target_os = "windows", test))]
const SHORTEST_FRAME: Duration = Duration::from_millis(16);

/// The loaded images of an icon, all kept ready, and which of them is shown.
#[cfg(any(target_os = "macos", target_os = "windows", test))]
struct Frames<T> {
    images: Vec<T>,
    duration: Duration,
    shown: usize,
}

#[cfg(any(target_os = "macos", target_os = "windows", test))]
impl<T> Frames<T> {
    fn load(
        image: &NativeTrayImage,
        load: impl FnMut(&String) -> std::result::Result<T, String>,
    ) -> std::result::Result<Self, String> {
        let images = image
            .frames
            .iter()
            .map(load)
            .collect::<std::result::Result<Vec<_>, _>>()?;
        if images.is_empty() {
            return Err("a tray icon needs at least one image".to_string());
        }
        Ok(Self {
            images,
            duration: Duration::try_from_secs_f64(image.duration / 1000.0).unwrap_or_default(),
            shown: 0,
        })
    }

    fn current(&self) -> &T {
        &self.images[self.shown]
    }

    /// How often to call [`Frames::advance`], or `None` for a still icon.
    fn interval(&self) -> Option<Duration> {
        let frames = u32::try_from(self.images.len()).ok()?;
        (frames > 1 && !self.duration.is_zero())
            .then(|| (self.duration / frames).max(SHORTEST_FRAME))
    }

    /// Moves to the frame for the time since the animation started, and
    /// returns whether that is another one. Going by time, late timers skip
    /// frames instead of slowing the animation down.
    fn advance(&mut self, elapsed: Duration) -> bool {
        if self.duration.is_zero() {
            return false;
        }
        let progress = elapsed.as_secs_f64() / self.duration.as_secs_f64();
        let frame = (progress.fract() * self.images.len() as f64) as usize;
        let frame = frame.min(self.images.len() - 1);
        std::mem::replace(&mut self.shown, frame) != frame
    }
}

type TrayCallback =
    ThreadsafeFunction<NativeTrayEventPayload, (), NativeTrayEventPayload, Status, false>;

static CALLBACKS: OnceLock<Mutex<HashMap<TrayId, Arc<TrayCallback>>>> = OnceLock::new();

fn callbacks() -> &'static Mutex<HashMap<TrayId, Arc<TrayCallback>>> {
    CALLBACKS.get_or_init(|| Mutex::new(HashMap::new()))
}

pub(crate) fn register(
    id: TrayId,
    callback: Function<'_, NativeTrayEventPayload, ()>,
) -> Result<()> {
    let callback = callback
        .build_threadsafe_function::<NativeTrayEventPayload>()
        .build()?;
    callbacks()
        .lock()
        .map_err(|_| Error::from_reason("Native tray callback lock was poisoned."))?
        .insert(id, Arc::new(callback));
    Ok(())
}

pub(crate) fn unregister(id: TrayId) {
    if let Ok(mut callbacks) = callbacks().lock() {
        callbacks.remove(&id);
    }
}

#[cfg(any(target_os = "macos", target_os = "windows"))]
fn emit(id: TrayId, kind: &str, item: Option<String>) {
    let callback = callbacks()
        .lock()
        .ok()
        .and_then(|callbacks| callbacks.get(&id).cloned());
    if let Some(callback) = callback {
        callback.call(
            NativeTrayEventPayload {
                kind: kind.to_string(),
                id: item,
            },
            napi::threadsafe_function::ThreadsafeFunctionCallMode::NonBlocking,
        );
    }
}

pub(crate) use imp::{apply, create, destroy};

#[cfg(any(target_os = "macos", target_os = "windows"))]
pub(crate) use imp::anchor;

#[cfg(target_os = "macos")]
mod imp {
    use std::{
        cell::RefCell,
        collections::HashMap,
        ffi::{c_char, CStr},
        sync::OnceLock,
        time::Instant,
    };

    use cocoa::{
        base::{id, nil, NO, YES},
        foundation::{NSAutoreleasePool, NSRect, NSSize, NSString},
    };
    use objc::{
        class,
        declare::ClassDecl,
        msg_send,
        runtime::{Class, Object, Sel},
        sel, sel_impl,
    };

    use super::{
        emit, Frames, MenuItem, NativeTrayImage, NativeTrayOptions, TrayId, TrayOperation,
    };

    /// Height of a menu bar icon, in points. The menu bar itself is taller.
    const ICON_HEIGHT: f64 = 18.0;
    const VARIABLE_LENGTH: f64 = -1.0;

    const IMAGE_ONLY: usize = 1;
    const IMAGE_LEFT: usize = 2;

    const LEFT_MOUSE_DOWN: usize = 1;
    const RIGHT_MOUSE_DOWN: usize = 3;
    const CONTROL_KEY: usize = 1 << 18;

    struct Image(id);

    impl Image {
        unsafe fn load(path: &str, template: bool) -> Result<Self, String> {
            unsafe {
                let name = ns_string(path);
                let image: id = msg_send![class!(NSImage), alloc];
                let image: id = msg_send![image, initWithContentsOfFile: name];
                if image == nil {
                    return Err(format!("could not load the tray icon at {path}"));
                }
                let size: NSSize = msg_send![image, size];
                if size.height > 0.0 {
                    let width = size.width * ICON_HEIGHT / size.height;
                    let _: () = msg_send![image, setSize: NSSize::new(width, ICON_HEIGHT)];
                }
                let _: () = msg_send![image, setTemplate: if template { YES } else { NO }];
                Ok(Self(image))
            }
        }
    }

    impl Drop for Image {
        fn drop(&mut self) {
            // SAFETY: This struct owns one reference to the image.
            unsafe {
                let _: () = msg_send![self.0, release];
            }
        }
    }

    /// The `NSTimer` that turns an animated icon. Its run loop retains it, and
    /// it retains the tray's target, until it is invalidated.
    struct Timer(id);

    impl Drop for Timer {
        fn drop(&mut self) {
            // SAFETY: The timer is retained by this struct and runs on the
            // main thread's run loop, where trays are used.
            unsafe {
                let _: () = msg_send![self.0, invalidate];
                let _: () = msg_send![self.0, release];
            }
        }
    }

    struct Tray {
        item: id,
        target: id,
        icon: Option<Frames<Image>>,
        timer: Option<Timer>,
        started: Instant,
        template: bool,
        popover: bool,
        menu: Vec<MenuItem>,
    }

    impl Tray {
        unsafe fn button(&self) -> id {
            unsafe { msg_send![self.item, button] }
        }

        /// Shows an icon from its first frame on. The earlier icon stays if a
        /// frame cannot be loaded.
        unsafe fn set_icon(&mut self, image: &NativeTrayImage) -> Result<(), String> {
            unsafe {
                let template = self.template;
                let icon = Frames::load(image, |path| Image::load(path, template))?;
                self.timer = icon.interval().map(|interval| {
                    let timer: id = msg_send![class!(NSTimer),
                        timerWithTimeInterval: interval.as_secs_f64()
                        target: self.target
                        selector: sel!(trayTimerFired:)
                        userInfo: nil
                        repeats: YES];
                    let _: id = msg_send![timer, retain];
                    // The common modes keep the icon turning while a menu is open.
                    let run_loop: id = msg_send![class!(NSRunLoop), mainRunLoop];
                    let modes = ns_string("kCFRunLoopCommonModes");
                    let _: () = msg_send![run_loop, addTimer: timer forMode: modes];
                    Timer(timer)
                });
                self.started = Instant::now();
                self.icon = Some(icon);
                self.show_frame();
                Ok(())
            }
        }

        unsafe fn show_frame(&self) {
            if let Some(icon) = &self.icon {
                unsafe {
                    let _: () = msg_send![self.button(), setImage: icon.current().0];
                }
            }
        }

        unsafe fn set_title(&self, title: &str) {
            unsafe {
                let button = self.button();
                let position = if title.is_empty() {
                    IMAGE_ONLY
                } else {
                    IMAGE_LEFT
                };
                let _: () = msg_send![button, setTitle: ns_string(title)];
                let _: () = msg_send![button, setImagePosition: position];
            }
        }

        unsafe fn set_tooltip(&self, tooltip: &str) {
            unsafe {
                let tooltip = if tooltip.is_empty() {
                    nil
                } else {
                    ns_string(tooltip)
                };
                let _: () = msg_send![self.button(), setToolTip: tooltip];
            }
        }

        unsafe fn set_visible(&self, visible: bool) {
            unsafe {
                let _: () = msg_send![self.item, setVisible: if visible { YES } else { NO }];
            }
        }
    }

    impl Drop for Tray {
        fn drop(&mut self) {
            self.timer = None;
            // SAFETY: Both objects are owned by this struct and are only used
            // on the main thread.
            unsafe {
                let bar: id = msg_send![class!(NSStatusBar), systemStatusBar];
                let _: () = msg_send![bar, removeStatusItem: self.item];
                let _: () = msg_send![self.item, release];
                let _: () = msg_send![self.target, release];
            }
        }
    }

    thread_local! {
        static TRAYS: RefCell<HashMap<TrayId, Tray>> = RefCell::new(HashMap::new());
    }

    unsafe fn ns_string(text: &str) -> id {
        unsafe {
            let string = NSString::alloc(nil).init_str(text);
            msg_send![string, autorelease]
        }
    }

    /// Runs `action` with an autorelease pool: JavaScript can call in while
    /// AppKit's own event loop, and its pool, is not running.
    fn with_pool<T>(action: impl FnOnce() -> T) -> T {
        unsafe {
            let pool = NSAutoreleasePool::new(nil);
            let result = action();
            pool.drain();
            result
        }
    }

    /// Receives the actions of a status item's button and of its menu.
    fn target_class() -> &'static Class {
        static TARGET: OnceLock<usize> = OnceLock::new();
        let pointer = *TARGET.get_or_init(|| {
            let mut class = ClassDecl::new("RetendTrayTarget", class!(NSObject))
                .expect("tray target must register once");
            class.add_ivar::<TrayId>("trayId");
            unsafe {
                class.add_method(
                    sel!(trayPressed:),
                    tray_pressed as extern "C" fn(&Object, Sel, id),
                );
                class.add_method(
                    sel!(trayTimerFired:),
                    timer_fired as extern "C" fn(&Object, Sel, id),
                );
                class.add_method(
                    sel!(trayMenuItemSelected:),
                    menu_item_selected as extern "C" fn(&Object, Sel, id),
                );
            }
            class.register() as *const Class as usize
        });
        unsafe { &*(pointer as *const Class) }
    }

    extern "C" fn tray_pressed(this: &Object, _: Sel, _: id) {
        let tray_id = unsafe { *this.get_ivar::<TrayId>("trayId") };
        let secondary = unsafe {
            let app: id = msg_send![class!(NSApplication), sharedApplication];
            let event: id = msg_send![app, currentEvent];
            // Assistive technology presses the button without a mouse event.
            event != nil && {
                let kind: usize = msg_send![event, type];
                let modifiers: usize = msg_send![event, modifierFlags];
                kind == RIGHT_MOUSE_DOWN
                    || (kind == LEFT_MOUSE_DOWN && modifiers & CONTROL_KEY != 0)
            }
        };
        let menu = TRAYS.with(|trays| {
            trays
                .borrow()
                .get(&tray_id)
                .filter(|tray| !tray.menu.is_empty() && (secondary || !tray.popover))
                .map(|tray| (tray.item, tray.menu.clone()))
        });
        match menu {
            Some((item, menu)) => unsafe { show_menu(item, this, &menu) },
            None if secondary => {}
            None => {
                emit(tray_id, "press", None);
                emit(tray_id, "click", None);
            }
        }
    }

    extern "C" fn timer_fired(this: &Object, _: Sel, _: id) {
        let tray_id = unsafe { *this.get_ivar::<TrayId>("trayId") };
        TRAYS.with(|trays| {
            let mut trays = trays.borrow_mut();
            let Some(tray) = trays.get_mut(&tray_id) else {
                return;
            };
            let elapsed = tray.started.elapsed();
            if tray.icon.as_mut().is_some_and(|icon| icon.advance(elapsed)) {
                unsafe { tray.show_frame() };
            }
        });
    }

    extern "C" fn menu_item_selected(this: &Object, _: Sel, sender: id) {
        let tray_id = unsafe { *this.get_ivar::<TrayId>("trayId") };
        let item = unsafe {
            let item: id = msg_send![sender, representedObject];
            let item: *const c_char = msg_send![item, UTF8String];
            if item.is_null() {
                return;
            }
            CStr::from_ptr(item).to_string_lossy().into_owned()
        };
        emit(tray_id, "menu", Some(item));
    }

    /// Opens the menu below the icon and returns once it closes. A status item
    /// opens its own menu on every click, so it only has one while it is open.
    unsafe fn show_menu(item: id, target: &Object, entries: &[MenuItem]) {
        unsafe {
            let menu: id = msg_send![class!(NSMenu), new];
            let menu: id = msg_send![menu, autorelease];
            let _: () = msg_send![menu, setAutoenablesItems: NO];
            for entry in entries {
                match entry {
                    MenuItem::Separator => {
                        let separator: id = msg_send![class!(NSMenuItem), separatorItem];
                        let _: () = msg_send![menu, addItem: separator];
                    }
                    MenuItem::Action {
                        id: action,
                        label,
                        disabled,
                    } => {
                        let entry: id = msg_send![class!(NSMenuItem), alloc];
                        let entry: id = msg_send![entry, initWithTitle: ns_string(label)
                            action: sel!(trayMenuItemSelected:) keyEquivalent: ns_string("")];
                        let _: () = msg_send![entry, setTarget: target as *const Object];
                        let _: () = msg_send![entry, setRepresentedObject: ns_string(action)];
                        let _: () = msg_send![entry, setEnabled: if *disabled { NO } else { YES }];
                        let _: () = msg_send![menu, addItem: entry];
                        let _: () = msg_send![entry, release];
                    }
                }
            }
            let _: () = msg_send![item, setMenu: menu];
            let button: id = msg_send![item, button];
            let _: () = msg_send![button, performClick: nil];
            let _: () = msg_send![item, setMenu: nil];
        }
    }

    pub(crate) fn create(tray_id: TrayId, options: NativeTrayOptions) -> Result<(), String> {
        with_pool(|| unsafe {
            let bar: id = msg_send![class!(NSStatusBar), systemStatusBar];
            let item: id = msg_send![bar, statusItemWithLength: VARIABLE_LENGTH];
            let _: id = msg_send![item, retain];
            let target: id = msg_send![target_class(), new];
            (*target).set_ivar::<TrayId>("trayId", tray_id);
            let mut tray = Tray {
                item,
                target,
                icon: None,
                timer: None,
                started: Instant::now(),
                template: options.template.unwrap_or(false),
                popover: options.popover,
                menu: Vec::new(),
            };
            tray.set_icon(&options.icon)?;
            tray.set_title(&options.title);
            tray.set_tooltip(&options.tooltip);
            tray.set_visible(options.visible);
            let button = tray.button();
            let _: () = msg_send![button, setTarget: target];
            let _: () = msg_send![button, setAction: sel!(trayPressed:)];
            let events: u64 = (1 << LEFT_MOUSE_DOWN) | (1 << RIGHT_MOUSE_DOWN);
            let _: isize = msg_send![button, sendActionOn: events];
            TRAYS.with(|trays| trays.borrow_mut().insert(tray_id, tray));
            Ok(())
        })
    }

    pub(crate) fn apply(tray_id: TrayId, operation: TrayOperation) {
        with_pool(|| {
            TRAYS.with(|trays| {
                let mut trays = trays.borrow_mut();
                let Some(tray) = trays.get_mut(&tray_id) else {
                    return;
                };
                match operation {
                    TrayOperation::SetIcon(image) => {
                        if let Err(error) = unsafe { tray.set_icon(&image) } {
                            eprintln!("[retend-gpui] {error}");
                        }
                    }
                    TrayOperation::SetTitle(title) => unsafe { tray.set_title(&title) },
                    TrayOperation::SetTooltip(tooltip) => unsafe { tray.set_tooltip(&tooltip) },
                    TrayOperation::SetVisible(visible) => unsafe { tray.set_visible(visible) },
                    TrayOperation::SetMenu(menu) => tray.menu = menu,
                }
            });
        });
    }

    pub(crate) fn destroy(tray_id: TrayId) {
        with_pool(|| {
            let tray = TRAYS.with(|trays| trays.borrow_mut().remove(&tray_id));
            drop(tray);
        });
    }

    /// The icon's frame in AppKit screen coordinates, and the `NSScreen` it is on.
    pub(crate) fn anchor(tray_id: TrayId) -> Option<(NSRect, id)> {
        TRAYS.with(|trays| unsafe {
            let trays = trays.borrow();
            let button = trays.get(&tray_id)?.button();
            let window: id = msg_send![button, window];
            if window == nil {
                return None;
            }
            let screen: id = msg_send![window, screen];
            if screen == nil {
                return None;
            }
            let bounds: NSRect = msg_send![button, bounds];
            let bounds: NSRect = msg_send![button, convertRect: bounds toView: nil];
            Some((msg_send![window, convertRectToScreen: bounds], screen))
        })
    }
}

#[cfg(target_os = "windows")]
mod imp {
    use std::{
        cell::RefCell,
        collections::HashMap,
        mem::size_of,
        path::Path,
        sync::OnceLock,
        time::{Duration, Instant},
    };

    use windows::{
        core::{w, PCWSTR},
        Win32::{
            Foundation::{HWND, LPARAM, LRESULT, RECT, WPARAM},
            System::LibraryLoader::GetModuleHandleW,
            UI::{
                Shell::{
                    Shell_NotifyIconGetRect, Shell_NotifyIconW, NIF_ICON, NIF_MESSAGE, NIF_SHOWTIP,
                    NIF_TIP, NIM_ADD, NIM_DELETE, NIM_MODIFY, NIM_SETVERSION, NIN_SELECT,
                    NOTIFYICONDATAW, NOTIFYICONDATAW_0, NOTIFYICONIDENTIFIER, NOTIFYICON_VERSION_4,
                    NOTIFY_ICON_MESSAGE,
                },
                WindowsAndMessaging::{
                    CreateWindowExW, DefWindowProcW, DestroyIcon, DestroyWindow, GetSystemMetrics,
                    GetWindowLongPtrW, KillTimer, PostMessageW, RegisterClassW,
                    RegisterWindowMessageW, SetTimer, SetWindowLongPtrW, GWLP_USERDATA, HICON,
                    SM_CXSMICON, WM_APP, WM_CONTEXTMENU, WM_LBUTTONDOWN, WM_NULL, WM_TIMER,
                    WNDCLASSW, WS_EX_TOOLWINDOW, WS_POPUP,
                },
            },
        },
    };

    use super::{
        emit, Frames, MenuItem, NativeTrayImage, NativeTrayOptions, TrayId, TrayOperation,
    };
    use crate::platform::windows_icon;

    const ICON_ID: u32 = 1;
    const TIMER_ID: usize = 1;
    const ICON_MESSAGE: u32 = WM_APP + 1;
    const ICON_EVENT: u32 = WM_APP + 2;
    const TASKBAR_CREATED: u32 = WM_APP + 3;
    /// `NIN_SELECT | NINF_KEY`: the icon was activated from the keyboard.
    const NIN_KEYSELECT: u32 = NIN_SELECT | 1;
    /// Enter reports the same activation twice.
    const KEY_SELECT_REPEAT: Duration = Duration::from_millis(150);

    struct Icon(HICON);

    impl Drop for Icon {
        fn drop(&mut self) {
            // SAFETY: This struct owns the handle, and the shell keeps its own
            // copy of an icon it shows.
            let _ = unsafe { DestroyIcon(self.0) };
        }
    }

    struct Tray {
        /// Hidden window that receives the icon's messages and owns its menu.
        hwnd: HWND,
        icon: Frames<Icon>,
        started: Instant,
        tooltip: String,
        visible: bool,
        popover: bool,
        menu: Vec<MenuItem>,
        last_key_select: Option<Instant>,
    }

    impl Tray {
        fn notify(&self, message: NOTIFY_ICON_MESSAGE) -> bool {
            let mut data = NOTIFYICONDATAW {
                cbSize: size_of::<NOTIFYICONDATAW>() as u32,
                hWnd: self.hwnd,
                uID: ICON_ID,
                uFlags: NIF_MESSAGE | NIF_ICON | NIF_TIP | NIF_SHOWTIP,
                uCallbackMessage: ICON_MESSAGE,
                hIcon: self.icon.current().0,
                Anonymous: NOTIFYICONDATAW_0 {
                    uVersion: NOTIFYICON_VERSION_4,
                },
                ..Default::default()
            };
            copy_tooltip(&self.tooltip, &mut data.szTip);
            unsafe { Shell_NotifyIconW(message, &data) }.as_bool()
        }

        /// Adds the icon if it should be visible. This can fail while the
        /// taskbar does not exist, but the taskbar announces when it does.
        fn add(&self) {
            if self.visible && self.notify(NIM_ADD) {
                self.notify(NIM_SETVERSION);
            }
        }

        fn update(&self) {
            if self.visible {
                self.notify(NIM_MODIFY);
            }
        }

        fn set_visible(&mut self, visible: bool) {
            if self.visible == visible {
                return;
            }
            self.visible = visible;
            if visible {
                self.add();
            } else {
                self.notify(NIM_DELETE);
            }
        }

        /// Shows an icon from its first frame on. The earlier icon stays if a
        /// frame cannot be loaded.
        fn set_icon(&mut self, image: &NativeTrayImage) -> Result<(), String> {
            self.icon = load_icon(image)?;
            self.update();
            self.start_animation();
            Ok(())
        }

        fn start_animation(&mut self) {
            self.started = Instant::now();
            unsafe {
                match self.icon.interval() {
                    // Setting a timer again replaces it.
                    Some(interval) => {
                        SetTimer(Some(self.hwnd), TIMER_ID, interval.as_millis() as u32, None);
                    }
                    None => {
                        let _ = KillTimer(Some(self.hwnd), TIMER_ID);
                    }
                }
            }
        }
    }

    impl Drop for Tray {
        fn drop(&mut self) {
            if self.visible {
                self.notify(NIM_DELETE);
            }
            // SAFETY: The window belongs to this struct, on this thread. Its
            // timer goes with it.
            let _ = unsafe { DestroyWindow(self.hwnd) };
        }
    }

    thread_local! {
        static TRAYS: RefCell<HashMap<TrayId, Tray>> = RefCell::new(HashMap::new());
    }

    fn load_icon(image: &NativeTrayImage) -> Result<Frames<Icon>, String> {
        let size = unsafe { GetSystemMetrics(SM_CXSMICON) }.max(16) as u32;
        Frames::load(image, |path| {
            windows_icon::load_sized(Path::new(path), size)
                .map(Icon)
                .map_err(|error| format!("could not load the tray icon at {path}: {error}"))
        })
    }

    /// Copies as much of the text as fits without splitting a character.
    fn copy_tooltip(text: &str, target: &mut [u16; 128]) {
        let mut length = 0;
        for character in text.chars() {
            let end = length + character.len_utf16();
            if end >= target.len() {
                break;
            }
            character.encode_utf16(&mut target[length..end]);
            length = end;
        }
        target[length] = 0;
    }

    /// The message Explorer broadcasts when it creates the taskbar, which has
    /// lost every icon by then.
    fn taskbar_created() -> u32 {
        static MESSAGE: OnceLock<u32> = OnceLock::new();
        *MESSAGE.get_or_init(|| unsafe { RegisterWindowMessageW(w!("TaskbarCreated")) })
    }

    fn create_window(tray_id: TrayId) -> windows::core::Result<HWND> {
        const CLASS: PCWSTR = w!("RetendGpuiTray");
        unsafe {
            let instance = GetModuleHandleW(None)?;
            // Registering again for a second tray fails harmlessly.
            RegisterClassW(&WNDCLASSW {
                lpfnWndProc: Some(tray_window_proc),
                hInstance: instance.into(),
                lpszClassName: CLASS,
                ..Default::default()
            });
            // A message-only window would not receive `TaskbarCreated`.
            let hwnd = CreateWindowExW(
                WS_EX_TOOLWINDOW,
                CLASS,
                PCWSTR::null(),
                WS_POPUP,
                0,
                0,
                0,
                0,
                None,
                None,
                Some(instance.into()),
                None,
            )?;
            SetWindowLongPtrW(hwnd, GWLP_USERDATA, tray_id as isize);
            Ok(hwnd)
        }
    }

    unsafe extern "system" fn tray_window_proc(
        hwnd: HWND,
        message: u32,
        wparam: WPARAM,
        lparam: LPARAM,
    ) -> LRESULT {
        let tray_id = unsafe { GetWindowLongPtrW(hwnd, GWLP_USERDATA) } as TrayId;
        // Explorer's messages can arrive in the middle of a call to the shell,
        // while that call has the tray borrowed. Posting them back handles them
        // from the message loop instead.
        let repost = |message| unsafe {
            let _ = PostMessageW(Some(hwnd), message, wparam, lparam);
            LRESULT(0)
        };
        match message {
            ICON_MESSAGE => repost(ICON_EVENT),
            ICON_EVENT => {
                let event = lparam.0 as u32 & 0xffff;
                // The icon's position, in screen coordinates.
                let x = i32::from(wparam.0 as u16 as i16);
                let y = i32::from((wparam.0 >> 16) as u16 as i16);
                handle_icon_event(tray_id, event, x, y);
                LRESULT(0)
            }
            TASKBAR_CREATED => {
                TRAYS.with(|trays| {
                    if let Some(tray) = trays.borrow().get(&tray_id) {
                        tray.add();
                    }
                });
                LRESULT(0)
            }
            WM_TIMER => {
                TRAYS.with(|trays| {
                    if let Some(tray) = trays.borrow_mut().get_mut(&tray_id) {
                        if tray.icon.advance(tray.started.elapsed()) {
                            tray.update();
                        }
                    }
                });
                LRESULT(0)
            }
            message if message != 0 && message == taskbar_created() => repost(TASKBAR_CREATED),
            _ => unsafe { DefWindowProcW(hwnd, message, wparam, lparam) },
        }
    }

    fn handle_icon_event(tray_id: TrayId, event: u32, x: i32, y: i32) {
        match event {
            WM_LBUTTONDOWN => emit(tray_id, "press", None),
            NIN_SELECT => activate(tray_id, x, y),
            NIN_KEYSELECT => {
                let repeated = TRAYS.with(|trays| {
                    trays.borrow_mut().get_mut(&tray_id).is_none_or(|tray| {
                        tray.last_key_select
                            .replace(Instant::now())
                            .is_some_and(|last| last.elapsed() < KEY_SELECT_REPEAT)
                    })
                });
                if !repeated {
                    emit(tray_id, "press", None);
                    activate(tray_id, x, y);
                }
            }
            WM_CONTEXTMENU => {
                if let Some((hwnd, menu)) = menu(tray_id, |_| true) {
                    show_menu(tray_id, hwnd, menu, x, y);
                }
            }
            _ => {}
        }
    }

    fn activate(tray_id: TrayId, x: i32, y: i32) {
        match menu(tray_id, |tray| !tray.popover) {
            Some((hwnd, menu)) => show_menu(tray_id, hwnd, menu, x, y),
            None => emit(tray_id, "click", None),
        }
    }

    fn menu(tray_id: TrayId, wanted: impl FnOnce(&Tray) -> bool) -> Option<(HWND, Vec<MenuItem>)> {
        TRAYS.with(|trays| {
            trays
                .borrow()
                .get(&tray_id)
                .filter(|tray| !tray.menu.is_empty() && wanted(tray))
                .map(|tray| (tray.hwnd, tray.menu.clone()))
        })
    }

    /// Opens the menu and returns once it closes. The tray can be destroyed
    /// meanwhile, so nothing here may hold on to it.
    fn show_menu(tray_id: TrayId, hwnd: HWND, menu: Vec<MenuItem>, x: i32, y: i32) {
        // The window sits at the screen origin, so its client coordinates are
        // screen coordinates.
        let action = unsafe {
            crate::windows_text_menu::popup(hwnd.0 as isize, x, y, crate::native_menu::build(menu))
        };
        // Without another message, the next menu would close as it opens.
        let _ = unsafe { PostMessageW(Some(hwnd), WM_NULL, WPARAM(0), LPARAM(0)) };
        if let Some(item) = action.and_then(crate::native_menu::selected_id) {
            emit(tray_id, "menu", Some(item));
        }
    }

    pub(crate) fn create(tray_id: TrayId, options: NativeTrayOptions) -> Result<(), String> {
        let icon = load_icon(&options.icon)?;
        let hwnd = create_window(tray_id)
            .map_err(|error| format!("could not create the tray window: {error}"))?;
        let mut tray = Tray {
            hwnd,
            icon,
            started: Instant::now(),
            tooltip: options.tooltip,
            visible: options.visible,
            popover: options.popover,
            menu: Vec::new(),
            last_key_select: None,
        };
        taskbar_created();
        tray.add();
        tray.start_animation();
        TRAYS.with(|trays| trays.borrow_mut().insert(tray_id, tray));
        Ok(())
    }

    pub(crate) fn apply(tray_id: TrayId, operation: TrayOperation) {
        TRAYS.with(|trays| {
            let mut trays = trays.borrow_mut();
            let Some(tray) = trays.get_mut(&tray_id) else {
                return;
            };
            match operation {
                TrayOperation::SetIcon(image) => {
                    if let Err(error) = tray.set_icon(&image) {
                        eprintln!("[retend-gpui] {error}");
                    }
                }
                TrayOperation::SetTooltip(tooltip) => {
                    tray.tooltip = tooltip;
                    tray.update();
                }
                // The notification area shows icons only.
                TrayOperation::SetTitle(_) => {}
                TrayOperation::SetVisible(visible) => tray.set_visible(visible),
                TrayOperation::SetMenu(menu) => tray.menu = menu,
            }
        });
    }

    pub(crate) fn destroy(tray_id: TrayId) {
        let tray = TRAYS.with(|trays| trays.borrow_mut().remove(&tray_id));
        drop(tray);
    }

    /// The icon's rectangle in physical screen pixels.
    pub(crate) fn anchor(tray_id: TrayId) -> Option<RECT> {
        let hwnd = TRAYS.with(|trays| trays.borrow().get(&tray_id).map(|tray| tray.hwnd))?;
        let icon = NOTIFYICONIDENTIFIER {
            cbSize: size_of::<NOTIFYICONIDENTIFIER>() as u32,
            hWnd: hwnd,
            uID: ICON_ID,
            ..Default::default()
        };
        unsafe { Shell_NotifyIconGetRect(&icon) }.ok()
    }
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
mod imp {
    use super::{NativeTrayOptions, TrayId, TrayOperation};

    pub(crate) fn create(_: TrayId, _: NativeTrayOptions) -> Result<(), String> {
        Err("System trays are only supported on macOS and Windows.".to_string())
    }

    pub(crate) fn apply(_: TrayId, _: TrayOperation) {}

    pub(crate) fn destroy(_: TrayId) {}
}

#[cfg(test)]
mod tests {
    use super::*;

    fn frames(count: usize, duration: f64) -> Frames<String> {
        let image = NativeTrayImage {
            frames: (0..count).map(|frame| frame.to_string()).collect(),
            duration,
        };
        Frames::load(&image, |path| Ok(path.clone())).unwrap()
    }

    #[test]
    fn an_animated_icon_follows_the_time_since_it_started() {
        let mut icon = frames(4, 400.0);
        assert_eq!(icon.interval(), Some(Duration::from_millis(100)));
        assert_eq!(icon.current(), "0");

        assert!(!icon.advance(Duration::from_millis(50)));
        assert!(icon.advance(Duration::from_millis(150)));
        assert_eq!(icon.current(), "1");
        // A late timer skips frames, and the next pass starts over.
        assert!(icon.advance(Duration::from_millis(399)));
        assert_eq!(icon.current(), "3");
        assert!(icon.advance(Duration::from_millis(1210)));
        assert_eq!(icon.current(), "0");
    }

    #[test]
    fn one_image_needs_no_timer() {
        let mut icon = frames(1, 0.0);
        assert_eq!(icon.interval(), None);
        assert!(!icon.advance(Duration::from_secs(5)));
        assert_eq!(frames(1, 1000.0).interval(), None);
    }

    #[test]
    fn frames_are_not_shown_faster_than_a_display_can() {
        assert_eq!(frames(100, 100.0).interval(), Some(SHORTEST_FRAME));
    }

    #[test]
    fn an_icon_loads_completely_or_not_at_all() {
        let image = NativeTrayImage {
            frames: vec!["good".into(), "bad".into()],
            duration: 100.0,
        };
        let loaded = Frames::load(&image, |path| match path.as_str() {
            "bad" => Err("unreadable".to_string()),
            _ => Ok(()),
        });
        assert_eq!(loaded.err().as_deref(), Some("unreadable"));
        let empty = NativeTrayImage {
            frames: Vec::new(),
            duration: 0.0,
        };
        assert!(Frames::load(&empty, |_| Ok(())).is_err());
    }
}
