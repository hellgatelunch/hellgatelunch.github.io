// The schools in the app, read from https://hawkslunch.netlify.app/data/schools.json (which that site makes from the
// school menu planner, see menu/planner.mjs).
// Every school has its own name, colors, logo and menu; everything else in the app is the same for all of them.
// Used by both the app and the widget extension.
import Foundation

/// The app's name, wherever the app says it.
enum Brand { static let name = "Big Sky Lunch" }

struct SchoolInfo: Identifiable, Equatable {
    let id: String
    let name: String
    let full: String
    let town: String
    let main: UInt32          // behind white words: lunch, the logo, today
    let high: UInt32          // the highlight: breakfast, School, filled hearts
    let light: UInt32         // the main color on a dark card
    let line: UInt32          // around a filled heart on a white card
    let meals: [MealID]
    let breakNote: String
    let salad: [Int: String]  // the line under lunch, Monday is 1
    let logo: String
    let menu: String
    let calendar: String

    /// The first school. Its menu, calendar and what's saved on the phone keep the names they've always had.
    static let firstID = "hellgate"
    var isFirst: Bool { id == Self.firstID }
    /// A family can pick this many.
    static let most = 3

    /// Changes when anything about how the school looks does.
    var look: String { "\(id) \(name) \(main) \(high) \(light) \(line) \(logo) \(meals.map(\.rawValue)) \(breakNote) \(salad.sorted { $0.key < $1.key })" }

    /// The same as BUILT_IN in menu/schools.mjs (a test keeps them equal): what the app has before the list was ever loaded.
    static let hellgate = SchoolInfo(
        id: "hellgate", name: "Hellgate Hawks", full: "Hellgate Elementary K-8", town: "Missoula, Montana",
        main: 0x29610B, high: 0xF2C200, light: 0x5DB52C, line: 0x7A5E00,
        meals: [.breakfast, .brk, .lunch], breakNote: "Middle school",
        salad: [1: "Salad bar: Bldg 3 and 4", 2: "No salad bar Tue", 3: "Salad bar: Bldg 4", 4: "Salad bar: Bldg 4", 5: "Salad bar: Bldg 3 and 4"],
        logo: "img/hawks-logo.png", menu: "data/menu.json", calendar: "calendar.ics")
}

enum SchoolList {
    private static let url = URL(string: "data/schools.json", relativeTo: School.site)!.absoluteURL
    private static let file = "schools.json"

    /// The last list downloaded, if any.
    static func cached() -> [SchoolInfo]? { Saved.read(file).flatMap { try? parse($0) } }

    /// Downloads the list (and keeps a copy for offline use).
    static func fetch() async throws -> [SchoolInfo] {
        var req = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 15)
        req.setValue("application/json", forHTTPHeaderField: "Accept")
        let (data, resp) = try await URLSession.shared.data(for: req)
        guard (resp as? HTTPURLResponse)?.statusCode == 200, data.count < 1_000_000 else { throw URLError(.badServerResponse) }
        let list = try parse(data)
        Saved.write(data, file)
        return list
    }

    // MARK: Parsing (strict: a school with anything odd is left out, never shown)

    static func parse(_ data: Data) throws -> [SchoolInfo] {
        guard let root = try JSONSerialization.jsonObject(with: data) as? [String: Any],
              (root["v"] as? NSNumber)?.intValue == 1, let list = root["schools"] as? [[String: Any]] else { throw URLError(.cannotParseResponse) }
        var seen = Set<String>()
        let good = list.compactMap(school).filter { seen.insert($0.id).inserted }
        // An empty list is an answer (every school is off); a list with nothing usable in it is trouble.
        if good.isEmpty && !list.isEmpty { throw URLError(.cannotParseResponse) }
        return good
    }

    private static func school(_ o: [String: Any]) -> SchoolInfo? {
        guard let id = o["id"] as? String, fits(id, #"^[a-z0-9][a-z0-9-]{0,39}$"#),
              let name = words(o["name"], 60), !name.isEmpty, let town = words(o["town"], 60),
              let c = o["colors"] as? [String: Any], let main = color(c["main"]), let high = color(c["high"]),
              let light = color(c["light"]), let line = color(c["line"]),
              let logo = o["logo"] as? String, fits(logo, #"^(img/hawks-logo\.png|data/schools/[a-z0-9-]{1,40}/[a-z0-9-]{1,60}\.png)$"#),
              let served = o["meals"] as? [String] else { return nil }
        let first = id == SchoolInfo.firstID, at = "data/schools/\(id)/"
        let meals = MealID.allCases.filter { served.contains($0.rawValue) }
        guard !meals.isEmpty, o["menu"] as? String == (first ? "data/menu.json" : at + "menu.json"),
              o["calendar"] as? String == (first ? "calendar.ics" : at + "calendar.ics") else { return nil }
        var salad: [Int: String] = [:]
        for (day, v) in o["salad"] as? [String: Any] ?? [:] {
            if let d = Int(day), (1...5).contains(d), let t = words(v, 80), !t.isEmpty { salad[d] = t }
        }
        return SchoolInfo(id: id, name: name, full: words(o["full"], 100) ?? "", town: town, main: main, high: high, light: light, line: line,
                          meals: meals, breakNote: words(o["breakNote"], 40) ?? "", salad: salad, logo: logo,
                          menu: o["menu"] as? String ?? "", calendar: o["calendar"] as? String ?? "")
    }

    private static func fits(_ s: String, _ pattern: String) -> Bool { s.range(of: pattern, options: .regularExpression) != nil }
    private static func color(_ v: Any?) -> UInt32? {
        guard let s = v as? String, fits(s, "^#[0-9A-F]{6}$") else { return nil }
        return UInt32(s.dropFirst(), radix: 16)
    }
    private static func words(_ v: Any?, _ max: Int) -> String? {
        guard let s = v as? String, s.count <= max,
              s.rangeOfCharacter(from: CharacterSet.controlCharacters.union(CharacterSet(charactersIn: "<>"))) == nil else { return nil }
        return s
    }
}
