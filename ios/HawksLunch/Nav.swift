// What's on screen (day, week, month or settings, and which day) and how it moves: swipes, taps, arrows.
// The same rules as web/app.js. A change of day slides the words across their tiles; a finger can hold it half way.
import Combine
import SwiftUI
import UIKit

@MainActor
final class Nav: ObservableObject {
    enum Screen: String, CaseIterable { case day, week, month, settings }

    // Not @Published: that tells the screen before the new value is there, and when two changes come close
    // together a part that redraws in between keeps the old one. These tell it afterwards. For the same
    // reason, what one tap or swipe changes goes into one withAnimation (or quiet).
    let objectWillChange = ObservableObjectPublisher()
    private(set) var screen: Screen = .day { didSet { if screen != .settings { menuScreen = screen }; objectWillChange.send() } }
    /// The last one that shows a menu: its tiles keep their words while they make room for Settings.
    private(set) var menuScreen: Screen = .day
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
    /// Ahead, one step more: the start of the next month, which says its menu isn't posted yet.
    func use(_ menu: LunchMenu, pick: Date, reset: Bool) {
        self.menu = menu
        home = School.weekday(pick) == 6 ? School.add(pick, 2) : School.weekday(pick) == 0 ? School.add(pick, 1) : pick
        var days = menu.dates.filter { !School.isWeekend($0) }.sorted()
        if let end = days.last {
            var next = School.monthStart(end, 1)
            while School.isWeekend(next) { next = School.add(next, 1) }
            days.append(next)
        }
        days = (days + [home]).sorted()
        first = days.first ?? home
        last = days.last ?? home
        if reset || day < first || day > last { finish(); quiet { day = home; screen = .day; arrows = false } }
    }

    /// The next or previous day, week or month, skipping weekends and stopping where the menus run out.
    func step(_ k: Date, _ n: Int, _ unit: Screen? = nil) -> Date {
        let unit = unit ?? screen
        if unit == .settings { return k }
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
        // Days without a menu yet count as one stop, so nobody has to swipe through a row of them.
        if unit == .day, bare(k) { while bare(x) && x > first && x < last { x = School.add(x, n) } }
        if x < first { x = unit == .week && School.monday(first) < School.monday(k) ? first : k }
        if x > last { x = unit == .week && School.monday(last) > School.monday(k) ? last : k }
        return x
    }

    private func bare(_ d: Date) -> Bool {
        guard let menu else { return false }
        return School.isWeekend(d) || (menu.serving(.lunch, d) == nil && menu.serving(.breakfast, d) == nil)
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
        if s == screen && d == nil { scrollUp(); if s != .settings { go(home) }; return }   // tapping the chosen one again: back to today
        let up = s != screen
        let change = { self.screen = s; if let d { self.day = d }; if up { self.toTop += 1 } }
        if calm { quiet(change) } else { withAnimation(.interpolatingSpring(mass: 1, stiffness: 125, damping: 21), change) }
    }

    /// Another school opens on its menu, also when it was picked in Settings.
    func openMenu() { finish(); quiet { screen = .day } }

    /// The logo: back to today's menu.
    func goHome() { finish(); if screen == .day { scrollUp(); go(home) } else { show(.day, home) } }
    /// The way back in the date tile: the same, in the week or month that is on screen.
    func goBack() { finish(); scrollUp(); go(home) }
    func scrollUp() { toTop += 1 }

    /// Not on the day (or its week) the app opens on.
    var away: Bool { menuScreen == .week ? School.monday(shown) != School.monday(home) : shown != home }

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

