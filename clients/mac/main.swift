import Cocoa
import WebKit
import UniformTypeIdentifiers

// Claude Mastery — native macOS shell hosting the bundled web app.
// Progress is persisted to ~/Library/Application Support/Claude Mastery/state.json

final class Store {
    static let dir: URL = {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        let d = base.appendingPathComponent("Claude Mastery", isDirectory: true)
        try? FileManager.default.createDirectory(at: d, withIntermediateDirectories: true)
        return d
    }()
    static let file = dir.appendingPathComponent("state.json")

    static func load() -> String? {
        guard let data = try? Data(contentsOf: file), let s = String(data: data, encoding: .utf8),
              (try? JSONSerialization.jsonObject(with: data)) != nil else { return nil }
        return s
    }
    static func save(_ json: String) {
        guard let data = json.data(using: .utf8) else { return }
        // keep a daily backup of the previous state
        let backup = dir.appendingPathComponent("state.backup.json")
        let backupAge = (try? backup.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate).map { -$0.timeIntervalSinceNow } ?? .infinity
        if backupAge > 86400, FileManager.default.fileExists(atPath: file.path) {
            try? FileManager.default.removeItem(at: backup)
            try? FileManager.default.copyItem(at: file, to: backup)
        }
        try? data.write(to: file, options: .atomic)
    }
}

final class AppDelegate: NSObject, NSApplicationDelegate, WKScriptMessageHandler, WKNavigationDelegate, WKUIDelegate, NSWindowDelegate {
    var window: NSWindow!
    var webView: WKWebView!
    var ucc: WKUserContentController!
    var auth: GrapesIDClient?
    var session: GrapesIDSession?
    var webRoot: URL { Bundle.main.resourceURL!.appendingPathComponent("web") }
    /// Base URL of the web backend that fronts GrapesCtx, e.g. https://carlevato.net/claude-mastery (empty = no cloud sync)
    var syncBase: String { ((Bundle.main.infoDictionary?["CMSyncURL"] as? String) ?? "").trimmingCharacters(in: .whitespaces).replacingOccurrences(of: "/+$", with: "", options: .regularExpression) }
    var refreshing: Task<GrapesIDSession, Error>?

