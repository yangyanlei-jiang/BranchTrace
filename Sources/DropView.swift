import AppKit
import WebKit

/// Only accept a single, native file URL. Do not infer a path from dragged
/// text, web links, file promises or data supplied by the page.
func isLocalProjectURL(_ url: URL) -> Bool {
    url.isFileURL && ["", "localhost"].contains(url.host?.lowercased() ?? "") &&
        url.path.hasPrefix("/") && !url.path.utf8.contains(0)
}

/// Handle the drag on the WebKit view itself so a file cannot replace the UI
/// or end up as text in a search field.
final class ProjectWebView: WKWebView {
    var onProjectDrop: ((URL) -> Void)?
    private let hint = DropHint()
    var dropTitle: String {
        get { hint.title }
        set { hint.title = newValue }
    }

    func enableProjectDrops() {
        // AppKit gives the deepest registered view first refusal. WebKit may
        // create its content views during navigation, so run again on finish.
        func clearTargets(_ view: NSView) {
            view.unregisterDraggedTypes()
            view.subviews.forEach(clearTargets)
        }
        clearTargets(self)
        registerForDraggedTypes([.fileURL])
    }

    private func projectURL(_ sender: NSDraggingInfo) -> URL? {
        guard sender.draggingSource == nil, window?.attachedSheet == nil,
              sender.draggingSourceOperationMask.contains(.copy) else { return nil }
        let board = sender.draggingPasteboard
        guard let items = board.pasteboardItems, items.count == 1,
              items[0].types.contains(.fileURL),
              let objects = board.readObjects(forClasses: [NSURL.self],
                    options: [.urlReadingFileURLsOnly: true]),
              let url = objects.first as? URL, isLocalProjectURL(url) else { return nil }
        return url
    }

    override func draggingEntered(_ sender: NSDraggingInfo) -> NSDragOperation {
        guard projectURL(sender) != nil else { return [] }
        hint.frame = bounds
        hint.autoresizingMask = [.width, .height]
        addSubview(hint, positioned: .above, relativeTo: nil)
        return .copy
    }

    override func draggingUpdated(_ sender: NSDraggingInfo) -> NSDragOperation {
        if hint.superview == nil { return draggingEntered(sender) }
        return sender.draggingSourceOperationMask.contains(.copy) ? .copy : []
    }

    override func draggingExited(_ sender: NSDraggingInfo?) { hint.removeFromSuperview() }
    override func draggingEnded(_ sender: NSDraggingInfo) { hint.removeFromSuperview() }

    override func prepareForDragOperation(_ sender: NSDraggingInfo) -> Bool {
        projectURL(sender) != nil
    }

    override func performDragOperation(_ sender: NSDraggingInfo) -> Bool {
        hint.removeFromSuperview()
        guard let url = projectURL(sender), let onProjectDrop else { return false }
        onProjectDrop(url)
        return true
    }

    override func concludeDragOperation(_ sender: NSDraggingInfo?) { hint.removeFromSuperview() }
}

private final class DropHint: NSView {
    var title = "" { didSet { needsDisplay = true } }
    override func hitTest(_ point: NSPoint) -> NSView? { nil }

    override func draw(_ dirtyRect: NSRect) {
        let accent = NSColor(srgbRed: 0.02, green: 0.49, blue: 0.38, alpha: 1)
        let border = NSBezierPath(roundedRect: bounds.insetBy(dx: 10, dy: 10),
                                  xRadius: 14, yRadius: 14)
        accent.withAlphaComponent(0.1).setFill()
        border.fill()
        accent.setStroke()
        border.lineWidth = 2
        border.setLineDash([8, 5], count: 2, phase: 0)
        border.stroke()

        let label = NSAttributedString(string: title, attributes: [
            .font: NSFont.systemFont(ofSize: 17, weight: .semibold),
            .foregroundColor: NSColor.white
        ])
        let size = label.size()
        let origin = NSPoint(x: bounds.midX - size.width / 2, y: bounds.midY - size.height / 2)
        let pill = NSRect(origin: origin, size: size).insetBy(dx: -24, dy: -15)
        accent.setFill()
        NSBezierPath(roundedRect: pill, xRadius: 12, yRadius: 12).fill()
        label.draw(at: origin)
    }
}
