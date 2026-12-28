// The colors, matching the web app (web/style.css). Light and dark versions where they differ. Green and gold are
// Hellgate's; every other school has its own two in their place.
import SwiftUI
import UIKit

extension Color {
    init(hex: UInt32) {
        self.init(red: Double((hex >> 16) & 0xFF) / 255, green: Double((hex >> 8) & 0xFF) / 255, blue: Double(hex & 0xFF) / 255)
    }
    /// One color in light mode, another in dark mode.
    static func adaptive(_ light: UInt32, _ dark: UInt32, darkAlpha: CGFloat = 1) -> Color {
        Color(UIColor { $0.userInterfaceStyle == .dark ? UIColor(rgb: dark).withAlphaComponent(darkAlpha) : UIColor(rgb: light) })
    }
}

extension UIColor {
    convenience init(rgb: UInt32) {
        self.init(red: CGFloat((rgb >> 16) & 0xFF) / 255, green: CGFloat((rgb >> 8) & 0xFF) / 255, blue: CGFloat(rgb & 0xFF) / 255, alpha: 1)
    }
}

enum Theme {
    /// The school on screen. The app shows one at a time. (The widgets take a school's colors from the school itself.)
    static var school = SchoolInfo.hellgate
    static var green: Color { Color(hex: school.main) }           // lunch, the logo, today
    static var gold: Color { Color(hex: school.high) }            // the one yellow: breakfast, School, filled hearts
    static let onGold = Color(hex: 0x161A15)
    static let bg = Color.adaptive(0xF2F3F1, 0x0F110F)
    static let card = Color.adaptive(0xFFFFFF, 0x1A1D19)
    static let ink = Color.adaptive(0x161A15, 0xEEF0EC)
    static let muted = Color.adaptive(0x5F655B, 0x9DA399)
    static let soft = Color.adaptive(0xE7EAE4, 0x242823)       // the days in Week At A Glance and the month
    static let bar = Color.adaptive(0xFFFFFF, 0x22261F)        // the bar at the bottom, and its chosen button
    static let on = Color.adaptive(0xE7EAE4, 0x343A32)
    static let chosen = Color.adaptive(0x161A15, 0x454C42)     // behind a chosen meal in Meals to show
    static var greenLine: Color { .adaptive(school.main, school.light) }     // green on a card: the ring in the month, a switch that is on
    static var chip: Color { .adaptive(school.main, school.main, darkAlpha: 0) }   // behind small caps and houses on a light card
    static var tiny: Color { .adaptive(school.main, 0x242823) }   // behind the small School and Home buttons in the week
    static var heartLine: Color { .adaptive(school.line, school.high) }   // around a filled heart on a white card
    static let salad = Color.white.opacity(0.82)
}

// MARK: - Icons

/// The website's line icons, copied character for character from web/app.js and web/index.html
/// (test/run-tests.mjs checks they still match), so the web, Android and iPhone apps draw the same pictures.
enum Glyph {
    case breakfast, brk, lunch, school, home, heart, bell, back, forward, again, check, search, clear
    case day, week, month, settings      // the bar at the bottom

    static func meal(_ id: MealID) -> Glyph { id == .breakfast ? .breakfast : id == .brk ? .brk : .lunch }

