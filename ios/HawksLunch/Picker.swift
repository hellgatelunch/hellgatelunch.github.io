// Choosing schools: the list (the first thing a new family sees once there is more than one school), the small
// switcher under Day / Week / Month, and the "Your schools" tile. Families only pick; schools are added on the
// add-a-school site. The same look and rules as the website (web/app.js).
import SwiftUI
import UIKit

// MARK: - Logos

/// Each school's logo. Hellgate's is in the app; the others are downloaded once and kept on the phone. (A new logo has
/// a new name, so a kept one is never out of date.)
enum Logos {
    private static let memory = NSCache<NSString, UIImage>()

    private static func file(_ s: SchoolInfo) -> URL? {
        guard let dir = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first?.appendingPathComponent("logos", isDirectory: true),
              let name = s.logo.split(separator: "/").last else { return nil }
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir.appendingPathComponent(String(name))
    }

    static func saved(_ s: SchoolInfo) -> UIImage? {
        if s.isFirst { return UIImage(named: "HawksLogo") }
        if let hit = memory.object(forKey: s.logo as NSString) { return hit }
        guard let f = file(s), let data = try? Data(contentsOf: f), let image = UIImage(data: data) else { return nil }
        memory.setObject(image, forKey: s.logo as NSString)
        return image
    }

    static func fetch(_ s: SchoolInfo) async -> UIImage? {
        if let have = saved(s) { return have }
        guard let url = URL(string: s.logo, relativeTo: School.site)?.absoluteURL,
              let (data, resp) = try? await URLSession.shared.data(from: url),
              (resp as? HTTPURLResponse)?.statusCode == 200, data.count < 3_000_000, let image = UIImage(data: data) else { return nil }
        if let f = file(s) { try? data.write(to: f, options: .atomic) }
        memory.setObject(image, forKey: s.logo as NSString)
        return image
    }
}

/// A school's logo, always in the same space whatever its shape. Give it a width.
struct SchoolLogo: View {
    let school: SchoolInfo
    @State private var image: UIImage?
    var body: some View {
        Color.clear.aspectRatio(774 / 448, contentMode: .fit)
            .overlay {
                if let ui = image ?? Logos.saved(school) { Image(uiImage: ui).resizable().interpolation(.high).scaledToFit() }
            }
            .task(id: school.logo) { image = await Logos.fetch(school) }
            .accessibilityHidden(true)
    }
}

// MARK: - The list

/// Where the picked school's tile and its logo are on the screen, so it can grow from there.
struct Spot: Equatable { var tile = CGRect.zero, logo = CGRect.zero }

private struct Spots: PreferenceKey {
    static let defaultValue: [String: Spot] = [:]
    static func reduce(value: inout [String: Spot], nextValue: () -> [String: Spot]) {
        value.merge(nextValue()) { a, b in Spot(tile: a.tile == .zero ? b.tile : a.tile, logo: a.logo == .zero ? b.logo : a.logo) }
    }
}

struct PickerView: View {
    @EnvironmentObject var m: AppModel
    let hidden: String?                                  // its logo is on its way to the middle of the screen
    let done: ([String], Spot?) -> Void
    let close: () -> Void
    @State private var want: [String]
    @State private var search = ""
    @State private var spots: [String: Spot] = [:]
    @FocusState private var typing: Bool

    init(mine: [SchoolInfo], hidden: String?, done: @escaping ([String], Spot?) -> Void, close: @escaping () -> Void) {
        self.hidden = hidden; self.done = done; self.close = close
        _want = State(initialValue: mine.map(\.id))
    }

    private static func plain(_ s: String) -> String {
        String(s.folding(options: [.diacriticInsensitive, .caseInsensitive], locale: nil).map { $0.isLetter || $0.isNumber ? $0 : " " })
    }
    private var hits: [SchoolInfo] {
        let words = Self.plain(search).split(separator: " ")
        return m.schools.filter { s in
            let t = " " + Self.plain("\(s.name) \(s.full) \(s.town)")
            return words.allSatisfy { t.contains(" " + $0) }
        }
    }

