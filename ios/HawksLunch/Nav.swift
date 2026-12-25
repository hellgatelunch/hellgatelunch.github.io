// What's on screen (day, week or month, and which day) and how it moves: swipes, taps, arrows.
// The same rules as web/app.js. A change of day slides the words across their tiles; a finger can hold it half way.
import Combine
import SwiftUI
import UIKit

@MainActor
final class Nav: ObservableObject {
    enum Screen: String, CaseIterable { case day, week, month }

    // Not @Published: that tells the screen before the new value is there, and when two changes come close
    // together a part that redraws in between keeps the old one. These tell it afterwards. For the same
    // reason, what one tap or swipe changes goes into one withAnimation (or quiet).
    let objectWillChange = ObservableObjectPublisher()
    private(set) var screen: Screen = .day { didSet { objectWillChange.send() } }
    private(set) var day = School.now().day { didSet { objectWillChange.send() } }
    private(set) var to: Date? { didSet { objectWillChange.send() } }          // the day sliding in, while something moves
    private(set) var p: CGFloat = 0 { didSet { objectWillChange.send() } }     // 0 = `day` is in place, 1 = `to` is
    private(set) var arrows = false { didSet { objectWillChange.send() } }     // the date tile's arrows
    private(set) var dragging = false { didSet { objectWillChange.send() } }
    private(set) var toTop = 0 { didSet { objectWillChange.send() } }          // goes up when the page should scroll to its top
    private(set) var dir: CGFloat = 1                // 1 = forward
    private(set) var fade = false                    // another day of the same month: fade instead of slide

    var calm = false                                 // the phone is set to reduce motion
    var width: CGFloat = 361                         // the tiles' full width
    var glance: CGRect = .zero                       // where Week At A Glance is on the page

    private var menu: LunchMenu?
    private(set) var home = School.now().day         // the day shown first
    private(set) var first = School.now().day, last = School.now().day
    private var run = 0
    private var tip: Task<Void, Never>?

    /// The day to show as chosen: the new one from half way on.
    var shown: Date { if let to, p > 0.5 { return to }; return day }

    // MARK: Which day

    /// A new menu, or a new day: remember how far the menus go, and start over on the day shown first.
    func use(_ menu: LunchMenu, pick: Date, reset: Bool) {
        self.menu = menu
        home = School.weekday(pick) == 6 ? School.add(pick, 2) : School.weekday(pick) == 0 ? School.add(pick, 1) : pick
        let days = (menu.dates.filter { !School.isWeekend($0) } + [home]).sorted()
        first = days.first ?? home
        last = days.last ?? home
        if reset || day < first || day > last { finish(); quiet { day = home; screen = .day; arrows = false } }
    }

    /// The next or previous day, week or month, skipping weekends and stopping where the menus run out.
    func step(_ k: Date, _ n: Int, _ unit: Screen? = nil) -> Date {
        let unit = unit ?? screen
        if unit == .month {
            var d = School.monthStart(k, n)
            guard School.monthKey(d) >= School.monthKey(first), School.monthKey(d) <= School.monthKey(last) else { return k }
            if School.monthKey(d) == School.monthKey(home) { return home }
            while School.isWeekend(d) { d = School.add(d, 1) }
            var x = d
            while School.monthKey(x) == School.monthKey(d) {
                if menu?.isSchoolDay(x) == true { d = x; break }
                x = School.add(x, 1)
            }
            return min(max(d, first), last)
        }
        var x = School.add(k, unit == .week ? 7 * n : n)
        while School.isWeekend(x) { x = School.add(x, n) }
        if x < first { x = unit == .week && School.monday(first) < School.monday(k) ? first : k }
        if x > last { x = unit == .week && School.monday(last) > School.monday(k) ? last : k }
        return x
    }

    // MARK: Moving

    private func quiet(_ change: () -> Void) {
        var t = Transaction()
        t.disablesAnimations = true
        withTransaction(t, change)
    }

    /// Ends whatever is moving, at once.
    func finish() {
        run += 1
        guard let x = to else { return }
        quiet { if p > 0.5 { day = x }; to = nil; p = 0 }
    }

