// The app, laid out like the website: the date and the logo, then the menu in color tiles, and a bar at the bottom
// with Day, Week, Month and Settings. Lunch is the big green one; in the week and the month that same tile holds the chosen day.
// Nav.swift has the swipes and how things move.
import SwiftUI
import UIKit

struct ContentView: View {
    @EnvironmentObject var m: AppModel
    @StateObject private var nav = Nav()
    @Environment(\.accessibilityReduceMotion) private var calm
    @State private var open: CGFloat = 0          // the opening: 0 = all green, 1 = the logo is in its tile
    @State private var covered = true
    @State private var started = false
    @State private var logoFrame: CGRect = .zero
    @State private var seen = Seen()
    @State private var launch = true              // the opening that comes right after the phone's launch screen
    @State private var growing: SchoolInfo?       // picked in the school list: its tile is filling the screen
    @State private var from: Spot?
    @State private var grown: CGFloat = 0

    /// What was last put on screen (changing it draws nothing).
    private final class Seen { var key = "", school = "", round = 0, logo = CGRect.zero }

    var body: some View {
        GeometryReader { g in
            let width = max(280, min(g.size.width, 480) - 32), half = (width - 10) / 2
            ScrollViewReader { proxy in
                ScrollView {
                    // Another school: everything is drawn again in its colors.
                    ZStack(alignment: .top) {
                        page(width, half).id(m.school.look)
                            .transition(.asymmetric(insertion: .opacity.animation(.easeOut(duration: 0.26)), removal: .opacity.animation(.easeOut(duration: 0.12))))
                    }
                        .frame(width: width)
                        .padding(.top, 8)
                        .padding(.bottom, 24)
                        .frame(maxWidth: .infinity)
                        .contentShape(Rectangle())
                        .background(Swipes(nav: nav))
                        .coordinateSpace(name: "page")
                        .id("top")
                }
                .refreshable { await m.pull() }
                .safeAreaInset(edge: .bottom, spacing: 0) { TabBar(below: g.safeAreaInsets.bottom).modifier(Arrive(p: open, lag: 1)) }
                .overlay(alignment: .top) {
                    if m.offline {
                        Text("Couldn't check. These are your saved menus.").font(.hl(15, .bold)).foregroundColor(Theme.ink).multilineTextAlignment(.center)
                            .padding(.horizontal, 18).padding(.vertical, 13)
                            .background(Theme.card, in: Capsule()).shadow(color: .black.opacity(0.28), radius: 6, y: 2)
                            .padding(.top, 10).padding(.horizontal, 16)
                            .transition(.move(edge: .top).combined(with: .opacity))
                    }
                }
                .animation(calm ? nil : .easeOut(duration: 0.22), value: m.offline)
                .onChange(of: nav.toTop) { _ in withAnimation(calm ? nil : .easeOut(duration: 0.3)) { proxy.scrollTo("top", anchor: .top) } }
                .task { await stage(proxy) }
            }
            // Typing the reminder's time leaves the page and its bar where they are. (The school list does make room.)
            .ignoresSafeArea(.keyboard, edges: .bottom)
            .onAppear { nav.width = width }
            .accessibilityHidden(m.picking)
            .overlay {
                if m.picking {
                    PickerView(mine: m.mine, hidden: growing?.id, done: choose) { withAnimation(calm ? nil : .easeOut(duration: 0.2)) { m.picking = false } }
                        .transition(.opacity)
                }
            }
            .overlay { if let growing { Grow(school: growing, from: from, p: grown) } }
            .overlay { if covered { Opening(school: m.school, launch: launch, p: open, tile: logoFrame, logo: logoWidth(half)).ignoresSafeArea().accessibilityHidden(true) } }
        }
        // A solid band behind the status bar, so the clock and battery never sit on top of scrolled content.
        .safeAreaInset(edge: .top, spacing: 0) { Color.clear.frame(height: 0).background(Theme.bg.opacity(covered || growing != nil ? 0 : 1)) }
        .background(Theme.bg.ignoresSafeArea())
        .environmentObject(nav)
        .dynamicTypeSize(...DynamicTypeSize.xxLarge)
        .tint(Theme.greenLine)
        .onPreferenceChange(LogoFrame.self) { if $0 == .zero { return }; seen.logo = $0; if covered { logoFrame = $0 } }   // Settings has no logo
        .onReceive(m.$menu.combineLatest(m.$now).receive(on: DispatchQueue.main)) { menu, now in
            guard let menu else { return }
            // A new day (or 2 PM) starts over on the day shown first; a fresh copy of the menu doesn't.
            // So does a school opened from the list; a tap on one in the bar keeps the day and the week or month.
            let pick = menu.pick(now).day, key = School.key(pick) + School.key(now.day), same = m.school.id == seen.school || seen.school.isEmpty
            nav.use(menu, pick: pick, reset: m.round != seen.round || (same && key != seen.key))
            (seen.key, seen.school, seen.round) = (key, m.school.id, m.round)
        }
        .task { await opening() }
    }

    private func page(_ width: CGFloat, _ half: CGFloat) -> some View {
        VStack(spacing: 10) {
            if nav.screen == .settings {
                SettingsTiles(swap: swap).transition(.tiles)
            } else {
                VStack(spacing: 10) {
                    HStack(spacing: 10) {
                        DateTile(width: half).modifier(Arrive(p: open, lag: 0))
                        LogoTile(width: logoWidth(half))
                            .background(GeometryReader { Color.clear.preference(key: LogoFrame.self, value: $0.frame(in: .global)) })
                            .opacity(covered ? 0 : 1)
                    }
                    if m.mine.count > 1 { SchoolBar(swap: swap).modifier(Arrive(p: open, lag: 0.2)) }
                    if let menu = m.menu {
                        MenuTiles(menu: menu, screen: nav.screen, shown: nav.shown, width: width, open: open)
                    } else {
                        Waiting().modifier(Arrive(p: open, lag: 0.3))
                    }
                }
                .transition(.tiles)
            }
        }
    }

    private func logoWidth(_ half: CGFloat) -> CGFloat { min(152, half * 0.89) }

