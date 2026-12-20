import AVFoundation
import SwiftUI
import UIKit

struct ContentView: View {
    @StateObject private var cam = CameraModel()
    @State private var showSettings = false
    @State private var insets = UIEdgeInsets(top: 59, left: 0, bottom: 34, right: 0)
    @Environment(\.scenePhase) private var phase

    var body: some View {
        GeometryReader { geo in
            let w = geo.size.width
            let vfH = (w * 4 / 3).rounded()
            VStack(spacing: 0) {
                EarsView(cam: cam).frame(height: max(insets.top, 24))
                TopBar(cam: cam, showSettings: $showSettings).frame(height: 44)
                Viewfinder(cam: cam).frame(width: w, height: vfH).clipped()
                ParamBar(cam: cam).frame(height: 64)
                BottomBar(cam: cam).frame(maxHeight: .infinity)
                Color.clear.frame(height: max(insets.bottom, 8))
            }
            .frame(width: w, height: geo.size.height)
        }
        .background(Color.black)
        .ignoresSafeArea()
        .preferredColorScheme(.dark)
        .statusBarHidden(true)
        .persistentSystemOverlays(.hidden)
        .sheet(isPresented: $showSettings) { SettingsSheet(cam: cam) }
        .onAppear {
            if let win = UIApplication.shared.connectedScenes.compactMap({ ($0 as? UIWindowScene)?.keyWindow }).first {
                insets = win.safeAreaInsets
            }
            UIApplication.shared.isIdleTimerDisabled = true
            cam.start()
        }
        .onChange(of: phase) { _, p in
            if p == .active { cam.start() } else if p == .background { cam.stop() }
        }
    }
}

// «Ушки» у Dynamic Island: формат и сколько кадров влезет.
struct EarsView: View {
    @ObservedObject var cam: CameraModel
    var body: some View {
        HStack {
            Text(cam.format.title + " · \(cam.megapixels) Мп")
            Spacer()
            Text(cam.saving > 0 ? "сохраняю…" : "≈ \(cam.shotsLeft) кадров")
        }
        .font(.system(size: 12, weight: .semibold))
        .foregroundColor(.white.opacity(0.9))
        .padding(.horizontal, 30)
        .padding(.top, 6)
        .frame(maxHeight: .infinity, alignment: .center)
    }
}

struct TopBar: View {
    @ObservedObject var cam: CameraModel
    @Binding var showSettings: Bool

    var body: some View {
        HStack(spacing: 6) {
            chip(cam.auto.count == Param.allCases.count && !cam.aeafLocked ? "AUTO" : "AUTO ⟲", on: cam.auto.count == Param.allCases.count) {
                cam.allAuto()
            }
            chip(icon: flashIcon, on: cam.flash != .off) { cam.cycleFlash() }
            chip(icon: "timer", text: cam.timerSec == 0 ? nil : "\(cam.timerSec)с", on: cam.timerSec > 0) { cam.cycleTimer() }
            chip(icon: "grid", on: cam.grid) { cam.grid.toggle() }
            chip("ZEBRA", on: cam.zebra) { cam.zebra.toggle() }
            chip(icon: "ellipsis", on: false) { showSettings = true }
        }
        .padding(.horizontal, 10)
    }

    private var flashIcon: String {
        switch cam.flash {
        case .on: return "bolt.fill"
        case .auto: return "bolt.badge.automatic"
        default: return "bolt.slash"
        }
    }

    private func chip(_ text: String? = nil, icon: String? = nil, text t2: String? = nil, on: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 3) {
                if let icon = icon { Image(systemName: icon).font(.system(size: 13, weight: .semibold)) }
                if let t = text ?? t2 { Text(t).font(.system(size: 12, weight: .bold)) }
            }
            .frame(maxWidth: .infinity, minHeight: 30)
            .foregroundColor(on ? .black : .white.opacity(0.85))
            .background(RoundedRectangle(cornerRadius: 8).fill(on ? Color.accent : Color.panel))
        }
        .buttonStyle(.plain)
    }
}

struct Viewfinder: View {
    @ObservedObject var cam: CameraModel