    var svg: String {
        switch self {
        case .breakfast: return #"<path d="M2.5 18h19"/><path d="M7 18a5 5 0 0 1 10 0"/><path d="M12 6v3"/><path d="M5.6 10.6l2 2"/><path d="M18.4 10.6l-2 2"/>"#
        case .brk: return #"<path d="M12 7.5c-1.6-1.2-5.5-1.6-6.6 1.6-1.2 3.4.9 9.4 3.9 10.6 1.1.4 1.8-.3 2.7-.3s1.6.7 2.7.3c3-1.2 5.1-7.2 3.9-10.6-1.1-3.2-5-2.8-6.6-1.6z"/><path d="M12 7.5c0-2 .8-3.6 2.6-4.5"/>"#
        case .lunch: return #"<path d="M6 3v5a2.5 2.5 0 0 0 5 0V3"/><path d="M8.5 3v18"/><path d="M17 21V3c2 1.2 3 3.8 3 8h-3"/>"#
        case .school: return #"<path d="M12.24 3.56L23.22 9.05A0.51 0.51 0 0 1 23.22 9.96L22.39 10.37V14.6L23.28 17.73A0.54 0.54 0 0 1 22.77 18.48H20.25A0.54 0.54 0 0 1 19.71 17.73L20.6 14.6V11.25L12.24 15.43A0.54 0.54 0 0 1 11.76 15.43L0.78 9.96A0.51 0.51 0 0 1 0.78 9.05L11.76 3.56A0.54 0.54 0 0 1 12.24 3.56z" fill="currentColor" stroke="none"/><path d="M6 13.9L12 16.9L18 13.9V17.2C18 18.86 15.32 20.2 12 20.2 8.68 20.2 6 18.86 6 17.2z" fill="currentColor" stroke="none"/>"#
        case .home: return #"<path d="M3.5 11 12 4l8.5 7"/><path d="M5.5 9.5v11h13v-11"/><path d="M10 20.5v-6h4v6"/>"#
        case .heart: return #"<path d="M12 20s-7-4.4-9-8.6C1.6 8.4 3.4 5 6.8 5c2 0 3.3 1.1 5.2 3 1.9-1.9 3.2-3 5.2-3 3.4 0 5.2 3.4 3.8 6.4C19 15.6 12 20 12 20z"/>"#
        case .bell: return #"<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>"#
        case .back: return #"<path d="M14.5 5.5L8 12l6.5 6.5"/>"#
        case .check: return #"<path d="M5 12.5l4.5 4.5L19 7.5"/>"#
        case .search: return #"<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>"#
        case .clear: return #"<path d="M6.5 6.5l11 11"/><path d="M17.5 6.5l-11 11"/>"#
        case .day: return #"<path d="M7 5h10a3.5 3.5 0 0 1 3.5 3.5V17a3.5 3.5 0 0 1-3.5 3.5H7A3.5 3.5 0 0 1 3.5 17V8.5A3.5 3.5 0 0 1 7 5z"/><path d="M8 3v4"/><path d="M16 3v4"/><path d="M3.5 10h17"/><path d="M11 14.5h2V16h-2z"/>"#
        case .week: return #"<path d="M7 5h10a3.5 3.5 0 0 1 3.5 3.5V17a3.5 3.5 0 0 1-3.5 3.5H7A3.5 3.5 0 0 1 3.5 17V8.5A3.5 3.5 0 0 1 7 5z"/><path d="M8 3v4"/><path d="M16 3v4"/><path d="M3.5 10h17"/><path d="M7.8 15.3h8.4"/>"#
        case .month: return #"<path d="M7 5h10a3.5 3.5 0 0 1 3.5 3.5V17a3.5 3.5 0 0 1-3.5 3.5H7A3.5 3.5 0 0 1 3.5 17V8.5A3.5 3.5 0 0 1 7 5z"/><path d="M8 3v4"/><path d="M16 3v4"/><path d="M3.5 10h17"/><path d="M8 13.7h.01"/><path d="M12 13.7h.01"/><path d="M16 13.7h.01"/><path d="M8 17h.01"/><path d="M12 17h.01"/><path d="M16 17h.01"/>"#
        case .settings: return #"<path d="M10.1 5.3L10.4 2.5L13.6 2.5L13.9 5.3L15.5 5.9L17.5 4.2L19.8 6.5L18.1 8.5L18.7 10.1L21.5 10.4L21.5 13.6L18.7 13.9L18.1 15.5L19.8 17.5L17.5 19.8L15.5 18.1L13.9 18.7L13.6 21.5L10.4 21.5L10.1 18.7L8.5 18.1L6.5 19.8L4.2 17.5L5.9 15.5L5.3 13.9L2.5 13.6L2.5 10.4L5.3 10.1L5.9 8.5L4.2 6.5L6.5 4.2L8.5 5.9z"/><circle cx="12" cy="12" r="2.9"/>"#
        case .forward: return #"<path d="M9.5 5.5L16 12l-6.5 6.5"/>"#
        case .again: return #"<path d="M8.5 5L4 9.5 8.5 14"/><path d="M4 9.5h10.5a5 5 0 0 1 0 10H11"/>"#
        }
    }
    /// The graduation cap is a solid shape; the others are lines.
    var solid: Bool { self == .school }
}

/// One icon at a given size (points at the default text size; grows with Dynamic Type), drawn in the
/// current foreground color with the website's 2-point lines. `filled` also fills it (a chosen heart),
/// with `line` as the color of its outline.
struct GlyphView: View {
    let glyph: Glyph
    var size: CGFloat = 18
    var filled = false
    var line: Color?
    var weight: CGFloat = 2
    @ScaledMetric(relativeTo: .body) private var scale: CGFloat = 1

    init(_ glyph: Glyph, size: CGFloat = 18, filled: Bool = false, line: Color? = nil, weight: CGFloat = 2) {
        self.glyph = glyph; self.size = size; self.filled = filled; self.line = line; self.weight = weight
    }

    var body: some View {
        let s = size * scale
        let shape = GlyphShape(svg: glyph.svg)
        ZStack {
            if filled || glyph.solid { shape.fill() }
            if !glyph.solid {
                let pen = StrokeStyle(lineWidth: weight * s / 24, lineCap: .round, lineJoin: .round)
                if let line { shape.stroke(line, style: pen) } else { shape.stroke(style: pen) }
            }
        }
        .frame(width: s, height: s)
        .accessibilityHidden(true)
    }
}

/// Draws SVG <path d> and <circle> elements on the 24-point grid, scaled to fit.
struct GlyphShape: Shape {
    let svg: String

