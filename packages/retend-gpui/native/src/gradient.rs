//! CSS `linear-gradient()` text for `backgroundImage` and `maskImage`.

use gpui::{linear_color_stop, linear_gradient_stops, Background, Rgba};

use crate::style::parse_color_text;

/// The most colors GPUI draws in one gradient.
const MAX_STOPS: usize = 4;

/// A parsed `backgroundImage` or `maskImage`. Without stops it is `none`.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct LinearGradient {
    /// Clockwise degrees, where 0 points up.
    angle: f32,
    /// Colors as `0xRRGGBBAA`, with positions where 0 is `0%` and 1 is `100%`.
    stops: Vec<(u32, f32)>,
}

pub(crate) fn parse_background_image(value: &str) -> Option<LinearGradient> {
    let value = value.trim_ascii();
    if value.eq_ignore_ascii_case("none") {
        return Some(LinearGradient::default());
    }
    let (name, arguments) = value.strip_suffix(')')?.split_once('(')?;
    if !name.eq_ignore_ascii_case("linear-gradient") {
        return None;
    }
    // Supported colors never contain commas.
    let mut parts = arguments.split(',').map(str::trim_ascii).peekable();
    let direction = parts.peek().and_then(|part| parse_direction(part));
    if direction.is_some() {
        parts.next();
    }
    let stops = parts.map(parse_stop).collect::<Option<Vec<_>>>()?;
    (2..=MAX_STOPS)
        .contains(&stops.len())
        .then(|| LinearGradient {
            angle: direction.unwrap_or(180.0),
            stops: place_stops(&stops),
        })
}

fn parse_direction(value: &str) -> Option<f32> {
    let mut words = value.split_ascii_whitespace();
    let first = words.next()?;
    if !first.eq_ignore_ascii_case("to") {
        return crate::transform::angle(value)
            .map(f32::to_degrees)
            .filter(|angle| angle.is_finite());
    }
    let side = words.next().filter(|_| words.next().is_none())?;
    [
        ("top", 0.0),
        ("right", 90.0),
        ("bottom", 180.0),
        ("left", 270.0),
    ]
    .into_iter()
    .find_map(|(name, angle)| side.eq_ignore_ascii_case(name).then_some(angle))
}

fn parse_stop(value: &str) -> Option<(u32, Option<f32>)> {
    let mut words = value.split_ascii_whitespace();
    let color = parse_color_text(words.next()?)?;
    let position = match words.next() {
        Some(word) => {
            let percentage = word.strip_suffix('%')?.parse::<f32>().ok()?;
            Some(percentage / 100.0).filter(|position| position.is_finite())
        }
        None => None,
    };
    words.next().is_none().then_some((color, position))
}

/// Gives every stop a position, as CSS does: the ends default to 0 and 1, no stop
/// comes before an earlier one, and the rest are spread evenly between neighbors.
fn place_stops(stops: &[(u32, Option<f32>)]) -> Vec<(u32, f32)> {
    let last = stops.len() - 1;
    let mut placed: Vec<(u32, f32)> = Vec::with_capacity(stops.len());
    for (index, &(color, position)) in stops.iter().enumerate() {
        let default = match index {
            0 => Some(0.0),
            _ if index == last => Some(1.0),
            _ => None,
        };
        let Some(position) = position.or(default) else {
            continue;
        };
        if let Some(&(_, previous)) = placed.last() {
            let position = position.max(previous);
            let start = placed.len();
            let step = (position - previous) / (index - start + 1) as f32;
            for (offset, &(color, _)) in stops[start..index].iter().enumerate() {
                placed.push((color, previous + step * (offset + 1) as f32));
            }
            placed.push((color, position));
        } else {
            placed.push((color, position));
        }
    }
    placed
}

impl LinearGradient {
    /// The gradient as a mask, or `None` for `none`.
    pub(crate) fn mask(&self) -> Option<gpui::LinearGradient> {
        self.background(None)?.as_linear_gradient()
    }

    /// The fill to paint, or `None` for `none`. `color` is the element's background
    /// color, which shows through see-through stops.
    pub(crate) fn background(&self, color: Option<Rgba>) -> Option<Background> {
        if self.stops.is_empty() {
            return None;
        }
        let stops = self
            .stops
            .iter()
            .map(|&(stop, position)| linear_color_stop(over(gpui::rgba(stop), color), position))
            .collect::<Vec<_>>();
        Some(linear_gradient_stops(self.angle, &stops))
    }
}