    /// A whole swipe at once, from a phone that was too busy to follow the finger: the same rule, without the dragging.
    func flick(_ at: CGPoint, _ x: CGFloat, speed: CGFloat) {
        swiped = Date()
        guard abs(x + speed * 0.16) / (width * 0.85) > 0.4 else { return }
        if arrows { arrows(true) }
        finish()
        go(step(day, x < 0 ? 1 : -1, screen == .day && glance.contains(at) ? .week : screen))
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
        private var touch: UITouch?, from = CGPoint.zero, since: TimeInterval = 0     // the finger, and where and when it came down
        private var told = false                                                       // its swipe has been dealt with

        init(_ nav: Nav) {
            self.nav = nav
            super.init()
            pan.maximumNumberOfTouches = 1
            pan.delegate = self
            pan.addTarget(self, action: #selector(moved))
        }

        @objc private func moved() {
            let x = pan.translation(in: page).x, speed = pan.velocity(in: page).x
            #if DEBUG
            if pan.state != .changed { NSLog("HLFinger state %ld x %.0f speed %.0f", pan.state.rawValue, x, speed) }
            #endif
            if pan.state == .began { if told { return }; told = true }
            switch pan.state {
            case .began: nav.grab(pan.location(in: page), left: speed < 0); nav.drag(x)
            case .changed: nav.drag(x)
            case .ended:
                // After a busy moment the recognizer may say the finger never moved: where it went up is what counts.
                let way = touch.map { $0.phase == .ended ? $0.location(in: page).x - from.x : x } ?? x
                nav.letGo(abs(way) > abs(x) ? way : x, speed: speed)
            case .cancelled, .failed: nav.letGo(0, speed: 0)     // a call came in, say: back to where it was
            default: break
            }
        }

        func gestureRecognizerShouldBegin(_ g: UIGestureRecognizer) -> Bool {
            let v = pan.velocity(in: page), ok = abs(v.x) > abs(v.y) * 1.3
            #if DEBUG
            NSLog("HLFinger begin v %.0f,%.0f x %.0f %@", v.x, v.y, pan.translation(in: page).x, ok ? "yes" : "no")
            #endif
            if ok, let touch { DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { [weak self] in self?.missed(touch) } }
            return ok
        }
        /// A phone that was busy for a moment (just after opening, say) hands over a quick swipe in one piece, with the
        /// finger already up again. Then the recognizer never says that it began, and the swipe would be lost.
        private func missed(_ t: UITouch) {
            guard t === touch, !told, t.phase == .ended else { return }
            told = true
            let x = t.location(in: page).x - from.x, took = max(0.05, t.timestamp - since)
            #if DEBUG
            NSLog("HLFinger missed x %.0f in %.2f s", x, took)
            #endif
            nav.flick(from, x, speed: x / took)
        }
        /// Scrolling waits the few points it takes to see which way the finger goes.
        func gestureRecognizer(_ g: UIGestureRecognizer, shouldBeRequiredToFailBy other: UIGestureRecognizer) -> Bool {
            other === (g.view as? UIScrollView)?.panGestureRecognizer
        }
        /// The reminder switch has its own sideways drag.
        func gestureRecognizer(_ g: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
            var v = touch.view
            while let x = v, x !== g.view { if x is UIControl { return false }; v = x.superview }
            (self.touch, from, since, told) = (touch, touch.location(in: page), touch.timestamp, false)
            #if DEBUG
            NSLog("HLFinger touch at %.0f,%.0f", from.x, from.y)
            // For the simulator checks only: "-HLBusy 0.6" keeps the phone busy that long as soon as a finger comes down.
            let busy = UserDefaults.standard.double(forKey: "HLBusy")
            if busy > 0 { Thread.sleep(forTimeInterval: busy) }
            #endif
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
/// Core Animation moves it, outside the app: however busy the app is at that moment (it is just getting going),
/// the logo can't stop or skip.
struct Opening: UIViewRepresentable {
    let school: SchoolInfo
    let launch: Bool        // it takes over from the phone's launch screen (not from the school list)
    let p: CGFloat          // 0 = the whole screen, 1 = in its tile (it springs there by itself)
    let tile: CGRect        // the logo's tile, on the screen
    let logo: CGFloat       // how wide the logo is in it

    func makeUIView(context: Context) -> Cover { Cover(school, launch: launch) }
    func updateUIView(_ v: Cover, context: Context) { v.show(p, tile, logo) }

    final class Cover: UIView {
        private var big = CGSize(width: 250, height: 434.0 / 3)
        private static let p3 = CGColorSpace(name: CGColorSpace.displayP3)!
        /// For the simulator pictures only: "-HLSlow 8" makes the opening take eight times as long.
        static var slow: Double {
            #if DEBUG
            return max(1, UserDefaults.standard.double(forKey: "HLSlow"))
            #else
            return 1
            #endif
        }
        private let green = CALayer(), bird = CALayer(), bright = CALayer()
        private let after: CGColor
        private var before: CGColor
        private var p: CGFloat = 0, tile = CGRect.zero, logo: CGFloat = 250, moving = false

        init(_ school: SchoolInfo, launch fromLaunch: Bool) {
            let color = UIColor(rgb: school.main).cgColor
            after = color.converted(to: Self.p3, intent: .defaultIntent, options: nil) ?? color
            before = after
            super.init(frame: .zero)
            let launch = UIImage(named: "LaunchLogo"), picture = school.isFirst ? launch?.cgImage : Logos.saved(school)?.cgImage
            if let launch { big = launch.size }      // the launch screen's own logo, to the pixel, so the first frame matches
            bird.contents = picture
            bird.bounds.size = big
            bird.minificationFilter = .trilinear
            // Since iOS 18 the phone shows the launch picture too bright: it takes our colors for Display P3 ones.
            // The app starts out just as bright and gets to the real green while the logo moves, so nothing jumps.
            if #available(iOS 18, *), school.isFirst, fromLaunch {
                before = CGColor(colorSpace: Self.p3, components: [0x29 / 255, 0x61 / 255, 0x0B / 255, 1]) ?? after
                bright.contents = picture?.copy(colorSpace: Self.p3)
                bright.frame = bird.bounds
                bright.minificationFilter = .trilinear
                bird.addSublayer(bright)
            }
            green.cornerCurve = .continuous
            layer.addSublayer(green)
            layer.addSublayer(bird)
            accessibilityElementsHidden = true      // and it keeps taps off what's still hidden behind it
        }
        required init?(coder: NSCoder) { nil }

        func show(_ p: CGFloat, _ tile: CGRect, _ logo: CGFloat) {
            guard !moving else { return }
            let go = p == 1 && self.p == 0 && window != nil && bounds.width > 0
            (self.p, self.tile, self.logo) = (p, tile, logo)
            guard go else { return place() }
            moving = true
            layer.speed = Float(1 / Self.slow)
            let was = (green.bounds, green.position, green.cornerRadius, bird.position, bird.transform)
            place()
            spring(green, "bounds", from: was.0)
            spring(green, "position", from: was.1)
            spring(green, "cornerRadius", from: was.2)
            spring(green, "backgroundColor", from: before)
            spring(bird, "position", from: was.3)
            spring(bird, "transform", from: NSValue(caTransform3D: was.4))
            spring(bright, "opacity", from: 1)
        }

        override func layoutSubviews() {
            super.layoutSubviews()
            if !moving { place() }
        }

        private func place() {
            let t = convert(tile, from: nil), W = bounds.width, H = bounds.height, p = self.p
            func mix(_ a: CGFloat, _ b: CGFloat) -> CGFloat { a + (b - a) * p }
            CATransaction.begin()
            CATransaction.setDisableActions(true)
            green.frame = CGRect(x: mix(0, t.minX), y: mix(0, t.minY), width: mix(W, t.width), height: mix(H, t.height))
            green.cornerRadius = 26 * p
            green.backgroundColor = p == 0 ? before : after
            bird.position = CGPoint(x: mix(W / 2, t.midX), y: mix(H / 2, t.midY))
            let k = mix(1, logo / big.width)
            bird.transform = CATransform3DMakeScale(k, k, 1)
            bright.opacity = p == 0 ? 1 : 0
            CATransaction.commit()
        }

        /// The same spring as the tiles that come up around it.
        private func spring(_ l: CALayer, _ key: String, from: Any) {
            let a = CASpringAnimation(keyPath: key)
            a.mass = 1; a.stiffness = 74; a.damping = 17.2
            a.fromValue = from
            a.toValue = l.value(forKeyPath: key)
            a.duration = 1.25
            l.add(a, forKey: key)
        }
    }
}

/// The other tiles come up while the logo lands, the nearest ones first. lag: 0 near the logo, 1 at the bottom.
struct Arrive: ViewModifier, Animatable {
    var p: CGFloat
    let lag: CGFloat
    var animatableData: CGFloat { get { p } set { p = newValue } }
    func body(content: Content) -> some View {
        let u = p >= 1 ? 1 : ease((clamp(p) - 0.1 - 0.34 * lag) / 0.4)
        // Never quite zero: tiles that are only just there are already drawn when the logo starts to move.
        return content.opacity(max(0.015, Double(u))).offset(y: (1 - u) * 16)
    }
}
