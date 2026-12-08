// The one screen, laid out like the website: header, the day's card, meal chips, the evening
// reminder, the week with School/Home picks, and the calendar subscription.
import SwiftUI
import UIKit

struct ContentView: View {
    @EnvironmentObject var m: AppModel

    var body: some View {
        ScrollViewReader { proxy in
        ScrollView {
            VStack(spacing: 16) {
                Header()
                HeroCard()
                if m.menu != nil {
                    MealChips()
                    ReminderCard()
                    WeekSection().id("week")
                    CalendarCard().id("calendar")
                }
                Footer()
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 12)
            .frame(maxWidth: 640)
            .frame(maxWidth: .infinity)
        }
        // For the simulator screenshots only (tools: ios-preview workflow): launched with
        // "-HLScrollTo week" or "-HLScrollTo calendar", scroll there once the menu has loaded.
        .task {
            guard let target = UserDefaults.standard.string(forKey: "HLScrollTo") else { return }
            for _ in 0..<40 where m.menu == nil { try? await Task.sleep(nanoseconds: 250_000_000) }
            try? await Task.sleep(nanoseconds: 500_000_000)
            proxy.scrollTo(target, anchor: target == "calendar" ? .bottom : .top)
        }
        }
        // A solid band behind the status bar, so the clock and battery never sit on top of scrolled content.
        .safeAreaInset(edge: .top, spacing: 0) {
            Color.clear.frame(height: 0).background(Theme.bg)
        }
        .background(Theme.bg.ignoresSafeArea())
        .refreshable { await m.refresh() }
        .tint(Theme.green)
    }
}

// MARK: - Header

struct Header: View {
    var body: some View {
        HStack {
            Image("HawksLogo")
                .resizable()
                .scaledToFit()
                .frame(height: 66)
                .accessibilityLabel("Hellgate Hawks")
            Spacer()
            Text("BREAKFAST\nAND LUNCH")
                .font(.system(size: 14, weight: .heavy))
                .tracking(1.6)
                .multilineTextAlignment(.leading)
                .foregroundColor(.white)
        }
        .padding(.horizontal, 18)
        .padding(.vertical, 12)
        .background(Theme.green, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isHeader)
    }
}

// MARK: - The day's card

struct HeroCard: View {
    @EnvironmentObject var m: AppModel

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            if let menu = m.menu, let p = m.pick {
                if !p.ok {
                    Eyebrow("Next school day")
                    Text("\(School.monLong[School.month(p.day) - 1]) menu not posted yet")
                        .font(.title3.weight(.semibold)).foregroundColor(Theme.muted)
                } else {
                    Eyebrow(p.label == "Today" || p.label == "Tomorrow" ? p.label! : "Next school day")
                    Text(School.longLabel(p.day))
                        .font(.system(size: 30, weight: .heavy))
                        .foregroundColor(Theme.ink)
                        .padding(.bottom, 4)
                    DayDetail(menu: menu, day: p.day, big: true)
                    if !m.hintDone && m.likes.isEmpty {
                        HStack(spacing: 10) {
                            Image(systemName: "heart").foregroundColor(Theme.green)
                            Text("Tap the heart on foods your kid loves. Pick School or Home for each lunch.")
                                .font(.subheadline).foregroundColor(Theme.muted)
                            Spacer(minLength: 4)
                            Button("Got it") { m.dismissHint() }
                                .font(.subheadline.weight(.bold))
                                .padding(.horizontal, 14).padding(.vertical, 8)
                                .background(Theme.card, in: Capsule())
                        }
                        .padding(12)
                        .background(Theme.soft, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                    }
                }
            } else if m.loadFailed {
                Eyebrow("Couldn't load the menu")
                Text("Check your connection and pull down to try again.").foregroundColor(Theme.muted)
            } else {
                HStack { Spacer(); ProgressView("Loading the menu…"); Spacer() }.padding(.vertical, 30)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(20)
        .background(Theme.card, in: RoundedRectangle(cornerRadius: 24, style: .continuous))
    }
}

struct Eyebrow: View {
    let text: String
    init(_ text: String) { self.text = text }
    var body: some View {
        Text(text.uppercased()).font(.footnote.weight(.bold)).tracking(1.4).foregroundColor(Theme.muted)
    }
}

/// A whole day: each chosen meal in serving order, or one line for a day off.
struct DayDetail: View {
    @EnvironmentObject var m: AppModel
    let menu: LunchMenu
    let day: Date
    let big: Bool