/// Paints `top` over `bottom`.
fn over(top: Rgba, bottom: Option<Rgba>) -> Rgba {
    let Some(bottom) = bottom.filter(|bottom| bottom.a > 0.0 && top.a < 1.0) else {
        return top;
    };
    let a = top.a + bottom.a * (1.0 - top.a);
    let channel = |top_channel: f32, bottom_channel: f32| {
        (top_channel * top.a + bottom_channel * bottom.a * (1.0 - top.a)) / a
    };
    Rgba {
        r: channel(top.r, bottom.r),
        g: channel(top.g, bottom.g),
        b: channel(top.b, bottom.b),
        a,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn parse(value: &str) -> Option<LinearGradient> {
        parse_background_image(value)
    }

    fn gradient(angle: f32, stops: &[(u32, f32)]) -> Option<LinearGradient> {
        Some(LinearGradient {
            angle,
            stops: stops.to_vec(),
        })
    }

    #[test]
    fn parses_directions_and_stop_positions() {
        let (red, blue) = (0xff0000ff, 0x0000ffff);
        for (value, angle) in [
            ("linear-gradient(red, blue)", 180.0),
            ("linear-gradient(to top, red, blue)", 0.0),
            ("LINEAR-GRADIENT( to  RIGHT , red , blue )", 90.0),
            ("linear-gradient(to left, red, blue)", 270.0),
            ("linear-gradient(45deg, red, blue)", 45.0),
            ("linear-gradient(0.25TURN, red, blue)", 90.0),
        ] {
            assert_eq!(
                parse(value),
                gradient(angle, &[(red, 0.0), (blue, 1.0)]),
                "{value}"
            );
        }
        assert_eq!(
            parse("linear-gradient(#ff7a1a, #f05a00 52%, #d94a00)"),
            gradient(
                180.0,
                &[(0xff7a1aff, 0.0), (0xf05a00ff, 0.52), (0xd94a00ff, 1.0)]
            )
        );
        // Unplaced colors share the space between their neighbors.
        assert_eq!(
            parse("linear-gradient(red 20%, blue, red, blue 80%)"),
            gradient(180.0, &[(red, 0.2), (blue, 0.4), (red, 0.6), (blue, 0.8)])
        );
        // A color placed before an earlier one moves up to it.
        assert_eq!(
            parse("linear-gradient(red 60%, blue 20%, red)"),
            gradient(180.0, &[(red, 0.6), (blue, 0.6), (red, 1.0)])
        );
        assert_eq!(parse("none"), Some(LinearGradient::default()));
    }

    #[test]
    fn rejects_unsupported_background_images() {
        for value in [
            "",
            "red",
            "linear-gradient()",
            "linear-gradient(red)",
            "linear-gradient(red, blue",
            "linear-gradient(red, blue, red, blue, red)",
            "linear-gradient(red, bleu)",
            "linear-gradient(red 10px, blue)",
            "linear-gradient(red 10% 20%, blue)",
            "linear-gradient(3.4e38rad, red, blue)",
            "linear-gradient(to middle, red, blue)",
            "linear-gradient(to bottom right, red, blue)",
            "linear-gradient(red, 50%, blue)",
            "radial-gradient(red, blue)",
        ] {
            assert_eq!(parse(value), None, "{value}");
        }
    }

    #[test]
    fn see_through_stops_blend_with_what_is_under_them() {
        let colors = |value: &str, color: Option<u32>| {
            parse(value)
                .unwrap()
                .background(color.map(gpui::rgba))
                .unwrap()
                .stops()
                .iter()
                .map(|stop| u32::from(Rgba::from(stop.color)))
                .collect::<Vec<_>>()
        };
        let fade = "linear-gradient(red, transparent)";
        assert_eq!(colors(fade, None), [0xff0000ff, 0x00000000]);
        assert_eq!(colors(fade, Some(0x0000ffff)), [0xff0000ff, 0x0000ffff]);
        assert_eq!(parse("none").unwrap().background(None), None);
    }
}
