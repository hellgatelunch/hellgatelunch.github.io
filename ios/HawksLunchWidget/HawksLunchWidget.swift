// The home screen widgets (small, medium, large) and lock screen ones (rectangular, inline).
// Each shows the same day the app shows on top: today until 2 PM, then the next school day.
// The widget downloads the school list and the menu itself (and keeps its own copies), so it needs no shared storage.
// From iOS 17 on, touching and holding a widget, then Edit Widget, picks its school.
import AppIntents
import SwiftUI
import WidgetKit

@main
struct Widgets {
    static func main() {
        if #available(iOS 17.0, *) { SchoolWidgets.main() } else { PlainWidgets.main() }
    }
}

private let kind = "HawksLunchMenu"      // the same for both, so widgets already on a home screen stay
private let about = "Today's breakfast and lunch. After 2 PM, the next school day."
private let sizes: [WidgetFamily] = [.systemSmall, .systemMedium, .systemLarge, .accessoryRectangular, .accessoryInline]

struct PlainWidgets: WidgetBundle {
    var body: some Widget { MenuWidget() }
}

struct MenuWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: Provider()) { WidgetView(entry: $0) }
            .configurationDisplayName(Brand.name)
            .description(about)
            .supportedFamilies(sizes)
    }
}

@available(iOS 17.0, *)
struct SchoolWidgets: WidgetBundle {
    var body: some Widget { SchoolMenuWidget() }
}

@available(iOS 17.0, *)
struct SchoolMenuWidget: Widget {
    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: kind, intent: PickSchool.self, provider: SchoolProvider()) { WidgetView(entry: $0) }
            .configurationDisplayName(Brand.name)
            .description(about)
            .supportedFamilies(sizes)
    }
}

// MARK: - Which school (iOS 17)

@available(iOS 17.0, *)
struct PickSchool: WidgetConfigurationIntent {
    static let title: LocalizedStringResource = "School"
    static let description = IntentDescription("The school whose menu this widget shows.")
    @Parameter(title: "School") var school: SchoolChoice?
}

@available(iOS 17.0, *)
struct SchoolChoice: AppEntity {
    static let typeDisplayRepresentation: TypeDisplayRepresentation = "School"
    static let defaultQuery = SchoolChoices()
    let id: String
    let name: String
    let town: String
    var displayRepresentation: DisplayRepresentation { town.isEmpty ? DisplayRepresentation(title: "\(name)") : DisplayRepresentation(title: "\(name)", subtitle: "\(town)") }
    init(_ s: SchoolInfo) { id = s.id; name = s.name; town = s.town }
    init(gone id: String) { self.id = id; name = id; town = "" }
}

@available(iOS 17.0, *)
struct SchoolChoices: EntityStringQuery {
    func entities(for ids: [String]) async throws -> [SchoolChoice] {
        let list = SchoolList.cached() ?? [.hellgate]
        // A school that isn't on any more keeps its place, so the widget can say so instead of showing another one.
        return ids.map { id in list.first { $0.id == id }.map(SchoolChoice.init) ?? SchoolChoice(gone: id) }
    }
    func entities(matching text: String) async throws -> [SchoolChoice] {
        await load().filter { "\($0.name) \($0.full) \($0.town)".localizedCaseInsensitiveContains(text) }.map(SchoolChoice.init)
    }
    func suggestedEntities() async throws -> [SchoolChoice] { await load().map(SchoolChoice.init) }
    private func load() async -> [SchoolInfo] { (try? await SchoolList.fetch()) ?? SchoolList.cached() ?? [.hellgate] }
}

@available(iOS 17.0, *)
struct SchoolProvider: AppIntentTimelineProvider {
    func placeholder(in context: Context) -> Entry { Entry.sample }
    func snapshot(for pick: PickSchool, in context: Context) async -> Entry {
        // The gallery shows what a widget looks like at once, without waiting for a download.
        if context.isPreview { return Entry.sample }
        return await Entry.all(pick.school?.id).0.first ?? Entry.sample
    }
    func timeline(for pick: PickSchool, in context: Context) async -> Timeline<Entry> {
        let (entries, next) = await Entry.all(pick.school?.id)
        return Timeline(entries: entries, policy: .after(next))
    }
}

// MARK: - Timeline

