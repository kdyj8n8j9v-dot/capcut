import AVFoundation
import Photos

// Получает снимок от камеры и сохраняет в «Фото».
// RAW+HEIF — одна карточка: HEIF основной, DNG — вторым файлом (как у штатной камеры).
// Брекетинг — каждый кадр отдельной карточкой.
final class PhotoCaptureDelegate: NSObject, AVCapturePhotoCaptureDelegate {
    private let bracket: Bool
    private let willCapture: () -> Void
    private let done: (String?) -> Void
    private var raw: Data?
    private var processed: Data?
    private var separate: [Data] = []
    private var error: String?

    init(bracket: Bool, willCapture: @escaping () -> Void, done: @escaping (String?) -> Void) {
        self.bracket = bracket
        self.willCapture = willCapture
        self.done = done
    }

    func photoOutput(_ output: AVCapturePhotoOutput, willCapturePhotoFor resolvedSettings: AVCaptureResolvedPhotoSettings) {
        willCapture()
    }

    func photoOutput(_ output: AVCapturePhotoOutput, didFinishProcessingPhoto photo: AVCapturePhoto, error: Error?) {
        if let error = error { self.error = error.localizedDescription; return }
        guard let data = photo.fileDataRepresentation() else { return }
        if bracket { separate.append(data) }
        else if photo.isRawPhoto { raw = data }
        else { processed = data }
    }

    func photoOutput(_ output: AVCapturePhotoOutput, didFinishCaptureFor resolvedSettings: AVCaptureResolvedPhotoSettings,
                     error: Error?) {
        if let error = error, self.error == nil { self.error = error.localizedDescription }
        var groups: [(raw: Data?, processed: Data?)] = []
        if bracket { groups = separate.map { (raw: nil, processed: $0) } }
        else if raw != nil || processed != nil { groups = [(raw: raw, processed: processed)] }
        guard !groups.isEmpty else { done(self.error ?? "Снимок не получился"); return }
        PhotoSaver.save(groups) { [done] err in done(err) }
    }
}

enum PhotoSaver {
    static func save(_ groups: [(raw: Data?, processed: Data?)], completion: @escaping (String?) -> Void) {
        PHPhotoLibrary.requestAuthorization(for: .addOnly) { status in
            guard status == .authorized || status == .limited else {
                completion("Нет доступа к «Фото»: Настройки → SUM Камера → Фото"); return
            }
            PHPhotoLibrary.shared().performChanges({
                for g in groups {
                    let req = PHAssetCreationRequest.forAsset()
                    if let p = g.processed {
                        req.addResource(with: .photo, data: p, options: nil)
                        if let r = g.raw { req.addResource(with: .alternatePhoto, data: r, options: nil) }
                    } else if let r = g.raw {
                        req.addResource(with: .photo, data: r, options: nil)
                    }
                }
            }) { ok, err in
                completion(ok ? nil : "Не сохранилось: \(err?.localizedDescription ?? "ошибка")")
            }
        }
    }
}