    private func start(_ x: Date) {
        finish()
        quiet {
            dir = x > day ? 1 : -1
            fade = screen == .month && School.monthKey(x) == School.monthKey(day)
            p = 0
            to = x
        }
    }

    private func settle(_ ok: Bool, velocity: CGFloat = 0) {
        guard to != nil else { return }
        run += 1
        let mine = run, goal: CGFloat = ok ? 1 : 0, left = goal - p
        let v = abs(left) > 0.08 ? max(-8, min(8, velocity / left)) : 0
        withAnimation(.interpolatingSpring(mass: 1, stiffness: 165, damping: 24, initialVelocity: v)) { dragging = false; p = goal }
        Task { try? await Task.sleep(nanoseconds: 520_000_000); if mine == run { finish() } }
    }

    func go(_ x: Date) {
        finish()
        guard x != day, x >= first, x <= last else { return }
        if calm { quiet { day = x }; return }
        start(x)
        let mine = run
        DispatchQueue.main.async { if mine == self.run { self.settle(true) } }   // the new day is laid out first, then moves
    }

    /// Forward or back by one of whatever is on screen.
    func advance(_ n: Int) { finish(); go(step(day, n)) }

    func show(_ s: Screen, _ d: Date? = nil) {
        finish()
        if s == screen && d == nil { scrollUp(); return go(home) }   // tapping the chosen one again: back to today
        let up = s != screen
        let change = { self.screen = s; if let d { self.day = d }; if up { self.toTop += 1 } }
        if calm { quiet(change) } else { withAnimation(.interpolatingSpring(mass: 1, stiffness: 125, damping: 21), change) }
    }

    /// The logo: back to today's menu.
    func goHome() { finish(); if screen == .day { scrollUp(); go(home) } else { show(.day, home) } }
    func scrollUp() { toTop += 1 }

    // MARK: The date tile's arrows

    /// A tap shows them, and they leave on their own once nobody has used them for a while.
    func arrows(_ on: Bool) {
        tip?.cancel()
        if arrows != on { withAnimation(calm ? nil : .timingCurve(0.2, 0.9, 0.25, 1, duration: 0.28)) { arrows = on } }
        guard on else { return }
        tip = Task { try? await Task.sleep(nanoseconds: 4_000_000_000); if !Task.isCancelled { arrows(false) } }
    }

    // MARK: Fingers

    private var swiped = Date.distantPast

    /// Not the end of a swipe: a button under a swiping finger must stay quiet.
    var tapOK: Bool { !dragging && Date().timeIntervalSince(swiped) > 0.12 }

    /// A finger starts going sideways at this place on the page. On Week At A Glance a swipe is a whole week.
    func grab(_ at: CGPoint, left: Bool) {
        finish()
        let x = step(day, left ? 1 : -1, screen == .day && glance.contains(at) ? .week : screen)
        quiet { dragging = true }
        if x != day { start(x) }
    }

    /// It has gone this far (points, to the right).
    func drag(_ x: CGFloat) {
        guard dragging, to != nil, !calm else { return }
        p = max(0, min(1, -dir * x / (width * 0.85)))
    }

    /// It lets go: on to the next day if it went far or fast enough, otherwise back.
    func letGo(_ x: CGFloat, speed: CGFloat) {
        guard dragging else { return }
        swiped = Date()
        guard to != nil else { return quiet { dragging = false } }
        if arrows { arrows(true) }
        let far = -dir * x / (width * 0.85), push = -dir * speed / (width * 0.85)
        let ok = far + push * 0.16 > 0.4
        if calm { quiet { dragging = false; p = ok ? 1 : 0 }; finish() } else { settle(ok, velocity: max(-6, min(6, push))) }
    }
}

/// Sideways swipes, listened for on the page's own scroll view. (A SwiftUI DragGesture there keeps the page from
/// scrolling.) It gives up at once unless the finger is clearly going sideways, and the page scrolls as usual.
struct Swipes: UIViewRepresentable {
    let nav: Nav

