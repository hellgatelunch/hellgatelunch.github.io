// Hawks Lunch widgets: home screen (small, medium, large) and lock screen (rectangular, inline).
// Each shows the same day the app shows on top: today until 2 PM, then the next school day.
// The widget downloads menu.json itself (and keeps its own copy), so it needs no shared storage.
import SwiftUI
import WidgetKit

@main
struct HawksLunchWidgets: WidgetBundle {
    var body: some Widget {
        MenuWidget()
    }
}

struct MenuWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "HawksLunchMenu", provider: Provider()) { entry in
            WidgetView(entry: entry)
        }
        .configurationDisplayName("Hawks Lunch")
        .description("Today's breakfast and lunch at Hellgate K-8. After 2 PM, the next school day.")
        .supportedFamilies([.systemSmall, .systemMedium, .systemLarge, .accessoryRectangular, .accessoryInline])
    }
}

// MARK: - Timeline

struct Entry: TimelineEntry {
    let date: Date
    let menu: LunchMenu?
}

struct Provider: TimelineProvider {
    func placeholder(in context: Context) -> Entry { Entry(date: Date(), menu: Sample.menu) }

    func getSnapshot(in context: Context, completion: @escaping (Entry) -> Void) {
        completion(Entry(date: Date(), menu: MenuLoader.cached() ?? Sample.menu))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<Entry>) -> Void) {
        Task {
            let menu = (try? await MenuLoader.fetch()) ?? MenuLoader.cached()
            let now = Date()
            // Redraw at the moments the day shown changes (2 PM and midnight in Montana), for the next two days.
            let today = School.now(now).day
            var times: [Date] = [now]
            for i in 0..<3 {
                let d = School.add(today, i)
                for t in [School.at(d, hour: 0), School.at(d, hour: School.switchHour)] where t > now { times.append(t) }
            }
            let entries = times.sorted().prefix(6).map { Entry(date: $0, menu: menu) }
            // Check for a new menu again in a few hours (sooner if this download failed).
            let next = now.addingTimeInterval(menu == nil ? 30 * 60 : 4 * 3600)
            completion(Timeline(entries: Array(entries), policy: .after(next)))
        }
    }
}

// MARK: - Views

struct WidgetView: View {
    @Environment(\.widgetFamily) var family
    let entry: Entry

    var body: some View {
        switch family {
        case .accessoryInline: InlineView(entry: entry)
        case .accessoryRectangular: RectangularView(entry: entry).widgetBackground(Color.clear)
        case .systemMedium: MediumView(entry: entry).widgetBackground(Theme.green)
        case .systemLarge: LargeView(entry: entry).widgetBackground(Theme.green)
        default: SmallView(entry: entry).widgetBackground(Theme.green)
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
            title = "Hawks Lunch"; date = ""; ok = false; note = "Open the app to load the menu"
            lunch = nil; breakfast = nil; day = entry.date
            return
        }
        let p = menu.pick(School.now(entry.date))
        day = p.day
        ok = p.ok
        title = p.ok ? (p.label == "Today" || p.label == "Tomorrow" ? p.label! : "Next school day") : "Next school day"
        date = School.shortLabel(p.day)
        note = p.ok ? nil : "\(School.monLong[School.month(p.day) - 1]) menu not posted yet"
        lunch = p.ok ? menu.serving(.lunch, p.day) : nil
        breakfast = p.ok ? menu.serving(.breakfast, p.day) : nil
    }

    static func text(_ s: Serving?) -> (main: String, sides: String) {
        switch s {
        case .items(let i)?: return (i.first ?? "", i.dropFirst().joined(separator: " · "))
        case .off(let t)?: return (t, "")
        case .picture?: return ("See the menu in the app", "")
        case .unreadable?: return ("See the school's menu", "")
        case .none: return ("Not posted yet", "")
        }
    }
}

struct SmallView: View {
    let entry: Entry
    var body: some View {
        let s = Shown(entry)
        VStack(alignment: .leading, spacing: 4) {
            HStack(spacing: 5) {
                Image(systemName: "fork.knife").font(.caption.weight(.bold))
                Text(s.title.uppercased()).font(.caption2.weight(.heavy)).tracking(0.8).lineLimit(1).minimumScaleFactor(0.7)
            }
            .foregroundColor(Theme.gold)
            if s.ok {
                let t = Shown.text(s.lunch)
                Text(t.main).font(.system(size: 17, weight: .heavy)).foregroundColor(.white)
                    .lineLimit(3).minimumScaleFactor(0.75)
                if !t.sides.isEmpty {
                    Text(t.sides).font(.caption).foregroundColor(.white.opacity(0.8)).lineLimit(2)
                }
            } else {
                Text(s.note ?? "").font(.subheadline.weight(.semibold)).foregroundColor(.white).lineLimit(4)
            }
            Spacer(minLength: 0)
            Text(s.date).font(.caption2.weight(.semibold)).foregroundColor(.white.opacity(0.7))
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }
}

struct MealBlock: View {
    let meal: MealID
    let serving: Serving?
    let lines: Int
    var body: some View {
        let t = Shown.text(serving)
        VStack(alignment: .leading, spacing: 2) {
            HStack(spacing: 4) {
                Image(systemName: meal.symbol)
                Text(meal.short.uppercased()).tracking(0.8)
            }
            .font(.caption2.weight(.heavy))
            .foregroundColor(meal == .lunch ? Color.white.opacity(0.85) : Theme.gold)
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
                Text(s.title.uppercased()).font(.caption.weight(.heavy)).tracking(0.8).foregroundColor(Theme.gold)
                Spacer()
                Text(s.date).font(.caption.weight(.semibold)).foregroundColor(.white.opacity(0.75))
            }
            if s.ok {
                HStack(alignment: .top, spacing: 14) {
                    MealBlock(meal: .breakfast, serving: s.breakfast, lines: 2)
                    MealBlock(meal: .lunch, serving: s.lunch, lines: 3)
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
                Text("HAWKS LUNCH").font(.caption.weight(.heavy)).tracking(1).foregroundColor(Theme.gold)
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
                        .background(hl ? Theme.gold : Color.white.opacity(0.12), in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                        VStack(alignment: .leading, spacing: 1) {
                            if menu.isSchoolDay(d) {
                                let l = Shown.text(menu.serving(.lunch, d)), b = Shown.text(menu.serving(.breakfast, d))
                                Text(l.main).font(.subheadline.weight(.heavy)).foregroundColor(.white).lineLimit(1)
                                Text((l.sides.isEmpty ? "" : l.sides + "  ·  ") + "Breakfast: " + b.main)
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
        let t = Shown.text(s.lunch)
        VStack(alignment: .leading, spacing: 1) {
            HStack(spacing: 4) {
                Image(systemName: "fork.knife")
                Text("Lunch · \(s.title)")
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
        let t = Shown.text(s.lunch)
        Label(s.ok ? "\(s.title): \(t.main)" : (s.note ?? "Hawks Lunch"), systemImage: "fork.knife")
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
