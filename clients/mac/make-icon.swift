import Cocoa

// Renders the app icon into an .iconset directory: swift make-icon.swift <out.iconset>
let out = URL(fileURLWithPath: CommandLine.arguments[1])
try? FileManager.default.createDirectory(at: out, withIntermediateDirectories: true)

func render(_ px: Int) -> Data {
    let s = CGFloat(px)
    let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: px, pixelsHigh: px, bitsPerSample: 8, samplesPerPixel: 4,
                               hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
    let inset = s * 0.09
    let rect = NSRect(x: inset, y: inset, width: s - 2 * inset, height: s - 2 * inset)
    let path = NSBezierPath(roundedRect: rect, xRadius: rect.width * 0.225, yRadius: rect.width * 0.225)
    NSGraphicsContext.current?.saveGraphicsState()
    let shadow = NSShadow(); shadow.shadowBlurRadius = s * 0.02; shadow.shadowOffset = NSSize(width: 0, height: -s * 0.01)
    shadow.shadowColor = NSColor.black.withAlphaComponent(0.3); shadow.set()
    NSColor(red: 0.85, green: 0.47, blue: 0.34, alpha: 1).setFill(); path.fill()
    NSGraphicsContext.current?.restoreGraphicsState()
    let grad = NSGradient(starting: NSColor(red: 0.89, green: 0.53, blue: 0.40, alpha: 1), ending: NSColor(red: 0.72, green: 0.35, blue: 0.24, alpha: 1))!
    grad.draw(in: path, angle: -90)
    // radiating "spark" mark
    let c = NSPoint(x: s / 2, y: s / 2)
    NSColor(red: 0.99, green: 0.97, blue: 0.93, alpha: 1).setStroke()
    let rays = 10
    for i in 0..<rays {
        let a = CGFloat(i) / CGFloat(rays) * .pi * 2 + .pi / 2
        let len = (i % 2 == 0) ? s * 0.27 : s * 0.2
        let p = NSBezierPath()
        p.move(to: NSPoint(x: c.x + cos(a) * s * 0.06, y: c.y + sin(a) * s * 0.06))
        p.line(to: NSPoint(x: c.x + cos(a) * len, y: c.y + sin(a) * len))
        p.lineWidth = s * 0.05; p.lineCapStyle = .round; p.stroke()
    }
    NSGraphicsContext.restoreGraphicsState()
    return rep.representation(using: .png, properties: [:])!
}

for base in [16, 32, 128, 256, 512] {
    try! render(base).write(to: out.appendingPathComponent("icon_\(base)x\(base).png"))
    try! render(base * 2).write(to: out.appendingPathComponent("icon_\(base)x\(base)@2x.png"))
}