struct Entry: TimelineEntry {
    let date: Date
    let school: SchoolInfo?      // nil: the one picked isn't in the app any more
    let several: Bool            // there's more than one school, so say which one this is
    let menu: LunchMenu?
    var none = false             // no school is in the app right now

    static var sample: Entry { Entry(date: Date(), school: .hellgate, several: false, menu: Sample.menu) }

    /// What to show and when, and when to look for something new. id: the school picked (nil: none, so the first one).
    static func all(_ id: String?) async -> ([Entry], Date) {
        let list = (try? await SchoolList.fetch()) ?? SchoolList.cached() ?? [.hellgate]
        let school = id == nil ? list.first(where: \.isFirst) ?? list.first : list.first { $0.id == id }
        var menu: LunchMenu?
        if let school { menu = (try? await MenuLoader.fetch(school)) ?? MenuLoader.cached(school) }
        let now = Date()
        // Redraw at the moments the day shown changes (2 PM and midnight in Montana), for the next two days.
        let today = School.now(now).day
        var times: [Date] = [now]
        for i in 0..<3 {
            let d = School.add(today, i)
            for t in [School.at(d, hour: 0), School.at(d, hour: School.switchHour)] where t > now { times.append(t) }
        }
        let entries = times.sorted().prefix(6).map { Entry(date: $0, school: school, several: list.count > 1, menu: menu, none: list.isEmpty) }
        // Look for a new menu again in two hours (sooner if there's none at all). Opening the app looks at once.
        return (entries, now.addingTimeInterval(menu == nil ? 30 * 60 : 2 * 3600))
    }
}

struct Provider: TimelineProvider {
    func placeholder(in context: Context) -> Entry { Entry.sample }

    func getSnapshot(in context: Context, completion: @escaping (Entry) -> Void) {
        completion(Entry(date: Date(), school: .hellgate, several: false, menu: MenuLoader.cached(.hellgate) ?? Sample.menu))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<Entry>) -> Void) {
        Task {
            let (entries, next) = await Entry.all(nil)
            completion(Timeline(entries: entries, policy: .after(next)))
        }
    }
}

extension Entry {
    var back: Color { Color(hex: (school ?? .hellgate).main) }
    var high: Color { Color(hex: (school ?? .hellgate).high) }
    func serves(_ m: MealID) -> Bool { (school ?? .hellgate).meals.contains(m) }
}

// MARK: - Views

struct WidgetView: View {
    @Environment(\.widgetFamily) var family
    let entry: Entry

    var body: some View {
        switch family {
        case .accessoryInline: InlineView(entry: entry)
        case .accessoryRectangular: RectangularView(entry: entry).widgetBackground(Color.clear)
        case .systemMedium: MediumView(entry: entry).widgetBackground(entry.back)
        case .systemLarge: LargeView(entry: entry).widgetBackground(entry.back)
        default: SmallView(entry: entry).widgetBackground(entry.back)
        }
    }
}

extension View {
    /// iOS 17 wants widget backgrounds declared this way (so it can remove them in StandBy and tinted modes).
    @ViewBuilder func widgetBackground(_ color: Color) -> some View {
        if #available(iOS 17.0, *) {
            containerBackground(color, for: .widget)
        } else {
            background(color)
        }
    }
}

/// What a widget shows: the day picked, and each meal's text.
struct Shown {
    let title: String          // "Today", "Tomorrow", "Next school day"
    let date: String           // "Tue, Dec 8"
    let ok: Bool
    let note: String?          // when there's no menu to show
    let lunch: Serving?
    let breakfast: Serving?
    let day: Date

    init(_ entry: Entry) {
        guard let menu = entry.menu else {
            title = Brand.name; date = ""; ok = false
            note = entry.none ? "No menus right now" : entry.school == nil ? "Touch and hold, then Edit Widget to pick a school" : "Open the app to load the menu"
            lunch = nil; breakfast = nil; day = entry.date
            return
        }
        let p = menu.pick(School.now(entry.date))
        day = p.day
        ok = p.ok
        title = p.ok ? (p.label == "Today" || p.label == "Tomorrow" ? p.label! : "Next school day") : "Next school day"
        date = School.shortLabel(p.day)
        note = p.ok ? nil : LunchMenu.notPosted
        lunch = p.ok ? menu.serving(.lunch, p.day) : nil
        breakfast = p.ok ? menu.serving(.breakfast, p.day) : nil
    }