    var body: some View {
        if !menu.isSchoolDay(day) {
            let off = menu.offDay(day)
            if let note = off.note {
                PictureView(picture: note, alt: "Note from the school's menu", maxWidth: big ? 320 : 240)
            } else {
                Text(off.text ?? "").font(big ? .title3.weight(.semibold) : .body).foregroundColor(Theme.muted)
            }
        } else {
            VStack(alignment: .leading, spacing: big ? 18 : 0) {
                let meals = MealID.allCases.filter { (m.show[$0] ?? true) && !($0 == .brk && menu.serving($0, day) == nil) }
                ForEach(Array(meals.enumerated()), id: \.element) { i, meal in
                    if big {
                        BigMeal(meal: meal, day: day, serving: menu.serving(meal, day))
                    } else {
                        if i > 0 { Divider() }
                        MealRow(meal: meal, day: day, serving: menu.serving(meal, day))
                    }
                }
                if meals.isEmpty { Text("Turn on a meal below to see it here.").foregroundColor(Theme.muted) }
            }
        }
    }
}

struct MealLabel: View {
    let meal: MealID
    let big: Bool
    var body: some View {
        HStack(spacing: 6) {
            Image(systemName: meal.symbol)
            Text(meal.short.uppercased()).tracking(1.2).lineLimit(1)
            if big, let tag = meal.tag {
                Text(tag).font(.caption.weight(.semibold)).tracking(0)
                    .padding(.horizontal, 8).padding(.vertical, 3)
                    .background(Theme.soft, in: Capsule())
            }
        }
        .font((big ? Font.subheadline : Font.caption).weight(.heavy))
        .foregroundColor(Theme.mealColor(meal))
    }
}

/// One meal on the top card: colored bar, label, the food in big type, salad bar and School/Home for lunch.
struct BigMeal: View {
    let meal: MealID
    let day: Date
    let serving: Serving?

    var body: some View {
        HStack(alignment: .top, spacing: 14) {
            RoundedRectangle(cornerRadius: 2).fill(Theme.mealBar(meal)).frame(width: 4)
            VStack(alignment: .leading, spacing: 6) {
                MealLabel(meal: meal, big: true)
                Food(meal: meal, day: day, serving: serving, big: true)
                if meal == .lunch, serving?.isReal == true {
                    Text(LunchMenu.salad(School.weekday(day))).font(.subheadline).foregroundColor(Theme.muted)
                    PlanSwitch(day: day, small: false).padding(.top, 4)
                }
            }
        }
        .fixedSize(horizontal: false, vertical: true)
    }
}

/// One meal in a week card: the label on its own line, then the food across the full width
/// (heart on the right), then School/Home for lunch. A side-by-side label column was too narrow on a phone.
struct MealRow: View {
    let meal: MealID
    let day: Date
    let serving: Serving?

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 8) {
                MealLabel(meal: meal, big: false)
                if let tag = meal.tag {
                    Text(tag).font(.caption.weight(.semibold)).foregroundColor(Theme.muted).lineLimit(1)
                }
            }
            Food(meal: meal, day: day, serving: serving, big: false)
            if meal == .lunch, serving?.isReal == true { PlanSwitch(day: day, small: true).padding(.top, 2) }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.vertical, 10)
    }
}

/// What's served: the main dish (with its heart) and the sides, or why there's nothing.
struct Food: View {
    @EnvironmentObject var m: AppModel
    let meal: MealID
    let day: Date
    let serving: Serving?
    let big: Bool

    var body: some View {
        switch serving {
        case .none:
            Text(LunchMenu.notPosted(meal, day)).foregroundColor(Theme.muted)
        case .off(let t)?:
            Text(t).foregroundColor(Theme.muted)
        case .unreadable(let src)?:
            VStack(alignment: .leading, spacing: 4) {
                Text("Couldn't read this menu.").foregroundColor(Theme.muted)
                if let src { Link("Open the school's menu", destination: src) }
            }
        case .picture(let p)?:
            PictureView(picture: p, alt: "\(meal.long) for \(School.longLabel(day)), from the school's menu", maxWidth: big ? 320 : 240)
        case .items(let items)?:
            let main = items.first ?? "", sides = items.dropFirst().joined(separator: " · ")
            if big {
                HStack(alignment: .top) {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(main).font(.system(size: 26, weight: .heavy)).foregroundColor(Theme.ink)
                        if !sides.isEmpty { Text(sides).font(.title3).foregroundColor(Theme.muted) }
                    }
                    Spacer(minLength: 8)
                    Heart(meal: meal, food: main, size: 24)
                }
            } else {
                HStack(alignment: .top, spacing: 8) {
                    (Text(main).bold().foregroundColor(Theme.ink)
                        + Text(sides.isEmpty ? "" : " · " + sides).foregroundColor(Theme.muted))
                        .fixedSize(horizontal: false, vertical: true)
                    Spacer(minLength: 4)
                    // Keep the full tap target but let it hang past the line, so the heart lines up with the first line of text.
                    Heart(meal: meal, food: main, size: 19)
                        .padding(.vertical, -8)
                        .padding(.trailing, -8)
                }
            }
        }
    }
}

