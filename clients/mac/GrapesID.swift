import Cocoa
import AuthenticationServices
import CryptoKit
import Security

// GrapesID (OpenID Connect) client for the macOS app: a *native public client* (no secret).
// Authorization Code + PKCE (S256) in the system browser via ASWebAuthenticationSession, which shares the person's
// GrapesID single-sign-on session (never a WebView). Tokens live in the Keychain. See grapes-id/INTEGRATION.md §4, §7.
//
// Configuration comes from Info.plist (written by clients/mac/build.sh from clients/mac/grapesid.conf):
//   GrapesIDIssuer, GrapesIDClientID, GrapesIDRedirectURI, GrapesIDLogoutRedirectURI

struct GrapesIDConfig {
    let issuer: String, clientId: String, redirectURI: String, logoutRedirectURI: String
    var scheme: String { String(redirectURI.prefix { $0 != ":" }) }

    static func fromBundle() -> GrapesIDConfig? {
        let info = Bundle.main.infoDictionary ?? [:]
        func v(_ k: String) -> String { (info[k] as? String ?? "").trimmingCharacters(in: .whitespaces) }
        let c = GrapesIDConfig(issuer: v("GrapesIDIssuer").replacingOccurrences(of: "/+$", with: "", options: .regularExpression),
                               clientId: v("GrapesIDClientID"), redirectURI: v("GrapesIDRedirectURI"), logoutRedirectURI: v("GrapesIDLogoutRedirectURI"))
        return c.issuer.isEmpty || c.clientId.isEmpty || c.redirectURI.isEmpty ? nil : c
    }
}

struct GrapesIDSession: Codable {
    var idToken: String
    var refreshToken: String?
    var sub: String
    var username: String
    var name: String?
    var email: String?
    var accessToken: String? = nil
    var accessExp: Double? = nil   // seconds since 1970
    /// True when the access token is missing or expires within `margin` seconds.
    func needsRefresh(margin: Double = 60) -> Bool { accessToken == nil || (accessExp ?? 0) - margin < Date().timeIntervalSince1970 }
    /// What the web UI receives as window.__AUTH__ (`sync`: whether cloud sync is configured in this build).
    func publicJSON(accountUrl: String, sync: Bool) -> String {
        let d: [String: Any] = ["sub": sub, "username": username, "name": name ?? NSNull(), "email": email ?? NSNull(), "accountUrl": accountUrl, "sync": sync]
        return String(data: (try? JSONSerialization.data(withJSONObject: d)) ?? Data("null".utf8), encoding: .utf8) ?? "null"
    }
}

enum GrapesIDError: LocalizedError {
    case cancelled, invalidGrant, network(String), protocolError(String), unverifiedEmail
    var errorDescription: String? {
        switch self {
        case .cancelled: return nil
        case .invalidGrant: return "Your session has ended. Please sign in again."
        case .network(let m): return "Can't reach GrapesID (\(m)). Check your connection and try again."
        case .protocolError(let m): return "Sign-in failed: \(m)"
        case .unverifiedEmail: return "Please verify your email address in GrapesID, then sign in again."
        }
    }
}

final class GrapesIDClient: NSObject, ASWebAuthenticationPresentationContextProviding {
    let config: GrapesIDConfig
    weak var window: NSWindow?
    private var discovery: [String: Any]?
    private var activeSession: ASWebAuthenticationSession?
    var accountUrl: String { "\(config.issuer)/ui/console/users/me" }

    init(config: GrapesIDConfig, window: NSWindow) { self.config = config; self.window = window }

    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor { window ?? NSApp.keyWindow ?? NSWindow() }