    /// The green opening screen waits for the menu (a moment, the first time), then the logo shrinks into its tile.
    private func opening() async {
        guard !started else { return }
        started = true
        nav.calm = calm
        let t = Date()
        while m.menu == nil && !m.loadFailed && !m.picking && Date().timeIntervalSince(t) < (m.ready ? 3 : 6) { try? await Task.sleep(nanoseconds: 80_000_000) }
        #if DEBUG
        // For the simulator pictures: "-HLOpenAt 0.4" holds the opening there.
        if let at = UserDefaults.standard.string(forKey: "HLOpenAt").flatMap(Double.init) { open = at; return }
        #endif
        // A new family, and several schools: the list, once the green has faded.
        if m.picking {
            open = 1; m.opening = false
            if calm { covered = false } else { withAnimation(.easeOut(duration: 0.32)) { covered = false } }
            return
        }
        if calm || staged("HLStill") { open = 1; return landed() }
        // The phone is still fading its own launch picture out on top of this one. Nothing moves until that's
        // over, or there would be two logos for a moment.
        while UIApplication.shared.applicationState != .active && Date().timeIntervalSince(t) < 4 { try? await Task.sleep(nanoseconds: 50_000_000) }
        try? await Task.sleep(nanoseconds: 600_000_000)
        await shrink()
    }
    private func shrink() async {
        let slow = Opening.Cover.slow
        withAnimation(.interpolatingSpring(mass: 1, stiffness: 74, damping: 17.2).speed(1 / slow)) { open = 1 }
        try? await Task.sleep(nanoseconds: UInt64(1_250_000_000 * slow))
        landed()
    }
    private func landed() { covered = false; m.opening = false }

    /// Another of this family's schools: the same day and view, in that school's colors.
    private func swap(_ s: SchoolInfo) {
        nav.finish()
        withAnimation(calm ? nil : .easeOut(duration: 0.26)) { m.use(s) }
        UIAccessibility.post(notification: .announcement, argument: s.name)
    }

    /// The schools with a check are the ones in this family's app. A new one opens the way the app does.
    private func choose(_ ids: [String], _ spot: Spot?) {
        guard growing == nil, let next = m.schools.first(where: { $0.id == ids.first }) else { return }
        if !m.mine.isEmpty, ids.contains(m.school.id) {
            let changed = ids != m.mine.map(\.id)
            if changed { m.keep(ids); nav.scrollUp() }
            withAnimation(calm ? nil : .easeOut(duration: 0.2)) { m.picking = false }
            return
        }
        from = spot; grown = 0; growing = next
        Task {
            if !calm {
                try? await Task.sleep(nanoseconds: 20_000_000)      // drawn in its place first, then it grows
                withAnimation(.timingCurve(0.3, 0.7, 0.2, 1, duration: 0.42)) { grown = 1 }
                try? await Task.sleep(nanoseconds: 460_000_000)
            }
            m.opening = !calm
            m.keep(ids)
            m.use(next, startOver: true)
            nav.openMenu()
            launch = false; open = calm ? 1 : 0; covered = !calm; logoFrame = seen.logo
            m.picking = false; growing = nil
            nav.scrollUp()
            guard !calm else { return }
            let t = Date()
            while m.menu == nil && !m.loadFailed && Date().timeIntervalSince(t) < 3 { try? await Task.sleep(nanoseconds: 80_000_000) }
            try? await Task.sleep(nanoseconds: 420_000_000)
            await shrink()
        }
    }

    private func staged(_ key: String) -> Bool {
        #if DEBUG
        return UserDefaults.standard.bool(forKey: key)
        #else
        return false
        #endif
    }

    /// For the simulator pictures only (never in the released app): "-HLScreen week" and "-HLScrollTo bottom".
    private func stage(_ proxy: ScrollViewProxy) async {
        #if DEBUG
        let d = UserDefaults.standard
        guard d.string(forKey: "HLScreen") != nil || d.string(forKey: "HLScrollTo") != nil else { return }
        for _ in 0..<60 where m.menu == nil { try? await Task.sleep(nanoseconds: 250_000_000) }
        // "-HLDelay 1.2": switch that long after the menu is there, even in the middle of the opening.
        let wait = d.object(forKey: "HLDelay") == nil ? 2.5 : d.double(forKey: "HLDelay")
        try? await Task.sleep(nanoseconds: UInt64(wait * 1e9))
        if let s = d.string(forKey: "HLScreen").flatMap(Nav.Screen.init), s != .day { nav.show(s) }
        if let id = d.string(forKey: "HLScrollTo") { proxy.scrollTo(id, anchor: .bottom) }
        #endif
    }
}

private struct LogoFrame: PreferenceKey {
    static let defaultValue: CGRect = .zero
    static func reduce(value: inout CGRect, nextValue: () -> CGRect) { let n = nextValue(); if n != .zero { value = n } }
}

// MARK: - Shared pieces

extension Font {
    /// How much bigger to draw for the phone's text size setting, up to a point so the tiles still fit.
    static var more: CGFloat { min(1.2, UIFontMetrics.default.scaledValue(for: 100) / 100) }
    static func hl(_ size: CGFloat, _ weight: Font.Weight = .regular) -> Font { .system(size: size * more, weight: weight) }
}

extension View {
    func tile(_ color: Color = Theme.card, h: CGFloat = 16, v: CGFloat = 14, minHeight: CGFloat? = nil, alignment: Alignment = .topLeading) -> some View {
        let shape = RoundedRectangle(cornerRadius: 26, style: .continuous)
        return padding(.horizontal, h).padding(.vertical, v)
            .frame(maxWidth: .infinity, minHeight: minHeight, alignment: alignment)
            .background(color)
            .clipShape(shape)
            .contentShape(shape)
    }
}

extension AnyTransition {
    /// Tiles that belong to one of Day, Week, Month, Settings: out quickly, in a moment later.
    static var tiles: AnyTransition {
        .asymmetric(insertion: .opacity.combined(with: .offset(y: 18)).animation(.easeOut(duration: 0.34).delay(0.08)),
                    removal: .opacity.animation(.easeOut(duration: 0.14)))
    }
}

/// Long names may break after a slash ("Teriyaki/Rice").
private func breakable(_ s: String) -> String { s.replacingOccurrences(of: "/", with: "/\u{200B}") }

/// A dish's name: heavy, with its lines close together (Text can't do that before iOS 26).
struct Name: UIViewRepresentable {
    let text: String
    let size: CGFloat
    let color: Color
    var weight: UIFont.Weight = .heavy

    static func words(_ text: String, _ size: CGFloat, _ weight: UIFont.Weight = .heavy) -> NSAttributedString {
        let p = NSMutableParagraphStyle()
        p.lineHeightMultiple = 0.86
        p.lineBreakMode = .byWordWrapping
        return NSAttributedString(string: breakable(text), attributes: [.font: UIFont.systemFont(ofSize: size * Font.more, weight: weight), .kern: -0.018 * size, .paragraphStyle: p])
    }
    static func height(_ text: String, _ size: CGFloat, width: CGFloat) -> CGFloat {
        ceil(words(text, size).boundingRect(with: CGSize(width: width, height: .greatestFiniteMagnitude), options: [.usesLineFragmentOrigin, .usesFontLeading], context: nil).height)
    }