    var body: some View {
        GeometryReader { g in
            let size = g.size
            ZStack {
                ZStack {
                    if cam.isDemo { DemoScene() } else { CameraPreview(cam: cam) }
                    if let o = cam.overlay {
                        Image(decorative: o, scale: 1).resizable().interpolation(.none).allowsHitTesting(false)
                    }
                }
                .scaleEffect(cam.focusing ? 4 : 1, anchor: UnitPoint(x: cam.focusPoint.x, y: cam.focusPoint.y))
                .animation(.easeOut(duration: 0.15), value: cam.focusing)

                TouchLayer(cam: cam)

                if cam.grid { GridLines().allowsHitTesting(false) }
                if cam.levelOn { LevelView(roll: cam.roll).allowsHitTesting(false) }

                if cam.pointSet && !cam.focusing {
                    FocusMark(locked: cam.aeafLocked, manual: !cam.auto.contains(.focus))
                        .position(x: cam.focusPoint.x * size.width, y: cam.focusPoint.y * size.height)
                        .allowsHitTesting(false)
                    SunMark()
                        .position(x: cam.exposurePoint.x * size.width, y: cam.exposurePoint.y * size.height)
                        .gesture(DragGesture().onChanged { v in
                            cam.moveExposure(to: CGPoint(x: clamp(v.location.x / size.width, 0, 1),
                                                         y: clamp(v.location.y / size.height, 0, 1)))
                        })
                }

                VStack {
                    HStack(alignment: .top) {
                        if cam.histogramOn { HistogramView(h: cam.histogram).frame(width: 100, height: 48) }
                        Spacer()
                        if cam.focusing { Badge(text: "лупа 4×") }
                        else if cam.aeafLocked { Badge(text: "AE/AF 🔒") }
                    }
                    .padding(8)
                    Spacer()
                    LensBar(cam: cam).padding(.bottom, 8)
                    if let p = cam.selected { WheelPanel(cam: cam, param: p) }
                }

                if cam.countdown > 0 {
                    Text("\(cam.countdown)").font(.system(size: 120, weight: .heavy)).foregroundColor(.white.opacity(0.85))
                        .allowsHitTesting(false)
                }
                if cam.blink { Color.black.allowsHitTesting(false) }
                if let m = cam.message {
                    VStack { Spacer(); Badge(text: m).padding(.bottom, 120) }
                        .onTapGesture { cam.message = nil }
                        .task { try? await Task.sleep(nanoseconds: 4_000_000_000); cam.message = nil }
                }
                if cam.denied {
                    VStack(spacing: 12) {
                        Text("Нет доступа к камере").font(.headline)
                        Button("Открыть Настройки") {
                            if let u = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(u) }
                        }
                    }
                    .padding(20).background(RoundedRectangle(cornerRadius: 14).fill(Color.panel))
                }
            }
        }
    }
}

struct Badge: View {
    let text: String
    var body: some View {
        Text(text).font(.system(size: 11, weight: .bold)).foregroundColor(.white)
            .padding(.horizontal, 7).padding(.vertical, 4)
            .background(RoundedRectangle(cornerRadius: 6).fill(Color.black.opacity(0.55)))
    }
}

struct FocusMark: View {
    let locked: Bool
    let manual: Bool
    var body: some View {
        ZStack(alignment: .topLeading) {
            Rectangle().stroke(Color.accent, lineWidth: 1.5).frame(width: 64, height: 64)
            Text(locked ? "AF 🔒" : "AF").font(.system(size: 10, weight: .bold)).foregroundColor(.accent).offset(y: -16)
        }
    }
}

struct SunMark: View {
    var body: some View {
        ZStack {
            Circle().stroke(style: StrokeStyle(lineWidth: 1.5, dash: [3, 3])).foregroundColor(.white)
            Image(systemName: "sun.max.fill").font(.system(size: 13)).foregroundColor(.white)
        }
        .frame(width: 34, height: 34)
        .contentShape(Rectangle().inset(by: -10))
    }
}

struct GridLines: View {
    var body: some View {
        GeometryReader { g in
            Path { p in
                for i in 1...2 {
                    let x = g.size.width * CGFloat(i) / 3, y = g.size.height * CGFloat(i) / 3
                    p.move(to: CGPoint(x: x, y: 0)); p.addLine(to: CGPoint(x: x, y: g.size.height))
                    p.move(to: CGPoint(x: 0, y: y)); p.addLine(to: CGPoint(x: g.size.width, y: y))
                }
            }
            .stroke(Color.white.opacity(0.35), lineWidth: 0.7)
        }
    }
}

struct LevelView: View {
    let roll: Double
    var body: some View {
        let ok = abs(roll) < 0.7
        HStack(spacing: 10) {
            Capsule().fill(Color.white.opacity(0.8)).frame(width: 28, height: 2)
            Capsule().fill(ok ? Color.accent : Color.white).frame(width: 110, height: ok ? 3 : 2)
                .rotationEffect(.degrees(-roll))
            Capsule().fill(Color.white.opacity(0.8)).frame(width: 28, height: 2)
        }
        .opacity(abs(roll) > 25 ? 0 : 1)
    }
}

