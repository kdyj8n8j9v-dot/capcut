import AVFoundation
import Combine
import CoreMotion
import Photos
import UIKit

// Параметры, которые можно держать в авто или ручном режиме.
enum Param: String, CaseIterable, Identifiable {
    case wb, iso, shutter, ev, focus
    var id: String { rawValue }
    var title: String {
        switch self {
        case .wb: return "ББ"
        case .iso: return "ISO"
        case .shutter: return "ВЫДЕРЖКА"
        case .ev: return "ЭКСП."
        case .focus: return "ФОКУС"
        }
    }
}

enum PhotoFormat: String, CaseIterable, Identifiable {
    case proRaw, raw, rawHeif, heif, jpeg
    var id: String { rawValue }
    var title: String {
        switch self {
        case .proRaw: return "ProRAW"
        case .raw: return "RAW"
        case .rawHeif: return "RAW+HEIF"
        case .heif: return "HEIF"
        case .jpeg: return "JPEG"
        }
    }
    var short: String {
        switch self {
        case .proRaw: return "PRORAW"
        case .raw: return "RAW"
        case .rawHeif: return "RAW+H"
        case .heif: return "HEIF"
        case .jpeg: return "JPEG"
        }
    }
    var isRaw: Bool { self == .proRaw || self == .raw || self == .rawHeif }
}

struct Lens: Identifiable, Equatable {
    let id: String
    let label: String
    let device: AVCaptureDevice?
    let zoom: CGFloat
    static func == (a: Lens, b: Lens) -> Bool { a.id == b.id }
}

func clamp<T: Comparable>(_ v: T, _ lo: T, _ hi: T) -> T { min(max(v, lo), hi) }

final class CameraModel: NSObject, ObservableObject {
    let session = AVCaptureSession()
    private let sessionQueue = DispatchQueue(label: "camera.session")
    private let videoQueue = DispatchQueue(label: "camera.video", qos: .userInitiated)
    private let photoOutput = AVCapturePhotoOutput()
    private let videoOutput = AVCaptureVideoDataOutput()
    private var input: AVCaptureDeviceInput?
    private(set) var device: AVCaptureDevice?
    let analyzer = FrameAnalyzer()
    private let motion = CMMotionManager()
    private var delegates: [Int64: PhotoCaptureDelegate] = [:]
    private var pollTimer: Timer?
    private var burstTimer: Timer?
    private var countdownTimer: Timer?
    private var configured = false
    private var lastApplied = Date.distantPast
    private var tick = 0
    private let defaults = UserDefaults.standard

    // Состояние
    @Published var isDemo = false
    @Published var denied = false
    @Published var lenses: [Lens] = []
    @Published var lensID = "1"
    @Published var auto: Set<Param> = Set(Param.allCases) { didSet { syncAnalyzer() } }
    @Published var shutter: Double = 1.0 / 125
    @Published var iso: Double = 100
    @Published var kelvin: Double = 5500
    @Published var tint: Double = 0
    @Published var wbTint = false
    @Published var ev: Double = 0
    @Published var meter: Double = 0
    @Published var focus: Double = 0.5
    @Published var zoom: CGFloat = 1
    @Published var selected: Param?
    @Published var focusing = false { didSet { syncAnalyzer() } }
    @Published var focusPoint = CGPoint(x: 0.5, y: 0.5)
    @Published var exposurePoint = CGPoint(x: 0.5, y: 0.5)
    @Published var pointSet = false
    @Published var aeafLocked = false
    @Published var availableMP: [Int] = [12]
    @Published var proRawSupported = false
    @Published var flash: AVCaptureDevice.FlashMode = .off
    @Published var timerSec = 0
    @Published var countdown = 0
    @Published var roll: Double = 0
    @Published var histogram = Histogram.empty
    @Published var overlay: CGImage?
    @Published var thumbnail: UIImage?
    @Published var shotsLeft = 0
    @Published var blink = false
    @Published var saving = 0
    @Published var message: String?

    // Настройки (запоминаются)
    @Published var format: PhotoFormat { didSet { defaults.set(format.rawValue, forKey: "format"); formatChanged() } }
    @Published var megapixels: Int { didSet { defaults.set(megapixels, forKey: "mp"); updateShotsLeft() } }
    @Published var grid: Bool { didSet { defaults.set(grid, forKey: "grid") } }
    @Published var zebra: Bool { didSet { defaults.set(zebra, forKey: "zebra"); syncAnalyzer() } }
    @Published var peaking: Bool { didSet { defaults.set(peaking, forKey: "peaking"); syncAnalyzer() } }
    @Published var histogramOn: Bool { didSet { defaults.set(histogramOn, forKey: "hist") } }
    @Published var levelOn: Bool { didSet { defaults.set(levelOn, forKey: "level") } }
    @Published var bracket: Bool { didSet { defaults.set(bracket, forKey: "bracket") } }
    @Published var bracketStep: Double { didSet { defaults.set(bracketStep, forKey: "bracketStep") } }