    static func text(_ s: Serving?) -> (main: String, sides: String) {
        switch s {
        case .items(let i)?: return (i.first ?? "", i.dropFirst().joined(separator: " · "))
        case .off(let t)?: return (t, "")
        case .picture?: return ("See the menu in the app", "")
        case .unreadable?: return ("See the school's menu", "")
        case .none: return (LunchMenu.notPosted, "")
        }
    }
}

struct SmallView: View {
    let entry: Entry
    var body: some View {
        let s = Shown(entry)
        VStack(alignment: .leading, spacing: 4) {
            HStack(spacing: 5) {
                GlyphView(.lunch, size: 13)
                Text(s.title.uppercased()).font(.caption2.weight(.heavy)).tracking(0.8).lineLimit(1).minimumScaleFactor(0.7)
            }
            .foregroundColor(entry.high)
            if s.ok {
                let t = Shown.text(entry.serves(.lunch) ? s.lunch : s.breakfast)
                Text(t.main).font(.system(size: 17, weight: .heavy)).foregroundColor(.white)
                    .lineLimit(3).minimumScaleFactor(0.75)
                if !t.sides.isEmpty {
                    Text(t.sides).font(.caption).foregroundColor(.white.opacity(0.8)).lineLimit(2)
                }
            } else {
                Text(s.note ?? "").font(.subheadline.weight(.semibold)).foregroundColor(.white).lineLimit(4)
            }
            Spacer(minLength: 0)
            if entry.several, let school = entry.school {
                Text(school.name).font(.caption2.weight(.bold)).foregroundColor(.white).lineLimit(1).minimumScaleFactor(0.7)
            }
            Text(s.date).font(.caption2.weight(.semibold)).foregroundColor(.white.opacity(0.7))
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }
}

struct MealBlock: View {
    let meal: MealID
    let serving: Serving?
    let lines: Int
    let high: Color
    var body: some View {
        let t = Shown.text(serving)
        VStack(alignment: .leading, spacing: 2) {
            HStack(spacing: 4) {
                GlyphView(.meal(meal), size: 12)
                Text(meal.short.uppercased()).tracking(0.8)
            }
            .font(.caption2.weight(.heavy))
            .foregroundColor(meal == .lunch ? Color.white.opacity(0.85) : high)
            Text(t.main).font(.headline.weight(.heavy)).foregroundColor(.white).lineLimit(2).minimumScaleFactor(0.8)
            if !t.sides.isEmpty {
                Text(t.sides).font(.caption).foregroundColor(.white.opacity(0.8)).lineLimit(lines)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

struct MediumView: View {
    let entry: Entry
    var body: some View {
        let s = Shown(entry)
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text(s.title.uppercased()).font(.caption.weight(.heavy)).tracking(0.8).foregroundColor(entry.high)
                Spacer()
                Text((entry.several ? (entry.school.map { $0.name + " · " } ?? "") : "") + s.date)
                    .font(.caption.weight(.semibold)).foregroundColor(.white.opacity(0.75)).lineLimit(1).minimumScaleFactor(0.8)
            }
            if s.ok {
                HStack(alignment: .top, spacing: 14) {
                    if entry.serves(.breakfast) { MealBlock(meal: .breakfast, serving: s.breakfast, lines: 2, high: entry.high) }
                    if entry.serves(.lunch) { MealBlock(meal: .lunch, serving: s.lunch, lines: 3, high: entry.high) }
                }
            } else {
                Text(s.note ?? "").font(.headline).foregroundColor(.white)
            }
            Spacer(minLength: 0)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }
}

/// The week: each school day's lunch (and breakfast), with the day shown on top highlighted.
struct LargeView: View {
    let entry: Entry
    var body: some View {
        let s = Shown(entry)
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text((entry.several ? entry.school?.name ?? Brand.name : Brand.name).uppercased())
                    .font(.caption.weight(.heavy)).tracking(1).foregroundColor(entry.high).lineLimit(1).minimumScaleFactor(0.7)
                Spacer()
                Text(s.ok ? "\(s.title) · \(s.date)" : s.date).font(.caption.weight(.semibold)).foregroundColor(.white.opacity(0.75))
            }
            if let menu = entry.menu {
                let mon = School.monday(s.day)
                ForEach(0..<5, id: \.self) { i in
                    let d = School.add(mon, i)
                    let hl = s.ok && School.key(d) == School.key(s.day)
                    HStack(alignment: .top, spacing: 10) {
                        VStack(spacing: 0) {
                            Text(String(School.dow[School.weekday(d)].prefix(3)).uppercased()).font(.caption2.weight(.heavy))
                            Text("\(School.dayOfMonth(d))").font(.title3.weight(.heavy))
                        }
                        .frame(width: 38)
                        .foregroundColor(hl ? .black : .white)
                        .padding(.vertical, 4)
                        .background(hl ? entry.high : Color.white.opacity(0.12), in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                        VStack(alignment: .leading, spacing: 1) {
                            if menu.isSchoolDay(d) {
                                let lunch = entry.serves(.lunch), both = lunch && entry.serves(.breakfast)
                                let l = Shown.text(menu.serving(lunch ? .lunch : .breakfast, d)), b = Shown.text(menu.serving(.breakfast, d))
                                Text(l.main).font(.subheadline.weight(.heavy)).foregroundColor(.white).lineLimit(1)
                                Text([l.sides, both ? "Breakfast: " + b.main : ""].filter { !$0.isEmpty }.joined(separator: "  ·  "))
                                    .font(.caption2).foregroundColor(.white.opacity(0.75)).lineLimit(1)
                            } else {
                                Text(menu.offDay(d).text ?? "No meals listed").font(.subheadline.weight(.semibold))
                                    .foregroundColor(.white.opacity(0.75)).lineLimit(2)
                            }
                        }
                        Spacer(minLength: 0)
                    }
                }
            } else {
                Text(s.note ?? "").font(.headline).foregroundColor(.white)
            }
            Spacer(minLength: 0)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }
}

struct RectangularView: View {
    let entry: Entry
    var body: some View {
        let s = Shown(entry)
        let lunch = entry.serves(.lunch), t = Shown.text(lunch ? s.lunch : s.breakfast)
        VStack(alignment: .leading, spacing: 1) {
            HStack(spacing: 4) {
                GlyphView(lunch ? .lunch : .breakfast, size: 13)
                Text("\(lunch ? "Lunch" : "Breakfast") · \(s.title)")
            }
            .font(.caption.weight(.bold))
            Text(s.ok ? t.main : (s.note ?? "")).font(.headline).lineLimit(2).minimumScaleFactor(0.8)
            if s.ok, !t.sides.isEmpty { Text(t.sides).font(.caption).lineLimit(1) }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

struct InlineView: View {
    let entry: Entry
    var body: some View {
        let s = Shown(entry)
        let t = Shown.text(entry.serves(.lunch) ? s.lunch : s.breakfast)
        Label(s.ok ? "\(s.title): \(t.main)" : (s.note ?? Brand.name), systemImage: "fork.knife")
            .widgetBackground(Color.clear)
    }
}

// MARK: - Sample (widget gallery before the first download)

enum Sample {
    static let menu: LunchMenu = {
        var m = LunchMenu()
        let today = School.now().day
        let mon = School.monday(today)
        let lunches = [["Chicken Teriyaki/Rice", "Steamed Peas", "Mandarin Oranges"], ["Breaded Chicken Bun", "Cucumbers", "Orange Slices"],
                       ["Beef Pepperoni Pizza", "Carrots/Ranch", "Apple Slices"], ["Beef Nachos", "Black Beans", "Peaches"],
                       ["Beef Burrito", "Broccoli/Ranch", "Strawberries"]]
        let breakfasts = [["Biscuits & Sausage Gravy", "Tri Tater", "Juice"], ["Oatmeal", "Mini Donuts", "Peach Cup"],
                          ["Waffle Sticks/Syrup", "Yogurt"], ["Cinnamon Roll", "Pears"], ["Cereal", "Yogurt", "Pears"]]
        for w in 0..<2 {
            for i in 0..<5 {
                let k = School.key(School.add(mon, 7 * w + i))
                m.lunch.days[k] = .items(lunches[i])
                m.breakfast.days[k] = .items(breakfasts[i])
            }
        }
        return m
    }()
}
