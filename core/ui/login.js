// Sign-in page shared by both clients. Web: the server runs the GrapesID flow (api/auth/grapesid/start).
// macOS: the native shell runs it with ASWebAuthenticationSession (bridge message "signin") and reports errors
// back through window.__loginError.
(function () {
  var handler = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.bridge;
  var btn = document.getElementById('signin');
  var box = document.getElementById('login-error');
  var dark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.documentElement.classList.add(handler ? 'is-mac' : 'is-web');

  function showError(msg) {
    box.textContent = msg; // textContent: never render the message as HTML
    box.classList.toggle('hidden', !msg);
    btn.disabled = false; btn.textContent = 'Continue with GrapesID';
  }
  window.__loginError = showError;

  var err = new URLSearchParams(location.search).get('error');
  if (err) showError(err);

  btn.addEventListener('click', function () {
    btn.disabled = true; btn.textContent = 'Opening GrapesID…'; box.classList.add('hidden');
    if (handler) handler.postMessage({ type: 'signin' });
    else location.href = 'api/auth/grapesid/start';
  });
})();
