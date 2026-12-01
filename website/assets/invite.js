// Invite landing page: /invite/<token-or-code>
//
// When MyKonnect is installed, iOS Universal Links open the app directly and
// this page never shows. Otherwise it previews who sent the invite (via the
// get_circle_invite_preview RPC, which is granted to the public anon role) and
// offers "Open in MyKonnect" (custom scheme) and "Get the app".
(function () {
  var cfg = window.MYKONNECT || {};
  var TOKEN_RE = /^[0-9a-f]{32}$/i;
  var CODE_RE = /^[A-HJKMNP-TV-Z2-9]{8}$/i;

  function show(id) {
    ['state-loading', 'state-found', 'state-missing'].forEach(function (s) {
      document.getElementById(s).hidden = s !== id;
    });
  }

  function firstName(name) {
    return String(name || '').trim().split(/\s+/)[0] || '';
  }

  // Token from /invite/<token>; also accept ?t=<token> for robustness.
  var match = location.pathname.match(/\/invite\/([^/?#]+)/i);
  var raw = decodeURIComponent((match && match[1]) || new URLSearchParams(location.search).get('t') || '').trim();
  var value = TOKEN_RE.test(raw) ? raw.toLowerCase() : CODE_RE.test(raw) ? raw.toUpperCase() : '';

  var openApp = document.getElementById('open-app');
  if (value) {
    openApp.href = (cfg.appScheme || 'myconnect') + '://invite/' + value;
  } else {
    openApp.hidden = true;
  }

  if (!value || !cfg.supabaseUrl || !cfg.supabaseAnonKey) {
    show('state-missing');
    return;
  }

  fetch(cfg.supabaseUrl + '/rest/v1/rpc/get_circle_invite_preview', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: cfg.supabaseAnonKey,
      Authorization: 'Bearer ' + cfg.supabaseAnonKey,
    },
    body: JSON.stringify({ p_token: value }),
  })
    .then(function (res) {
      return res.ok ? res.json() : [];
    })
    .then(function (rows) {
      var row = Array.isArray(rows) ? rows[0] : null;
      if (!row || !row.inviter_name) {
        openApp.hidden = true;
        show('state-missing');
        return;
      }
      var inviter = row.inviter_name;
      var invitee = firstName(row.invitee_name);
      document.title = inviter + ' invited you to MyKonnect';
      document.getElementById('headline').textContent =
        (invitee ? invitee + ', ' : '') + firstName(inviter) + ' invited you to MyKonnect';
      document.getElementById('subline').textContent =
        inviter + ' added you to their Circle of Trust, the small group of people they’d personally vouch for. ' +
        'On MyKonnect, people get help through friends, not strangers.';

      var avatar = document.getElementById('avatar');
      avatar.textContent = '';
      if (row.inviter_avatar_url && /^https:\/\//.test(row.inviter_avatar_url)) {
        var img = document.createElement('img');
        img.src = row.inviter_avatar_url;
        img.alt = '';
        img.style.cssText = 'width:100%;height:100%;border-radius:50%;object-fit:cover';
        avatar.style.overflow = 'hidden';
        img.onerror = function () {
          avatar.textContent = firstName(inviter).charAt(0).toUpperCase();
        };
        avatar.appendChild(img);
      } else {
        avatar.textContent = firstName(inviter).charAt(0).toUpperCase();
      }
      show('state-found');
    })
    .catch(function () {
      // Network trouble: still let them open the app / get it.
      document.getElementById('headline').textContent = 'You’re invited to MyKonnect';
      show('state-found');
    });
})();
