import Cocoa
import WebKit

// Offscreen UI test harness.
// Offscreen render of the shared UI (macOS only, for testing both clients).
// swiftc -O -o /tmp/snap core/tools/snap.swift -framework Cocoa -framework WebKit && /tmp/snap <webdir> <hash> <out.png> [js-to-run] [result-js] [width] [height] [dark]
let a = CommandLine.arguments
let webdir = URL(fileURLWithPath: a[1])
let route = a[2], out = a[3]
let js = a.count > 4 ? a[4] : ""
let resultJS = a.count > 5 ? a[5] : "document.title"
let w = a.count > 6 ? Double(a[6])! : 1400, h = a.count > 7 ? Double(a[7])! : 900
let dark = a.count > 8 && a[8] == "dark"

final class D: NSObject, WKNavigationDelegate {
    let wv: WKWebView; let win: NSWindow
    override init() {
        let cfg = WKWebViewConfiguration()
        cfg.websiteDataStore = .nonPersistent()
        // SNAP_WAIT=<seconds> waits that long after the script before the snapshot (default 2)
        // SNAP_STATE=<file.json> starts the app with that saved state (for screenshots with realistic progress)
        let seed = ProcessInfo.processInfo.environment["SNAP_STATE"].flatMap { try? String(contentsOfFile: $0, encoding: .utf8) } ?? "null"
        cfg.userContentController.addUserScript(WKUserScript(source: "window.__SAVED_STATE__=\(seed); location.hash=\(String(data: try! JSONSerialization.data(withJSONObject: [route]), encoding: .utf8)!)[0];", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        wv = WKWebView(frame: NSRect(x: 0, y: 0, width: w, height: h), configuration: cfg)
        win = NSWindow(contentRect: NSRect(x: -20000, y: -20000, width: w, height: h), styleMask: [.borderless], backing: .buffered, defer: false)
        super.init()
        win.appearance = NSAppearance(named: dark ? .darkAqua : .aqua)
        win.contentView = wv
        win.orderBack(nil)
        wv.navigationDelegate = self
        wv.loadFileURL(webdir.appendingPathComponent("index.html"), allowingReadAccessTo: webdir)
    }
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) {
            webView.evaluateJavaScript(js.isEmpty ? "0" : js) { _, err in
                if let err = err { print("JS error:", err) }
                DispatchQueue.main.asyncAfter(deadline: .now() + (Double(ProcessInfo.processInfo.environment["SNAP_WAIT"] ?? "") ?? 2.0)) {
                    webView.evaluateJavaScript(resultJS) { res, err in
                        print("RESULT:", res ?? "nil", err.map { "\($0)" } ?? "")
                        webView.takeSnapshot(with: nil) { img, _ in
                            if let img = img, let tiff = img.tiffRepresentation, let rep = NSBitmapImageRep(data: tiff),
                               let png = rep.representation(using: .png, properties: [:]) { try? png.write(to: URL(fileURLWithPath: out)) }
                            exit(0)
                        }
                    }
                }
            }
        }
    }
}
let app = NSApplication.shared
app.setActivationPolicy(.prohibited)
let d = D()
app.run()