    var body: some View {
        let several = m.schools.count > 1, full = want.count >= SchoolInfo.most
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 10) {
                HStack(spacing: 9) {
                    GlyphView(.lunch, size: 21).foregroundColor(Theme.bg)
                        .frame(width: 34, height: 34).background(Theme.ink, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                    Text(Brand.name).font(.hl(16, .bold)).foregroundColor(Theme.ink)
                    Spacer(minLength: 0)
                    if !m.mine.isEmpty { Button(action: close) { QuietLabel("Close", color: Theme.card) }.buttonStyle(.plain) }
                }
                .frame(minHeight: 44)
                Text("Find your school").font(.hl(41, .black)).tracking(-1.6).foregroundColor(Theme.ink)
                    .lineLimit(1).minimumScaleFactor(0.7).padding(.top, 14).accessibilityAddTraits(.isHeader)
                if let gone = m.gone {
                    Text(gone).font(.hl(16, .medium)).foregroundColor(Theme.ink).frame(maxWidth: .infinity, alignment: .leading)
                        .padding(.horizontal, 16).padding(.vertical, 14)
                        .background(Theme.card, in: RoundedRectangle(cornerRadius: 20, style: .continuous)).padding(.bottom, 4)
                }
                if several {
                    Text("Pick up to \(SchoolInfo.most) schools.").font(.hl(16)).foregroundColor(Theme.muted).padding(.top, -4).padding(.bottom, 6)
                    HStack(spacing: 10) {
                        GlyphView(.search, size: 22).foregroundColor(Theme.muted)
                        TextField("", text: $search, prompt: Text("School or town").foregroundColor(Theme.muted))
                            .font(.hl(17, .medium)).foregroundColor(Theme.ink).focused($typing)
                            .autocorrectionDisabled().submitLabel(.done).accessibilityLabel("School or town")
                    }
                    .padding(.horizontal, 18).frame(minHeight: 58)
                    .background(Theme.card, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
                    .contentShape(Rectangle()).onTapGesture { typing = true }
                }
                let found = hits
                ForEach(found) { row($0, full: full) }
                if found.isEmpty && (several || m.gone == nil) {
                    VStack(alignment: .leading, spacing: 6) {
                        Text(several ? "No school found" : "No schools yet").font(.hl(20, .heavy)).foregroundColor(Theme.ink)
                        Text(several ? "Check the spelling, or search by town." : "Please check back soon.").font(.hl(15)).foregroundColor(Theme.muted)
                    }
                    .tile(h: 18, v: 18)
                }
            }
            .padding(.horizontal, 16).padding(.top, 8).padding(.bottom, 12)
            .frame(maxWidth: 480).frame(maxWidth: .infinity)
        }
        .scrollDismissesKeyboard(.immediately)
        .safeAreaInset(edge: .bottom, spacing: 0) { if !m.schools.isEmpty { foot(full && m.schools.count > SchoolInfo.most) } }
        .background(Theme.bg.ignoresSafeArea())
        .onPreferenceChange(Spots.self) { spots = $0 }
        .accessibilityAddTraits(.isModal)
        .accessibilityAction(.escape) { if !m.mine.isEmpty { close() } }
    }

    private func row(_ s: SchoolInfo, full: Bool) -> some View {
        let on = want.contains(s.id), shape = RoundedRectangle(cornerRadius: 26, style: .continuous)
        return Button {
            if on { want.removeAll { $0 == s.id } } else if !full { want.append(s.id) }
        } label: {
            HStack(spacing: 12) {
                ZStack {
                    if on {
                        Circle().fill(.white)
                        GlyphView(.check, size: 19, weight: 3.2).foregroundColor(Color(hex: s.main))
                    } else {
                        Circle().strokeBorder(.white.opacity(0.7), lineWidth: 2)
                    }
                }
                .frame(width: 28, height: 28)
                VStack(alignment: .leading, spacing: 5) {
                    Name(text: s.name, size: 23, color: .white)
                    if !s.town.isEmpty { Text(s.town).font(.hl(14.5)).foregroundColor(.white.opacity(0.86)).multilineTextAlignment(.leading) }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                SchoolLogo(school: s).frame(width: 112)
                    .opacity(hidden == s.id ? 0 : 1)
                    .background(GeometryReader { Color.clear.preference(key: Spots.self, value: [s.id: Spot(logo: $0.frame(in: .global))]) })
            }
            .padding(.leading, 18).padding(.trailing, 14).padding(.vertical, 14)
            .frame(minHeight: 112)
            .background(Color(hex: s.main), in: shape)
            .background(GeometryReader { Color.clear.preference(key: Spots.self, value: [s.id: Spot(tile: $0.frame(in: .global))]) })
            .contentShape(shape)
        }
        .buttonStyle(Still())
        .opacity(full && !on ? 0.4 : 1)
        .disabled(full && !on)
        .accessibilityLabel(s.town.isEmpty ? s.name : "\(s.name), \(s.town)")
        .accessibilityAddTraits(on ? .isSelected : [])
    }

    private func foot(_ note: Bool) -> some View {
        VStack(spacing: 10) {
            if note { Text("Uncheck one to pick another.").font(.hl(14.5, .bold)).foregroundColor(Theme.ink) }
            Button { typing = false; done(want, want.first.flatMap { spots[$0] }) } label: {
                Text(want.isEmpty ? "Pick a school" : want.count == 1 ? "Show menu" : "Show \(want.count) schools")
                    .font(.hl(17, .bold))
                    .foregroundColor(want.isEmpty ? Theme.muted : Theme.bg)
                    .frame(maxWidth: .infinity, minHeight: 56)
                    .background(want.isEmpty ? Theme.card : Theme.ink, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
            }
            .buttonStyle(Still())
            .disabled(want.isEmpty)
        }
        .padding(.horizontal, 16).padding(.top, note ? 36 : 22).padding(.bottom, 10)     // the note stays clear of the tiles fading out behind it
        .frame(maxWidth: 480).frame(maxWidth: .infinity)
        .background(LinearGradient(stops: [.init(color: Theme.bg.opacity(0), location: 0), .init(color: Theme.bg, location: 0.24)], startPoint: .top, endPoint: .bottom).ignoresSafeArea())
    }
}

/// Like .plain, but a button that can't be used keeps its own look instead of fading a second time.
struct Still: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View { configuration.label.opacity(configuration.isPressed ? 0.75 : 1) }
}

/// The picked school's own tile grows until its color fills the screen, and its logo goes to the middle. Then the
/// app's usual opening takes over from exactly that picture.
struct Grow: View {
    let school: SchoolInfo
    let from: Spot?
    let p: CGFloat           // 0 = the tile in the list, 1 = the whole screen