    private var gravity = CGVector(dx: 0, dy: -1)

    override init() {
        let d = UserDefaults.standard
        format = PhotoFormat(rawValue: d.string(forKey: "format") ?? "") ?? .heif
        megapixels = d.object(forKey: "mp") as? Int ?? 12
        grid = d.object(forKey: "grid") as? Bool ?? true
        zebra = d.object(forKey: "zebra") as? Bool ?? true
        peaking = d.object(forKey: "peaking") as? Bool ?? true
        histogramOn = d.object(forKey: "hist") as? Bool ?? true
        levelOn = d.object(forKey: "level") as? Bool ?? true
        bracket = d.object(forKey: "bracket") as? Bool ?? false
        bracketStep = d.object(forKey: "bracketStep") as? Double ?? 1
        super.init()
        if let p = d.string(forKey: "demoPanel"), let param = Param(rawValue: p) { selected = param }
        analyzer.onResult = { [weak self] r in
            DispatchQueue.main.async {
                guard let self = self else { return }
                self.overlay = r.overlay
                self.histogram = r.histogram
            }
        }
        syncAnalyzer()
    }

    // MARK: - Запуск

    func start() {
        startMotion()
        pollTimer?.invalidate()
        pollTimer = Timer.scheduledTimer(withTimeInterval: 0.1, repeats: true) { [weak self] _ in self?.poll() }
        if configured { sessionQueue.async { if !self.session.isRunning { self.session.startRunning() } }; return }
        #if targetEnvironment(simulator)
        startDemo(); return
        #else
        switch AVCaptureDevice.authorizationStatus(for: .video) {
        case .authorized: configure()
        case .notDetermined:
            AVCaptureDevice.requestAccess(for: .video) { ok in
                DispatchQueue.main.async { ok ? self.configure() : (self.denied = true) }
            }
        default: denied = true
        }
        #endif
    }

    func stop() {
        pollTimer?.invalidate()
        motion.stopDeviceMotionUpdates()
        sessionQueue.async { if self.session.isRunning { self.session.stopRunning() } }
    }

    private func startDemo() {
        isDemo = true
        lenses = [Lens(id: "0.5", label: "0,5", device: nil, zoom: 1), Lens(id: "1", label: "1", device: nil, zoom: 1),
                  Lens(id: "2", label: "2", device: nil, zoom: 2), Lens(id: "3", label: "3", device: nil, zoom: 1)]
        availableMP = [12, 24, 48]
        proRawSupported = true
        auto = [.wb, .ev]
        shutter = 1.0 / 250; iso = 100; focus = 0.42
        focusPoint = CGPoint(x: 0.5, y: 0.27); exposurePoint = CGPoint(x: 0.68, y: 0.6); pointSet = true
        histogram = Histogram.demo
        shotsLeft = 410
    }

    private func discoverLenses() -> [Lens] {
        let ds = AVCaptureDevice.DiscoverySession(
            deviceTypes: [.builtInUltraWideCamera, .builtInWideAngleCamera, .builtInTelephotoCamera],
            mediaType: .video, position: .back)
        let uw = ds.devices.first { $0.deviceType == .builtInUltraWideCamera }
        let wide = ds.devices.first { $0.deviceType == .builtInWideAngleCamera }
        let tele = ds.devices.first { $0.deviceType == .builtInTelephotoCamera }
        var out: [Lens] = []
        if let uw = uw { out.append(Lens(id: "0.5", label: "0,5", device: uw, zoom: 1)) }
        if let w = wide {
            out.append(Lens(id: "1", label: "1", device: w, zoom: 1))
            if w.activeFormat.videoMaxZoomFactor >= 2 { out.append(Lens(id: "2", label: "2", device: w, zoom: 2)) }
        }
        if let t = tele, let w = wide {
            let fw = tan(Double(w.activeFormat.videoFieldOfView) * .pi / 360)
            let ft = tan(Double(t.activeFormat.videoFieldOfView) * .pi / 360)
            let r = ft > 0 ? Int((fw / ft).rounded()) : 3
            out.append(Lens(id: "t", label: "\(max(r, 2))", device: t, zoom: 1))
        }
        return out
    }