    func makeUIView(context: Context) -> UILabel {
        let l = UILabel()
        l.numberOfLines = 0
        l.setContentHuggingPriority(.required, for: .vertical)
        l.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        return l
    }
    func updateUIView(_ l: UILabel, context: Context) {
        l.attributedText = Self.words(text, size, weight)
        l.textColor = UIColor(color)
        l.accessibilityLabel = text
    }
    func sizeThatFits(_ proposal: ProposedViewSize, uiView l: UILabel, context: Context) -> CGSize? {
        let w = proposal.width ?? .greatestFiniteMagnitude
        let s = l.sizeThatFits(CGSize(width: w, height: .greatestFiniteMagnitude))
        return CGSize(width: min(w, ceil(s.width)), height: ceil(s.height))
    }
}

/// The one meal to name for a day in the week and the month.
struct Lead {
    let main: String
    let sides: [String]
    let off: Bool
}

extension AppModel {
    func shows(_ id: MealID) -> Bool { school.meals.contains(id) && (show[id] ?? true) }

    /// The meals that are turned on and served, the main one first: lunch, or the next one when lunch is turned off.
    func shown(_ menu: LunchMenu, _ d: Date) -> [MealID] {
        [MealID.lunch, .breakfast, .brk].filter { shows($0) && ($0 != .brk || menu.serving(.brk, d) != nil) }
    }
    /// That main one; or why there's no school.
    func lead(_ menu: LunchMenu, _ d: Date) -> Lead {
        guard menu.isSchoolDay(d) else { return Lead(main: menu.offText(d), sides: [], off: true) }
        let id = shown(menu, d).first ?? .lunch
        let s = menu.serving(id, d)
        if let food = s?.main { return Lead(main: food, sides: s?.sides ?? [], off: false) }
        return Lead(main: LunchMenu.whyNot(s), sides: [], off: false)
    }
    /// A lunch to pick School or Home for.
    func lunchReal(_ menu: LunchMenu, _ d: Date) -> Bool {
        shows(.lunch) && menu.isSchoolDay(d) && menu.serving(.lunch, d)?.isReal == true
    }
    func place(_ menu: LunchMenu, _ d: Date) -> String? { lunchReal(menu, d) ? planFor(d) : nil }
    func says(_ menu: LunchMenu, _ d: Date) -> String {
        let p = place(menu, d)
        return School.longLabel(d) + (p == "school" ? ", School lunch" : p == "home" ? ", Home lunch" : "")
    }
}

private func week(of d: Date) -> [Date] { let mon = School.monday(d); return (0..<5).map { School.add(mon, $0) } }
private func d3(_ d: Date) -> String { String(School.dow[School.weekday(d)].prefix(3)) }
private func date(_ d: Date) -> String { "\(School.mon[School.month(d) - 1]) \(School.dayOfMonth(d))" }

// MARK: - The date, the logo, and the bar at the bottom

struct DateTile: View {
    @EnvironmentObject var m: AppModel
    @EnvironmentObject var nav: Nav
    let width: CGFloat
    @State private var nudge: CGFloat = 0
    @State private var away = false         // nav.away, a moment later: so it moves on its own, not with the words

    private func titles(_ d: Date) -> (String, String) {
        let month = School.monLong[School.month(d) - 1]
        switch nav.menuScreen {
        case .month:
            return (month, School.key(d).prefix(4).description)
        case .week:
            let a = week(of: d), n = Int((Double(School.days(from: School.monday(m.now.day), to: a[0])) / 7).rounded())
            let title = n == 0 ? "This week" : n == 1 ? "Next week" : n == -1 ? "Last week" : School.monLong[School.month(a[0]) - 1]
            return (title, date(a[0]) + " to " + (School.month(a[0]) == School.month(a[4]) ? "\(School.dayOfMonth(a[4]))" : date(a[4])))
        default:
            // Past the last menu there's no one day to name.
            if d == nav.last, let menu = m.menu, menu.serving(.lunch, d) == nil, menu.serving(.breakfast, d) == nil {
                return (month, School.key(d).prefix(4).description)
            }
            let near = d == m.now.day ? "Today, " : d == School.add(m.now.day, 1) ? "Tomorrow, " : ""
            return (School.dow[School.weekday(d)], near + date(d))
        }
    }

    var body: some View {
        let more = Font.more
        ZStack(alignment: .topLeading) {
            Slide(by: { let t = titles($0); return t.0 + t.1 }) { pane in
                let t = titles(pane.day)
                VStack(alignment: .leading, spacing: -1) {
                    Text(t.0).font(.hl(27, .heavy)).tracking(-0.7).foregroundColor(Theme.ink).minimumScaleFactor(0.65)
                        .line(pane, 0, width: width, way: .date)
                    Text(t.1).font(.hl(14.5)).foregroundColor(Theme.muted).minimumScaleFactor(0.8)
                        .line(pane, 1, width: width, way: .date)
                }
                .lineLimit(1)
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .accessibilityElement(children: .combine)
            .accessibilityAddTraits(.isHeader)
            .accessibilityAdjustableAction { nav.advance($0 == .increment ? 1 : -1) }
            .padding(.top, 11)
            .offset(y: nav.arrows || away ? 0 : 18 * more)

            HStack(spacing: 0) { arrow(-1); arrow(1) }
                .padding(.horizontal, -8)
                .frame(height: 45 * more)
                .frame(maxHeight: .infinity, alignment: .bottom)
                .opacity(nav.arrows ? 1 : 0)
                .allowsHitTesting(nav.arrows)
                .accessibilityHidden(!nav.arrows)
            back
        }
        .padding(.horizontal, 14)
        .frame(width: width, height: 106 * more)
        .background(Theme.card)
        .clipShape(RoundedRectangle(cornerRadius: 26, style: .continuous))
        .contentShape(Rectangle())
        .onTapGesture { if nav.tapOK { nav.arrows(!nav.arrows) } }
        .onChange(of: nav.arrows) { on in if on && !nav.calm { hint() } }
        .onAppear { away = nav.away }
        .onChange(of: nav.away) { on in withAnimation(nav.calm ? nil : .timingCurve(0.2, 0.9, 0.25, 1, duration: 0.28)) { away = on } }
    }

    /// Away from today: the way back, under the date, in today's green. It's named after the day it goes to: Today, or the next
    /// school day in the afternoon and on days off. With the arrows out it's just the word, between them.
    private var back: some View {
        let more = Font.more
        let name = nav.home == m.now.day ? "Today" : nav.home == School.add(m.now.day, 1) ? "Tomorrow" : date(nav.home)
        return Button { if nav.tapOK { nav.goBack() } } label: {
            HStack(spacing: 5) {
                if !nav.arrows { GlyphView(.again, size: 17, weight: 2.6).transition(.opacity) }
                Text(name).font(.hl(15, .bold)).lineLimit(1).minimumScaleFactor(0.75)
            }
            .foregroundColor(.adaptive(m.school.main, m.school.light))
            .padding(.bottom, 4)
            .frame(minWidth: 44)
            .frame(height: 45 * more)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Back to \(name)")
        .padding(.horizontal, nav.arrows ? 20 * more : 0)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: nav.arrows ? .bottom : .bottomLeading)
        .opacity(away ? 1 : 0)
        .allowsHitTesting(away)
        .accessibilityHidden(!away)
    }

    private func arrow(_ n: Int) -> some View {
        let stop = nav.step(nav.shown, n) == nav.shown
        let label = (n < 0 ? "Previous " : "Next ") + nav.menuScreen.rawValue
        return Button { if nav.tapOK { nav.arrows(true); nav.advance(n) } } label: {
            GlyphView(n < 0 ? .back : .forward, size: 28, weight: 2.6)
                .foregroundColor(Theme.ink)
                .offset(x: nudge * CGFloat(n))
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: n < 0 ? .leading : .trailing)
                .padding(.bottom, 4)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(stop)
        .opacity(stop ? 0.28 : 1)
        .accessibilityLabel(label)
    }

    /// The arrows lean outward twice, to show which way they go.
    private func hint() {
        Task {
            try? await Task.sleep(nanoseconds: 160_000_000)
            for _ in 0..<2 {
                withAnimation(.easeInOut(duration: 0.2)) { nudge = 5 }
                try? await Task.sleep(nanoseconds: 210_000_000)
                withAnimation(.easeInOut(duration: 0.2)) { nudge = 0 }
                try? await Task.sleep(nanoseconds: 210_000_000)
            }
        }
    }
}

struct LogoTile: View {
    @EnvironmentObject var m: AppModel
    @EnvironmentObject var nav: Nav
    let width: CGFloat
    var body: some View {
        Button { if nav.tapOK { nav.goHome() } } label: {
            SchoolLogo(school: m.school).frame(width: width)
                .frame(maxWidth: .infinity)
                .frame(height: 106 * Font.more)
                .background(Theme.green)
                .clipShape(RoundedRectangle(cornerRadius: 26, style: .continuous))
        }
        .buttonStyle(.plain)
        .accessibilityLabel("\(m.school.name). Go to today's menu")
    }
}

/// The bar at the bottom: Day, Week, Month, Settings. The chosen one's background glides along.
struct TabBar: View {
    @EnvironmentObject var m: AppModel      // another school, another color
    @EnvironmentObject var nav: Nav
    let below: CGFloat       // the phone's own space under the page (none with a home button)

