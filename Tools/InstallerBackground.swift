import AppKit

// Draw a Finder background at both normal and Retina resolutions. Keep the
// icons themselves native so they can be dragged, selected and opened.
let folder = URL(fileURLWithPath: CommandLine.arguments[1])
let w = 660, h = 360
for scale in [1,2] {
    let bitmap = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: w * scale, pixelsHigh: h * scale,
        bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB,
        bytesPerRow: 0, bitsPerPixel: 0)!
    bitmap.size = NSSize(width:w, height:h)
    NSGraphicsContext.saveGraphicsState()
    let context = NSGraphicsContext(bitmapImageRep: bitmap)!
    NSGraphicsContext.current = context
    let ink = NSColor(srgbRed:0.08, green:0.18, blue:0.22, alpha:1)
    let muted = NSColor(srgbRed:0.31, green:0.40, blue:0.46, alpha:1)
    let green = NSColor(srgbRed:0.0, green:0.49, blue:0.39, alpha:1)
    let wash = NSColor(srgbRed:0.92, green:0.98, blue:0.96, alpha:1)
    let canvas = NSRect(x:0,y:0,width:w,height:h)
    NSGradient(starting:.white, ending:wash)!.draw(in:canvas,angle:90)
    func center(_ text: String, _ top: CGFloat, _ size: CGFloat, _ color: NSColor, _ weight: NSFont.Weight) {
        let title = NSAttributedString(string:text, attributes:[
            .font:NSFont.systemFont(ofSize:size, weight:weight), .foregroundColor:color])
        title.draw(at:NSPoint(x:(CGFloat(w)-title.size().width)/2, y:CGFloat(h)-top-title.size().height))
    }
    center("Drag BranchTrace to Applications", 30, 24, ink, .semibold)
    center("将左侧的 BranchTrace 拖到右侧的「应用程序」", 68, 15, muted, .medium)
    let arrow = NSBezierPath()
    arrow.lineJoinStyle = .round
    arrow.lineCapStyle = .round
    arrow.lineWidth = 5
    arrow.move(to:NSPoint(x:271,y:190))
    arrow.line(to:NSPoint(x:389,y:190))
    arrow.move(to:NSPoint(x:370,y:209))
    arrow.line(to:NSPoint(x:389,y:190))
    arrow.line(to:NSPoint(x:370,y:171))
    green.setStroke()
    arrow.stroke()
    muted.withAlphaComponent(0.15).setFill()
    NSRect(x:64,y:82,width:532,height:1).fill()
    center("After copying, eject this disk and open BranchTrace from Applications.", 296, 13, muted, .regular)
    center("复制完成后推出此磁盘，再从「应用程序」打开 BranchTrace。", 319, 13, muted, .regular)
    context.flushGraphics()
    NSGraphicsContext.restoreGraphicsState()
    let name = scale == 1 ? "Install.png" : "Install@2x.png"
    try bitmap.representation(using:.png, properties:[:])!.write(to:folder.appendingPathComponent(name))
}