    private func configure() {
        let found = discoverLenses()
        lenses = found
        guard let first = found.first(where: { $0.id == "1" }) ?? found.first, let dev = first.device else {
            message = "Камера не найдена"; return
        }
        lensID = first.id
        configured = true
        sessionQueue.async {
            self.session.beginConfiguration()
            self.session.sessionPreset = .photo
            if let inp = try? AVCaptureDeviceInput(device: dev), self.session.canAddInput(inp) {
                self.session.addInput(inp); self.input = inp; self.device = dev
            }
            if self.session.canAddOutput(self.photoOutput) { self.session.addOutput(self.photoOutput) }
            self.photoOutput.maxPhotoQualityPrioritization = .quality
            self.videoOutput.videoSettings = [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA]
            self.videoOutput.alwaysDiscardsLateVideoFrames = true
            self.videoOutput.setSampleBufferDelegate(self.analyzer, queue: self.videoQueue)
            if self.session.canAddOutput(self.videoOutput) { self.session.addOutput(self.videoOutput) }
            self.setVideoRotation()
            self.updatePhotoCaps()
            self.session.commitConfiguration()
            self.session.startRunning()
            self.applyAll()
        }
    }

    private func setVideoRotation() {
        if let c = videoOutput.connection(with: .video), c.isVideoRotationAngleSupported(90) { c.videoRotationAngle = 90 }
    }

    // На очереди сессии.
    private func updatePhotoCaps() {
        guard let d = device else { return }
        let dims = d.activeFormat.supportedMaxPhotoDimensions
        if let best = dims.max(by: { Int($0.width) * Int($0.height) < Int($1.width) * Int($1.height) }) {
            photoOutput.maxPhotoDimensions = best
        }
        let mps = Array(Set(dims.map { CameraModel.mpLabel($0) })).sorted()
        let pro = photoOutput.isAppleProRAWSupported
        if pro { photoOutput.isAppleProRAWEnabled = (format == .proRaw || format == .rawHeif) }
        DispatchQueue.main.async {
            self.availableMP = mps.isEmpty ? [12] : mps
            self.proRawSupported = pro
            self.updateShotsLeft()
        }
    }

    static func mpLabel(_ d: CMVideoDimensions) -> Int {
        let mp = Double(d.width) * Double(d.height) / 1_000_000
        return mp < 18 ? 12 : (mp < 36 ? 24 : 48)
    }

    private func formatChanged() {
        updateShotsLeft()
        guard configured else { return }
        sessionQueue.async {
            if self.photoOutput.isAppleProRAWSupported {
                self.photoOutput.isAppleProRAWEnabled = (self.format == .proRaw || self.format == .rawHeif)
            }
        }
    }

    // MARK: - Объективы и зум

    func selectLens(_ id: String) {
        guard let lens = lenses.first(where: { $0.id == id }) else { return }
        lensID = id
        zoom = lens.zoom
        guard let dev = lens.device else { return }
        sessionQueue.async {
            if self.device != dev {
                self.session.beginConfiguration()
                if let old = self.input { self.session.removeInput(old) }
                if let inp = try? AVCaptureDeviceInput(device: dev), self.session.canAddInput(inp) {
                    self.session.addInput(inp); self.input = inp; self.device = dev
                } else if let old = self.input, self.session.canAddInput(old) {
                    self.session.addInput(old)
                }
                self.setVideoRotation()
                self.session.commitConfiguration()
                self.updatePhotoCaps()
            }
            self.setZoomNow(lens.zoom)
            self.applyAll()
        }
    }

    func setZoom(_ z: CGFloat) {
        guard let d = device else { zoom = clamp(z, 1, 10); return }
        let hi = min(d.activeFormat.videoMaxZoomFactor, 15)
        let v = clamp(z, d.minAvailableVideoZoomFactor, hi)
        zoom = v
        sessionQueue.async { self.setZoomNow(v) }
    }

    private func setZoomNow(_ z: CGFloat) {
        guard let d = device, (try? d.lockForConfiguration()) != nil else { return }
        d.videoZoomFactor = clamp(z, d.minAvailableVideoZoomFactor, d.activeFormat.videoMaxZoomFactor)
        d.unlockForConfiguration()
    }

    var zoomLabel: String {
        guard let lens = lenses.first(where: { $0.id == lensID }) else { return "1×" }
        if abs(zoom - lens.zoom) < 0.05 { return lens.label + "×" }
        let base = lens.id == "0.5" ? 0.5 : (lens.id == "t" ? Double(lens.label) ?? 3 : 1.0)
        return CameraModel.num(base * Double(zoom), 1) + "×"
    }