    var body: some View {
        let all = Nav.Screen.allCases, n = CGFloat(all.firstIndex(of: nav.screen) ?? 0)
        HStack(spacing: 0) {
            ForEach(all, id: \.self) { s in
                let on = s == nav.screen
                Button { if nav.tapOK { nav.show(s) } } label: {
                    VStack(spacing: 2) {
                        GlyphView(icon(s), size: 25).foregroundColor(on ? .adaptive(m.school.main, m.school.light) : Theme.muted)
                        Text(s.rawValue.capitalized).font(.hl(11, .bold)).foregroundColor(on ? Theme.ink : Theme.muted).lineLimit(1).minimumScaleFactor(0.8)
                    }
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityAddTraits(on ? .isSelected : [])
            }
        }
        .background(GeometryReader { g in
            Capsule().fill(Theme.on)
                .frame(width: g.size.width / CGFloat(all.count))
                .offset(x: n * g.size.width / CGFloat(all.count))
        })
        .padding(4)
        .frame(maxWidth: 368)
        .frame(height: 62 * Font.more)
        .background {
            Capsule().fill(Theme.bar).shadow(color: .black.opacity(0.14), radius: 13, y: 6)
                .overlay(Capsule().strokeBorder(Theme.ink.opacity(0.1), lineWidth: 0.5))
        }
        .accessibilityElement(children: .contain)
        .padding(.horizontal, 21)
        .padding(.top, 22)
        .padding(.bottom, below > 13 ? -13 : 12)
        .frame(maxWidth: .infinity)
        // The page fades out behind it.
        .background {
            LinearGradient(colors: [Theme.bg.opacity(0), Theme.bg], startPoint: .top, endPoint: UnitPoint(x: 0.5, y: 0.7))
                .ignoresSafeArea(edges: .bottom).allowsHitTesting(false)
        }
    }

    private func icon(_ s: Nav.Screen) -> Glyph {
        switch s {
        case .day: return .day
        case .week: return .week
        case .month: return .month
        case .settings: return .settings
        }
    }
}

/// The Settings screen: this family's schools, and how the app works for them.
struct SettingsTiles: View {
    let swap: (SchoolInfo) -> Void
    var body: some View {
        VStack(spacing: 10) {
            Text("Settings").font(.hl(36, .black)).tracking(-1.2).foregroundColor(Theme.ink)
                .accessibilityAddTraits(.isHeader)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, 2).padding(.top, 8)
            SchoolsTile(swap: swap)
            MealsTile()
            ReminderTile()
            CalendarTile()
            Link("Privacy", destination: URL(string: "https://bigskylunch.com/privacy/")!)
                .font(.hl(13)).foregroundColor(Theme.muted).padding(.vertical, 6).id("bottom")
        }
    }
}

/// Before there's a menu: loading, or no connection.
struct Waiting: View {
    @EnvironmentObject var m: AppModel
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            if m.loadFailed && !m.loading {
                Name(text: "Couldn't load the menu", size: 33, color: Theme.ink)
                Text("Check your connection and try again.").font(.hl(16)).foregroundColor(Theme.muted)
                Button { Task { await m.refresh() } } label: { QuietLabel("Try again", color: Theme.gold, ink: Theme.onGold) }
                    .buttonStyle(.plain).padding(.top, 8)
            } else {
                ProgressView("Loading the menu…").frame(maxWidth: .infinity)
            }
        }
        .tile(minHeight: 458, alignment: .leading)
    }
}

// MARK: - The menu

struct MenuTiles: View {
    @EnvironmentObject var m: AppModel
    @EnvironmentObject var nav: Nav
    let menu: LunchMenu
    // Handed in rather than read from nav here, so a switch while the opening is still settling can't be missed.
    let screen: Nav.Screen
    let shown: Date
    let width: CGFloat
    let open: CGFloat

    /// Breakfast and break, as far as they're turned on and served.
    private func smalls(_ d: Date) -> [MealID] {
        guard menu.isSchoolDay(d) else { return [] }
        return [MealID.breakfast, .brk].filter { m.shows($0) && ($0 != .brk || menu.serving(.brk, d) != nil) }
    }

    /// In the month: what else there is on the chosen day, under its lunch.
    private func others(_ d: Date) -> [MealID] {
        guard screen == .month, menu.isSchoolDay(d) else { return [] }
        return m.shown(menu, d).dropFirst().filter { menu.serving($0, d) != nil }
    }