    func path(in rect: CGRect) -> Path {
        var p = Path()
        for element in svg.components(separatedBy: "<").dropFirst() {
            if element.hasPrefix("path"), let d = Self.attr("d", element) {
                SVGPath.add(d, to: &p)
            } else if element.hasPrefix("circle"), let cx = Self.num("cx", element), let cy = Self.num("cy", element), let r = Self.num("r", element) {
                p.addEllipse(in: CGRect(x: cx - r, y: cy - r, width: 2 * r, height: 2 * r))
            }
        }
        let k = min(rect.width, rect.height) / 24
        return p.applying(CGAffineTransform(a: k, b: 0, c: 0, d: k, tx: rect.minX, ty: rect.minY))
    }

    private static func attr(_ name: String, _ element: String) -> String? {
        guard let start = element.range(of: " \(name)=\"") else { return nil }
        let rest = element[start.upperBound...]
        guard let end = rest.firstIndex(of: "\"") else { return nil }
        return String(rest[..<end])
    }
    private static func num(_ name: String, _ element: String) -> CGFloat? {
        attr(name, element).flatMap(Double.init).map { CGFloat($0) }
    }
}

/// A small SVG path reader: M L H V C S A Z (and lowercase), which is all the icons use.
enum SVGPath {
    static func add(_ d: String, to p: inout Path) {
        var tokens: [String] = []
        var num = ""
        func flush() { if !num.isEmpty { tokens.append(num); num = "" } }
        for ch in d {
            if ch.isLetter { flush(); tokens.append(String(ch)) }
            else if ch == "-" { flush(); num = "-" }
            else if ch == "." { if num.contains(".") { flush() }; num.append(ch) }
            else if ch == " " || ch == "," { flush() }
            else { num.append(ch) }
        }
        flush()

        var i = 0
        var cmd: Character = "M"
        var cur = CGPoint.zero, start = CGPoint.zero
        var lastCtrl: CGPoint?
        func n() -> CGFloat { defer { i += 1 }; return i < tokens.count ? CGFloat(Double(tokens[i]) ?? 0) : 0 }

        while i < tokens.count {
            if let c = tokens[i].first, c.isLetter { cmd = c; i += 1 }
            let o = cmd.isLowercase ? cur : .zero
            var ctrl: CGPoint?
            switch Character(cmd.uppercased()) {
            case "M":
                cur = CGPoint(x: o.x + n(), y: o.y + n()); start = cur
                p.move(to: cur)
                cmd = cmd.isLowercase ? "l" : "L"      // more pairs after a move are lines
            case "L":
                cur = CGPoint(x: o.x + n(), y: o.y + n()); p.addLine(to: cur)
            case "H":
                cur = CGPoint(x: o.x + n(), y: cur.y); p.addLine(to: cur)
            case "V":
                cur = CGPoint(x: cur.x, y: o.y + n()); p.addLine(to: cur)
            case "C":
                let c1 = CGPoint(x: o.x + n(), y: o.y + n()), c2 = CGPoint(x: o.x + n(), y: o.y + n())
                let e = CGPoint(x: o.x + n(), y: o.y + n())
                p.addCurve(to: e, control1: c1, control2: c2); cur = e; ctrl = c2
            case "S":
                let c1 = lastCtrl.map { CGPoint(x: 2 * cur.x - $0.x, y: 2 * cur.y - $0.y) } ?? cur
                let c2 = CGPoint(x: o.x + n(), y: o.y + n()), e = CGPoint(x: o.x + n(), y: o.y + n())
                p.addCurve(to: e, control1: c1, control2: c2); cur = e; ctrl = c2
            case "A":
                let r = n(); _ = n(); _ = n()          // rx (= ry for these icons), ry, rotation
                let large = n() != 0, sweep = n() != 0
                let e = CGPoint(x: o.x + n(), y: o.y + n())
                arc(&p, from: cur, to: e, r: r, large: large, sweep: sweep); cur = e
            case "Z":
                p.closeSubpath(); cur = start
                if i < tokens.count, tokens[i].first?.isLetter != true { return }   // malformed: stop
            default:
                return
            }
            lastCtrl = ctrl
        }
    }

    /// A circular arc from a to b (SVG's endpoint form), turned into center, start angle and sweep.
    private static func arc(_ p: inout Path, from a: CGPoint, to b: CGPoint, r rIn: CGFloat, large: Bool, sweep: Bool) {
        let dx = (a.x - b.x) / 2, dy = (a.y - b.y) / 2
        let d2 = dx * dx + dy * dy
        guard d2 > 0 else { return }
        let r = max(rIn, sqrt(d2))
        var k = sqrt(max(0, (r * r - d2) / d2))
        if large == sweep { k = -k }
        let c = CGPoint(x: (a.x + b.x) / 2 + k * dy, y: (a.y + b.y) / 2 - k * dx)
        let t1 = atan2(a.y - c.y, a.x - c.x)
        var dt = atan2(b.y - c.y, b.x - c.x) - t1
        if sweep && dt < 0 { dt += 2 * .pi }
        if !sweep && dt > 0 { dt -= 2 * .pi }
        p.addRelativeArc(center: c, radius: r, startAngle: .radians(Double(t1)), delta: .radians(Double(dt)))
    }
}
