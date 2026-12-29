//! What screen readers are told about an element: its `role` and `aria*` props.

use gpui::{Orientation, Role, SharedString, StatefulInteractiveElement, Toggled};

use crate::{
    protocol::PropertyValue, protocol_generated::PropertyId, tree::NodeData, tree::TextControlKind,
    BridgeFailure,
};

fn string(value: PropertyValue) -> Option<SharedString> {
    match value {
        PropertyValue::String(value) => Some(value.into()),
        _ => None,
    }
}

fn boolean(value: PropertyValue) -> Option<bool> {
    match value {
        PropertyValue::Boolean(value) => Some(value),
        _ => None,
    }
}

fn number(value: PropertyValue) -> Option<f64> {
    match value {
        PropertyValue::Number(value) if value.is_finite() => Some(value),
        _ => None,
    }
}

fn count(value: PropertyValue) -> Option<usize> {
    value.as_u32().map(|value| value as usize)
}

fn toggled(value: PropertyValue) -> Option<Toggled> {
    match value {
        PropertyValue::Boolean(true) => Some(Toggled::True),
        PropertyValue::Boolean(false) => Some(Toggled::False),
        PropertyValue::String(value) if value == "mixed" => Some(Toggled::Mixed),
        _ => None,
    }
}

fn orientation(value: PropertyValue) -> Option<Orientation> {
    match string(value)?.as_ref() {
        "horizontal" => Some(Orientation::Horizontal),
        "vertical" => Some(Orientation::Vertical),
        _ => None,
    }
}

macro_rules! accessibility_props {
    ($($field:ident: $ty:ty => $property:ident($parse:expr), $apply:ident;)+) => {
        /// The `role` and `aria*` props an author set on one node.
        #[derive(Clone, Debug, Default, PartialEq)]
        pub(crate) struct Accessibility {
            $($field: Option<$ty>,)+
        }

        impl Accessibility {
            pub fn handles(property: PropertyId) -> bool {
                matches!(property, $(PropertyId::$property)|+)
            }

            pub fn set(
                &mut self,
                index: usize,
                property: PropertyId,
                value: PropertyValue,
            ) -> Result<(), BridgeFailure> {
                match property {
                    $(PropertyId::$property => {
                        let parsed = match value {
                            PropertyValue::Null => Some(None),
                            value => $parse(value).map(Some),
                        };
                        if let Some(parsed) = parsed {
                            self.$field = parsed;
                            return Ok(());
                        }
                    })+
                    _ => {}
                }
                Err(BridgeFailure::command(
                    index,
                    "INVALID_PROPERTY_VALUE",
                    format!("{property:?} does not accept this value."),
                ))
            }

            fn apply_props<T: StatefulInteractiveElement>(&self, mut element: T) -> T {
                $(if let Some(value) = &self.$field {
                    element = element.$apply(value.clone());
                })+
                element
            }
        }
    };
}

accessibility_props! {
    role: Role => Role(|value| role(&string(value)?)), role;
    label: SharedString => AriaLabel(string), aria_label;
    description: SharedString => AriaDescription(string), aria_description;
    selected: bool => AriaSelected(boolean), aria_selected;
    expanded: bool => AriaExpanded(boolean), aria_expanded;
    checked: Toggled => AriaChecked(toggled), aria_toggled;
    level: usize => AriaLevel(count), aria_level;
    position_in_set: usize => AriaPosInSet(count), aria_position_in_set;
    set_size: usize => AriaSetSize(count), aria_size_of_set;
    orientation: Orientation => AriaOrientation(orientation), aria_orientation;
    value_now: f64 => AriaValueNow(number), aria_numeric_value;
    value_min: f64 => AriaValueMin(number), aria_min_numeric_value;
    value_max: f64 => AriaValueMax(number), aria_max_numeric_value;
    value_text: SharedString => AriaValueText(string), aria_value;
}

impl Accessibility {
    pub fn is_empty(&self) -> bool {
        *self == Self::default()
    }

    /// `typed` is the current text of a text control.
    pub fn apply<T: StatefulInteractiveElement>(
        &self,
        mut element: T,
        data: &NodeData,
        typed: Option<String>,
    ) -> T {
        match data {
            NodeData::Button => element = element.role(Role::Button),
            NodeData::TextControl {
                kind,
                options,
                placeholder,
                ..
            } => {
                element = element.role(match kind {
                    TextControlKind::Input if options.masked => Role::PasswordInput,
                    TextControlKind::Input => Role::TextInput,
                    TextControlKind::Textarea => Role::MultilineTextInput,
                });
                if !placeholder.is_empty() {
                    element = element.aria_placeholder(placeholder.clone());
                }
                if let Some(typed) = typed.filter(|_| !options.masked) {
                    element = element.aria_value(typed);
                }
            }
            // As in HTML, an image without `alt` text is decoration.
            NodeData::Image { alt: Some(alt), .. } | NodeData::Svg { alt: Some(alt), .. }
                if !alt.is_empty() =>
            {
                element = element.role(Role::Image).aria_label(alt.clone());
            }
            NodeData::Image { .. } | NodeData::Svg { .. } if self.label.is_some() => {
                element = element.role(Role::Image);
            }
            // A name or state needs an element to belong to.
            _ if !self.is_empty() => element = element.role(Role::Group),
            _ => {}
        }
        self.apply_props(element)
    }
}

/// The ARIA role names a component can use.
fn role(name: &str) -> Option<Role> {
    Some(match name {
        "alert" => Role::Alert,
        "alertdialog" => Role::AlertDialog,
        "article" => Role::Article,
        "button" => Role::Button,
        "cell" => Role::Cell,
        "checkbox" => Role::CheckBox,
        "columnheader" => Role::ColumnHeader,
        "combobox" => Role::ComboBox,
        "dialog" => Role::Dialog,
        "form" => Role::Form,
        "grid" => Role::Grid,
        "gridcell" => Role::GridCell,
        "group" => Role::Group,
        "heading" => Role::Heading,
        "img" => Role::Image,
        "link" => Role::Link,
        "list" => Role::List,
        "listbox" => Role::ListBox,
        "listitem" => Role::ListItem,
        "main" => Role::Main,
        "menu" => Role::Menu,
        "menubar" => Role::MenuBar,
        "menuitem" => Role::MenuItem,
        "menuitemcheckbox" => Role::MenuItemCheckBox,
        "menuitemradio" => Role::MenuItemRadio,
        "navigation" => Role::Navigation,
        "option" => Role::ListBoxOption,
        "progressbar" => Role::ProgressIndicator,
        "radio" => Role::RadioButton,
        "radiogroup" => Role::RadioGroup,
        "region" => Role::Region,
        "row" => Role::Row,
        "rowgroup" => Role::RowGroup,
        "rowheader" => Role::RowHeader,
        "search" => Role::Search,
        "searchbox" => Role::SearchInput,
        "separator" => Role::Splitter,
        "slider" => Role::Slider,
        "spinbutton" => Role::SpinButton,
        "status" => Role::Status,
        "switch" => Role::Switch,
        "tab" => Role::Tab,
        "table" => Role::Table,
        "tablist" => Role::TabList,
        "tabpanel" => Role::TabPanel,
        "textbox" => Role::TextInput,
        "toolbar" => Role::Toolbar,
        "tooltip" => Role::Tooltip,
        "tree" => Role::Tree,
        "treeitem" => Role::TreeItem,
        _ => return None,
    })
}