    var body: some View {
        let d = shown, school = menu.isSchoolDay(d), small = smalls(d), rest = others(d)
        let at = max(0, min(4, School.weekday(d) - 1))
        let hub = screen != .day || !school || m.shows(.lunch)
        let layout = "\(school)\(small.count)\(rest.count)\(hub)\(screen == .week ? at : 9)"
        VStack(spacing: 10) {
            if screen == .day && !small.isEmpty {
                SmallTiles(menu: menu, meals: small, width: width)
                    .modifier(Arrive(p: open, lag: 0.3)).transition(.tiles)
            }
            if screen == .month { MonthTile(menu: menu, width: width).transition(.tiles) }
            if screen == .week {
                ForEach(Array(0..<at), id: \.self) { WeekRow(menu: menu, at: $0, width: width).transition(.tiles) }
            }
            if hub {
                Hub(menu: menu, at: at, width: width).modifier(Arrive(p: open, lag: 0.55)).zIndex(1).transition(.tiles)
            }
            if !rest.isEmpty { SmallTiles(menu: menu, meals: rest, width: width, opens: true).transition(.tiles) }
            if screen == .week {
                ForEach(Array((at + 1)..<5), id: \.self) { WeekRow(menu: menu, at: $0, width: width).transition(.tiles) }
            }
            if screen == .day {
                VStack(spacing: 10) {
                    if !m.hintDone && m.likes.isEmpty { HintTile() }
                    GlanceTile(menu: menu, width: width)
                }
                .modifier(Arrive(p: open, lag: 1)).transition(.tiles)
            }
        }
        .animation(nav.calm ? nil : .interpolatingSpring(mass: 1, stiffness: 150, damping: 24), value: layout)
    }
}

struct MealLabel: View {
    let meal: MealID
    var body: some View {
        HStack(spacing: 7) {
            GlyphView(.meal(meal), size: meal == .lunch ? 22 : 21)
                .padding(.leading, meal == .lunch ? -4 : meal == .brk ? -3 : -1)
            Text(meal.short).font(.hl(16, .bold)).lineLimit(1).minimumScaleFactor(0.8)
        }
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isHeader)
    }
}

/// What a meal is when it isn't words: a picture of the school's box, or why there's nothing.
struct NoFood: View {
    let meal: MealID
    let day: Date
    let serving: Serving?
    let size: CGFloat
    let color: Color
    var body: some View {
        if let p = serving?.picture {
            PictureView(picture: p, alt: "\(meal.long) for \(School.longLabel(day)), from the school's menu", color: color)
        } else {
            VStack(alignment: .leading, spacing: 6) {
                Text(LunchMenu.whyNot(serving)).font(.hl(size, .bold))
                if case .unreadable(let src?)? = serving { Link("Open the school's menu", destination: src).font(.hl(14, .bold)).underline() }
            }
            .foregroundColor(color)
        }
    }
}

struct SmallTiles: View {
    @EnvironmentObject var nav: Nav
    let menu: LunchMenu
    let meals: [MealID]
    let width: CGFloat
    var opens = false        // in the month: only as tall as they need, and a tap opens the day

    var body: some View {
        let w = meals.count == 1 ? width : (width - 10) / 2
        HStack(spacing: 10) {
            ForEach(meals) { SmallTile(menu: menu, meal: $0, level: meals.count == 2, width: w, opens: opens) }
        }
        .fixedSize(horizontal: false, vertical: true)
    }
}

struct SmallTile: View {
    @EnvironmentObject var m: AppModel
    @EnvironmentObject var nav: Nav
    let menu: LunchMenu
    let meal: MealID
    let level: Bool
    let width: CGFloat
    let opens: Bool

    /// Breakfast and break start their sides on the same line, whichever name is longer.
    private func nameHeight(_ d: Date) -> CGFloat {
        guard level else { return 0 }
        return [MealID.breakfast, .brk].compactMap { menu.serving($0, d)?.main }.map { Name.height($0, 19.5, width: width - 32) }.max() ?? 0
    }
    /// Break has three sides, so its last two share a line and both tiles stay level.
    private func lines(_ s: Serving) -> [String] {
        let a = s.sides
        return a.count > 2 ? [a[0], a.dropFirst().joined(separator: "\u{00A0}· ")] : a
    }

    var body: some View {
        let gold = meal == .breakfast, ink = gold ? Theme.onGold : Theme.ink, soft = gold ? Theme.onGold : Theme.muted
        Slide { pane in
            let s = menu.serving(meal, pane.day)
            VStack(alignment: .leading, spacing: 0) {
                HStack(spacing: 2) {
                    MealLabel(meal: meal).foregroundColor(ink).opacity(pane.coming ? 0 : 1)
                    Spacer(minLength: 0)
                    if let food = s?.main { Heart(meal: meal, food: food, size: 21, off: soft, on: gold ? ink : Theme.gold, edge: gold ? ink : Theme.heartLine).line(pane, width: width, way: .stay) }
                }
                .frame(height: 26)
                if let s, let food = s.main {
                    Name(text: food, size: 19.5, color: ink)
                        .frame(maxWidth: .infinity, minHeight: nameHeight(pane.day), alignment: .topLeading)
                        .padding(.top, 8)
                        .line(pane, 0, width: width)
                    ForEach(Array(lines(s).enumerated()), id: \.offset) { i, side in
                        Text(breakable(side)).padding(.top, i == 0 ? 4 : 0).line(pane, CGFloat(i + 1), width: width)
                    }
                } else if menu.isSchoolDay(pane.day) {
                    NoFood(meal: meal, day: pane.day, serving: s, size: 16, color: ink).padding(.top, 9).line(pane, 0, width: width)
                }
                if meal == .brk, !m.school.breakNote.isEmpty { Text(m.school.breakNote).line(pane, 3, width: width, way: .stay) }
            }
            .font(.hl(14))
            .foregroundColor(soft)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .frame(maxHeight: .infinity, alignment: .top)
        .tile(gold ? Theme.gold : Theme.card, minHeight: opens ? nil : 164 * Font.more)
        .onTapGesture { if opens && nav.tapOK { nav.show(.day, nav.shown) } }
    }
}

/// The big green tile: today's lunch, or the chosen day in the week and the month.
struct Hub: View {
    @EnvironmentObject var m: AppModel
    @EnvironmentObject var nav: Nav
    let menu: LunchMenu
    let at: Int              // Monday is 0
    let width: CGFloat

    var body: some View {
        let d = nav.shown, green = menu.isSchoolDay(d), shape = RoundedRectangle(cornerRadius: 26, style: .continuous)
        ZStack(alignment: .topLeading) {
            switch nav.menuScreen {
            case .week: RowWords(menu: menu, at: at, width: width, green: green).transition(.opacity)
            case .month: peek(d, green).transition(.opacity)
            default: lunch(d, green).transition(.opacity)
            }
        }
        .frame(maxWidth: .infinity, alignment: .topLeading)
        .background((green ? Theme.green : Theme.card).animation(.easeInOut(duration: 0.25), value: green))
        .clipShape(shape)
        .contentShape(shape)
        .onTapGesture { if nav.tapOK && nav.screen != .day { nav.show(.day, d) } }
        .accessibilityAction(named: "Open this day") { if nav.screen != .day { nav.show(.day, d) } }
    }