    // MARK: - Значения

    static let shutterStops: [Double] = {
        let den: [Double] = [16000, 12800, 10000, 8000, 6400, 5000, 4000, 3200, 2500, 2000, 1600, 1250, 1000, 800, 640,
                             500, 400, 320, 250, 200, 160, 125, 100, 80, 60, 50, 40, 30, 25, 20, 15, 13, 10, 8, 6, 5, 4,
                             3, 2.5, 2, 1.6, 1.3, 1]
        return den.map { 1 / $0 }
    }()
    static let isoStops: [Double] = [25, 32, 40, 50, 64, 80, 100, 125, 160, 200, 250, 320, 400, 500, 640, 800, 1000,
                                     1250, 1600, 2000, 2500, 3200, 4000, 5000, 6400, 8000, 10000, 12800]

    func values(for p: Param) -> [Double] {
        switch p {
        case .shutter:
            guard let f = device?.activeFormat else { return CameraModel.shutterStops }
            let lo = f.minExposureDuration.seconds, hi = f.maxExposureDuration.seconds
            var v = CameraModel.shutterStops.filter { $0 >= lo * 0.98 && $0 <= hi * 1.02 }
            if v.isEmpty { v = [lo, hi] }
            return v
        case .iso:
            guard let f = device?.activeFormat else { return Array(CameraModel.isoStops[2...22]) }
            let lo = Double(f.minISO), hi = Double(f.maxISO)
            var v = CameraModel.isoStops.filter { $0 > lo * 1.05 && $0 < hi * 0.95 }
            v.insert(lo.rounded(), at: 0); v.append(hi.rounded())
            return v
        case .ev:
            let lo = Double(device?.minExposureTargetBias ?? -8), hi = Double(device?.maxExposureTargetBias ?? 8)
            return stride(from: -9, through: 9, by: 1).map { Double($0) / 3 }.filter { $0 >= lo - 0.01 && $0 <= hi + 0.01 }
        case .focus:
            return stride(from: 0, through: 200, by: 1).map { Double($0) / 200 }
        case .wb:
            return wbTint ? stride(from: -150, through: 150, by: 5).map(Double.init)
                          : stride(from: 2000, through: 10000, by: 50).map(Double.init)
        }
    }

    func current(_ p: Param) -> Double {
        switch p {
        case .shutter: return shutter
        case .iso: return iso
        case .ev: return ev
        case .focus: return focus
        case .wb: return wbTint ? tint : kelvin
        }
    }

    func index(for p: Param) -> Int {
        let vals = values(for: p), c = current(p)
        if p == .shutter || p == .iso {
            return vals.indices.min(by: { abs(log(vals[$0]) - log(c)) < abs(log(vals[$1]) - log(c)) }) ?? 0
        }
        return vals.indices.min(by: { abs(vals[$0] - c) < abs(vals[$1] - c) }) ?? 0
    }

    func majorEvery(_ p: Param) -> Int {
        switch p {
        case .shutter, .iso, .ev: return 3
        case .focus: return 20
        case .wb: return 10
        }
    }

    static func num(_ v: Double, _ digits: Int) -> String {
        String(format: "%.\(digits)f", v).replacingOccurrences(of: ".", with: ",")
    }

    static func shutterText(_ v: Double) -> String {
        if v >= 0.3 { return num(v, v >= 1 ? 0 : 1) + "\"" }
        return "1/\(Int((1 / v).rounded()))"
    }

    func text(_ p: Param, _ v: Double) -> String {
        switch p {
        case .shutter: return CameraModel.shutterText(v)
        case .iso: return "\(Int(v.rounded()))"
        case .ev: return (v > 0.04 ? "+" : (v < -0.04 ? "−" : "±")) + CameraModel.num(abs(v), 1)
        case .focus: return v >= 0.995 ? "∞" : CameraModel.num(v, 2)
        case .wb: return wbTint ? (v > 0 ? "+" : "") + "\(Int(v))" : "\(Int(v))K"
        }
    }

    var fullManualExposure: Bool { !auto.contains(.shutter) && !auto.contains(.iso) }

    func chipText(_ p: Param) -> String {
        switch p {
        case .wb: return "\(Int((kelvin / 50).rounded() * 50))K"
        case .ev: return text(.ev, fullManualExposure ? meter : ev)
        default: return text(p, current(p))
        }
    }

    // MARK: - Изменение параметров