struct Heart: View {
    @EnvironmentObject var m: AppModel
    let meal: MealID
    let food: String
    let size: CGFloat

    var body: some View {
        let on = m.isFav(meal, food)
        Button { m.toggleFav(meal, food) } label: {
            Image(systemName: on ? "heart.fill" : "heart")
                .font(.system(size: size, weight: .medium))
                .foregroundColor(on ? Theme.gold : Theme.muted)
                .frame(width: 36, height: 36)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Favorite: \(food)")
        .accessibilityAddTraits(on ? .isSelected : [])
    }
}

/// School or Home for one day's lunch. Tapping the chosen one again clears it.
struct PlanSwitch: View {
    @EnvironmentObject var m: AppModel
    let day: Date
    let small: Bool

    var body: some View {
        let v = m.planFor(day)
        HStack(spacing: 4) {
            option("school", "School", .school, v)
            option("home", "Home", .home, v)
        }
        .padding(4)
        .background(Theme.soft, in: Capsule())
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Lunch on \(School.longLabel(day))")
    }

    private func option(_ value: String, _ title: String, _ glyph: PlanGlyph, _ current: String?) -> some View {
        let on = current == value
        return Button { m.setPlan(day, value) } label: {
            Label { Text(title) } icon: { glyph.icon(size: small ? 17 : 20) }
                .font((small ? Font.subheadline : Font.body).weight(on ? .bold : .medium))
                .foregroundColor(on ? Color.black : Theme.muted)
                .padding(.horizontal, small ? 12 : 16)
                .padding(.vertical, small ? 6 : 9)
                .background(on ? Theme.gold : Color.clear, in: Capsule())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(on ? .isSelected : [])
    }
}

/// A picture of the school's box, drawn in the text color.
struct PictureView: View {
    let picture: Picture
    let alt: String
    let maxWidth: CGFloat

    var body: some View {
        if let url = picture.url {
            AsyncImage(url: url) { phase in
                if let image = phase.image {
                    image.resizable().renderingMode(.template).aspectRatio(contentMode: .fit).foregroundColor(Theme.ink)
                } else if phase.error != nil {
                    Text("See the school's menu").foregroundColor(Theme.muted)
                } else {
                    ProgressView()
                }
            }
            .frame(maxWidth: min(maxWidth, CGFloat(picture.w)))
            .aspectRatio(CGFloat(picture.w / picture.h), contentMode: .fit)
            .accessibilityLabel(alt)
        } else {
            Text("See the school's menu").foregroundColor(Theme.muted)
        }
    }
}

/// The School and Home icons, drawn from the same lines as the website (and Android app),
/// so the three apps look alike. Coordinates are on the website's 24-point grid.
enum PlanGlyph {
    case school, home

    func icon(size: CGFloat) -> some View {
        PlanGlyphShape(glyph: self)
            .stroke(style: StrokeStyle(lineWidth: 2 * size / 24, lineCap: .round, lineJoin: .round))
            .frame(width: size, height: size)
    }
}

struct PlanGlyphShape: Shape {
    let glyph: PlanGlyph