    func applicationDidFinishLaunching(_ notification: Notification) {
        buildMenu()

        let config = WKWebViewConfiguration()
        ucc = WKUserContentController()
        ucc.add(self, name: "bridge")
        config.userContentController = ucc
        config.preferences.setValue(true, forKey: "allowFileAccessFromFileURLs")

        webView = WKWebView(frame: .zero, configuration: config)
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.allowsMagnification = true
        webView.setValue(false, forKey: "drawsBackground")
        if #available(macOS 13.3, *) { webView.isInspectable = true }

        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1440, height: 920),
                          styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
                          backing: .buffered, defer: false)
        window.title = "Claude Mastery"
        window.titlebarAppearsTransparent = true
        window.titleVisibility = .hidden
        window.minSize = NSSize(width: 900, height: 600)
        window.backgroundColor = NSColor(name: nil) { appearance in
            appearance.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua
                ? NSColor(red: 0.106, green: 0.102, blue: 0.094, alpha: 1)
                : NSColor(red: 0.969, green: 0.961, blue: 0.937, alpha: 1)
        }
        window.contentView = webView
        window.delegate = self
        window.center()
        window.setFrameAutosaveName("ClaudeMasteryMain")
        window.makeKeyAndOrderFront(nil)

        NSApp.activate(ignoringOtherApps: true)
        startAuth()
    }

    // MARK: GrapesID gate: the course loads only after sign-in (see GrapesID.swift)
    func startAuth() {
        guard let cfg = GrapesIDConfig.fromBundle() else {
            showLogin(error: "Sign-in isn't configured in this build: set GRAPESID_MAC_CLIENT_ID in clients/mac/grapesid.conf and rebuild.")
            return
        }
        auth = GrapesIDClient(config: cfg, window: window)
        guard let saved = SessionStore.load() else { showLogin(error: nil); return }
        session = saved
        showApp(saved) // open immediately; validate in the background
        Task { @MainActor in
            do { _ = try await refreshSession() }
            catch GrapesIDError.invalidGrant { SessionStore.clear(); session = nil; showLogin(error: GrapesIDError.invalidGrant.errorDescription) }
            catch { /* offline or GrapesID unreachable: keep the existing session (offline grace) */ }
        }
    }

    func showLogin(error: String?) {
        load("login.html", boot: "")
        if let error, let enc = try? JSONSerialization.data(withJSONObject: [error]), let s = String(data: enc, encoding: .utf8) {
            pendingLoginError = s
        }
    }
    var pendingLoginError: String?

    func showApp(_ s: GrapesIDSession?) {
        let saved = Store.load() ?? "null"
        var boot = "window.__SAVED_STATE__ = \(saved); window.__AUTH__ = \(s?.publicJSON(accountUrl: auth?.accountUrl ?? "", sync: !syncBase.isEmpty) ?? "null");"
        // optional: --route=#/lesson/<id> opens a specific page (handy for testing)
        if let r = CommandLine.arguments.first(where: { $0.hasPrefix("--route=") })?.dropFirst(8),
           let enc = try? JSONSerialization.data(withJSONObject: [String(r)]), let str = String(data: enc, encoding: .utf8) {
            boot += "if(!location.hash) location.hash = \(str)[0];"
        }
        load("index.html", boot: boot)
    }

    func load(_ page: String, boot: String) {
        ucc.removeAllUserScripts()
        if !boot.isEmpty { ucc.addUserScript(WKUserScript(source: boot, injectionTime: .atDocumentStart, forMainFrameOnly: true)) }
        webView.loadFileURL(webRoot.appendingPathComponent(page), allowingReadAccessTo: webRoot)
    }

    @objc func signOutMenu(_ sender: Any?) { signOut() }
    func signOut() {
        let old = session
        SessionStore.clear(); session = nil      // forget locally first
        showLogin(error: nil)
        Task { @MainActor in await auth?.signOut(old) }  // revoke + end the GrapesID session
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }

    // MARK: bridge
    func userContentController(_ ucc: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any], let type = body["type"] as? String else { return }
        switch type {
        case "save":
            if let json = body["json"] as? String { DispatchQueue.global(qos: .utility).async { Store.save(json) } }
        case "signin":
            guard let auth else { return }
            Task { @MainActor in
                do { let s = try await auth.signIn(); session = s; SessionStore.save(s); showApp(s) }
                catch {
                    let msg = (error as? GrapesIDError)?.errorDescription ?? error.localizedDescription
                    let enc = (try? JSONSerialization.data(withJSONObject: [msg])).flatMap { String(data: $0, encoding: .utf8) } ?? "[\"\"]"
                    _ = try? await webView.evaluateJavaScript("window.__loginError(\(enc)[0])")
                }
            }
        case "signout":
            signOut()
        case "sync":
            let id = body["id"] as? Int ?? 0
            Task { @MainActor in
                let result = await self.syncRequest(method: body["method"] as? String ?? "GET", path: body["path"] as? String ?? "sync",
                                                    headers: body["headers"] as? [String: String] ?? [:], body: body["body"] as? String)
                if let data = try? JSONSerialization.data(withJSONObject: result), let js = String(data: data, encoding: .utf8) {
                    _ = try? await self.webView.evaluateJavaScript("window.__syncResult(\(id), \(js))")
                }
            }
        case "copy":
            if let text = body["text"] as? String {
                NSPasteboard.general.clearContents()
                NSPasteboard.general.setString(text, forType: .string)
            }
        case "export":
            let panel = NSSavePanel()
            panel.nameFieldStringValue = (body["name"] as? String) ?? "claude-mastery.json"
            panel.beginSheetModal(for: window) { resp in
                if resp == .OK, let url = panel.url, let text = body["text"] as? String {
                    try? text.write(to: url, atomically: true, encoding: .utf8)
                }
            }
        case "import":
            let panel = NSOpenPanel()
            panel.allowedContentTypes = [.json]
            panel.beginSheetModal(for: window) { [weak self] resp in
                guard resp == .OK, let url = panel.url, let text = try? String(contentsOf: url, encoding: .utf8),
                      let data = try? JSONSerialization.data(withJSONObject: [text]),
                      let arr = String(data: data, encoding: .utf8) else { return }
                self?.webView.evaluateJavaScript("window.__importState(\(arr)[0])")
            }
        default: break
        }
    }

    // optional: --eval=<js> runs a script after load (used for automated UI checks)
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        if let e = pendingLoginError, webView.url?.lastPathComponent == "login.html" {
            pendingLoginError = nil
            webView.evaluateJavaScript("window.__loginError(\(e)[0])")
        }
        if let js = CommandLine.arguments.first(where: { $0.hasPrefix("--eval=") })?.dropFirst(7) {
            DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { webView.evaluateJavaScript(String(js)) }
        }
    }

    // MARK: cloud sync: the app can't hold GrapesCtx's secret, so it calls the web backend with its own access token
    /// A valid access token, refreshing (once, shared by concurrent callers) when it is missing, expiring, or `staleToken` was just rejected.
    @MainActor
    func accessToken(stale: String? = nil) async throws -> String {
        guard let s = session, let auth else { throw GrapesIDError.invalidGrant }
        if let t = s.accessToken, !s.needsRefresh(), t != stale { return t }
        if let stale, let t = s.accessToken, t != stale { return t } // another request already refreshed
        guard let t = try await refreshSession().accessToken else { throw GrapesIDError.invalidGrant }
        return t
    }

    /// Refreshes the session. All callers (launch validation, every sync request) share one in-flight refresh:
    /// GrapesID rotates refresh tokens, so two concurrent refreshes with the same token would make one of them fail.
    @MainActor
    func refreshSession() async throws -> GrapesIDSession {
        guard let s = session, let auth else { throw GrapesIDError.invalidGrant }
        if refreshing == nil {
            refreshing = Task { @MainActor in
                defer { refreshing = nil }
                let fresh = try await auth.refresh(s)
                session = fresh; SessionStore.save(fresh)
                return fresh
            }
        }
        return try await refreshing!.value
    }

    /// Performs one sync call; returns { status, etag, body } for the page (status 0 = offline).
    @MainActor
    func syncRequest(method: String, path: String, headers: [String: String], body: String?) async -> [String: Any] {
        // only the two fixed sync endpoints of the configured backend: never an open proxy
        guard !syncBase.isEmpty, ["sync", "sync/info"].contains(path), ["GET", "PUT", "DELETE"].contains(method),
              let url = URL(string: "\(syncBase)/api/\(path)"), url.scheme == "https" || url.host == "localhost" || url.host == "127.0.0.1" else { return ["status": 0] }
        func send(_ token: String) async -> (Int, [String: Any])? {
            var req = URLRequest(url: url); req.httpMethod = method; req.timeoutInterval = 30
            req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
            for k in ["If-Match", "If-None-Match", "Content-Type"] { if let v = headers[k] { req.setValue(v, forHTTPHeaderField: k) } }
            if let body { req.httpBody = Data(body.utf8) }
            guard let (data, resp) = try? await URLSession.shared.data(for: req), let http = resp as? HTTPURLResponse else { return nil }
            return (http.statusCode, ["status": http.statusCode, "etag": http.value(forHTTPHeaderField: "ETag") ?? NSNull(), "body": String(data: data, encoding: .utf8) ?? ""])
        }
        do {
            var token = try await accessToken()
            guard var (status, out) = await send(token) else { return ["status": 0] }
            if status == 401 { // the access token expired or was revoked: refresh once and retry
                token = try await accessToken(stale: token)
                guard let retry = await send(token) else { return ["status": 0] }
                (status, out) = retry
            }
            return out
        } catch GrapesIDError.invalidGrant {
            SessionStore.clear(); session = nil
            showLogin(error: GrapesIDError.invalidGrant.errorDescription) // the GrapesID session is gone: sign in again
            return ["status": 401]
        } catch { return ["status": 0] }
    }

    // MARK: open external links in the default browser
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if let url = action.request.url, url.scheme != "file", url.scheme != "about" {
            NSWorkspace.shared.open(url)
            decisionHandler(.cancel); return
        }
        decisionHandler(.allow)
    }
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url { NSWorkspace.shared.open(url) }
        return nil
    }
    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let a = NSAlert(); a.messageText = message; a.addButton(withTitle: "OK"); a.addButton(withTitle: "Cancel")
        a.beginSheetModal(for: window) { completionHandler($0 == .alertFirstButtonReturn) }
    }
    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let a = NSAlert(); a.messageText = message
        a.beginSheetModal(for: window) { _ in completionHandler() }
    }

    // MARK: menu
    @objc func go(_ sender: NSMenuItem) {
        guard let h = sender.representedObject as? String else { return }
        webView.evaluateJavaScript("window.__navigate('\(h)')")
    }
    @objc func search(_ sender: Any?) { webView.evaluateJavaScript("window.__openSearch()") }
    @objc func zoomIn(_ sender: Any?) { webView.pageZoom = min(2, webView.pageZoom + 0.1) }
    @objc func zoomOut(_ sender: Any?) { webView.pageZoom = max(0.6, webView.pageZoom - 0.1) }
    @objc func zoomReset(_ sender: Any?) { webView.pageZoom = 1 }
    @objc func back(_ sender: Any?) { webView.evaluateJavaScript("history.back()") }
    @objc func forward(_ sender: Any?) { webView.evaluateJavaScript("history.forward()") }
    @objc func revealData(_ sender: Any?) { NSWorkspace.shared.activateFileViewerSelecting([Store.file]) }

    func buildMenu() {
        let main = NSMenu()
        func item(_ title: String, _ sel: Selector?, _ key: String = "", _ mods: NSEvent.ModifierFlags = .command, target: AnyObject? = nil) -> NSMenuItem {
            let i = NSMenuItem(title: title, action: sel, keyEquivalent: key)
            i.keyEquivalentModifierMask = mods
            if let t = target { i.target = t }
            return i
        }
        let appItem = NSMenuItem(); main.addItem(appItem)
        let appMenu = NSMenu()
        appMenu.addItem(item("About Claude Mastery", #selector(NSApplication.orderFrontStandardAboutPanel(_:))))
        appMenu.addItem(.separator())
        appMenu.addItem(item("Show Progress File in Finder", #selector(revealData(_:)), target: self))
        appMenu.addItem(item("Sign Out of GrapesID", #selector(signOutMenu(_:)), target: self))
        appMenu.addItem(.separator())
        appMenu.addItem(item("Hide Claude Mastery", #selector(NSApplication.hide(_:)), "h"))
        appMenu.addItem(item("Quit Claude Mastery", #selector(NSApplication.terminate(_:)), "q"))
        appItem.submenu = appMenu

        let editItem = NSMenuItem(); main.addItem(editItem)
        let edit = NSMenu(title: "Edit")
        edit.addItem(item("Undo", Selector(("undo:")), "z"))
        edit.addItem(item("Redo", Selector(("redo:")), "z", [.command, .shift]))
        edit.addItem(.separator())
        edit.addItem(item("Cut", #selector(NSText.cut(_:)), "x"))
        edit.addItem(item("Copy", #selector(NSText.copy(_:)), "c"))
        edit.addItem(item("Paste", #selector(NSText.paste(_:)), "v"))
        edit.addItem(item("Select All", #selector(NSText.selectAll(_:)), "a"))
        edit.addItem(.separator())
        edit.addItem(item("Search Course…", #selector(search(_:)), "f", target: self))
        editItem.submenu = edit

        let viewItem = NSMenuItem(); main.addItem(viewItem)
        let view = NSMenu(title: "View")
        view.addItem(item("Zoom In", #selector(zoomIn(_:)), "+", target: self))
        view.addItem(item("Zoom Out", #selector(zoomOut(_:)), "-", target: self))
        view.addItem(item("Actual Size", #selector(zoomReset(_:)), "0", target: self))
        view.addItem(.separator())
        view.addItem(item("Enter Full Screen", #selector(NSWindow.toggleFullScreen(_:)), "f", [.command, .control]))
        viewItem.submenu = view

        let goItem = NSMenuItem(); main.addItem(goItem)
        let go = NSMenu(title: "Go")
        go.addItem(item("Back", #selector(back(_:)), "[", target: self))
        go.addItem(item("Forward", #selector(forward(_:)), "]", target: self))
        go.addItem(.separator())
        for (i, (title, hash)) in [("Dashboard", "#/"), ("Flashcards", "#/review"), ("Highlights & Notes", "#/highlights"), ("Certifications", "#/certs"), ("Settings", "#/settings")].enumerated() {
            let it = item(title, #selector(self.go(_:)), "\(i + 1)", target: self)
            it.representedObject = hash
            go.addItem(it)
        }
        goItem.submenu = go

        let winItem = NSMenuItem(); main.addItem(winItem)
        let win = NSMenu(title: "Window")
        win.addItem(item("Minimize", #selector(NSWindow.performMiniaturize(_:)), "m"))
        win.addItem(item("Zoom", #selector(NSWindow.performZoom(_:))))
        winItem.submenu = win
        NSApp.windowsMenu = win
        NSApp.mainMenu = main
    }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
