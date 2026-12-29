use std::{collections::HashMap, sync::Arc};

#[cfg(any(target_os = "macos", target_os = "windows"))]
use std::time::Duration;

#[cfg(target_os = "windows")]
#[path = "windows_icon.rs"]
mod windows_icon;

use gpui::{
    div, prelude::*, px, rgb, size, App, Bounds, Context, Pixels, Render, SharedString, Size,
    Subscription, Window, WindowAppearance, WindowBounds, WindowHandle, WindowOptions,
};

#[cfg(test)]
use crate::runtime_state::MeasureResponder;

use crate::{
    protocol_generated::NativeEventId,
    runtime_state::{LayoutOperation, QueryResponder, RuntimeStateRegistry},
    tree::{NativeTree, NodeId, TextControlConfig, WindowId},
    NativeSelection, NativeWindowOptions,
};

pub(crate) struct RetendRootView {
    window_id: WindowId,
    runtime_state: RuntimeStateRegistry,
    last_window_size: Option<(f32, f32)>,
    title: SharedString,
    /// The height that the window has for its title bar when it is not
    /// fullscreen.
    title_bar: Pixels,
    /// The size that the window was opened with, without a title bar.
    opened: Size<Pixels>,
    /// Whether the window was maximized or fullscreen before.
    was_expanded: bool,
    /// Whether the pointer is down on the title bar, to move the window.
    pub(crate) moves_window: bool,
    _window_observers: Option<(Subscription, Subscription, Subscription)>,
}

#[cfg(test)]
thread_local! {
    static TEST_FOCUS_EVENTS: std::cell::RefCell<Vec<(WindowId, NodeId, NativeEventId)>> =
        const { std::cell::RefCell::new(Vec::new()) };
}

fn emit_focus_event(window_id: WindowId, id: NodeId, event: NativeEventId, window: &mut Window) {
    #[cfg(target_os = "macos")]
    if event == NativeEventId::Blur {
        crate::macos_text_services::disable(window);
    }
    #[cfg(test)]
    TEST_FOCUS_EVENTS.with(|events| events.borrow_mut().push((window_id, id, event)));
    if crate::runtime()
        .lock()
        .is_ok_and(|tree| tree.has_subscription_in_path(window_id, id, event))
    {
        crate::events::emit(window_id, crate::events::NativeEventPayload::new(event, id));
    }
}

fn ensure_focus_state<T: 'static>(
    runtime_state: &RuntimeStateRegistry,
    window_id: WindowId,
    window: &mut Window,
    cx: &mut Context<T>,
    id: NodeId,
    tab_index: isize,
    handle: Option<gpui::FocusHandle>,
) -> gpui::FocusHandle {
    let (handle, needs_subscriptions) = runtime_state.ensure_focus(id, tab_index, handle, cx);
    if needs_subscriptions {
        let focus = cx.on_focus(&handle, window, move |_, window, _| {
            emit_focus_event(window_id, id, NativeEventId::Focus, window);
        });
        let blur = cx.on_blur(&handle, window, move |_, window, _| {
            emit_focus_event(window_id, id, NativeEventId::Blur, window);
        });
        runtime_state.set_focus_subscriptions(id, [focus, blur]);
    }
    handle
}

fn focus_runtime_node<T: 'static>(
    runtime_state: &RuntimeStateRegistry,
    window_id: WindowId,
    id: NodeId,
    tab_index: isize,
    text_control: Option<&TextControlConfig<'_>>,
    window: &mut Window,
    cx: &mut Context<T>,
) {
    let handle = text_control.map(|config| {
        runtime_state
            .ensure_text_control(window_id, id, config, window, cx)
            .focus_handle(cx)
    });
    ensure_focus_state(runtime_state, window_id, window, cx, id, tab_index, handle)
        .focus(window, cx);
}

/// The runtime state of a window, for handlers that are not attached to an
/// element.
pub(crate) fn window_runtime(
    window: &Window,
    cx: &App,
) -> Option<(WindowId, RuntimeStateRegistry)> {
    let view = window.root::<RetendRootView>()??;
    let view = view.read(cx);
    Some((view.window_id, view.runtime_state.clone()))
}

pub(crate) fn prepare_frame<T: 'static>(
    tree: &mut NativeTree,
    runtime_state: &RuntimeStateRegistry,
    window_id: WindowId,
    window: &mut Window,
    cx: &mut Context<T>,
) -> u64 {
    // GPUI reports focus changes only after painting, too late for this
    // frame's styles, so the tree takes focus from the window up front.
    sync_focus(tree, runtime_state, window_id, window, cx);
    let generation = runtime_state.begin_frame(tree, window_id);
    if !runtime_state.needs_preparation(tree, window_id) {
        crate::focus_scope::focus_top_modal_if_needed(runtime_state, window, cx);
        return generation;
    }
    for (&id, node) in tree
        .nodes
        .iter()
        .filter(|(_, node)| node.window_id == window_id)
    {
        let text_control = node.text_control_config().map(|config| {
            runtime_state
                .ensure_text_control(window_id, id, &config, window, cx)
                .focus_handle(cx)
        });
        match (node.effective_tab_index(), text_control) {
            (Some(tab_index), handle) => {
                ensure_focus_state(runtime_state, window_id, window, cx, id, tab_index, handle);
            }
            (None, handle) => {
                runtime_state.disable_focus(id);
                // The editor of a disabled text control has a focus handle of
                // its own, which Tab would otherwise reach.
                if let Some(handle) = handle.map(|handle| handle.tab_stop(false)) {
                    if handle.is_focused(window) {
                        window.defer(cx, |window, cx| window.blur(cx));
                    }
                }
            }
        }
        runtime_state.sync_scroll(
            id,
            node.style
                .as_deref()
                .map(|style| style.scroll_overflow())
                .unwrap_or_default(),
        );
    }
    crate::focus_scope::sync_modals(tree, runtime_state, window_id, window, cx);
    // A modal that closed has moved the focus, and a window that is drawing
    // ignores requests for another frame.
    sync_focus(tree, runtime_state, window_id, window, cx);
    generation
}

fn sync_focus(
    tree: &mut NativeTree,
    runtime_state: &RuntimeStateRegistry,
    window_id: WindowId,
    window: &Window,
    cx: &App,
) {
    let focused_node = runtime_state.focused_node(tree.focused_node(window_id), window, cx);
    tree.sync_focus(
        window_id,
        focused_node,
        window.is_window_active(),
        window.last_input_was_keyboard(),
    );
}

pub(crate) enum TextControlOperation {
    SetSelection(u32, u32),
    Select,
    GetSelection(QueryResponder<NativeSelection>),
}