    func path(in rect: CGRect) -> Path {
        var p = Path()
        func line(_ pts: [(CGFloat, CGFloat)]) {
            p.move(to: CGPoint(x: pts[0].0, y: pts[0].1))
            for q in pts.dropFirst() { p.addLine(to: CGPoint(x: q.0, y: q.1)) }
        }
        switch glyph {
        case .school:   // ground, walls with a pitched roof, door, round window
            line([(3, 20.5), (21, 20.5)])
            line([(5, 20.5), (5, 10), (12, 5), (19, 10), (19, 20.5)])
            line([(10, 20.5), (10, 15.5), (14, 15.5), (14, 20.5)])
            p.addEllipse(in: CGRect(x: 12 - 1.6, y: 10.5 - 1.6, width: 3.2, height: 3.2))
        case .home:     // roof, walls, door
            line([(3.5, 11), (12, 4), (20.5, 11)])
            line([(5.5, 9.5), (5.5, 20.5), (18.5, 20.5), (18.5, 9.5)])
            line([(10, 20.5), (10, 14.5), (14, 14.5), (14, 20.5)])
        }
        let s = min(rect.width, rect.height) / 24
        return p.applying(CGAffineTransform(scaleX: s, y: s).translatedBy(x: rect.minX / s, y: rect.minY / s))
    }
}

// MARK: - Meal chips

struct MealChips: View {
    @EnvironmentObject var m: AppModel
    var body: some View {
        HStack(spacing: 10) {
            ForEach(MealID.allCases) { meal in
                let on = m.show[meal] ?? true
                Button { m.toggleMeal(meal) } label: {
                    VStack(spacing: 6) {
                        // Same-size box for every icon, so the three chips come out the same height.
                        Image(systemName: meal.symbol).font(.title2)
                            .foregroundColor(on ? Theme.mealColor(meal) : Theme.muted)
                            .frame(width: 34, height: 30)
                        Text(meal.short).font(.headline).foregroundColor(on ? Theme.ink : Theme.muted)
                            .lineLimit(1).minimumScaleFactor(0.8)
                    }
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 14)
                    .background(Theme.card, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
                    .opacity(on ? 1 : 0.55)
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Show \(meal.long)")
                .accessibilityAddTraits(on ? .isSelected : [])
            }
        }
    }
}

// MARK: - Evening reminder

struct ReminderCard: View {
    @EnvironmentObject var m: AppModel
    var body: some View {
        HStack(spacing: 14) {
            Image(systemName: "bell.fill")
                .font(.title2).foregroundColor(.white)
                .frame(width: 48, height: 48)
                .background(Theme.green, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
            VStack(alignment: .leading, spacing: 2) {
                Text("Evening reminder").font(.headline).foregroundColor(Theme.ink)
                Text(m.reminderNote ?? (m.reminderOn ? "On: 7:30 PM on school nights, with tomorrow's lunch." : "7:30 PM on school nights, with tomorrow's lunch."))
                    .font(.subheadline).foregroundColor(Theme.muted)
                    .fixedSize(horizontal: false, vertical: true)
            }
            Spacer(minLength: 6)
            Button(m.reminderOn ? "Turn off" : "Turn on") {
                Task { if m.reminderOn { await m.turnReminderOff() } else { await m.turnReminderOn() } }
            }
            .font(.subheadline.weight(.bold))
            .foregroundColor(m.reminderOn ? Theme.ink : .black)
            .padding(.horizontal, 16).padding(.vertical, 10)
            .background(m.reminderOn ? Theme.soft : Theme.gold, in: Capsule())
        }
        .padding(16)
        .background(Theme.card, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
    }
}

// MARK: - The week

struct WeekSection: View {
    @EnvironmentObject var m: AppModel

    var body: some View {
        if let menu = m.menu, let pick = m.pick {
            let week = m.week
            VStack(alignment: .leading, spacing: 12) {
                HStack {
                    Text(title(week)).font(.system(size: 26, weight: .heavy)).foregroundColor(Theme.ink)
                    Spacer()
                    if m.weekStart != nil {
                        Button("Back to today") { m.goWeek(0) }.font(.subheadline.weight(.semibold))
                    }
                    arrow("chevron.left", "Previous week", enabled: menu.hasData(week: School.add(week, -7))) { m.goWeek(-1) }
                    arrow("chevron.right", "Next week", enabled: menu.hasData(week: School.add(week, 7))) { m.goWeek(1) }
                }
                ForEach(0..<5, id: \.self) { i in
                    let d = School.add(week, i)
                    let hl = pick.ok && School.key(d) == School.key(pick.day)
                    VStack(alignment: .leading, spacing: 6) {
                        HStack(spacing: 8) {
                            Text(School.longLabel(d)).font(.headline).foregroundColor(Theme.ink)
                            if hl {
                                Text(pick.label == "Today" || pick.label == "Tomorrow" ? pick.label! : "Next")
                                    .font(.caption.weight(.bold)).foregroundColor(.black)
                                    .padding(.horizontal, 10).padding(.vertical, 4)
                                    .background(Theme.gold, in: Capsule())
                            }
                        }
                        Divider()
                        DayDetail(menu: menu, day: d, big: false)
                    }
                    .padding(16)
                    .background(Theme.card, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: 20, style: .continuous).stroke(hl ? Theme.gold : .clear, lineWidth: 3))
                    .opacity(menu.isSchoolDay(d) ? 1 : 0.8)
                }
                Tally(menu: menu, week: week)
            }
        }
    }

    private func title(_ week: Date) -> String {
        let thisWeek = School.monday(m.now.day)
        if School.key(week) == School.key(thisWeek) { return "This week" }
        if School.key(week) == School.key(School.add(thisWeek, 7)) { return "Next week" }
        let fri = School.add(week, 4)
        if School.month(week) == School.month(fri) {
            return "\(School.monLong[School.month(week) - 1]) \(School.dayOfMonth(week))–\(School.dayOfMonth(fri))"
        }
        return "\(School.mon[School.month(week) - 1]) \(School.dayOfMonth(week)) – \(School.mon[School.month(fri) - 1]) \(School.dayOfMonth(fri))"
    }

    private func arrow(_ symbol: String, _ label: String, enabled: Bool, _ action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: symbol).font(.headline)
                .frame(width: 44, height: 44)
                .background(Theme.card, in: Circle())
        }
        .disabled(!enabled)
        .opacity(enabled ? 1 : 0.4)
        .accessibilityLabel(label)
    }
}

/// How the week's lunches add up: at school, from home, not chosen yet.
struct Tally: View {
    @EnvironmentObject var m: AppModel
    let menu: LunchMenu
    let week: Date