    func makeCoordinator() -> Finger { Finger(nav) }
    func makeUIView(context: Context) -> Page {
        let v = Page()
        v.isUserInteractionEnabled = false
        v.finger = context.coordinator
        context.coordinator.page = v
        return v
    }
    func updateUIView(_ v: Page, context: Context) {}

    /// Lies behind the page, exactly as big, so it can find the scroll view and tell where on the page a finger is.
    final class Page: UIView {
        var finger: Finger?
        override func didMoveToWindow() {
            super.didMoveToWindow()
            guard window != nil, let finger else { return }
            var v = superview
            while let x = v, !(x is UIScrollView) { v = x.superview }
            if let v, finger.pan.view !== v { v.addGestureRecognizer(finger.pan) }
        }
    }

    @MainActor
    final class Finger: NSObject, UIGestureRecognizerDelegate {
        let nav: Nav
        let pan = UIPanGestureRecognizer()
        weak var page: UIView?

        init(_ nav: Nav) {
            self.nav = nav
            super.init()
            pan.maximumNumberOfTouches = 1
            pan.delegate = self
            pan.addTarget(self, action: #selector(moved))
        }

        @objc private func moved() {
            let x = pan.translation(in: page).x, speed = pan.velocity(in: page).x
            switch pan.state {
            case .began: nav.grab(pan.location(in: page), left: speed < 0); nav.drag(x)
            case .changed: nav.drag(x)
            case .ended: nav.letGo(x, speed: speed)
            case .cancelled, .failed: nav.letGo(0, speed: 0)     // a call came in, say: back to where it was
            default: break
            }
        }

        func gestureRecognizerShouldBegin(_ g: UIGestureRecognizer) -> Bool {
            let v = pan.velocity(in: page)
            return abs(v.x) > abs(v.y) * 1.3
        }
        /// Scrolling waits the few points it takes to see which way the finger goes.
        func gestureRecognizer(_ g: UIGestureRecognizer, shouldBeRequiredToFailBy other: UIGestureRecognizer) -> Bool {
            other === (g.view as? UIScrollView)?.panGestureRecognizer
        }
        /// The reminder switch has its own sideways drag.
        func gestureRecognizer(_ g: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
            var v = touch.view
            while let x = v, x !== g.view { if x is UIControl { return false }; v = x.superview }
            return true
        }
    }
}

// MARK: - Tiles whose words slide

/// One day's words inside a tile: in place (k = 0) or up to a whole tile to the side (k = ±1).
struct Pane: Identifiable {
    let id: String
    let day: Date
    var k: CGFloat = 0
    var coming = false       // on its way in (the other one is on its way out)
    var alone = true
    var fade = false
}

/// Draws a tile's words for the day on screen and, while something moves, for the next one too.
/// `by` says what the words depend on: a tile that is the same for both days stays still.
struct Slide<Words: View>: View {
    @EnvironmentObject var nav: Nav
    var by: (Date) -> String = School.key
    var alignment: Alignment = .topLeading
    @ViewBuilder let words: (Pane) -> Words

    private var panes: [Pane] {
        guard let to = nav.to, by(to) != by(nav.day) else { return [Pane(id: by(nav.shown), day: nav.shown)] }
        return [Pane(id: by(nav.day), day: nav.day, k: -nav.dir * nav.p, alone: false, fade: nav.fade),
                Pane(id: by(to), day: to, k: nav.dir * (1 - nav.p), coming: true, alone: false, fade: nav.fade)]
    }

    var body: some View {
        ZStack(alignment: alignment) {
            // The tile is as tall as the day being shown; the other one hangs over its edge.
            ForEach(panes) { pane in
                words(pane)
                    .fixedSize(horizontal: false, vertical: true)
                    .frame(height: pane.day == nav.shown || pane.alone ? nil : 0, alignment: .top)
                    .transition(.opacity)
            }
        }
    }
}

private func clamp(_ t: CGFloat) -> CGFloat { max(0, min(1, t)) }
private func ease(_ x: CGFloat) -> CGFloat { let t = clamp(x); return t * t * (3 - 2 * t) }

/// Moves one line of a pane: lines follow each other across the tile, or just fade in place.
struct Line: ViewModifier, Animatable {
    enum Way { case slide, date, stay }
    var k: CGFloat
    let pane: Pane
    let way: Way
    let order: CGFloat
    let width: CGFloat