struct HistogramView: View {
    let h: Histogram
    var body: some View {
        Canvas { ctx, size in
            func path(_ a: [Float], fill: Bool) -> Path {
                var p = Path()
                guard a.count > 1 else { return p }
                let dx = size.width / CGFloat(a.count - 1)
                p.move(to: CGPoint(x: 0, y: size.height))
                for (i, v) in a.enumerated() { p.addLine(to: CGPoint(x: CGFloat(i) * dx, y: size.height * (1 - CGFloat(v) * 0.95))) }
                p.addLine(to: CGPoint(x: size.width, y: size.height))
                if fill { p.closeSubpath() }
                return p
            }
            ctx.fill(path(h.luma, fill: true), with: .color(.white.opacity(0.55)))
            ctx.stroke(path(h.r, fill: false), with: .color(.red.opacity(0.7)), lineWidth: 1)
            ctx.stroke(path(h.g, fill: false), with: .color(.green.opacity(0.7)), lineWidth: 1)
            ctx.stroke(path(h.b, fill: false), with: .color(.blue.opacity(0.8)), lineWidth: 1)
            if h.clipHigh { ctx.fill(Path(CGRect(x: size.width - 3, y: 0, width: 3, height: size.height)), with: .color(.red)) }
            if h.clipLow { ctx.fill(Path(CGRect(x: 0, y: 0, width: 3, height: size.height)), with: .color(.blue)) }
        }
        .background(RoundedRectangle(cornerRadius: 6).fill(Color.black.opacity(0.45)))
        .clipShape(RoundedRectangle(cornerRadius: 6))
        .allowsHitTesting(false)
    }
}

struct LensBar: View {
    @ObservedObject var cam: CameraModel
    var body: some View {
        HStack(spacing: 6) {
            ForEach(cam.lenses) { l in
                let on = l.id == cam.lensID
                Button { cam.selectLens(l.id) } label: {
                    Text(on ? cam.zoomLabel : l.label)
                        .font(.system(size: on ? 13 : 12, weight: .bold))
                        .foregroundColor(on ? .black : .white)
                        .frame(width: 38, height: 38)
                        .background(Circle().fill(on ? Color.accent : Color.black.opacity(0.55)))
                }
                .buttonStyle(.plain)
            }
        }
        .padding(4)
        .background(Capsule().fill(Color.black.opacity(0.35)))
    }
}

// Колесо выбранного параметра + быстрые кнопки.
struct WheelPanel: View {
    @ObservedObject var cam: CameraModel
    let param: Param

    var body: some View {
        let vals = cam.values(for: param)
        VStack(spacing: 2) {
            HStack(spacing: 6) {
                small(cam.auto.contains(param) && param != .ev ? "АВТО ✓" : "АВТО", on: cam.auto.contains(param) && param != .ev) {
                    if param == .ev { cam.ev = 0; cam.setValue(.ev, index: cam.index(for: .ev)) } else { cam.setAuto(param, true) }
                }
                if param == .wb {
                    small("5500", icon: "sun.max.fill", on: false) { cam.wbPreset(5500) }
                    small("6500", icon: "cloud.fill", on: false) { cam.wbPreset(6500) }
                    small("3200", icon: "lightbulb.fill", on: false) { cam.wbPreset(3200) }
                    small("4000", icon: "light.cylindrical.ceiling.fill", on: false) { cam.wbPreset(4000) }
                    small(cam.wbTint ? "ОТТЕНОК" : "K", on: cam.wbTint) { cam.wbTint.toggle() }
                } else if param == .focus {
                    small("близко", on: false) { cam.setValue(.focus, index: 0) }
                    small("∞", on: false) { cam.setValue(.focus, index: vals.count - 1) }
                    small(cam.peaking ? "ПИКИНГ ✓" : "ПИКИНГ", on: cam.peaking) { cam.peaking.toggle() }
                } else if param == .ev && cam.fullManualExposure {
                    Text("экспонометр: " + cam.text(.ev, cam.meter)).font(.system(size: 11, weight: .semibold)).foregroundColor(.white.opacity(0.8))
                }
                Spacer(minLength: 0)
            }
            .padding(.horizontal, 8)
            WheelView(count: vals.count, index: cam.index(for: param), majorEvery: cam.majorEvery(param),
                      labelEvery: param == .shutter ? 6 : 0,
                      label: { i in vals.indices.contains(i) ? cam.text(param, vals[i]) : "" },
                      onChange: { i in cam.setValue(param, index: i) },
                      onDrag: { d in if param == .focus { cam.focusing = d } })
                .frame(height: 50)
        }
        .padding(.top, 6)
        .background(LinearGradient(colors: [Color.black.opacity(0.35), Color.black.opacity(0.8)], startPoint: .top, endPoint: .bottom))
    }