pub(crate) enum WindowOperation {
    Invalidate,
    Focus(NodeId, isize, Option<TextControlConfig<'static>>),
    Blur(NodeId),
    TextControl(NodeId, TextControlConfig<'static>, TextControlOperation),
    Layout(LayoutOperation),
    DestroyRuntimeNodes(Vec<NodeId>),
    SetTitle(String),
    ShowMenu(
        Vec<crate::native_menu::MenuItem>,
        f32,
        f32,
        QueryResponder<Option<String>>,
    ),
    ShowOpenDialog(gpui::PathPromptOptions, QueryResponder<Option<Vec<String>>>),
    Close,
}

impl WindowOperation {
    fn reject_closed(self) {
        match self {
            Self::Layout(operation) => operation.reject(crate::BridgeFailure::closed_window()),
            Self::TextControl(_, _, TextControlOperation::GetSelection(responder)) => {
                responder.respond(Err(crate::BridgeFailure::closed_window()))
            }
            Self::ShowMenu(_, _, _, responder) => {
                responder.respond(Err(crate::BridgeFailure::closed_window()))
            }
            Self::ShowOpenDialog(_, responder) => {
                responder.respond(Err(crate::BridgeFailure::closed_window()))
            }
            _ => {}
        }
    }
}

fn execute_window_operation(
    window_id: WindowId,
    window: Option<WindowHandle<RetendRootView>>,
    operation: WindowOperation,
    cx: &mut App,
) {
    let Some(window) = window else {
        operation.reject_closed();
        return;
    };
    let result = window.update(cx, |view, window, cx| {
        let runtime = &view.runtime_state;
        match &operation {
            WindowOperation::Invalidate => cx.notify(),
            WindowOperation::Focus(id, tab_index, text_control) => {
                focus_runtime_node(
                    runtime,
                    window_id,
                    *id,
                    *tab_index,
                    text_control.as_ref(),
                    window,
                    cx,
                );
            }
            WindowOperation::Blur(id) => {
                if !runtime
                    .focus_handle(*id)
                    .is_some_and(|handle| handle.is_focused(window))
                {
                    return;
                }
                window.blur(cx);
            }
            WindowOperation::TextControl(id, config, operation) => {
                let control = runtime.ensure_text_control(window_id, *id, config, window, cx);
                match operation {
                    TextControlOperation::SetSelection(start, end) => {
                        control.set_selection(*start, *end, cx);
                    }
                    TextControlOperation::Select => control.select_all(window, cx),
                    TextControlOperation::GetSelection(responder) => {
                        responder.respond(control.selection(window, cx));
                    }
                }
            }
            WindowOperation::Layout(operation) => {
                runtime.enqueue_layout(operation.clone());
                cx.notify();
            }
            WindowOperation::DestroyRuntimeNodes(ids) => {
                runtime.destroy_nodes(ids);
                cx.notify();
            }
            WindowOperation::SetTitle(title) => {
                window.set_window_title(title);
                view.title = title.clone().into();
                cx.notify();
            }
            WindowOperation::ShowMenu(items, x, y, responder) => {
                crate::native_menu::show(items.clone(), *x, *y, window, cx, responder.clone());
            }
            WindowOperation::ShowOpenDialog(options, responder) => {
                let picked = cx.prompt_for_paths(options.clone());
                let responder = responder.clone();
                cx.spawn(async move |_, _| {
                    responder.respond(match picked.await {
                        Ok(Ok(paths)) => Ok(paths.map(|paths| {
                            paths
                                .iter()
                                .map(|path| path.to_string_lossy().into_owned())
                                .collect()
                        })),
                        // The window or application closed under the dialog.
                        Err(_) => Ok(None),
                        Ok(Err(error)) => Err(crate::BridgeFailure::new(
                            "OPEN_DIALOG_FAILED",
                            error.to_string(),
                        )),
                    });
                })
                .detach();
            }
            WindowOperation::Close => window.remove_window(),
        }
    });
    if result.is_err() {
        operation.reject_closed();
    }
}

impl Drop for RetendRootView {
    fn drop(&mut self) {
        self.runtime_state.reject_queries(
            "CLOSED_WINDOW",
            "Renderer window closed before the native query completed.",
        );
    }
}

impl Render for RetendRootView {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let window_id = self.window_id;
        let runtime_state = self.runtime_state.clone();
        runtime_state.set_content_top(crate::title_bar::height(window));
        let content = crate::runtime().lock().ok().and_then(|mut tree| {
            let native_window = tree.windows.get(&window_id)?;
            let root_id = native_window.root_id;
            if let Some(fatal) = native_window.fatal.as_ref() {
                self.runtime_state.reject_queries(
                    "POISONED_RENDERER",
                    "Renderer became poisoned before the native query completed.",
                );
                let runtime_state = runtime_state.clone();
                return Some(
                    div()
                        .size_full()
                        .p_6()
                        .bg(rgb(0x1a1111))
                        .text_color(rgb(0xff8a8a))
                        .child("Retend GPUI fatal renderer error")
                        .child(fatal.native_failure.clone())
                        .child(fatal.javascript_stack.clone())
                        .child(div().id("retend-fatal-reload").child("Reload").on_click(
                            move |_, _, _| {
                                let reloaded =
                                    crate::runtime().lock().ok().is_some_and(|mut tree| {
                                        let reloaded = tree.reload_window(window_id).is_ok();
                                        if reloaded {
                                            crate::audio::close(window_id);
                                        }
                                        reloaded
                                    });
                                if reloaded {
                                    runtime_state.clear();
                                    crate::events::emit_window(
                                        window_id,
                                        crate::events::NativeWindowEventPayload::reload(),
                                    );
                                }
                            },
                        ))
                        .into_any_element(),
                );
            }

            let generation = prepare_frame(&mut tree, &self.runtime_state, window_id, window, cx);
            Some(crate::render::build_with_runtime(
                &tree,
                root_id,
                &self.runtime_state,
                generation,
                window,
                cx,
            ))
        });

        let content = match content {
            Some(content) => content,
            None => crate::render::root_container().into_any_element(),
        };
        crate::title_bar::frame(content, self.title.clone(), window_id, window, cx)
    }
}

fn window_dimension(value: Option<f64>) -> Result<Option<f32>, String> {
    value
        .map(|value| {
            if value > f64::from(f32::MAX) {
                Err("Native window dimensions exceed GPUI limits.".to_string())
            } else {
                Ok(value as f32)
            }
        })
        .transpose()
}

#[derive(Clone, Copy)]
struct WindowSizeConstraints {
    min_width: Option<f32>,
    min_height: Option<f32>,
    max_width: Option<f32>,
    max_height: Option<f32>,
}

impl WindowSizeConstraints {
    fn clamp(self, width: f32, height: f32) -> (f32, f32) {
        (
            width
                .max(self.min_width.unwrap_or(0.0))
                .min(self.max_width.unwrap_or(f32::MAX)),
            height
                .max(self.min_height.unwrap_or(0.0))
                .min(self.max_height.unwrap_or(f32::MAX)),
        )
    }
}

impl RetendRootView {
    #[cfg(test)]
    pub(crate) fn for_test(window_id: WindowId, runtime_state: RuntimeStateRegistry) -> Self {
        Self {
            window_id,
            runtime_state,
            last_window_size: None,
            title: SharedString::default(),
            title_bar: px(0.0),
            opened: Size::default(),
            was_expanded: false,
            moves_window: false,
            _window_observers: None,
        }
    }

    fn window_size_event(
        &mut self,
        constraints: WindowSizeConstraints,
        window: &mut Window,
    ) -> Option<crate::events::NativeWindowEventPayload> {
        let viewport = window.viewport_size();
        let expanded = window.is_fullscreen() || window.is_maximized();
        let restored = std::mem::replace(&mut self.was_expanded, expanded) && !expanded;
        let size = if expanded {
            let content = crate::title_bar::content_area(window).size;
            (f32::from(content.width), f32::from(content.height))
        } else {
            // GPUI restores the size it opened the window with until the user
            // resizes it, which has no room for the title bar.
            if restored && viewport == self.opened {
                self.title_bar = px(0.0);
            }
            // A title bar that appears or goes leaves the content its size.
            let content = viewport.height - self.title_bar;
            self.title_bar = crate::title_bar::height(window);
            let constrained = constraints.clamp(viewport.width.into(), content.into());
            let outer = size(px(constrained.0), px(constrained.1) + self.title_bar);
            if outer != viewport {
                window.resize(outer);
            }
            constrained
        };
        if self.last_window_size == Some(size) {
            return None;
        }
        self.last_window_size = Some(size);
        Some(crate::events::NativeWindowEventPayload::resize(
            f64::from(size.0),
            f64::from(size.1),
        ))
    }
}

fn system_theme(window: &Window) -> &'static str {
    match window.appearance() {
        WindowAppearance::Light | WindowAppearance::VibrantLight => "light",
        WindowAppearance::Dark | WindowAppearance::VibrantDark => "dark",
    }
}

#[cfg(target_os = "macos")]
fn system_accent_color() -> Option<String> {
    use cocoa::base::{id, nil};
    use objc::{class, msg_send, sel, sel_impl};

    unsafe {
        let color: id = msg_send![class!(NSColor), controlAccentColor];
        if color == nil {
            return None;
        }
        let color_space: id = msg_send![class!(NSColorSpace), sRGBColorSpace];
        let color: id = msg_send![color, colorUsingColorSpace: color_space];
        if color == nil {
            return None;
        }

        let mut red = 0.0f64;
        let mut green = 0.0f64;
        let mut blue = 0.0f64;
        let mut alpha = 0.0f64;
        let converted: bool = msg_send![
            color,
            getRed: &mut red
            green: &mut green
            blue: &mut blue
            alpha: &mut alpha
        ];
        if !converted {
            return None;
        }
        let channel = |value: f64| (value.clamp(0.0, 1.0) * 255.0).round() as u8;
        Some(format!(
            "#{:02x}{:02x}{:02x}",
            channel(red),
            channel(green),
            channel(blue)
        ))
    }
}