    func setValue(_ p: Param, index i: Int) {
        let vals = values(for: p)
        guard vals.indices.contains(i) else { return }
        let v = vals[i]
        switch p {
        case .shutter: shutter = v
        case .iso: iso = v
        case .ev: ev = v
        case .focus: focus = v
        case .wb: if wbTint { tint = v } else { kelvin = v }
        }
        if p != .ev { auto.remove(p) }
        apply(p)
    }

    func setAuto(_ p: Param, _ on: Bool) {
        if on { auto.insert(p) } else { auto.remove(p) }
        if on && p == .focus { focusing = false }
        apply(p)
    }

    func toggleAuto(_ p: Param) { setAuto(p, !auto.contains(p)) }

    func allAuto() {
        auto = Set(Param.allCases)
        ev = 0
        aeafLocked = false
        pointSet = false
        focusPoint = CGPoint(x: 0.5, y: 0.5); exposurePoint = focusPoint
        selected = nil
        applyAll()
        sessionQueue.async { self.setPoints(focus: CGPoint(x: 0.5, y: 0.5), exposure: CGPoint(x: 0.5, y: 0.5)) }
    }

    func wbPreset(_ k: Double) {
        kelvin = k; tint = 0; auto.remove(.wb); apply(.wb)
    }

    private func apply(_ p: Param) {
        switch p {
        case .shutter, .iso, .ev: applyExposure()
        case .wb: applyWB()
        case .focus: applyFocus()
        }
    }

    private func applyAll() { applyExposure(); applyWB(); applyFocus() }

    private func applyExposure() {
        guard let d = device else { return }
        let manualS = !auto.contains(.shutter), manualI = !auto.contains(.iso)
        let dur = shutter, isoV = iso, bias = ev, locked = aeafLocked
        sessionQueue.async {
            guard (try? d.lockForConfiguration()) != nil else { return }
            defer { d.unlockForConfiguration() }
            if !manualS && !manualI {
                if locked { if d.isExposureModeSupported(.locked) { d.exposureMode = .locked } }
                else if d.isExposureModeSupported(.continuousAutoExposure) { d.exposureMode = .continuousAutoExposure }
            } else if d.isExposureModeSupported(.custom) {
                let f = d.activeFormat
                let t = CMTime(seconds: clamp(dur, f.minExposureDuration.seconds, f.maxExposureDuration.seconds),
                               preferredTimescale: 1_000_000_000)
                let i = Float(clamp(isoV, Double(f.minISO), Double(f.maxISO)))
                d.setExposureModeCustom(duration: manualS ? t : AVCaptureDevice.currentExposureDuration,
                                        iso: manualI ? i : AVCaptureDevice.currentISO, completionHandler: nil)
            }
            d.setExposureTargetBias(Float(clamp(bias, Double(d.minExposureTargetBias), Double(d.maxExposureTargetBias))),
                                    completionHandler: nil)
        }
    }

    private func applyWB() {
        guard let d = device else { return }
        let isAuto = auto.contains(.wb), k = kelvin, t = tint
        sessionQueue.async {
            guard (try? d.lockForConfiguration()) != nil else { return }
            defer { d.unlockForConfiguration() }
            if isAuto {
                if d.isWhiteBalanceModeSupported(.continuousAutoWhiteBalance) { d.whiteBalanceMode = .continuousAutoWhiteBalance }
            } else if d.isWhiteBalanceModeSupported(.locked) {
                let tt = AVCaptureDevice.WhiteBalanceTemperatureAndTintValues(temperature: Float(k), tint: Float(t))
                var g = d.deviceWhiteBalanceGains(for: tt)
                let mx = d.maxWhiteBalanceGain
                g.redGain = clamp(g.redGain, 1, mx); g.greenGain = clamp(g.greenGain, 1, mx); g.blueGain = clamp(g.blueGain, 1, mx)
                d.setWhiteBalanceModeLocked(with: g, completionHandler: nil)
            }
        }
    }

    private func applyFocus() {
        guard let d = device else { return }
        let isAuto = auto.contains(.focus), pos = focus, locked = aeafLocked
        sessionQueue.async {
            guard (try? d.lockForConfiguration()) != nil else { return }
            defer { d.unlockForConfiguration() }
            if isAuto {
                if locked { if d.isFocusModeSupported(.locked) { d.focusMode = .locked } }
                else if d.isFocusModeSupported(.continuousAutoFocus) { d.focusMode = .continuousAutoFocus }
            } else if d.isLockingFocusWithCustomLensPositionSupported {
                d.setFocusModeLocked(lensPosition: Float(clamp(pos, 0, 1)), completionHandler: nil)
            }
        }
    }