    var animatableData: CGFloat { get { k } set { k = newValue } }

    func body(content: Content) -> some View {
        let p = pane.coming ? 1 - abs(k) : abs(k)               // how far along the change is
        let side: CGFloat = pane.coming ? (k < 0 ? -1 : 1) : (k > 0 ? 1 : -1)
        var x: CGFloat = 0, y: CGFloat = 0, seen: CGFloat = 1
        if pane.fade && way != .stay {
            seen = pane.coming ? ease((p - 0.24) / 0.42) : 1 - ease(p / 0.4)
            y = pane.coming ? (1 - ease(p)) * 10 : 0
        } else {
            switch way {
            case .stay:
                seen = pane.coming ? ease(p * 2 - 1) : 1 - ease(p * 2)
            case .date:
                let u = p * 1.12 - order * 0.06
                x = side * (pane.coming ? 1 - ease(u) : ease(u)) * 52
                seen = pane.coming ? ease((u - 0.36) / 0.44) : 1 - ease((u - 0.05) / 0.42)
            case .slide:
                let u = clamp(p * 1.4 - order * 0.1)
                x = side * (pane.coming ? 1 - u : u) * width
                seen = pane.coming ? ease(u * 1.3) : 1 - ease(u * 1.15 - 0.1)
            }
        }
        return content.offset(x: x, y: y).opacity(pane.alone ? 1 : Double(seen))
    }
}

extension View {
    /// This line belongs to a pane and slides (or fades) with it. `order` 0 goes first.
    func line(_ pane: Pane, _ order: CGFloat = 0, width: CGFloat, way: Line.Way = .slide) -> some View {
        modifier(Line(k: pane.k, pane: pane, way: way, order: order, width: width))
    }
}

// MARK: - The opening

/// The full-screen green logo gets smaller and lands in its own tile. It never turns.
struct Opening: View, Animatable {
    var p: CGFloat
    let tile: CGRect        // the logo's tile, on the screen
    let logo: CGFloat       // how wide the logo is in it

    var animatableData: CGFloat { get { p } set { p = newValue } }
    private let big: CGFloat = 250                 // the launch screen's logo, so the first frame matches
    private let shape: CGFloat = 448 / 774

    var body: some View {
        GeometryReader { g in
            let W = g.size.width, H = g.size.height
            let mix = { (a: CGFloat, b: CGFloat) in a + (b - a) * p }
            let w = mix(big, logo)
            ZStack(alignment: .topLeading) {
                RoundedRectangle(cornerRadius: 26 * clamp(p), style: .continuous).fill(Theme.green)
                    .frame(width: max(1, mix(W, tile.width)), height: max(1, mix(H, tile.height)))
                    .offset(x: mix(0, tile.minX), y: mix(0, tile.minY))
                Image("HawksLogo").resizable().interpolation(.high)
                    .frame(width: w, height: w * shape)
                    .offset(x: mix((W - big) / 2, tile.midX - logo / 2), y: mix((H - big * shape) / 2, tile.midY - logo * shape / 2))
            }
        }
        .contentShape(Rectangle())     // no taps on what's still hidden behind it
        .ignoresSafeArea()
        .accessibilityHidden(true)
    }
}

/// The other tiles come up while the logo lands, the nearest ones first. lag: 0 near the logo, 1 at the bottom.
struct Arrive: ViewModifier, Animatable {
    var p: CGFloat
    let lag: CGFloat
    var animatableData: CGFloat { get { p } set { p = newValue } }
    func body(content: Content) -> some View {
        let u = p >= 1 ? 1 : ease((clamp(p) - 0.1 - 0.34 * lag) / 0.4)
        return content.opacity(Double(u)).offset(y: (1 - u) * 16)
    }
}