    private func small(_ t: String, icon: String? = nil, on: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 3) {
                if let icon = icon { Image(systemName: icon).font(.system(size: 10, weight: .semibold)) }
                Text(t).font(.system(size: 11, weight: .bold))
            }
                .foregroundColor(on ? .black : .white)
                .padding(.horizontal, 8).frame(height: 24)
                .background(Capsule().fill(on ? Color.accent : Color.white.opacity(0.16)))
        }
        .buttonStyle(.plain)
    }
}

// Полоса параметров: тап — колесо, долгое нажатие — обратно в авто.
struct ParamBar: View {
    @ObservedObject var cam: CameraModel
    var body: some View {
        HStack(spacing: 0) {
            ForEach(Param.allCases) { p in
                let sel = cam.selected == p
                let manual = p == .ev ? (cam.fullManualExposure || abs(cam.ev) > 0.01) : !cam.auto.contains(p)
                ZStack(alignment: .topTrailing) {
                    VStack(spacing: 2) {
                        Text(p.title).font(.system(size: 9.5, weight: .bold)).foregroundColor(Color(white: 0.56))
                        Text(cam.chipText(p)).font(.system(size: 16, weight: .bold).monospacedDigit())
                            .foregroundColor(sel ? .accent : .white).lineLimit(1).minimumScaleFactor(0.6)
                    }
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    Text(manual ? "M" : "A").font(.system(size: 8.5, weight: .heavy))
                        .foregroundColor(manual ? .black : Color(white: 0.8))
                        .padding(.horizontal, 3)
                        .background(RoundedRectangle(cornerRadius: 3).fill(manual ? Color.accent : Color(white: 0.23)))
                        .padding(5)
                }
                .background(sel ? Color(red: 0.12, green: 0.11, blue: 0.07) : Color.clear)
                .overlay(alignment: .top) { if sel { Rectangle().fill(Color.accent).frame(height: 2).padding(.horizontal, 8) } }
                .overlay(alignment: .trailing) { Rectangle().fill(Color(white: 0.12)).frame(width: 1) }
                .contentShape(Rectangle())
                .onTapGesture { cam.selected = sel ? nil : p }
                .onLongPressGesture(minimumDuration: 0.45) {
                    if p == .ev { cam.ev = 0; cam.setValue(.ev, index: cam.index(for: .ev)) } else { cam.setAuto(p, true) }
                    UIImpactFeedbackGenerator(style: .medium).impactOccurred()
                }
            }
        }
        .background(Color(red: 0.045, green: 0.045, blue: 0.05))
        .overlay(alignment: .top) { Rectangle().fill(Color(white: 0.13)).frame(height: 1) }
    }
}

struct BottomBar: View {
    @ObservedObject var cam: CameraModel
    @State private var holdTask: DispatchWorkItem?
    @State private var bursting = false
    @State private var pressed = false

    var body: some View {
        HStack {
            Button {
                if let u = URL(string: "photos-redirect://") { UIApplication.shared.open(u) }
            } label: {
                Group {
                    if let t = cam.thumbnail { Image(uiImage: t).resizable().scaledToFill() }
                    else { LinearGradient(colors: [Color(white: 0.85), Color(red: 0.18, green: 0.29, blue: 0.48)], startPoint: .topLeading, endPoint: .bottomTrailing) }
                }
                .frame(width: 56, height: 56)
                .clipShape(RoundedRectangle(cornerRadius: 10))
                .overlay(RoundedRectangle(cornerRadius: 10).stroke(Color(white: 0.25), lineWidth: 2))
            }
            .buttonStyle(.plain)

            Spacer()

            ZStack {
                Circle().stroke(Color.white, lineWidth: 4).frame(width: 80, height: 80)
                Circle().fill(bursting ? Color.accent : Color.white).frame(width: pressed ? 58 : 64, height: pressed ? 58 : 64)
                if cam.saving > 0 { ProgressView().tint(.black) }
            }
            .contentShape(Circle())
            .gesture(
                DragGesture(minimumDistance: 0)
                    .onChanged { _ in
                        guard !pressed else { return }
                        pressed = true
                        let task = DispatchWorkItem { bursting = true; cam.burst(true) }
                        holdTask = task
                        DispatchQueue.main.asyncAfter(deadline: .now() + 0.45, execute: task)
                    }
                    .onEnded { _ in
                        pressed = false
                        holdTask?.cancel()
                        if bursting { bursting = false; cam.burst(false) } else { cam.shutterTap() }
                    }
            )

            Spacer()

            VStack(spacing: 8) {
                Menu {
                    ForEach(PhotoFormat.allCases) { f in
                        if f != .proRaw || cam.proRawSupported {
                            Button { cam.format = f } label: { if cam.format == f { Label(f.title, systemImage: "checkmark") } else { Text(f.title) } }
                        }
                    }
                } label: {
                    pill(cam.format.short, on: cam.format.isRaw)
                }
                Button { cam.bracket.toggle() } label: { pill(cam.bracket ? "БРЕК ±\(Int(cam.bracketStep))" : "БРЕК", on: cam.bracket) }
                    .buttonStyle(.plain)
            }
        }
        .padding(.horizontal, 24)
    }