    private func off(_ pane: Pane, height: CGFloat, size: CGFloat) -> some View {
        Group {
            if let note = menu.offDay(pane.day).note {
                PictureView(picture: note, alt: "Note from the school's menu", color: Theme.ink)
            } else {
                Name(text: menu.offText(pane.day), size: size, color: Theme.ink)
            }
        }
        .frame(maxWidth: .infinity, minHeight: height, alignment: .leading)
        .line(pane, 0, width: width)
    }

    // Day
    private func lunch(_ d: Date, _ green: Bool) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            Slide { pane in
                if menu.isSchoolDay(pane.day) { food(pane) } else { off(pane, height: 430, size: 33) }
            }
            if m.lunchReal(menu, d) {
                Spacer(minLength: 16)
                PlanSwitch(day: d)
            }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 14)
        .frame(maxWidth: .infinity, minHeight: green ? 284 : 458, alignment: .topLeading)
    }

    private func food(_ pane: Pane) -> some View {
        let s = menu.serving(.lunch, pane.day)
        // Between two school days the word "Lunch" stays where it is.
        let stays = nav.to.map { menu.isSchoolDay($0) && menu.isSchoolDay(nav.day) } ?? true
        return VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 4) {
                if stays { MealLabel(meal: .lunch).opacity(pane.coming ? 0 : 1) } else { MealLabel(meal: .lunch).line(pane, 0, width: width) }
                Spacer(minLength: 0)
                if let food = s?.main { Heart(meal: .lunch, food: food, size: 24, off: .white, on: Theme.gold, edge: Theme.gold).line(pane, width: width, way: .stay) }
            }
            .frame(height: 26)
            if let s, let food = s.main {
                Name(text: food, size: 38, color: .white).frame(maxWidth: .infinity, alignment: .leading).padding(.top, 5).line(pane, 0, width: width)
                ForEach(Array(s.sides.enumerated()), id: \.offset) { i, side in
                    Text(breakable(side)).font(.hl(16.5)).padding(.top, i == 0 ? 6 : 0).line(pane, CGFloat(i + 1), width: width)
                }
            } else {
                NoFood(meal: .lunch, day: pane.day, serving: s, size: 24, color: .white).padding(.top, 8).line(pane, 0, width: width)
            }
            if s?.isReal == true, let salad = m.school.salad[School.weekday(pane.day)] {
                Text(salad).font(.hl(14)).foregroundColor(Theme.salad).padding(.top, 2).line(pane, 4, width: width)
            }
        }
        .foregroundColor(.white)
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    // Month: the chosen day's menu, under the calendar. Tapping it opens the day.
    private func peek(_ d: Date, _ green: Bool) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            Slide { pane in
                if menu.isSchoolDay(pane.day) { summary(pane) } else { off(pane, height: 172, size: 33) }
            }
            if m.lunchReal(menu, d) { PlanSwitch(day: d).padding(.top, 11) }
        }
        .padding(.horizontal, 16)
        .padding(.top, 13)
        .padding(.bottom, 14)
    }

    private func summary(_ pane: Pane) -> some View {
        let d = pane.day, y = m.lead(menu, d)
        return VStack(alignment: .leading, spacing: 0) {
            Text((d == m.now.day ? "Today, " : "") + d3(d) + " " + date(d)).font(.hl(15.5, .bold)).line(pane, 0, width: width)
            Name(text: y.main, size: 27, color: .white).frame(maxWidth: .infinity, alignment: .leading).padding(.top, 5).line(pane, 1, width: width)
            if !y.sides.isEmpty { Text(y.sides.joined(separator: "\u{00A0}· ")).font(.hl(15)).padding(.top, 3).line(pane, 2, width: width) }
        }
        .foregroundColor(.white)
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// One day of the week: the date, the food, and small School and Home buttons.
struct RowWords: View {
    @EnvironmentObject var m: AppModel
    @EnvironmentObject var nav: Nav
    let menu: LunchMenu
    let at: Int
    let width: CGFloat
    let green: Bool

    var body: some View {
        let now = week(of: nav.shown)[at]
        HStack(spacing: 12) {
            Slide(by: { School.key(week(of: $0)[at]) }) { pane in
                let d = week(of: pane.day)[at], y = m.lead(menu, d)
                HStack(spacing: 12) {
                    VStack(alignment: .leading, spacing: -2) {
                        Text(d == m.now.day ? "Today" : d3(d)).font(.hl(13, .medium)).foregroundColor(green ? .white : Theme.muted).fixedSize()
                        Text("\(School.dayOfMonth(d))").font(.hl(27, .heavy)).tracking(-1).foregroundColor(green ? .white : Theme.ink).fixedSize()
                    }
                    .frame(width: 36 * Font.more, alignment: .leading)
                    .line(pane, 0, width: width)
                    VStack(alignment: .leading, spacing: 2) {
                        Name(text: y.main, size: 19.5, color: green ? .white : y.off ? Theme.muted : Theme.ink, weight: y.off ? .medium : .heavy)
                        if !y.sides.isEmpty { Text(y.sides.joined(separator: "\u{00A0}· ")).font(.hl(13.5)).foregroundColor(green ? .white : Theme.muted) }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .line(pane, 1, width: width)
                }
                .frame(minHeight: 84, alignment: .leading)
                .accessibilityElement(children: .combine)
            }
            if m.lunchReal(menu, now) { PlanSwitch(day: now, tiny: true, onGreen: green) }
        }
        .padding(.leading, 16)
        .padding(.trailing, 12)
        .padding(.vertical, 10)
    }
}

struct WeekRow: View {
    @EnvironmentObject var nav: Nav
    let menu: LunchMenu
    let at: Int
    let width: CGFloat
    var body: some View {
        RowWords(menu: menu, at: at, width: width, green: false)
            .tile(h: 0, v: 0)
            .onTapGesture { if nav.tapOK { nav.show(.day, week(of: nav.shown)[at]) } }
            .accessibilityAction(named: "Open this day") { nav.show(.day, week(of: nav.shown)[at]) }
    }
}

struct Heart: View {
    @EnvironmentObject var m: AppModel
    @EnvironmentObject var nav: Nav
    let meal: MealID
    let food: String
    let size: CGFloat
    let off: Color
    let on: Color
    let edge: Color
    @State private var pop: CGFloat = 1

    var body: some View {
        let fav = m.isFav(meal, food)
        Button {
            guard nav.tapOK else { return }
            m.toggleFav(meal, food)
            guard !fav, !nav.calm else { return }
            withAnimation(.easeOut(duration: 0.12)) { pop = 1.2 }
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.13) { withAnimation(.easeOut(duration: 0.17)) { pop = 1 } }
        } label: {
            GlyphView(.heart, size: size, filled: fav, line: fav ? edge : nil)
                .foregroundColor(fav ? on : off)
                .scaleEffect(pop)
                .frame(width: 44, height: 44)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .padding(-9)
        .accessibilityLabel("Favorite: \(food)")
        .accessibilityAddTraits(fav ? .isSelected : [])
    }
}

/// School or Home for one day's lunch. Tapping the chosen one again clears it.
struct PlanSwitch: View {
    @EnvironmentObject var m: AppModel
    @EnvironmentObject var nav: Nav
    let day: Date
    var tiny = false
    var onGreen = true

    var body: some View {
        let v = m.planFor(day)
        HStack(spacing: 0) {
            half("school", "School", .school, v)
            half("home", "Home", .home, v)
        }
        .background(GeometryReader { g in
            if let v {
                RoundedRectangle(cornerRadius: 12, style: .continuous).fill(v == "home" ? Color.white : Theme.gold)
                    .frame(width: g.size.width / 2)
                    .offset(x: v == "home" ? g.size.width / 2 : 0)
                    .transition(.scale(scale: 0.8).combined(with: .opacity))
            }
        })
        .padding(tiny ? 3 : 4)
        .background(onGreen ? Color.black.opacity(0.26) : Theme.tiny, in: RoundedRectangle(cornerRadius: tiny ? 15 : 16, style: .continuous))
        .frame(width: tiny ? 98 : nil)
        .animation(nav.calm ? nil : .interpolatingSpring(mass: 1, stiffness: 260, damping: 26), value: v)
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Lunch on \(School.longLabel(day))")
    }

    private func half(_ value: String, _ title: String, _ glyph: Glyph, _ current: String?) -> some View {
        let on = current == value
        return Button { if nav.tapOK { m.setPlan(day, value) } } label: {
            HStack(spacing: 8) {
                GlyphView(glyph, size: 21).foregroundColor(on ? Theme.onGold : glyph == .school ? Theme.gold : .white)
                if !tiny { Text(title).font(.hl(15, .bold)).foregroundColor(on ? Theme.onGold : .white) }
            }
            .frame(maxWidth: .infinity, minHeight: tiny ? 44 : 42)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(title)
        .accessibilityAddTraits(on ? .isSelected : [])
    }
}

/// A picture of the school's box, drawn in the text color.
struct PictureView: View {
    let picture: Picture
    let alt: String
    let color: Color

    var body: some View {
        if let url = picture.url {
            AsyncImage(url: url) { phase in
                if let image = phase.image {
                    image.resizable().renderingMode(.template).aspectRatio(contentMode: .fit).foregroundColor(color)
                } else if phase.error != nil {
                    Text("See the school's menu").foregroundColor(color)
                } else {
                    ProgressView()
                }
            }
            .frame(maxWidth: min(320, CGFloat(picture.w)))
            .aspectRatio(CGFloat(picture.w / picture.h), contentMode: .fit)
            .accessibilityLabel(alt)
        } else {
            Text("See the school's menu").foregroundColor(color)
        }
    }
}

// MARK: - Week At A Glance and the month

/// One day as a small button, with a cap or a house once School or Home is picked. Today is green.
struct DayCell: View {
    @EnvironmentObject var m: AppModel
    @EnvironmentObject var nav: Nav
    let menu: LunchMenu
    let day: Date
    var month = false

    var body: some View {
        let today = day == m.now.day, on = day == nav.shown, school = menu.isSchoolDay(day), place = m.place(menu, day)
        let ink: Color = today ? .white : on || (month && school) ? Theme.ink : Theme.muted
        let back: Color = today ? Theme.green : month && !school ? .clear : Theme.soft
        Button { if nav.tapOK { nav.go(day) } } label: {
            Group {
                if month {
                    HStack(spacing: 4) {
                        number(18, school)
                        if let place { chip(place, 28, 25, 19) }
                    }
                    .frame(maxWidth: .infinity, minHeight: MonthTile.row)
                } else {
                    VStack(spacing: 0) {
                        Text(d3(day)).font(.hl(12.5, on ? .heavy : .medium))
                        number(18, school)
                        if let place { chip(place, 34, 22, place == "school" ? 22 : 20).padding(.top, 4) }
                        Spacer(minLength: 0)
                    }
                    .padding(.top, 4)
                    .frame(maxWidth: .infinity)
                    .frame(height: 72 * Font.more)
                }
            }
            .foregroundColor(ink)
            .background(back, in: RoundedRectangle(cornerRadius: month ? 15 : 16, style: .continuous))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(day < nav.first || day > nav.last)
        .accessibilityLabel(m.says(menu, day) + (today ? ", today" : ""))
        .accessibilityAddTraits(on ? .isSelected : [])
    }

    private func number(_ size: CGFloat, _ school: Bool) -> some View {
        Text("\(School.dayOfMonth(day))").font(.hl(size, school ? .heavy : .medium)).lineLimit(1).minimumScaleFactor(0.8)
    }
    private func chip(_ place: String, _ w: CGFloat, _ h: CGFloat, _ size: CGFloat) -> some View {
        GlyphView(place == "school" ? .school : .home, size: size)
            .foregroundColor(place == "school" ? Theme.gold : .white)
            .frame(width: w, height: h)
            .background(Theme.chip, in: RoundedRectangle(cornerRadius: 8, style: .continuous))
    }
}

struct GlanceTile: View {
    @EnvironmentObject var nav: Nav
    let menu: LunchMenu
    let width: CGFloat
    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Week At A Glance").font(.hl(15.5, .bold)).foregroundColor(Theme.ink).padding(.horizontal, 4)
                .accessibilityAddTraits(.isHeader)
            Slide(by: { School.key(School.monday($0)) }) { pane in
                HStack(spacing: 6) {
                    ForEach(week(of: pane.day), id: \.self) { DayCell(menu: menu, day: $0) }
                }
                .line(pane, 0, width: width)
            }
        }
        .tile(h: 12, v: 11)
        .background(GeometryReader { g in
            let f = g.frame(in: .named("page"))
            Color.clear.onAppear { nav.glance = f }.onChange(of: f) { nav.glance = $0 }
        })
    }
}

struct MonthTile: View {
    @EnvironmentObject var nav: Nav
    let menu: LunchMenu
    let width: CGFloat
    /// How tall a day is, and the space under it: with breakfast and break below, it all fits above the bar.
    static let row: CGFloat = 44, gap: CGFloat = 5

    /// The weeks of a month, Monday to Friday, leaving out one that only has its weekend.
    private func weeks(_ d: Date) -> [[Date]] {
        let mk = School.monthKey(d)
        var rows: [[Date]] = [], mon = School.monday(School.monthStart(d))
        while School.monthKey(mon) <= mk {
            let w = week(of: mon)
            if School.monthKey(w[4]) >= mk { rows.append(w) }
            mon = School.add(mon, 7)
        }
        return rows
    }

    var body: some View {
        Slide(by: School.monthKey) { pane in
            let mk = School.monthKey(pane.day), rows = weeks(pane.day)
            let chosen = School.monthKey(nav.shown) == mk ? nav.shown : pane.day
            VStack(spacing: 5) {
                HStack(spacing: 6) {
                    ForEach(["Mon", "Tue", "Wed", "Thu", "Fri"], id: \.self) {
                        Text($0).font(.hl(13, .medium)).foregroundColor(Theme.muted).frame(maxWidth: .infinity)
                    }
                }
                .accessibilityHidden(true)
                VStack(spacing: Self.gap) {
                    ForEach(rows, id: \.first) { row in
                        HStack(spacing: 6) {
                            ForEach(row, id: \.self) { d in
                                if School.monthKey(d) == mk { DayCell(menu: menu, day: d, month: true) } else { Color.clear.frame(maxWidth: .infinity, minHeight: Self.row, maxHeight: Self.row) }
                            }
                        }
                    }
                }
                .overlay(alignment: .topLeading) { ring(rows, chosen) }
            }
            .line(pane, 0, width: width)
        }
        .tile(h: 12, v: 10)
    }

    /// A ring around the chosen day; it slides from day to day.
    private func ring(_ rows: [[Date]], _ d: Date) -> some View {
        let r = rows.firstIndex { $0.contains(d) } ?? 0, c = max(0, min(4, School.weekday(d) - 1))
        let cell = (width - 24 - 24) / 5
        return RoundedRectangle(cornerRadius: 18, style: .continuous).strokeBorder(Theme.greenLine, lineWidth: 3)
            .frame(width: cell + 8, height: Self.row + 8)
            .offset(x: CGFloat(c) * (cell + 6) - 4, y: CGFloat(r) * (Self.row + Self.gap) - 4)
            .animation(nav.calm ? nil : .interpolatingSpring(mass: 1, stiffness: 165, damping: 24), value: d)
            .allowsHitTesting(false)
    }
}

// MARK: - Below the menu

struct QuietLabel: View {
    let text: String
    var color = Theme.soft
    var ink = Theme.ink
    init(_ text: String, color: Color = Theme.soft, ink: Color = Theme.ink) { self.text = text; self.color = color; self.ink = ink }
    var body: some View {
        Text(text).font(.hl(14, .bold)).foregroundColor(ink).lineLimit(1)
            .padding(.horizontal, 16).frame(minHeight: 40)
            .background(color, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
    }
}

struct HintTile: View {
    @EnvironmentObject var m: AppModel
    var body: some View {
        HStack(spacing: 12) {
            Text("Swipe to see another day. Tap the heart on foods your kid loves, and pick School or Home for each lunch.")
                .font(.hl(14)).foregroundColor(Theme.muted).fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 0)
            Button { m.dismissHint() } label: { QuietLabel("Got it") }.buttonStyle(.plain)
        }
        .tile(v: 12)
    }
}

struct ReminderTile: View {
    @EnvironmentObject var m: AppModel
    @State private var asking = false
    var body: some View {
        VStack(spacing: 12) {
            HStack(spacing: 12) {
                GlyphView(.bell, size: 24).foregroundColor(Theme.ink).padding(.leading, -2)
                VStack(alignment: .leading, spacing: 2) {
                    Text("Reminder").font(.hl(16, .bold)).foregroundColor(Theme.ink)
                    Text(m.reminderNote ?? Reminders.words(m.reminderAt)).font(.hl(13.5)).foregroundColor(Theme.muted)
                        .fixedSize(horizontal: false, vertical: true)
                }
                Spacer(minLength: 0)
                Toggle("Reminder", isOn: Binding(get: { m.reminderOn || asking }, set: { on in
                    asking = on
                    Task { if on { await m.turnReminderOn() } else { await m.turnReminderOff() }; asking = false }
                }))
                .labelsHidden()
                .tint(Theme.greenLine)
            }
            if m.reminderOn {
                HStack(spacing: 12) {
                    Text("Time").font(.hl(16, .bold)).foregroundColor(Theme.ink).accessibilityHidden(true)
                    Spacer(minLength: 0)
                    DatePicker("Reminder time", selection: time, displayedComponents: .hourAndMinute)
                        .labelsHidden()
                        .tint(Theme.greenLine)
                        .environment(\.timeZone, School.tz)
                        .environment(\.calendar, School.cal)
                }
                .padding(.leading, 34)
            }
        }
        .tile()
    }
    /// The time as the phone's own picker wants it: a moment on some day.
    private var time: Binding<Date> {
        Binding(get: { School.at(m.now.day, hour: m.reminderAt / 60, minute: m.reminderAt % 60) }, set: { d in
            let c = School.cal.dateComponents([.hour, .minute], from: d)
            m.setReminder(at: (c.hour ?? 19) * 60 + (c.minute ?? 30))
        })
    }
}

/// Which meals to show: a family without a middle schooler can leave out break.
struct MealsTile: View {
    @EnvironmentObject var m: AppModel
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Meals to show").font(.hl(16, .bold)).foregroundColor(Theme.ink)
            HStack(spacing: 8) {
                ForEach(m.school.meals) { meal in
                    let on = m.shows(meal)
                    Button { m.toggleMeal(meal) } label: {
                        HStack(spacing: 6) {
                            GlyphView(.meal(meal), size: 19)
                            Text(meal.short).font(.hl(14.5, .bold)).lineLimit(1).minimumScaleFactor(0.75)
                        }
                        .foregroundColor(on ? .white : Theme.muted)
                        .padding(.horizontal, 6)
                        .frame(maxWidth: .infinity, minHeight: 44)
                        .background(on ? Theme.chosen : Theme.soft, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Show \(meal.long)")
                    .accessibilityAddTraits(on ? .isSelected : [])
                }
            }
        }
        .tile()
    }
}

struct CalendarTile: View {
    @EnvironmentObject var m: AppModel
    @State private var copied = false
    private var ics: String { "bigskylunch.com/" + m.school.calendar }

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text("Get it in your calendar").font(.hl(16, .bold)).foregroundColor(Theme.ink)
            Text("Lunch in your iPhone's calendar, updated on its own.").font(.hl(13.5)).foregroundColor(Theme.muted)
            HStack(spacing: 8) {
                Link(destination: URL(string: "webcal://" + ics)!) { QuietLabel("Add to Calendar") }
                Button {
                    UIPasteboard.general.string = "https://" + ics
                    copied = true
                    DispatchQueue.main.asyncAfter(deadline: .now() + 2) { copied = false }
                } label: { QuietLabel(copied ? "Link copied" : "Copy link") }
                .buttonStyle(.plain)
            }
            .padding(.top, 8)
        }
        .tile()
    }
}
