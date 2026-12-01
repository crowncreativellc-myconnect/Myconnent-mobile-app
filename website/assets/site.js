// Shared behaviour for every page: "Get the app" buttons and support links.
(function () {
  var cfg = window.MYKONNECT || {};

  // Until a TestFlight / App Store link exists, "Get the app" asks for beta access by email.
  document.querySelectorAll('[data-get-app]').forEach(function (el) {
    if (cfg.appDownloadUrl) {
      el.href = cfg.appDownloadUrl;
      el.textContent = el.getAttribute('data-label-download') || 'Get the beta app';
    } else {
      el.href = 'mailto:' + cfg.supportEmail + '?subject=' + encodeURIComponent('MyKonnect beta access');
      el.textContent = el.getAttribute('data-label-request') || 'Request beta access';
    }
  });

  document.querySelectorAll('[data-support-email]').forEach(function (el) {
    el.href = 'mailto:' + cfg.supportEmail;
    if (!el.textContent.trim()) el.textContent = cfg.supportEmail;
  });

  document.querySelectorAll('[data-year]').forEach(function (el) {
    el.textContent = String(new Date().getFullYear());
  });
})();