    private func pill(_ t: String, on: Bool) -> some View {
        Text(t).font(.system(size: 11, weight: .heavy))
            .foregroundColor(on ? .black : .white)
            .frame(width: 64, height: 28)
            .background(Capsule().fill(on ? Color.accent : Color.panel))
    }
}

struct SettingsSheet: View {
    @ObservedObject var cam: CameraModel
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            Form {
                Section("Снимок") {
                    Picker("Формат", selection: $cam.format) {
                        ForEach(PhotoFormat.allCases.filter { $0 != .proRaw || cam.proRawSupported }) { Text($0.title).tag($0) }
                    }
                    Picker("Размер", selection: $cam.megapixels) {
                        ForEach(cam.availableMP, id: \.self) { Text("\($0) Мп").tag($0) }
                    }
                    Toggle("Брекетинг (3 кадра)", isOn: $cam.bracket)
                    Picker("Шаг брекетинга", selection: $cam.bracketStep) {
                        Text("±1 EV").tag(1.0); Text("±2 EV").tag(2.0)
                    }
                }
                Section("Видоискатель") {
                    Toggle("Гистограмма", isOn: $cam.histogramOn)
                    Toggle("Зебра — пересветы", isOn: $cam.zebra)
                    Toggle("Подсветка резкости (ручной фокус)", isOn: $cam.peaking)
                    Toggle("Сетка", isOn: $cam.grid)
                    Toggle("Горизонт", isOn: $cam.levelOn)
                }
                Section("Подсказки") {
                    Text("Тап по параметру — колесо; долгое нажатие — обратно в авто.")
                    Text("Тап по кадру — фокус и экспозиция; долгое нажатие — блокировка AE/AF; ☀︎ можно перетащить.")
                    Text("Спуск: кнопка, громкость, щелчок AirPods; удержание кнопки — серия.")
                    Text("48 Мп — только объектив 1× и форматы ProRAW/HEIF/JPEG. RAW и брекетинг — 12 Мп.")
                }
                Section {
                    Text("SUM Камера \(Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "")")
                        .foregroundColor(.secondary)
                }
            }
            .navigationTitle("Настройки")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Готово") { dismiss() } } }
        }
        .presentationDetents([.medium, .large])
    }
}

// Демо-картинка для симулятора (там нет камеры).
struct DemoScene: View {
    var body: some View {
        GeometryReader { g in
            let w = g.size.width, h = g.size.height
            ZStack {
                LinearGradient(colors: [Color(red: 0.96, green: 0.95, blue: 0.92), Color(red: 0.81, green: 0.78, blue: 0.71),
                                        Color(red: 0.55, green: 0.5, blue: 0.44)], startPoint: .top, endPoint: .bottom)
                Ellipse().fill(Color(red: 0.15, green: 0.25, blue: 0.43)).frame(width: w * 0.62, height: h * 0.72)
                    .position(x: w * 0.53, y: h * 0.74)
                Ellipse().fill(Color(red: 0.78, green: 0.6, blue: 0.48)).frame(width: w * 0.3, height: h * 0.5)
                    .position(x: w * 0.53, y: h * 0.62)
                Circle().fill(Color(red: 0.86, green: 0.71, blue: 0.6)).frame(width: w * 0.18)
                    .position(x: w * 0.53, y: h * 0.27)
                Capsule().fill(Color.white).frame(width: w * 0.3, height: h * 0.12).position(x: w * 0.2, y: h * 0.14)
            }
        }
    }
}
