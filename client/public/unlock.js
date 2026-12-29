/* Asks for the actions password the first time a locked button is pressed, then remembers this browser.
   The server refuses paid or destructive actions with 401 {locked: true}. Pages and data stay open. */
(function () {
  'use strict';
  var KEY = 'actionToken';
  var pending = null;
  function load() { try { return localStorage.getItem(KEY) || ''; } catch (e) { return window.__actionToken || ''; } }
  function save(t) { window.__actionToken = t; try { localStorage.setItem(KEY, t); } catch (e) { /* private window */ } }
  function sameOrigin(u) { try { return new URL(u, location.href).origin === location.origin; } catch (e) { return false; } }
  var realFetch = window.fetch.bind(window);

  function ask() {
    if (pending) return pending;
    pending = new Promise(function (resolve) {
      var back = document.createElement('div');
      back.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;padding:16px';
      back.innerHTML =
        '<form role="dialog" aria-modal="true" aria-labelledby="unlockT" style="background:#fff;color:#1c2430;border-radius:14px;padding:22px;width:min(340px,100%);box-sizing:border-box;font:15px/1.45 -apple-system,system-ui,sans-serif">' +
        '<h2 id="unlockT" style="font-size:18px;margin:0 0 6px;color:#1c2430">Unlock actions</h2>' +
        '<p style="margin:0 0 14px;color:#55606e;font-size:14px">This button starts a paid job or deletes data. Enter the actions password once; this browser then remembers it.</p>' +
        '<input type="text" name="username" value="actions" autocomplete="username" hidden>' +
        '<label for="unlockP" style="display:block;font-size:13px;margin-bottom:4px">Actions password</label>' +
        '<input id="unlockP" type="password" autocomplete="current-password" required style="width:100%;box-sizing:border-box;font-size:16px;padding:10px;border:1px solid #b9c2cf;border-radius:8px;background:#fff;color:#1c2430">' +
        '<div role="alert" style="color:#b00020;font-size:13px;min-height:20px;margin:6px 0"></div>' +
        '<div style="display:flex;gap:8px;justify-content:flex-end">' +
        '<button type="button" style="font-size:15px;padding:10px 14px;border:1px solid #b9c2cf;border-radius:8px;background:#fff;color:#1c2430">Cancel</button>' +
        '<button type="submit" style="font-size:15px;padding:10px 14px;border:0;border-radius:8px;background:#1f3a5f;color:#fff">Unlock</button></div></form>';
      var form = back.querySelector('form'), input = back.querySelector('#unlockP'), msg = back.querySelector('[role=alert]');
      function done(ok) { back.remove(); pending = null; resolve(ok); }
      back.querySelector('button[type=button]').onclick = function () { done(false); };
      back.addEventListener('keydown', function (e) { e.stopPropagation(); if (e.key === 'Escape') done(false); });
      form.onsubmit = function (e) {
        e.preventDefault(); msg.textContent = '';
        realFetch('/api/unlock', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: input.value }) })
          .then(function (r) { return r.json().then(function (d) { return { ok: r.ok, d: d }; }); })
          .then(function (x) {
            if (x.ok && x.d.token) { save(x.d.token); done(true); } else { msg.textContent = x.d.error || 'Could not unlock.'; input.select(); }
          })
          .catch(function () { msg.textContent = 'No connection. Try again.'; });
      };
      document.body.appendChild(back); input.focus();
    });
    return pending;
  }

  function isLocked(text) { try { return JSON.parse(text).locked === true; } catch (e) { return false; } }

  window.fetch = function (input, init) {
    var url = typeof input === 'string' ? input : (input && input.url) || String(input);
    var method = String((init && init.method) || (input && input.method) || 'GET').toUpperCase();
    if (method === 'GET' || method === 'HEAD' || !sameOrigin(url) || (input instanceof Request)) return realFetch(input, init);
    function send() {
      var h = new Headers((init && init.headers) || {}), t = load();
      if (t) h.set('x-action-token', t);
      return realFetch(input, Object.assign({}, init, { headers: h }));
    }
    return send().then(function (r) {
      if (r.status !== 401) return r;
      return r.clone().text().then(function (body) {
        if (!isLocked(body)) return r;
        return ask().then(function (ok) { return ok ? send() : r; });
      });
    });
  };

  // Pages that use XMLHttpRequest: the request cannot be repeated from here, so ask and let the person press again.
  var open = XMLHttpRequest.prototype.open, sendX = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url) {
    this.__guard = String(method).toUpperCase() !== 'GET' && sameOrigin(url);
    return open.apply(this, arguments);
  };
  XMLHttpRequest.prototype.send = function () {
    if (this.__guard) {
      var t = load(), xhr = this;
      if (t) xhr.setRequestHeader('x-action-token', t);
      xhr.addEventListener('load', function () {
        if (xhr.status !== 401) return;
        var body = ''; try { body = typeof xhr.response === 'string' ? xhr.response : JSON.stringify(xhr.response); } catch (e) { /* unreadable */ }
        if (isLocked(body)) ask().then(function (ok) { if (ok) alert('Unlocked. Press the button again.'); });
      });
    }
    return sendX.apply(this, arguments);
  };
})();