    // MARK: discovery
    private func endpoint(_ key: String) async throws -> URL {
        if discovery == nil {
            let url = URL(string: "\(config.issuer)/.well-known/openid-configuration")!
            let (data, resp) = try await fetch(URLRequest(url: url))
            guard (resp as? HTTPURLResponse)?.statusCode == 200, let d = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
                throw GrapesIDError.network("discovery failed")
            }
            guard (d["issuer"] as? String)?.replacingOccurrences(of: "/+$", with: "", options: .regularExpression) == config.issuer else {
                throw GrapesIDError.protocolError("issuer mismatch")
            }
            discovery = d
        }
        guard let s = discovery?[key] as? String, let u = URL(string: s) else { throw GrapesIDError.protocolError("missing \(key)") }
        return u
    }

    private func fetch(_ req: URLRequest) async throws -> (Data, URLResponse) {
        var r = req; r.timeoutInterval = 15
        do { return try await URLSession.shared.data(for: r) } catch { throw GrapesIDError.network(error.localizedDescription) }
    }

    // MARK: sign in
    @MainActor
    func signIn() async throws -> GrapesIDSession {
        let state = Self.random(24), nonce = Self.random(24), verifier = Self.random(32)
        let challenge = Data(SHA256.hash(data: Data(verifier.utf8))).base64url
        var comps = URLComponents(url: try await endpoint("authorization_endpoint"), resolvingAgainstBaseURL: false)!
        comps.queryItems = [
            .init(name: "client_id", value: config.clientId), .init(name: "response_type", value: "code"),
            .init(name: "redirect_uri", value: config.redirectURI), .init(name: "scope", value: "openid profile email offline_access"),
            .init(name: "state", value: state), .init(name: "nonce", value: nonce),
            .init(name: "code_challenge", value: challenge), .init(name: "code_challenge_method", value: "S256"),
        ]
        let callback = try await browser(comps.url!)
        let q = Dictionary(uniqueKeysWithValues: (URLComponents(url: callback, resolvingAgainstBaseURL: false)?.queryItems ?? []).map { ($0.name, $0.value ?? "") })
        guard q["state"] == state else { throw GrapesIDError.protocolError("state mismatch, please try again") }
        if let err = q["error"] { throw err == "access_denied" ? GrapesIDError.cancelled : GrapesIDError.protocolError(err) }
        guard let code = q["code"], !code.isEmpty else { throw GrapesIDError.protocolError("no authorization code") }
        let tokens = try await tokenRequest(["grant_type": "authorization_code", "code": code, "redirect_uri": config.redirectURI,
                                             "code_verifier": verifier, "client_id": config.clientId])
        return try session(from: tokens, nonce: nonce, previous: nil)
    }

    // MARK: refresh (validates the session at launch; invalid_grant = signed out / revoked)
    func refresh(_ s: GrapesIDSession) async throws -> GrapesIDSession {
        guard let rt = s.refreshToken else { throw GrapesIDError.invalidGrant }
        let tokens = try await tokenRequest(["grant_type": "refresh_token", "refresh_token": rt, "client_id": config.clientId])
        return try session(from: tokens, nonce: nil, previous: s)
    }

    // MARK: sign out (forget locally first, revoke the refresh token, end the GrapesID session)
    @MainActor
    func signOut(_ s: GrapesIDSession?) async {
        guard let s else { return }
        if let rt = s.refreshToken, let url = try? await endpoint("revocation_endpoint") {
            var req = URLRequest(url: url); req.httpMethod = "POST"
            req.setValue("application/x-www-form-urlencoded", forHTTPHeaderField: "Content-Type")
            req.httpBody = Self.form(["token": rt, "token_type_hint": "refresh_token", "client_id": config.clientId])
            _ = try? await fetch(req)
        }
        guard !config.logoutRedirectURI.isEmpty, var comps = try? await URLComponents(url: endpoint("end_session_endpoint"), resolvingAgainstBaseURL: false) else { return }
        comps.queryItems = [.init(name: "id_token_hint", value: s.idToken), .init(name: "client_id", value: config.clientId),
                            .init(name: "post_logout_redirect_uri", value: config.logoutRedirectURI)]
        _ = try? await browser(comps.url!)
    }

    // MARK: helpers
    @MainActor
    private func browser(_ url: URL) async throws -> URL {
        try await withCheckedThrowingContinuation { cont in
            let session = ASWebAuthenticationSession(url: url, callbackURLScheme: config.scheme) { [weak self] callback, error in
                self?.activeSession = nil
                if let callback { cont.resume(returning: callback); return }
                if let e = error as? ASWebAuthenticationSessionError, e.code == .canceledLogin { cont.resume(throwing: GrapesIDError.cancelled); return }
                cont.resume(throwing: GrapesIDError.protocolError(error?.localizedDescription ?? "browser sign-in failed"))
            }
            session.presentationContextProvider = self
            session.prefersEphemeralWebBrowserSession = false // share the GrapesID SSO session with the browser
            activeSession = session
            if !session.start() { activeSession = nil; cont.resume(throwing: GrapesIDError.protocolError("couldn't open the sign-in window")) }
        }
    }

    private func tokenRequest(_ params: [String: String]) async throws -> [String: Any] {
        var req = URLRequest(url: try await endpoint("token_endpoint")); req.httpMethod = "POST"
        req.setValue("application/x-www-form-urlencoded", forHTTPHeaderField: "Content-Type")
        req.httpBody = Self.form(params)
        let (data, resp) = try await fetch(req)
        let body = (try? JSONSerialization.jsonObject(with: data) as? [String: Any]) ?? [:]
        let status = (resp as? HTTPURLResponse)?.statusCode ?? 0
        if status == 400 || status == 401, (body["error"] as? String) == "invalid_grant" { throw GrapesIDError.invalidGrant }
        guard status == 200 else { throw GrapesIDError.protocolError((body["error_description"] as? String) ?? (body["error"] as? String) ?? "HTTP \(status)") }
        return body
    }

    /// The ID token comes straight from the token endpoint over TLS, so (as for native clients in INTEGRATION.md §7)
    /// we check its claims (iss, aud/azp, exp, nonce, email_verified) rather than its signature.
    private func session(from tokens: [String: Any], nonce: String?, previous: GrapesIDSession?) throws -> GrapesIDSession {
        let refreshToken = (tokens["refresh_token"] as? String) ?? previous?.refreshToken
        let accessToken = tokens["access_token"] as? String
        let accessExp = accessToken == nil ? nil : Date().timeIntervalSince1970 + ((tokens["expires_in"] as? Double) ?? 3600)
        guard let idToken = tokens["id_token"] as? String else {
            if let p = previous {
                return GrapesIDSession(idToken: p.idToken, refreshToken: refreshToken, sub: p.sub, username: p.username, name: p.name, email: p.email,
                                       accessToken: accessToken ?? p.accessToken, accessExp: accessExp ?? p.accessExp)
            }
            throw GrapesIDError.protocolError("no ID token")
        }
        let parts = idToken.split(separator: ".")
        guard parts.count == 3, let payload = Data(base64url: String(parts[1])),
              let c = try? JSONSerialization.jsonObject(with: payload) as? [String: Any] else { throw GrapesIDError.protocolError("malformed ID token") }
        let iss = (c["iss"] as? String ?? "").replacingOccurrences(of: "/+$", with: "", options: .regularExpression)
        let aud: [String] = (c["aud"] as? [String]) ?? [(c["aud"] as? String) ?? ""]
        let exp = (c["exp"] as? Double) ?? 0
        guard iss == config.issuer else { throw GrapesIDError.protocolError("wrong issuer") }
        guard aud.contains(config.clientId), aud.count == 1 || (c["azp"] as? String) == config.clientId else { throw GrapesIDError.protocolError("wrong audience") }
        guard exp > Date().timeIntervalSince1970 - 60 else { throw GrapesIDError.protocolError("expired ID token") }
        if let nonce, (c["nonce"] as? String) != nonce { throw GrapesIDError.protocolError("nonce mismatch") }
        guard let sub = c["sub"] as? String, !sub.isEmpty else { throw GrapesIDError.protocolError("no subject") }
        let verified = (c["email_verified"] as? Bool) == true || (c["email_verified"] as? String) == "true"
        if previous == nil && !verified { throw GrapesIDError.unverifiedEmail }
        return GrapesIDSession(idToken: idToken, refreshToken: refreshToken, sub: sub,
                               username: (c["preferred_username"] as? String) ?? (c["email"] as? String) ?? sub,
                               name: c["name"] as? String, email: c["email"] as? String, accessToken: accessToken, accessExp: accessExp)
    }

    private static func random(_ bytes: Int) -> String {
        var b = [UInt8](repeating: 0, count: bytes)
        _ = SecRandomCopyBytes(kSecRandomDefault, bytes, &b)
        return Data(b).base64url
    }
    private static func form(_ p: [String: String]) -> Data {
        var allowed = CharacterSet.alphanumerics; allowed.insert(charactersIn: "-._~")
        return Data(p.map { "\($0.key)=\($0.value.addingPercentEncoding(withAllowedCharacters: allowed) ?? "")" }.joined(separator: "&").utf8)
    }
}

// MARK: Keychain storage for the session (never a plain file)
enum SessionStore {
    private static let base: [String: Any] = [kSecClass as String: kSecClassGenericPassword,
                                              kSecAttrService as String: "net.carlevato.claude-mastery",
                                              kSecAttrAccount as String: "grapesid-session"]
    static func load() -> GrapesIDSession? {
        var q = base; q[kSecReturnData as String] = true; q[kSecMatchLimit as String] = kSecMatchLimitOne
        var out: CFTypeRef?
        guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let data = out as? Data else { return nil }
        return try? JSONDecoder().decode(GrapesIDSession.self, from: data)
    }
    static func save(_ s: GrapesIDSession) {
        guard let data = try? JSONEncoder().encode(s) else { return }
        SecItemDelete(base as CFDictionary)
        var q = base; q[kSecValueData as String] = data
        q[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly // not synced, not in backups
        SecItemAdd(q as CFDictionary, nil)
    }
    static func clear() { SecItemDelete(base as CFDictionary) }
}

extension Data {
    var base64url: String { base64EncodedString().replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "") }
    init?(base64url s: String) {
        var b = s.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
        while b.count % 4 != 0 { b += "=" }
        self.init(base64Encoded: b)
    }
}