    var body: some View {
        GeometryReader { g in
            let W = g.size.width, H = g.size.height, big = CGSize(width: 250, height: 250 * 448 / 774)
            let a = from?.tile ?? CGRect(x: 0, y: 0, width: W, height: H)
            let l = from?.logo ?? CGRect(x: (W - big.width) / 2, y: (H - big.height) / 2, width: big.width, height: big.height)
            ZStack(alignment: .topLeading) {
                RoundedRectangle(cornerRadius: 26 * (1 - p), style: .continuous).fill(Color(hex: school.main))
                    .frame(width: mix(a.width, W), height: mix(a.height, H))
                    .offset(x: mix(a.minX, 0), y: mix(a.minY, 0))
                SchoolLogo(school: school)
                    .frame(width: mix(l.width, big.width), height: mix(l.height, big.height))
                    .offset(x: mix(l.minX, (W - big.width) / 2), y: mix(l.minY, (H - big.height) / 2))
            }
            .opacity(from == nil ? p : 1)
        }
        .ignoresSafeArea()
        .accessibilityHidden(true)
    }
    private func mix(_ a: CGFloat, _ b: CGFloat) -> CGFloat { a + (b - a) * p }
}

// MARK: - A family with several schools

/// Each school's logo and name, side by side under Day / Week / Month. A tap shows that school.
struct SchoolBar: View {
    @EnvironmentObject var m: AppModel
    @EnvironmentObject var nav: Nav
    let swap: (SchoolInfo) -> Void

    var body: some View {
        let three = m.mine.count > 2
        HStack(spacing: 10) {
            ForEach(m.mine) { s in
                let on = s.id == m.school.id
                Button { if nav.tapOK && !on { swap(s) } } label: {
                    Group {
                        if three {
                            VStack(spacing: 4) { SchoolLogo(school: s).frame(width: 47); name(s, 14, .center) }
                        } else {
                            HStack(spacing: 8) { SchoolLogo(school: s).frame(width: 47); name(s, 14.5, .leading); Spacer(minLength: 0) }
                        }
                    }
                    .padding(.horizontal, three ? 6 : 8).padding(.vertical, three ? 8 : 6)
                    .frame(maxWidth: .infinity, minHeight: three ? 86 : 62, maxHeight: .infinity)
                    .background(Color(hex: s.main), in: RoundedRectangle(cornerRadius: 20, style: .continuous))
                    .overlay { if on { RoundedRectangle(cornerRadius: 24, style: .continuous).strokeBorder(Theme.ink, lineWidth: 2.5).padding(-4.5) } }
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(s.name)
                .accessibilityAddTraits(on ? .isSelected : [])
            }
        }
        .fixedSize(horizontal: false, vertical: true)
        .padding(.vertical, 4)
    }

    private func name(_ s: SchoolInfo, _ size: CGFloat, _ to: TextAlignment) -> some View {
        Text(s.name).font(.hl(size, .bold)).foregroundColor(.white).multilineTextAlignment(to).lineLimit(3).minimumScaleFactor(0.8)
    }
}

/// This family's schools, and the way to choose others.
struct SchoolsTile: View {
    @EnvironmentObject var m: AppModel
    @EnvironmentObject var nav: Nav
    let swap: (SchoolInfo) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Your schools").font(.hl(16, .bold)).foregroundColor(Theme.ink).padding(.bottom, 2).accessibilityAddTraits(.isHeader)
            ForEach(m.mine.isEmpty ? [m.school] : m.mine) { s in
                let on = s.id == m.school.id
                Button { if nav.tapOK && !on { swap(s) } } label: {
                    HStack(spacing: 12) {
                        SchoolLogo(school: s).frame(width: 54).frame(width: 62, height: 42)
                            .background(Color(hex: s.main), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                        Text(s.name).font(.hl(15, .bold)).foregroundColor(Theme.ink).multilineTextAlignment(.leading)
                        Spacer(minLength: 0)
                        if on { GlyphView(.check, size: 21, weight: 3).foregroundColor(Theme.greenLine) }
                    }
                    .padding(.leading, 5).padding(.trailing, 14).padding(.vertical, 5)
                    .background(Theme.soft, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Your school: \(s.name)")
                .accessibilityAddTraits(on ? .isSelected : [])
            }
            Button { if nav.tapOK { withAnimation(nav.calm ? nil : .easeOut(duration: 0.2)) { m.picking = true } } } label: {
                Text("Choose schools").font(.hl(15, .bold)).foregroundColor(Theme.ink)
                    .frame(maxWidth: .infinity, minHeight: 44)
                    .background(Theme.soft, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
        }
        .tile()
    }
}