#[cfg(target_os = "windows")]
fn system_accent_color() -> Option<String> {
    use windows::UI::ViewManagement::{UIColorType, UISettings};

    let color = UISettings::new()
        .ok()?
        .GetColorValue(UIColorType::Accent)
        .ok()?;
    Some(format!("#{:02x}{:02x}{:02x}", color.R, color.G, color.B))
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
fn system_accent_color() -> Option<String> {
    None
}

fn system_preferences_event(window: &Window) -> crate::events::NativeWindowEventPayload {
    crate::events::NativeWindowEventPayload::system(system_theme(window), system_accent_color())
}

/// Marks a background watcher as running for as long as it is held, and as
/// stopped when dropped, however the watcher ends: by returning, or by its
/// task being dropped when the app quits.
#[cfg(any(target_os = "macos", target_os = "windows", test))]
struct WatcherFlag(&'static std::sync::atomic::AtomicBool);

#[cfg(any(target_os = "macos", target_os = "windows", test))]
impl WatcherFlag {
    /// Claims the flag, or returns `None` when a watcher is already running.
    fn claim(flag: &'static std::sync::atomic::AtomicBool) -> Option<Self> {
        (!flag.swap(true, std::sync::atomic::Ordering::AcqRel)).then_some(Self(flag))
    }
}

#[cfg(any(target_os = "macos", target_os = "windows", test))]
impl Drop for WatcherFlag {
    fn drop(&mut self) {
        self.0.store(false, std::sync::atomic::Ordering::Release);
    }
}

#[cfg(any(target_os = "macos", target_os = "windows"))]
fn start_accent_watcher(cx: &mut App) {
    use std::sync::atomic::AtomicBool;

    static WATCHING: AtomicBool = AtomicBool::new(false);
    let Some(watching) = WatcherFlag::claim(&WATCHING) else {
        return;
    };

    let mut last_accent = system_accent_color();
    cx.spawn(async move |cx| {
        let _watching = watching;
        loop {
            cx.background_executor()
                .timer(Duration::from_millis(500))
                .await;
            if !crate::events::has_window_listeners() {
                break;
            }
            let accent = system_accent_color();
            if accent != last_accent {
                last_accent = accent.clone();
                crate::events::broadcast_accent_color(accent);
            }
        }
    })
    .detach();
}

fn install_window_observers<Emit>(
    window_id: WindowId,
    constraints: WindowSizeConstraints,
    window: &mut Window,
    cx: &mut Context<RetendRootView>,
    emit: Emit,
) -> (Subscription, Subscription, Subscription)
where
    Emit: Fn(WindowId, crate::events::NativeWindowEventPayload) + Clone + 'static,
{
    let emit_resize = emit.clone();
    let emit_appearance = emit.clone();

    (
        cx.observe_window_bounds(window, move |view, window, cx| {
            if let Some(payload) = view.window_size_event(constraints, window) {
                emit_resize(window_id, payload);
                cx.notify();
            }
        }),
        cx.observe_window_activation(window, move |_, window, _| {
            emit(
                window_id,
                crate::events::NativeWindowEventPayload::activation(window.is_window_active()),
            );
        }),
        // Also runs when the desktop starts or stops drawing the title bar.
        cx.observe_window_appearance(window, move |view, window, cx| {
            emit_appearance(window_id, system_preferences_event(window));
            if let Some(payload) = view.window_size_event(constraints, window) {
                emit_appearance(window_id, payload);
            }
            cx.notify();
        }),
    )
}

fn open_gpui_window(
    window_id: WindowId,
    options: NativeWindowOptions,
    cx: &mut App,
) -> Result<WindowHandle<RetendRootView>, String> {
    // The identity is staged before the first window and applied here, once the
    // native application exists, so the Dock/taskbar identity is correct from
    // the first frame.
    imp::apply_pending_application_identity(cx)?;
    let constraints = WindowSizeConstraints {
        min_width: window_dimension(options.min_width)?,
        min_height: window_dimension(options.min_height)?,
        max_width: window_dimension(options.max_width)?,
        max_height: window_dimension(options.max_height)?,
    };
    let (width, height) = constraints.clamp(
        window_dimension(options.width)?.unwrap_or(800.0),
        window_dimension(options.height)?.unwrap_or(600.0),
    );
    let bounds = Bounds::centered(None, size(px(width), px(height)), cx);
    let window_bounds = if options.fullscreen.unwrap_or(false) {
        WindowBounds::Fullscreen(bounds)
    } else if options.maximized.unwrap_or(false) {
        WindowBounds::Maximized(bounds)
    } else {
        WindowBounds::Windowed(bounds)
    };
    let mut window_options = WindowOptions {
        window_bounds: Some(window_bounds),
        is_resizable: options.resizable.unwrap_or(true),
        window_min_size: (constraints.min_width.is_some() || constraints.min_height.is_some())
            .then(|| {
                size(
                    px(constraints.min_width.unwrap_or(0.0)),
                    px(constraints.min_height.unwrap_or(0.0)),
                )
            }),
        ..Default::default()
    };
    if let Some(titlebar) = window_options.titlebar.as_mut() {
        titlebar.appears_transparent = options.transparent_titlebar.unwrap_or(false);
        #[cfg(target_os = "macos")]
        if let Some(position) = options.traffic_light_position {
            titlebar.traffic_light_position =
                Some(gpui::point(px(position.x as f32), px(position.y as f32)));
        }
        if let Some(title) = options.title {
            titlebar.title = Some(title.into());
        }
    }
    let view_title = window_options
        .titlebar
        .as_ref()
        .and_then(|titlebar| titlebar.title.clone())
        .unwrap_or_default();
    let handle = cx
        .open_window(window_options, move |window, cx| {
            #[cfg(target_os = "windows")]
            windows_icon::apply(window);
            window.on_window_should_close(cx, move |_window, _cx| {
                mark_window_closed(window_id);
                true
            });
            cx.new(|cx| {
                let mut view = RetendRootView {
                    window_id,
                    runtime_state: RuntimeStateRegistry::default(),
                    last_window_size: None,
                    title: view_title,
                    title_bar: px(0.0),
                    opened: size(px(width), px(height)),
                    was_expanded: false,
                    moves_window: false,
                    _window_observers: None,
                };
                if let Some(payload) = view.window_size_event(constraints, window) {
                    crate::events::emit_window(window_id, payload);
                }
                crate::events::emit_window(
                    window_id,
                    crate::events::NativeWindowEventPayload::activation(window.is_window_active()),
                );
                crate::events::emit_window(window_id, system_preferences_event(window));
                view._window_observers = Some(install_window_observers(
                    window_id,
                    constraints,
                    window,
                    cx,
                    |window_id, payload| {
                        crate::events::emit_window(window_id, payload);
                    },
                ));
                view
            })
        })
        .map_err(|error| error.to_string())?;
    #[cfg(any(target_os = "macos", target_os = "windows"))]
    start_accent_watcher(cx);
    Ok(handle)
}

/// What the close button of the desktop's own title bar does.
pub(crate) fn close_from_title_bar(window_id: WindowId, window: &mut Window) {
    mark_window_closed(window_id);
    window.remove_window();
}

fn mark_window_closed(window_id: WindowId) {
    crate::events::emit_close(window_id);
    crate::title_bar::set_shown(window_id, px(0.0));
    if let Ok(mut tree) = crate::runtime().lock() {
        crate::audio::close(window_id);
        tree.close_window(window_id);
    }
    remove_registered_window(window_id);
}

#[cfg(target_os = "macos")]
mod imp {
    use std::{cell::RefCell, collections::VecDeque, rc::Rc, sync::Mutex};

    use gpui::{Application, ApplicationHandle, Menu, QuitMode};

    use super::*;

    thread_local! {
        static PLATFORM: RefCell<Option<Rc<gpui_macos::MacPlatform>>> = const { RefCell::new(None) };
        static APP: RefCell<Option<ApplicationHandle>> = const { RefCell::new(None) };
        static WINDOWS: RefCell<HashMap<WindowId, WindowHandle<RetendRootView>>> = RefCell::new(HashMap::new());
    }

    /// Work requested from inside the native pump. Dispatching it directly would
    /// re-enter the borrowed GPUI application, so it runs after the pump returns.
    enum DeferredOperation {
        Window(WindowId, WindowOperation),
        Open(WindowId, NativeWindowOptions),
        Close(WindowId),
    }

    thread_local! {
        static DEFERRED: RefCell<VecDeque<DeferredOperation>> = const { RefCell::new(VecDeque::new()) };
    }

    fn with_app<T>(f: impl FnOnce(&ApplicationHandle) -> T) -> Option<T> {
        APP.with(|app| app.borrow().as_ref().map(f))
    }

    fn open_window_now(window_id: WindowId, options: NativeWindowOptions) -> Result<(), String> {
        if let Some(result) =
            with_app(|app| app.update(|cx| open_gpui_window(window_id, options.clone(), cx)))
        {
            let window = result?;
            WINDOWS.with(|windows| {
                windows.borrow_mut().insert(window_id, window);
            });
            return Ok(());
        }

        let platform = Rc::new(gpui_macos::MacPlatform::new_embedded());
        let open_result = Rc::new(RefCell::new(None));
        let result_for_app = open_result.clone();
        let app = Application::with_platform(platform.clone())
            .with_http_client(Arc::new(reqwest_client::ReqwestClient::new()))
            .with_quit_mode(QuitMode::LastWindowClosed);
        let app_handle = app.run_embedded(move |cx| {
            crate::render::init(cx);
            let result = open_gpui_window(window_id, options, cx);
            if result.is_ok() {
                cx.activate(true);
            }
            *result_for_app.borrow_mut() = Some(result);
        });

        let window = match open_result
            .borrow_mut()
            .take()
            .ok_or_else(|| "GPUI did not create the requested native window".to_string())?
        {
            Ok(window) => window,
            Err(error) => {
                app_handle.update(|cx| cx.quit());
                return Err(error);
            }
        };

        PLATFORM.with(|stored| *stored.borrow_mut() = Some(platform));
        APP.with(|stored| *stored.borrow_mut() = Some(app_handle));
        WINDOWS.with(|windows| {
            windows.borrow_mut().insert(window_id, window);
        });
        Ok(())
    }

    pub fn open_window(window_id: WindowId, options: NativeWindowOptions) -> Result<(), String> {
        if crate::events::in_direct_window_delivery() {
            DEFERRED.with(|queue| {
                queue
                    .borrow_mut()
                    .push_back(DeferredOperation::Open(window_id, options))
            });
            return Ok(());
        }
        open_window_now(window_id, options)
    }

    fn dispatch_now(window_id: WindowId, operation: WindowOperation) -> bool {
        let Some(window) = WINDOWS.with(|windows| windows.borrow().get(&window_id).copied()) else {
            operation.reject_closed();
            return false;
        };
        APP.with(|app| {
            let app = app.borrow();
            let Some(app) = app.as_ref() else {
                operation.reject_closed();
                return false;
            };
            app.update(|cx| execute_window_operation(window_id, Some(window), operation, cx));
            true
        })
    }

    pub(crate) fn dispatch(window_id: WindowId, operation: WindowOperation) -> bool {
        if crate::events::in_direct_window_delivery() {
            DEFERRED.with(|queue| {
                queue
                    .borrow_mut()
                    .push_back(DeferredOperation::Window(window_id, operation))
            });
            return true;
        }
        dispatch_now(window_id, operation)
    }

    fn close_now(window_id: WindowId) {
        let window = WINDOWS.with(|windows| windows.borrow_mut().remove(&window_id));
        if let Some(window) = window {
            with_app(|app| {
                app.update(|cx| {
                    execute_window_operation(window_id, Some(window), WindowOperation::Close, cx)
                });
            });
        }
    }

    pub fn close_window(window_id: WindowId) {
        if crate::events::in_direct_window_delivery() {
            DEFERRED.with(|queue| {
                queue
                    .borrow_mut()
                    .push_back(DeferredOperation::Close(window_id))
            });
            return;
        }
        close_now(window_id);
    }

    /// Runs operations queued while the native pump held the application borrow.
    fn drain_deferred() {
        loop {
            let next = DEFERRED.with(|queue| queue.borrow_mut().pop_front());
            let Some(operation) = next else {
                return;
            };
            match operation {
                DeferredOperation::Window(window_id, operation) => {
                    // Query-bearing operations reject themselves if the target window
                    // disappeared before deferred execution.
                    let _ = dispatch_now(window_id, operation);
                }
                DeferredOperation::Open(window_id, options) => {
                    let _ = open_window_now(window_id, options);
                }
                DeferredOperation::Close(window_id) => close_now(window_id),
            }
        }
    }

    pub fn remove_registered_window(window_id: WindowId) {
        WINDOWS.with(|windows| {
            windows.borrow_mut().remove(&window_id);
        });
    }

    pub fn tick() -> bool {
        let running = PLATFORM.with(|platform| {
            platform
                .borrow()
                .as_ref()
                .map(|platform| {
                    crate::events::with_direct_window_delivery(|| platform.pump_events())
                })
                .unwrap_or(false)
        });
        drain_deferred();
        if !running {
            WINDOWS.with(|windows| windows.borrow_mut().clear());
            APP.with(|app| app.borrow_mut().take());
            PLATFORM.with(|platform| platform.borrow_mut().take());
        }
        running
    }

    /// Application identity staged before the native platform is ready.
    ///
    /// `NSApplication` must be the `GPUIApplication` subclass that GPUI installs
    /// during `Platform::run`; resolving it earlier would create the base class
    /// and break GPUI's ivar registration. The identity is therefore stored here
    /// and applied from [`apply_pending_application_identity`] during the first
    /// window creation.
    static PENDING_APP_IDENTITY: Mutex<Option<(Option<String>, String)>> = Mutex::new(None);

    /// Stages the process-wide macOS application identity.
    ///
    /// A non-bundled process (development) otherwise keeps the Dock icon of the
    /// hosting executable, i.e. `node`. Retend also installs a native main menu
    /// before the first window opens; AppKit requires one for standard native
    /// fullscreen menu-bar/titlebar reveal behavior.
    pub fn set_application_identity(
        icon_path: Option<&str>,
        _identifier: Option<&str>,
        name: Option<&str>,
    ) {
        if let Ok(mut pending) = PENDING_APP_IDENTITY.lock() {
            *pending = match (icon_path, name) {
                (None, None) => None,
                (icon_path, name) => Some((
                    icon_path.map(str::to_string),
                    name.unwrap_or("Application").to_string(),
                )),
            };
        }
    }

    pub(crate) fn apply_pending_application_identity(cx: &mut App) -> Result<(), String> {
        let Some((icon_path, app_name)) = PENDING_APP_IDENTITY
            .lock()
            .ok()
            .and_then(|mut pending| pending.take())
        else {
            return Ok(());
        };

        if cx.get_menus().is_none() {
            cx.set_menus([Menu::new(app_name)]);
        }

        let Some(icon_path) = icon_path else {
            return Ok(());
        };

        use cocoa::appkit::{NSApplication, NSImage};
        use cocoa::base::{id, nil};
        use cocoa::foundation::NSString;
        use objc::{msg_send, sel, sel_impl};

        unsafe {
            let app: id = NSApplication::sharedApplication(nil);
            let ns_path = NSString::alloc(nil).init_str(&icon_path);
            let image: id = NSImage::alloc(nil).initWithContentsOfFile_(ns_path);
            if image != nil {
                app.setApplicationIconImage_(image);
                let _: () = msg_send![image, release];
            } else {
                eprintln!("[retend-gpui] could not load the application icon at {icon_path}");
            }
            let _: () = msg_send![ns_path, release];
        }
        Ok(())
    }
}

#[cfg(any(target_os = "windows", target_os = "linux"))]
mod imp {
    use std::sync::{mpsc::sync_channel, Mutex};
    use std::thread;

    use futures::{channel::mpsc, StreamExt as _};

    use super::*;

    enum UiCommand {
        Open {
            window_id: WindowId,
            options: NativeWindowOptions,
            response: std::sync::mpsc::SyncSender<Result<(), String>>,
        },
        Window(WindowId, WindowOperation),
        Forget(WindowId),
    }

    static COMMANDS: Mutex<Option<mpsc::UnboundedSender<UiCommand>>> = Mutex::new(None);

    /// AppUserModelID, display name, and icon staged before the UI thread exists.
    ///
    /// Applied once from [`apply_pending_application_identity`] during the
    /// first window creation, before any taskbar button exists. Windows-only;
    /// Linux keeps identity with its packaging work (desktop entry).
    #[cfg(target_os = "windows")]
    static PENDING_APP_IDENTITY: Mutex<Option<(Option<String>, String, String)>> = Mutex::new(None);

    fn command_sender() -> Result<mpsc::UnboundedSender<UiCommand>, String> {
        let mut stored = COMMANDS
            .lock()
            .map_err(|_| "GPUI command lock was poisoned")?;
        if let Some(sender) = stored.as_ref() {
            return Ok(sender.clone());
        }

        let (sender, mut receiver) = mpsc::unbounded();
        thread::Builder::new()
            .name("retend-gpui-ui".to_string())
            .spawn(move || {
                gpui_platform::application()
                    .with_http_client(Arc::new(reqwest_client::ReqwestClient::new()))
                    .run(move |cx| {
                        crate::render::init(cx);
                        cx.activate(true);
                        cx.spawn(async move |cx| {
                            let mut windows = HashMap::new();
                            while let Some(command) = receiver.next().await {
                                match command {
                                    UiCommand::Open {
                                        window_id,
                                        options,
                                        response,
                                    } => {
                                        let result = cx
                                            .update(|cx| open_gpui_window(window_id, options, cx))
                                            .map_err(|error| error.to_string());
                                        let quit = result.is_err() && windows.is_empty();
                                        if let Ok(window) = result.as_ref() {
                                            windows.insert(window_id, *window);
                                        }
                                        let _ = response.send(result.map(|_| ()));
                                        if quit {
                                            if let Ok(mut commands) = COMMANDS.lock() {
                                                commands.take();
                                            }
                                            break;
                                        }
                                    }
                                    UiCommand::Window(window_id, operation) => {
                                        let window = if matches!(&operation, WindowOperation::Close)
                                        {
                                            windows.remove(&window_id)
                                        } else {
                                            windows.get(&window_id).copied()
                                        };
                                        cx.update(|cx| {
                                            execute_window_operation(
                                                window_id, window, operation, cx,
                                            )
                                        });
                                    }
                                    UiCommand::Forget(window_id) => {
                                        windows.remove(&window_id);
                                    }
                                }
                            }
                            let _ = cx.update(|cx| cx.quit());
                        })
                        .detach();
                    });
                if let Ok(mut commands) = COMMANDS.lock() {
                    commands.take();
                }
            })
            .map_err(|error| format!("Failed to start GPUI UI thread: {error}"))?;
        *stored = Some(sender.clone());
        Ok(sender)
    }

    pub fn open_window(window_id: WindowId, options: NativeWindowOptions) -> Result<(), String> {
        let (response, receiver) = sync_channel(1);
        command_sender()?
            .unbounded_send(UiCommand::Open {
                window_id,
                options,
                response,
            })
            .map_err(|_| "The GPUI UI thread is not running".to_string())?;
        receiver
            .recv()
            .map_err(|_| "The GPUI UI thread stopped during window creation".to_string())?
    }

    fn send(command: UiCommand) -> bool {
        COMMANDS
            .lock()
            .ok()
            .and_then(|commands| commands.as_ref().cloned())
            .is_some_and(|sender| sender.unbounded_send(command).is_ok())
    }

    pub(crate) fn dispatch(window_id: WindowId, operation: WindowOperation) -> bool {
        send(UiCommand::Window(window_id, operation))
    }

    pub fn close_window(window_id: WindowId) {
        dispatch(window_id, WindowOperation::Close);
    }

    pub fn remove_registered_window(window_id: WindowId) {
        send(UiCommand::Forget(window_id));
    }

    /// No-op: Linux identity (desktop entry, window class) lands with its
    /// packaging work. The identifier/name pair is consumed by Windows below.
    pub fn set_application_identity(
        #[cfg(target_os = "windows")] icon_path: Option<&str>,
        #[cfg(not(target_os = "windows"))] _icon_path: Option<&str>,
        #[cfg(target_os = "windows")] identifier: Option<&str>,
        #[cfg(target_os = "windows")] name: Option<&str>,
        #[cfg(not(target_os = "windows"))] _identifier: Option<&str>,
        #[cfg(not(target_os = "windows"))] _name: Option<&str>,
    ) {
        #[cfg(target_os = "windows")]
        if let Ok(mut pending) = PENDING_APP_IDENTITY.lock() {
            *pending = match (identifier, name) {
                (Some(identifier), Some(name)) => Some((
                    icon_path.map(str::to_string),
                    identifier.to_string(),
                    name.to_string(),
                )),
                _ => None,
            };
        }
    }

    pub(crate) fn apply_pending_application_identity(_cx: &mut App) -> Result<(), String> {
        // `SetCurrentProcessExplicitAppUserModelID` must precede taskbar
        // button creation, so this runs at the top of the first window open
        // on the UI thread. Later windows find nothing pending and skip.
        #[cfg(target_os = "windows")]
        if let Some((icon_path, identifier, name)) = PENDING_APP_IDENTITY
            .lock()
            .ok()
            .and_then(|mut pending| pending.take())
        {
            _cx.set_app_identity(&identifier, &name);
            if let Some(icon_path) = icon_path {
                windows_icon::load(&icon_path)?;
            }
        }
        Ok(())
    }
}

#[cfg(not(any(target_os = "macos", target_os = "windows", target_os = "linux")))]
mod imp {
    use super::*;

    pub fn open_window(_window_id: WindowId, _options: NativeWindowOptions) -> Result<(), String> {
        Err("Retend GPUI does not support this operating system".to_string())
    }

    pub(crate) fn dispatch(_window_id: WindowId, _operation: WindowOperation) -> bool {
        false
    }

    pub fn close_window(_window_id: WindowId) {}
    pub fn remove_registered_window(_window_id: WindowId) {}

    pub fn set_application_identity(
        _icon_path: Option<&str>,
        _identifier: Option<&str>,
        _name: Option<&str>,
    ) {
    }

    pub(crate) fn apply_pending_application_identity(_cx: &mut App) -> Result<(), String> {
        Ok(())
    }
}

pub(crate) use imp::dispatch;
use imp::remove_registered_window;
#[cfg(target_os = "macos")]
pub use imp::tick;
pub use imp::{close_window, open_window, set_application_identity};

#[cfg(test)]
thread_local! {
    static TEST_INVALIDATIONS: std::cell::RefCell<Vec<(WindowId, Option<String>)>> =
        const { std::cell::RefCell::new(Vec::new()) };
}

pub fn invalidate_window(window_id: WindowId) {
    #[cfg(test)]
    TEST_INVALIDATIONS.with(|invalidations| {
        let snapshot = crate::runtime()
            .lock()
            .ok()
            .and_then(|tree| tree.debug_window_json(window_id).ok());
        invalidations.borrow_mut().push((window_id, snapshot));
    });
    dispatch(window_id, WindowOperation::Invalidate);
}

#[cfg(test)]
pub(crate) fn take_test_invalidations() -> Vec<(WindowId, Option<String>)> {
    TEST_INVALIDATIONS.with(|invalidations| std::mem::take(&mut *invalidations.borrow_mut()))
}

#[cfg(test)]
fn take_test_focus_events() -> Vec<(WindowId, NodeId, NativeEventId)> {
    TEST_FOCUS_EVENTS.with(|events| std::mem::take(&mut *events.borrow_mut()))
}

#[cfg(test)]
mod tests {
    use std::{
        cell::RefCell,
        rc::Rc,
        sync::{
            atomic::{AtomicU32, Ordering},
            mpsc,
        },
    };

    use gpui::{EntityInputHandler, Keystroke, TestAppContext};

    use super::*;
    use crate::{
        protocol::{Command, PropertyValue},
        protocol_generated::{ElementKind, PropertyId},
        tree::NativeTree,
    };

    struct FocusTreeView {
        tree: Rc<RefCell<NativeTree>>,
        runtime_state: RuntimeStateRegistry,
        window_id: WindowId,
    }

    impl Render for FocusTreeView {
        fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
            let mut tree = self.tree.borrow_mut();
            let generation =
                prepare_frame(&mut tree, &self.runtime_state, self.window_id, window, cx);
            crate::render::build_with_runtime(
                &tree,
                tree.windows[&self.window_id].root_id,
                &self.runtime_state,
                generation,
                window,
                cx,
            )
        }
    }

    fn focus_tree(
        nodes: &[(NodeId, Option<isize>)],
        edges: &[(NodeId, NodeId)],
    ) -> (Rc<RefCell<NativeTree>>, WindowId) {
        let tree = Rc::new(RefCell::new(NativeTree::default()));
        let window_id = tree.borrow_mut().create_window(1).unwrap();
        let mut commands = Vec::new();
        for &(id, tab_index) in nodes {
            commands.push(Command::CreateNode {
                id,
                kind: ElementKind::Container,
            });
            if let Some(tab_index) = tab_index {
                commands.push(Command::SetProperty {
                    id,
                    property: PropertyId::TabIndex,
                    value: PropertyValue::Number(tab_index as f64),
                });
            }
        }
        for &(parent_id, child_id) in edges {
            commands.push(Command::InsertChild {
                parent_id,
                child_id,
                before_id: 0,
            });
        }
        tree.borrow_mut()
            .apply_commands(window_id, commands)
            .unwrap();
        (tree, window_id)
    }

    fn text_control_tree(
        kind: ElementKind,
        value: Option<&str>,
    ) -> (Rc<RefCell<NativeTree>>, WindowId) {
        let tree = Rc::new(RefCell::new(NativeTree::default()));
        let window_id = tree.borrow_mut().create_window(1).unwrap();
        let mut commands = vec![Command::CreateNode { id: 2, kind }];
        if let Some(value) = value {
            commands.push(Command::SetProperty {
                id: 2,
                property: PropertyId::Value,
                value: PropertyValue::String(value.into()),
            });
        }
        commands.push(Command::InsertChild {
            parent_id: 1,
            child_id: 2,
            before_id: 0,
        });
        tree.borrow_mut()
            .apply_commands(window_id, commands)
            .unwrap();
        (tree, window_id)
    }

    fn input_tree(value: Option<&str>) -> (Rc<RefCell<NativeTree>>, WindowId) {
        text_control_tree(ElementKind::Input, value)
    }

    fn textarea_tree(value: Option<&str>) -> (Rc<RefCell<NativeTree>>, WindowId) {
        text_control_tree(ElementKind::Textarea, value)
    }

    static NEXT_GLOBAL_TEST_ROOT: AtomicU32 = AtomicU32::new(0xc000_0000);

    #[gpui::test]
    fn focus_handle_and_focus_survive_detach_reattach(cx: &mut TestAppContext) {
        cx.update(crate::render::init);
        let (tree, window_id) = focus_tree(&[(2, Some(0))], &[(1, 2)]);
        let runtime_state = RuntimeStateRegistry::default();
        let window = cx.add_window({
            let tree = tree.clone();
            let runtime_state = runtime_state.clone();
            move |_, _| FocusTreeView {
                tree,
                runtime_state,
                window_id,
            }
        });
        cx.update_window(window.into(), |_, window, cx| {
            window.activate_window();
            window.draw(cx).clear(cx);
            runtime_state.focus_handle(2).unwrap().focus(window, cx);
            window.draw(cx).clear(cx);
        })
        .unwrap();
        let focus = runtime_state.focus_handle(2).unwrap();
        take_test_focus_events();

        tree.borrow_mut()
            .apply_commands(
                window_id,
                vec![Command::RemoveChild {
                    parent_id: 1,
                    child_id: 2,
                }],
            )
            .unwrap();
        cx.update_window(window.into(), |_, window, cx| {
            window.refresh();
            window.draw(cx).clear(cx);
            assert_eq!(runtime_state.focus_handle(2).unwrap(), focus);
            assert!(focus.is_focused(window));
        })
        .unwrap();
        assert!(take_test_focus_events().is_empty());

        tree.borrow_mut()
            .apply_commands(
                window_id,
                vec![Command::InsertChild {
                    parent_id: 1,
                    child_id: 2,
                    before_id: 0,
                }],
            )
            .unwrap();
        cx.update_window(window.into(), |_, window, cx| {
            window.refresh();
            window.draw(cx).clear(cx);
            assert_eq!(runtime_state.focus_handle(2).unwrap(), focus);
            assert!(focus.is_focused(window));
        })
        .unwrap();
        assert!(take_test_focus_events().is_empty());
    }

    #[gpui::test]
    fn tab_navigation_and_tab_index_removal_follow_browser_mapping(cx: &mut TestAppContext) {
        cx.update(crate::render::init);
        let (tree, window_id) = focus_tree(
            &[(2, Some(0)), (3, Some(1)), (4, Some(-1))],
            &[(1, 2), (1, 3), (1, 4)],
        );
        let runtime_state = RuntimeStateRegistry::default();
        let window = cx.add_window({
            let tree = tree.clone();
            let runtime_state = runtime_state.clone();
            move |_, _| FocusTreeView {
                tree,
                runtime_state,
                window_id,
            }
        });
        cx.update_window(window.into(), |_, window, cx| {
            window.activate_window();
            window.draw(cx).clear(cx);
        })
        .unwrap();
        cx.executor().run_until_parked();

        let tab = Keystroke::parse("tab").unwrap();
        cx.update_window(window.into(), |_, window, cx| {
            window.dispatch_keystroke(tab.clone(), cx);
        })
        .unwrap();
        cx.update_window(window.into(), |_, window, _| {
            assert!(runtime_state.focus_handle(2).unwrap().is_focused(window));
        })
        .unwrap();

        cx.update_window(window.into(), |_, window, cx| {
            window.dispatch_keystroke(tab.clone(), cx);
        })
        .unwrap();
        cx.update_window(window.into(), |_, window, _| {
            assert!(runtime_state.focus_handle(3).unwrap().is_focused(window));
            assert!(!runtime_state.focus_handle(4).unwrap().is_focused(window));
        })
        .unwrap();

        tree.borrow_mut()
            .apply_commands(
                window_id,
                vec![Command::SetProperty {
                    id: 2,
                    property: PropertyId::TabIndex,
                    value: PropertyValue::Null,
                }],
            )
            .unwrap();
        cx.update_window(window.into(), |_, window, cx| {
            window.refresh();
            window.draw(cx).clear(cx);
        })
        .unwrap();
        assert!(runtime_state.tracked_focus_handle(2).is_none());

        tree.borrow_mut()
            .apply_commands(
                window_id,
                vec![Command::SetProperty {
                    id: 2,
                    property: PropertyId::TabIndex,
                    value: PropertyValue::Number(-1.0),
                }],
            )
            .unwrap();
        cx.update_window(window.into(), |_, window, cx| {
            window.refresh();
            window.draw(cx).clear(cx);
        })
        .unwrap();
        assert!(runtime_state.tracked_focus_handle(2).is_some());

        let shift_tab = Keystroke::parse("shift-tab").unwrap();
        cx.update_window(window.into(), |_, window, cx| {
            window.dispatch_keystroke(shift_tab, cx);
        })
        .unwrap();
        cx.update_window(window.into(), |_, window, _| {
            assert!(runtime_state.focus_handle(3).unwrap().is_focused(window));
            assert!(!runtime_state.focus_handle(2).unwrap().is_focused(window));
        })
        .unwrap();
    }

    #[cfg(target_os = "macos")]
    #[gpui::test]
    fn repeated_secondary_clicks_on_text_controls_do_not_reenter_editor_updates(
        cx: &mut TestAppContext,
    ) {
        use gpui::{point, Modifiers, MouseButton};

        fn verify(cx: &mut TestAppContext, kind: ElementKind) {
            let (tree, window_id) = text_control_tree(kind, Some("hello world"));
            let runtime_state = RuntimeStateRegistry::default();
            let (_, cx) = cx.add_window_view({
                let runtime_state = runtime_state.clone();
                move |_, _| FocusTreeView {
                    tree,
                    runtime_state,
                    window_id,
                }
            });
            cx.update(|window, cx| {
                window.activate_window();
                window.draw(cx).clear(cx);
            });

            crate::macos_text_services::take_test_context_menus();
            let target = point(px(12.0), px(12.0));
            for _ in 0..2 {
                cx.simulate_mouse_down(target, MouseButton::Right, Modifiers::default());
                cx.simulate_mouse_up(target, MouseButton::Right, Modifiers::default());
                cx.run_until_parked();
            }
            assert_eq!(
                crate::macos_text_services::take_test_context_menus(),
                2,
                "{kind:?} must present the menu twice without reentrant entity access"
            );
        }

        cx.update(crate::render::init);
        verify(cx, ElementKind::Input);
        verify(cx, ElementKind::Textarea);
    }

    #[gpui::test]
    fn native_input_accepts_platform_text_and_stays_single_line(cx: &mut TestAppContext) {
        cx.update(crate::render::init);
        let (tree, window_id) = input_tree(Some("a"));
        let runtime_state = RuntimeStateRegistry::default();
        let window = cx.add_window({
            let tree = tree.clone();
            let runtime_state = runtime_state.clone();
            move |_, _| FocusTreeView {
                tree,
                runtime_state,
                window_id,
            }
        });
        cx.update_window(window.into(), |_, window, cx| {
            window.activate_window();
            window.draw(cx).clear(cx);
            let focus = runtime_state.focus_handle(2).unwrap();
            window.focus(&focus, cx);
            window.draw(cx).clear(cx);
        })
        .unwrap();
        cx.simulate_input(window.into(), "b\nc");

        let value = cx.update(|cx| runtime_state.input(2).unwrap().read(cx).value().to_string());
        assert_eq!(value, "abc");
    }

    #[gpui::test]
    fn native_textarea_accepts_multiline_platform_text_and_commits_on_blur(
        cx: &mut TestAppContext,
    ) {
        cx.update(crate::render::init);
        let (tree, window_id) = textarea_tree(None);
        let runtime_state = RuntimeStateRegistry::default();
        let window = cx.add_window({
            let tree = tree.clone();
            let runtime_state = runtime_state.clone();
            move |_, _| FocusTreeView {
                tree,
                runtime_state,
                window_id,
            }
        });
        cx.update_window(window.into(), |_, window, cx| {
            window.activate_window();
            window.draw(cx).clear(cx);
            runtime_state.focus_handle(2).unwrap().focus(window, cx);
            window.draw(cx).clear(cx);
        })
        .unwrap();
        crate::runtime_state::take_test_text_events();

        cx.simulate_input(window.into(), "b");
        cx.update_window(window.into(), |_, window, cx| {
            window.dispatch_keystroke(Keystroke::parse("enter").unwrap(), cx);
        })
        .unwrap();
        let value = cx.update(|cx| {
            runtime_state
                .textarea(2)
                .unwrap()
                .read(cx)
                .value()
                .to_string()
        });
        assert_eq!(value, "b\n");
        assert_eq!(
            crate::runtime_state::take_test_text_events(),
            vec![
                (window_id, 2, NativeEventId::Input, "b".into()),
                (window_id, 2, NativeEventId::Input, "b\n".into()),
            ]
        );

        cx.simulate_input(window.into(), "c");
        assert_eq!(
            crate::runtime_state::take_test_text_events(),
            vec![(window_id, 2, NativeEventId::Input, "b\nc".into())]
        );

        cx.update_window(window.into(), |_, window, cx| window.blur(cx))
            .unwrap();
        assert_eq!(
            crate::runtime_state::take_test_text_events(),
            vec![(window_id, 2, NativeEventId::Change, "b\nc".into())]
        );
    }

    #[gpui::test]
    fn native_text_control_selection_uses_utf16_offsets_and_pending_controlled_value(
        cx: &mut TestAppContext,
    ) {
        cx.update(crate::render::init);
        for kind in [ElementKind::Input, ElementKind::Textarea] {
            let (tree, window_id) = text_control_tree(kind, Some("old"));
            let runtime_state = RuntimeStateRegistry::default();
            let window = cx.add_window({
                let tree = tree.clone();
                let runtime_state = runtime_state.clone();
                move |_, _| FocusTreeView {
                    tree,
                    runtime_state,
                    window_id,
                }
            });
            cx.update_window(window.into(), |_, window, cx| {
                window.activate_window();
                window.draw(cx).clear(cx);
            })
            .unwrap();

            tree.borrow_mut()
                .apply_commands(
                    window_id,
                    vec![Command::SetProperty {
                        id: 2,
                        property: PropertyId::Value,
                        value: PropertyValue::String("a😀b".into()),
                    }],
                )
                .unwrap();
            let config = tree.borrow().text_control_config(window_id, 2).unwrap();

            cx.update(|cx| {
                window
                    .update(cx, |_, window, cx| {
                        let control =
                            runtime_state.ensure_text_control(window_id, 2, &config, window, cx);
                        control.set_selection(3, 3, cx);
                        assert_eq!(
                            control.selection(window, cx).unwrap(),
                            NativeSelection { start: 3, end: 3 }
                        );

                        control.select_all(window, cx);
                        assert_eq!(
                            control.selection(window, cx).unwrap(),
                            NativeSelection { start: 0, end: 4 }
                        );
                    })
                    .unwrap();
            });
        }
    }

    #[gpui::test]
    fn native_input_and_change_events_follow_edit_commit_semantics(cx: &mut TestAppContext) {
        cx.update(crate::render::init);
        let (tree, window_id) = input_tree(Some("a"));
        let runtime_state = RuntimeStateRegistry::default();
        let window = cx.add_window({
            let tree = tree.clone();
            let runtime_state = runtime_state.clone();
            move |_, _| FocusTreeView {
                tree,
                runtime_state,
                window_id,
            }
        });
        cx.update_window(window.into(), |_, window, cx| {
            window.activate_window();
            window.draw(cx).clear(cx);
            runtime_state.focus_handle(2).unwrap().focus(window, cx);
            window.draw(cx).clear(cx);
        })
        .unwrap();
        crate::runtime_state::take_test_text_events();

        cx.simulate_input(window.into(), "b");
        assert_eq!(
            crate::runtime_state::take_test_text_events(),
            vec![(window_id, 2, NativeEventId::Input, "ab".into())]
        );

        cx.update_window(window.into(), |_, window, cx| {
            window.dispatch_keystroke(Keystroke::parse("enter").unwrap(), cx);
        })
        .unwrap();
        assert_eq!(
            crate::runtime_state::take_test_text_events(),
            vec![(window_id, 2, NativeEventId::Change, "ab".into())]
        );

        cx.update_window(window.into(), |_, window, cx| {
            window.dispatch_keystroke(Keystroke::parse("enter").unwrap(), cx);
        })
        .unwrap();
        assert!(crate::runtime_state::take_test_text_events().is_empty());

        cx.simulate_input(window.into(), "c");
        assert_eq!(
            crate::runtime_state::take_test_text_events(),
            vec![(window_id, 2, NativeEventId::Input, "abc".into())]
        );
        cx.update_window(window.into(), |_, window, cx| window.blur(cx))
            .unwrap();
        assert_eq!(
            crate::runtime_state::take_test_text_events(),
            vec![(window_id, 2, NativeEventId::Change, "abc".into())]
        );
    }

    /// JS hears of an edit later than it happens, so a controlled field can set
    /// its text back when the user has already typed more.
    #[gpui::test]
    fn late_controlled_value_keeps_newer_typing(cx: &mut TestAppContext) {
        cx.update(crate::render::init);
        for kind in [ElementKind::Input, ElementKind::Textarea] {
            let (tree, window_id) = text_control_tree(kind, Some(""));
            let runtime_state = RuntimeStateRegistry::default();
            let window = cx.add_window({
                let tree = tree.clone();
                let runtime_state = runtime_state.clone();
                move |_, _| FocusTreeView {
                    tree,
                    runtime_state,
                    window_id,
                }
            });
            cx.update_window(window.into(), |_, window, cx| {
                window.activate_window();
                window.draw(cx).clear(cx);
                runtime_state.focus_handle(2).unwrap().focus(window, cx);
                window.draw(cx).clear(cx);
            })
            .unwrap();
            let revision = || {
                tree.borrow()
                    .text_control_config(window_id, 2)
                    .unwrap()
                    .value_revision
            };
            let hear = |text: &str, typed_into| {
                tree.borrow_mut().report_text(2, Some(text), typed_into);
            };
            let set = |text: &str, cx: &mut TestAppContext| {
                tree.borrow_mut()
                    .apply_commands(
                        window_id,
                        vec![Command::SetProperty {
                            id: 2,
                            property: PropertyId::Value,
                            value: PropertyValue::String(text.into()),
                        }],
                    )
                    .unwrap();
                cx.update_window(window.into(), |_, window, cx| {
                    window.refresh();
                    window.draw(cx).clear(cx);
                })
                .unwrap();
                runtime_state.typed_text(2).unwrap()
            };

            // Two letters are in before JS answers the first one.
            cx.simulate_input(window.into(), "h");
            cx.simulate_input(window.into(), "e");
            hear("h", revision());
            assert_eq!(set("h", cx), "he");
            cx.simulate_input(window.into(), "y");
            hear("he", revision());
            assert_eq!(set("he", cx), "hey");
            hear("hey", revision());
            assert_eq!(set("hey", cx), "hey");

            // Any other value replaces the text, also one from before.
            assert_eq!(set("he", cx), "he");
            assert_eq!(set("hey", cx), "hey");
            assert_eq!(set("", cx), "");

            // JS clears the field while a letter is on its way, then sets the
            // letter: the field shows what JS holds.
            cx.simulate_input(window.into(), "a");
            let typed_into = revision();
            assert_eq!(set("b", cx), "b");
            hear("a", typed_into);
            assert_eq!(set("a", cx), "a");
        }
    }

    #[gpui::test]
    fn identical_controlled_input_write_preserves_selection_and_composition(
        cx: &mut TestAppContext,
    ) {
        cx.update(crate::render::init);
        let (tree, window_id) = input_tree(Some("ab"));
        let runtime_state = RuntimeStateRegistry::default();
        let window = cx.add_window({
            let tree = tree.clone();
            let runtime_state = runtime_state.clone();
            move |_, _| FocusTreeView {
                tree,
                runtime_state,
                window_id,
            }
        });
        cx.update_window(window.into(), |_, window, cx| {
            window.activate_window();
            window.draw(cx).clear(cx);
        })
        .unwrap();

        let input = runtime_state.input(2).unwrap();
        cx.update_window(window.into(), |_, window, cx| {
            input.update(cx, |input, cx| {
                input.set_selected_range(1..1, cx);
                input.replace_and_mark_text_in_range(None, "X", Some(1..1), window, cx);
            });
            window.draw(cx).clear(cx);
        })
        .unwrap();
        let before = cx
            .update_window(window.into(), |_, window, cx| {
                input.update(cx, |input, cx| {
                    (
                        input.value().to_string(),
                        input.selected_text_range(false, window, cx).unwrap().range,
                        input.marked_text_range(window, cx),
                    )
                })
            })
            .unwrap();

        tree.borrow_mut()
            .apply_commands(
                window_id,
                vec![Command::SetProperty {
                    id: 2,
                    property: PropertyId::Value,
                    value: PropertyValue::String(before.0.clone()),
                }],
            )
            .unwrap();
        cx.update_window(window.into(), |_, window, cx| {
            window.refresh();
            window.draw(cx).clear(cx);
        })
        .unwrap();
        let identical = cx
            .update_window(window.into(), |_, window, cx| {
                input.update(cx, |input, cx| {
                    (
                        input.value().to_string(),
                        input.selected_text_range(false, window, cx).unwrap().range,
                        input.marked_text_range(window, cx),
                    )
                })
            })
            .unwrap();
        assert_eq!(identical, before);

        tree.borrow_mut()
            .apply_commands(
                window_id,
                vec![Command::SetProperty {
                    id: 2,
                    property: PropertyId::Value,
                    value: PropertyValue::String("z".into()),
                }],
            )
            .unwrap();
        cx.update_window(window.into(), |_, window, cx| {
            window.refresh();
            window.draw(cx).clear(cx);
        })
        .unwrap();
        let replaced = cx
            .update_window(window.into(), |_, window, cx| {
                input.update(cx, |input, cx| {
                    (
                        input.value().to_string(),
                        input.selected_text_range(false, window, cx).unwrap().range,
                        input.marked_text_range(window, cx),
                    )
                })
            })
            .unwrap();
        assert_eq!(replaced, ("z".to_string(), 1..1, None));
    }

    #[gpui::test]
    fn a_title_bar_is_outside_the_application(cx: &mut TestAppContext) {
        cx.update(crate::render::init);
        let root_id = NEXT_GLOBAL_TEST_ROOT.fetch_add(8, Ordering::Relaxed);
        let (box_id, layer_id) = (root_id + 1, root_id + 2);
        let insert = |child_id| Command::InsertChild {
            parent_id: root_id,
            child_id,
            before_id: 0,
        };
        let sized = |id| Command::SetStyle {
            id,
            properties: vec![
                (PropertyId::Width, PropertyValue::Number(100.0)),
                (PropertyId::Height, PropertyValue::Number(40.0)),
            ],
        };
        let window_id = {
            let mut tree = crate::runtime().lock().unwrap();
            let window_id = tree.create_window(root_id).unwrap();
            tree.apply_commands(
                window_id,
                vec![
                    Command::CreateNode {
                        id: box_id,
                        kind: ElementKind::Container,
                    },
                    sized(box_id),
                    Command::SubscribeEvent {
                        id: box_id,
                        event: NativeEventId::Click,
                    },
                    insert(box_id),
                    Command::CreateNode {
                        id: layer_id,
                        kind: ElementKind::Anchored,
                    },
                    sized(layer_id),
                    Command::SetProperty {
                        id: layer_id,
                        property: PropertyId::AnchoredPosition,
                        value: PropertyValue::Point(130.0, 50.0),
                    },
                    insert(layer_id),
                ],
            )
            .unwrap();
            window_id
        };
        let runtime_state = RuntimeStateRegistry::default();
        let (view, cx) = cx.add_window_view({
            let runtime_state = runtime_state.clone();
            move |_, _| RetendRootView::for_test(window_id, runtime_state)
        });
        let unconstrained = WindowSizeConstraints {
            min_width: None,
            min_height: None,
            max_width: None,
            max_height: None,
        };
        // Reports a new size as the desktop would, and returns the height of
        // the window with the height that the application hears of, if any.
        let update = |cx: &mut gpui::VisualTestContext| {
            let (event, outer) = view.update_in(cx, |view, window, cx| {
                cx.notify();
                let event = view.window_size_event(unconstrained, window);
                (event, window.window_bounds().get_bounds().size)
            });
            cx.simulate_resize(outer);
            cx.run_until_parked();
            (
                f64::from(outer.height),
                event.map(|event| event.height.unwrap()),
            )
        };
        let tops = |id| {
            let painted = runtime_state.client_bounds(id).unwrap().origin.y;
            (f32::from(painted), runtime_state.measured_top(id))
        };

        let (content, heard) = update(cx);
        assert_eq!(heard, Some(content));
        assert_eq!(tops(box_id), (0.0, 0.0));
        assert_eq!(tops(layer_id), (50.0, 50.0));

        // The window grows by the bar, and the application notices nothing.
        crate::title_bar::set_test_decorated(true);
        assert_eq!(update(cx), (content + 36.0, None));
        assert_eq!(update(cx), (content + 36.0, None));
        assert_eq!(tops(box_id), (36.0, 0.0));
        assert_eq!(tops(layer_id), (86.0, 50.0));

        crate::events::take_test_emitted_events();
        for y in [15.0, 36.0 + 15.0] {
            cx.simulate_click(gpui::point(px(10.0), px(y)), gpui::Modifiers::default());
        }
        let clicks: Vec<_> = crate::events::take_test_emitted_events()
            .into_iter()
            .filter(|(_, event)| event.event_id == NativeEventId::Click as u16)
            .map(|(_, event)| (event.target_id, event.client_x, event.client_y))
            .collect();
        assert_eq!(clicks, vec![(box_id, 10.0, 15.0)]);

        crate::title_bar::set_test_decorated(false);
        assert_eq!(update(cx), (content, None));
        assert_eq!(tops(box_id), (0.0, 0.0));
        crate::runtime().lock().unwrap().close_window(window_id);
    }

    #[gpui::test]
    fn pending_layout_queries_reject_when_window_closes(cx: &mut TestAppContext) {
        let root_id = NEXT_GLOBAL_TEST_ROOT.fetch_add(8, Ordering::Relaxed);
        let window_id = crate::runtime()
            .lock()
            .unwrap()
            .create_window(root_id)
            .unwrap();
        let runtime_state = RuntimeStateRegistry::default();
        let window = cx.add_window({
            let runtime_state = runtime_state.clone();
            move |_, _| RetendRootView::for_test(window_id, runtime_state)
        });
        let (sender, receiver) = mpsc::channel();
        runtime_state.enqueue_layout(LayoutOperation::Measure(
            root_id,
            MeasureResponder::new(move |result| sender.send(result).unwrap()),
        ));

        cx.update_window(window.into(), |_, window, _| window.remove_window())
            .unwrap();
        cx.executor().run_until_parked();
        let failure = receiver.try_recv().unwrap().unwrap_err();
        assert_eq!(failure.code, "CLOSED_WINDOW");
        assert!(receiver.try_recv().is_err());
        crate::runtime().lock().unwrap().close_window(window_id);
    }

    #[test]
    fn a_watcher_flag_is_released_however_the_watcher_ends() {
        use std::sync::atomic::AtomicBool;

        static FLAG: AtomicBool = AtomicBool::new(false);
        let first = WatcherFlag::claim(&FLAG).expect("nothing is watching yet");
        assert!(WatcherFlag::claim(&FLAG).is_none(), "one watcher at a time");

        // Dropping the flag, as when the app quits and its task is dropped,
        // lets a watcher start again.
        drop(first);
        assert!(WatcherFlag::claim(&FLAG).is_some());
    }
}