    var body: some View {
        let days = (0..<5).map { School.add(week, $0) }.filter { menu.isSchoolDay($0) && menu.serving(.lunch, $0)?.isReal == true }
        if (m.show[.lunch] ?? true) && !days.isEmpty {
            let school = days.filter { m.planFor($0) == "school" }.count
            let home = days.filter { m.planFor($0) == "home" }.count
            let none = days.count - school - home
            VStack(alignment: .leading, spacing: 10) {
                Text("Week At A Glance").font(.headline).foregroundColor(Theme.ink)
                HStack(spacing: 10) {
                    pill(.school, school, "School", fill: Theme.gold, ink: .black)
                    pill(.home, home, "Home", fill: Theme.ink, ink: Theme.card)
                    if none > 0 { Text("\(none) not set").foregroundColor(Theme.muted).lineLimit(1).fixedSize() }
                    Spacer(minLength: 0)
                }
            }
            .padding(.top, 6)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("Week at a glance: lunch \(school) at school, \(home) from home" + (none > 0 ? ", \(none) not set" : ""))
        }
    }

    private func pill(_ glyph: PlanGlyph, _ n: Int, _ word: String, fill: Color, ink: Color) -> some View {
        HStack(spacing: 6) {
            glyph.icon(size: 20)
            Text("\(n)").fontWeight(.heavy)
            Text(word).fontWeight(.bold)
        }
        .lineLimit(1)
        .foregroundColor(ink)
        .padding(.horizontal, 14).padding(.vertical, 10)
        .background(fill, in: Capsule())
        .fixedSize()   // size to the words; never squeeze "Home" onto two lines
    }
}

// MARK: - Calendar

struct CalendarCard: View {
    @State private var copied = false
    private let ics = "hawkslunch.netlify.app/calendar.ics"

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Get it in your calendar").font(.title3.weight(.heavy)).foregroundColor(Theme.ink)
            Text("Shows each day's lunch in your iPhone's calendar and its widgets. Updates on its own.")
                .foregroundColor(Theme.muted)
            HStack(spacing: 10) {
                Link(destination: URL(string: "webcal://" + ics)!) {
                    Text("Add to Calendar").font(.subheadline.weight(.bold)).foregroundColor(Theme.ink)
                        .padding(.horizontal, 16).padding(.vertical, 10)
                        .background(Theme.soft, in: Capsule())
                }
                Button {
                    UIPasteboard.general.string = "https://" + ics
                    copied = true
                    DispatchQueue.main.asyncAfter(deadline: .now() + 2) { copied = false }
                } label: {
                    Text(copied ? "Link copied" : "Copy calendar link").font(.subheadline.weight(.bold)).foregroundColor(Theme.ink)
                        .padding(.horizontal, 16).padding(.vertical, 10)
                        .background(Theme.soft, in: Capsule())
                }
                .buttonStyle(.plain)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(20)
        .background(Theme.card, in: RoundedRectangle(cornerRadius: 24, style: .continuous))
    }
}

struct Footer: View {
    var body: some View {
        VStack(spacing: 6) {
            Text("Menus come from the school's website and can change.")
            HStack(spacing: 4) {
                Text("Unofficial, made by a Hellgate parent ·")
                Link("Privacy", destination: URL(string: "https://hawkslunch.netlify.app/privacy/")!)
            }
        }
        .font(.footnote)
        .foregroundColor(Theme.muted)
        .multilineTextAlignment(.center)
        .padding(.vertical, 12)
    }
}