    // Точки фокуса и экспозиции: координаты в кадре видоискателя (0…1, портрет).
    func tap(at p: CGPoint) {
        aeafLocked = false
        focusPoint = p; exposurePoint = p; pointSet = true
        if !auto.contains(.focus) { auto.insert(.focus) }
        applyAll()
        sessionQueue.async { self.setPoints(focus: p, exposure: p) }
    }

    func lockAt(_ p: CGPoint) {
        tap(at: p)
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.7) {
            self.aeafLocked = true
            self.applyExposure(); self.applyFocus()
        }
        UIImpactFeedbackGenerator(style: .medium).impactOccurred()
    }

    func moveExposure(to p: CGPoint) {
        exposurePoint = p; pointSet = true
        sessionQueue.async { self.setPoints(focus: nil, exposure: p) }
    }

    private func setPoints(focus: CGPoint?, exposure: CGPoint?) {
        guard let d = device, (try? d.lockForConfiguration()) != nil else { return }
        defer { d.unlockForConfiguration() }
        // портретный кадр → координаты сенсора (альбомные)
        func dev(_ p: CGPoint) -> CGPoint { CGPoint(x: p.y, y: 1 - p.x) }
        if let f = focus, d.isFocusPointOfInterestSupported, auto.contains(.focus) {
            d.focusPointOfInterest = dev(f)
            if d.isFocusModeSupported(.continuousAutoFocus) { d.focusMode = .continuousAutoFocus }
        }
        if let e = exposure, d.isExposurePointOfInterestSupported {
            d.exposurePointOfInterest = dev(e)
            if !fullManualExposure && auto.contains(.shutter) && auto.contains(.iso),
               d.isExposureModeSupported(.continuousAutoExposure) { d.exposureMode = .continuousAutoExposure }
        }
    }

    // MARK: - Опрос камеры (10 раз в секунду)

    private func poll() {
        tick += 1
        if tick % 50 == 1 { updateShotsLeft() }
        guard let d = device else { return }
        if auto.contains(.shutter) { let s = d.exposureDuration.seconds; if abs(s - shutter) > shutter * 0.01 { shutter = s } }
        if auto.contains(.iso) { let i = Double(d.iso); if abs(i - iso) > 0.5 { iso = i } }
        if auto.contains(.focus) { let f = Double(d.lensPosition); if abs(f - focus) > 0.003 { focus = f } }
        if auto.contains(.wb) {
            let g = d.deviceWhiteBalanceGains
            if g.redGain >= 1, g.blueGain >= 1, g.greenGain >= 1 {
                let tt = d.temperatureAndTintValues(for: g)
                if abs(Double(tt.temperature) - kelvin) > 20 { kelvin = Double(tt.temperature) }
                if abs(Double(tt.tint) - tint) > 1 { tint = Double(tt.tint) }
            }
        }
        let off = Double(d.exposureTargetOffset)
        if abs(off - meter) > 0.03 { meter = off }
        semiAuto(d, off)
    }

    // Полуавтомат: одна величина ручная, другую подбираем сами по экспонометру.
    private func semiAuto(_ d: AVCaptureDevice, _ off: Double) {
        let manualS = !auto.contains(.shutter), manualI = !auto.contains(.iso)
        guard manualS != manualI, !aeafLocked, abs(off) > 0.1, Date().timeIntervalSince(lastApplied) > 0.15 else { return }
        let k = pow(2.0, -off * 0.45)
        let f = d.activeFormat
        if manualS {
            let ni = clamp(Double(d.iso) * k, Double(f.minISO), Double(f.maxISO))
            guard abs(ni / Double(d.iso) - 1) > 0.02 else { return }
            iso = ni
        } else {
            let hi = min(f.maxExposureDuration.seconds, 1.0 / 8)
            let ns = clamp(d.exposureDuration.seconds * k, f.minExposureDuration.seconds, hi)
            guard abs(ns / d.exposureDuration.seconds - 1) > 0.02 else { return }
            shutter = ns
        }
        lastApplied = Date()
        let dur = shutter, isoV = iso
        sessionQueue.async {
            guard d.exposureMode == .custom, (try? d.lockForConfiguration()) != nil else { return }
            d.setExposureModeCustom(duration: CMTime(seconds: dur, preferredTimescale: 1_000_000_000),
                                    iso: Float(isoV), completionHandler: nil)
            d.unlockForConfiguration()
        }
    }

    // MARK: - Горизонт и ориентация

    private func startMotion() {
        guard motion.isDeviceMotionAvailable, !motion.isDeviceMotionActive else { return }
        motion.deviceMotionUpdateInterval = 1.0 / 20
        motion.startDeviceMotionUpdates(to: .main) { [weak self] dm, _ in
            guard let self = self, let g = dm?.gravity else { return }
            self.gravity = CGVector(dx: g.x, dy: g.y)
            let r = atan2(g.x, -g.y) * 180 / .pi
            let tilt = r - (r / 90).rounded() * 90
            if abs(tilt - self.roll) > 0.15 { self.roll = tilt }
        }
    }

    // угол поворота снимка по положению телефона
    private var photoRotation: CGFloat {
        let g = gravity
        if abs(g.dy) >= abs(g.dx) { return g.dy <= 0 ? 90 : 270 }
        return g.dx < 0 ? 0 : 180
    }

    // MARK: - Съёмка

    func shutterTap() {
        if countdown > 0 { countdownTimer?.invalidate(); countdown = 0; return }
        if timerSec > 0 {
            countdown = timerSec
            countdownTimer = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] t in
                guard let self = self else { t.invalidate(); return }
                self.countdown -= 1
                if self.countdown <= 0 { t.invalidate(); self.capture() }
            }
        } else {
            capture()
        }
    }

    func burst(_ on: Bool) {
        burstTimer?.invalidate()
        guard on else { return }
        capture()
        burstTimer = Timer.scheduledTimer(withTimeInterval: 0.3, repeats: true) { [weak self] _ in
            guard let self = self, self.saving < 4 else { return }
            self.capture()
        }
    }

    func capture() {
        UIImpactFeedbackGenerator(style: .light).impactOccurred()
        if let img = analyzer.latestImage() { thumbnail = UIImage(cgImage: img) }
        if isDemo { blinkNow(); return }
        let fmt = format, mp = megapixels, br = bracket, step = bracketStep, fl = flash
        let rotation = photoRotation
        let manual = !auto.contains(.shutter) || !auto.contains(.iso)
        let dur = shutter, isoV = iso
        saving += 1
        sessionQueue.async {
            guard self.session.isRunning, let d = self.device else {
                DispatchQueue.main.async { self.saving -= 1 }; return
            }
            let settings = self.makeSettings(format: fmt, mp: mp, bracket: br, step: step, flash: fl, manual: manual,
                                             duration: dur, iso: isoV, device: d)
            if let c = self.photoOutput.connection(with: .video), c.isVideoRotationAngleSupported(rotation) {
                c.videoRotationAngle = rotation
            }
            let id = settings.uniqueID
            let del = PhotoCaptureDelegate(bracket: br, willCapture: { [weak self] in self?.blinkNow() }) { [weak self] err in
                guard let self = self else { return }
                self.sessionQueue.async { self.delegates[id] = nil }
                DispatchQueue.main.async {
                    self.saving = max(0, self.saving - 1)
                    if let err = err { self.message = err }
                }
            }
            self.delegates[id] = del
            self.photoOutput.capturePhoto(with: settings, delegate: del)
        }
    }

    private func blinkNow() {
        DispatchQueue.main.async {
            self.blink = true
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.08) { self.blink = false }
        }
    }

    // На очереди сессии. Все проверки — до вызова: неверные настройки роняют приложение.
    private func makeSettings(format: PhotoFormat, mp: Int, bracket: Bool, step: Double, flash: AVCaptureDevice.FlashMode,
                              manual: Bool, duration: Double, iso: Double, device d: AVCaptureDevice) -> AVCapturePhotoSettings {
        let out = photoOutput
        let rawTypes = out.availableRawPhotoPixelFormatTypes
        let proType: OSType? = out.isAppleProRAWEnabled ? rawTypes.first(where: { AVCapturePhotoOutput.isAppleProRAWPixelFormat($0) }) : nil
        let bayerType = rawTypes.first(where: { AVCapturePhotoOutput.isBayerRAWPixelFormat($0) })
        let codec: AVVideoCodecType = (format == .jpeg || !out.availablePhotoCodecTypes.contains(.hevc)) ? .jpeg : .hevc
        let processed: [String: Any] = [AVVideoCodecKey: codec]
        let dims = d.activeFormat.supportedMaxPhotoDimensions
        func dim(_ want: Int) -> CMVideoDimensions? {
            let ok = dims.filter { CameraModel.mpLabel($0) <= want && Int($0.width) * Int($0.height) <= Int(out.maxPhotoDimensions.width) * Int(out.maxPhotoDimensions.height) }
            return ok.max(by: { Int($0.width) * Int($0.height) < Int($1.width) * Int($1.height) })
        }
        var s: AVCapturePhotoSettings
        var bayer = false

        if bracket && out.maxBracketedCapturePhotoCount >= 3 {
            let biases = [-step, 0, step]
            var items: [AVCaptureBracketedStillImageSettings] = []
            if manual {
                let f = d.activeFormat
                for b in biases {
                    let t = clamp(duration * pow(2, b), f.minExposureDuration.seconds, f.maxExposureDuration.seconds)
                    items.append(AVCaptureManualExposureBracketedStillImageSettings.manualExposureSettings(
                        exposureDuration: CMTime(seconds: t, preferredTimescale: 1_000_000_000),
                        iso: Float(clamp(iso, Double(f.minISO), Double(f.maxISO)))))
                }
            } else {
                for b in biases {
                    let v = Float(clamp(b, Double(d.minExposureTargetBias), Double(d.maxExposureTargetBias)))
                    items.append(AVCaptureAutoExposureBracketedStillImageSettings.autoExposureSettings(exposureTargetBias: v))
                }
            }
            if format.isRaw, let t = bayerType {
                s = AVCapturePhotoBracketSettings(rawPixelFormatType: t, processedFormat: nil, bracketedSettings: items)
                bayer = true
            } else {
                s = AVCapturePhotoBracketSettings(rawPixelFormatType: 0, processedFormat: processed, bracketedSettings: items)
            }
        } else {
            switch format {
            case .proRaw, .raw, .rawHeif:
                let t: OSType? = (format == .raw) ? bayerType : (proType ?? bayerType)
                if let t = t {
                    bayer = AVCapturePhotoOutput.isBayerRAWPixelFormat(t)
                    s = AVCapturePhotoSettings(rawPixelFormatType: t, processedFormat: format == .rawHeif ? processed : nil)
                } else {
                    s = AVCapturePhotoSettings(format: processed)
                }
            case .heif, .jpeg:
                s = AVCapturePhotoSettings(format: processed)
            }
            if out.supportedFlashModes.contains(flash), !format.isRaw { s.flashMode = flash }
        }
        if let dm = dim(bayer || bracket ? 12 : mp) { s.maxPhotoDimensions = dm }
        if !bracket { s.photoQualityPrioritization = (manual || bayer) ? .speed : .quality }
        return s
    }

    // MARK: - Прочее

    private func syncAnalyzer() {
        analyzer.zebra = zebra
        analyzer.peaking = peaking && (!auto.contains(.focus) || focusing)
    }

    func refreshPeaking() { syncAnalyzer() }

    func updateShotsLeft() {
        if isDemo { return }
        let url = URL(fileURLWithPath: NSHomeDirectory())
        guard let v = try? url.resourceValues(forKeys: [.volumeAvailableCapacityForImportantUsageKey]),
              let free = v.volumeAvailableCapacityForImportantUsage else { return }
        let mb: Double
        let m = Double(megapixels)
        switch format {
        case .proRaw: mb = m >= 48 ? 75 : (m >= 24 ? 45 : 25)
        case .raw: mb = 14
        case .rawHeif: mb = (proRawSupported ? (m >= 48 ? 75 : 25) : 14) + m * 0.2
        case .heif: mb = max(2.5, m * 0.18)
        case .jpeg: mb = max(4, m * 0.33)
        }
        shotsLeft = Int(Double(free) / (mb * 1_000_000) * (bracket ? 1.0 / 3 : 1))
    }

    func cycleFlash() {
        switch flash {
        case .off: flash = .auto
        case .auto: flash = .on
        default: flash = .off
        }
    }

    func cycleTimer() { timerSec = timerSec == 0 ? 3 : (timerSec == 3 ? 10 : 0) }
}

// Гистограмма: 64 корзины яркости и каналов, нормированные к 1.
struct Histogram {
    var luma: [Float]
    var r: [Float]
    var g: [Float]
    var b: [Float]
    var clipHigh: Bool
    var clipLow: Bool
    static let empty = Histogram(luma: [], r: [], g: [], b: [], clipHigh: false, clipLow: false)
    static let demo: Histogram = {
        let l = (0..<64).map { i -> Float in
            let x = Float(i) / 63
            return min(1, 0.15 + 0.6 * exp(-pow((x - 0.62) / 0.18, 2)) + 0.3 * exp(-pow((x - 0.25) / 0.1, 2)))
        }
        let sh: (Int) -> [Float] = { k in (0..<64).map { l[clamp($0 + k, 0, 63)] * 0.9 } }
        return Histogram(luma: l, r: sh(-3), g: sh(0), b: sh(4), clipHigh: true, clipLow: false)
    }()
}
