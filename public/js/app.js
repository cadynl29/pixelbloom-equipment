// Pixel Bloom Equipment: small progressive enhancements. Every page works without this file.
(function () {
  'use strict';

  // ---- Shrink photos on the phone before upload (saves mobile data and time) ----
  var MAX_SIDE = 1600;

  function loadImage(file) {
    if (window.createImageBitmap) {
      return createImageBitmap(file, { imageOrientation: 'from-image' }).catch(function () { return viaImg(file); });
    }
    return viaImg(file);
  }
  function viaImg(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () { resolve(img); };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('unreadable')); };
      img.src = url;
    });
  }
  function shrink(file) {
    if (!/^image\//.test(file.type)) return Promise.resolve(file);
    return loadImage(file).then(function (img) {
      var w = img.width, h = img.height;
      var scale = Math.min(1, MAX_SIDE / Math.max(w, h));
      if (scale === 1 && file.size < 1.5e6 && /jpe?g/i.test(file.type)) return file;
      var canvas = document.createElement('canvas');
      canvas.width = Math.round(w * scale);
      canvas.height = Math.round(h * scale);
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      return new Promise(function (resolve) {
        canvas.toBlob(function (blob) {
          if (!blob || blob.size >= file.size) return resolve(file);
          var name = file.name.replace(/\.[^.]+$/, '') + '.jpg';
          resolve(new File([blob], name, { type: 'image/jpeg', lastModified: Date.now() }));
        }, 'image/jpeg', 0.82);
      });
    }).catch(function () { return file; });
  }

  var pending = 0;
  function setBusy(form, busy) {
    if (!form) return;
    form.querySelectorAll('button[type=submit]').forEach(function (b) {
      b.disabled = busy;
      b.classList.toggle('is-busy', busy);
    });
  }

  document.querySelectorAll('input[type=file][data-photos]').forEach(function (input) {
    var preview = input.parentElement.querySelector('.photo-preview');
    var status = document.createElement('div');
    status.className = 'photo-status';
    status.setAttribute('aria-live', 'polite');
    (preview || input).insertAdjacentElement('afterend', status);

    input.addEventListener('change', function () {
      var files = Array.prototype.slice.call(input.files || []);
      if (preview) preview.innerHTML = '';
      status.textContent = '';
      if (!files.length) return;
      var form = input.form;
      pending++;
      setBusy(form, true);
      status.textContent = 'Preparing ' + files.length + (files.length === 1 ? ' photo…' : ' photos…');
      Promise.all(files.map(shrink)).then(function (out) {
        try {
          var dt = new DataTransfer();
          out.forEach(function (f) { dt.items.add(f); });
          input.files = dt.files;
        } catch (e) { out = files; } // older browsers: upload the originals
        if (preview) {
          out.forEach(function (f) {
            var img = document.createElement('img');
            img.alt = '';
            img.src = URL.createObjectURL(f);
            preview.appendChild(img);
          });
        }
        var kb = out.reduce(function (s, f) { return s + f.size; }, 0) / 1024;
        status.textContent = out.length + (out.length === 1 ? ' photo' : ' photos') + ' ready (' +
          (kb > 1024 ? (kb / 1024).toFixed(1) + ' MB' : Math.round(kb) + ' KB') + ')';
      }).finally(function () {
        pending--;
        if (!pending) setBusy(form, false);
      });
    });
  });

  // ---- Stop double submits, and say what's happening while photos upload ----
  document.querySelectorAll('form[data-busy-form]').forEach(function (form) {
    form.addEventListener('submit', function (e) {
      if (pending) { e.preventDefault(); return; }
      if (form.dataset.sent) { e.preventDefault(); return; }
      form.dataset.sent = '1';
      var btn = form.querySelector('button[type=submit]');
      if (btn) {
        btn.classList.add('is-busy');
        btn.textContent = form.querySelector('input[type=file]') ? 'Saving and uploading…' : 'Saving…';
      }
    });
  });

  // Coming back with the browser's back button: make forms usable again.
  window.addEventListener('pageshow', function (e) {
    if (!e.persisted) return;
    document.querySelectorAll('form[data-busy-form]').forEach(function (form) {
      delete form.dataset.sent;
      setBusy(form, false);
    });
  });

  // ---- Confirm before destructive actions ----
  document.querySelectorAll('form[data-confirm]').forEach(function (form) {
    form.addEventListener('submit', function (e) {
      if (!window.confirm(form.getAttribute('data-confirm'))) e.preventDefault();
    });
  });

  // ---- Filters that apply as soon as they change ----
  document.querySelectorAll('[data-autosubmit]').forEach(function (el) {
    el.addEventListener('change', function () { el.form && el.form.submit(); });
  });

  // ---- Equipment picker on the checkout form ----
  var checkoutForm = document.querySelector('[data-checkout-form]');
  if (checkoutForm) {
    var picks = Array.prototype.slice.call(checkoutForm.querySelectorAll('.pick'));
    var countEl = checkoutForm.querySelector('[data-picked-count]');
    var submit = checkoutForm.querySelector('[data-checkout-submit]');
    var filter = checkoutForm.querySelector('[data-pick-filter]');

    var update = function () {
      var n = 0;
      picks.forEach(function (row) {
        var cb = row.querySelector('input[type=checkbox]');
        var sel = row.querySelector('select');
        row.classList.toggle('is-picked', cb.checked);
        if (sel) sel.disabled = !cb.checked;
        if (cb.checked) n++;
      });
      if (countEl) countEl.textContent = n;
      if (submit && !checkoutForm.dataset.sent) {
        submit.textContent = n ? 'Check out ' + n + (n === 1 ? ' item' : ' items') : 'Check out';
      }
    };
    picks.forEach(function (row) {
      row.querySelector('input[type=checkbox]').addEventListener('change', update);
    });
    if (filter) {
      filter.addEventListener('input', function () {
        var q = filter.value.trim().toLowerCase();
        picks.forEach(function (row) {
          row.hidden = q && row.dataset.search.indexOf(q) === -1 && !row.querySelector('input').checked;
        });
        checkoutForm.querySelectorAll('[data-group]').forEach(function (g) {
          g.hidden = !Array.prototype.some.call(g.querySelectorAll('.pick'), function (r) { return !r.hidden; });
        });
      });
      filter.addEventListener('keydown', function (e) { if (e.key === 'Enter') e.preventDefault(); });
    }
    update();

    // Fill in a returning borrower's phone and type.
    var nameInput = checkoutForm.querySelector('#borrower_name');
    var list = document.getElementById('borrower-list');
    if (nameInput && list) {
      nameInput.addEventListener('change', function () {
        var v = nameInput.value.trim().toLowerCase();
        var opt = Array.prototype.find.call(list.options, function (o) { return o.value.toLowerCase() === v; });
        if (!opt) return;
        var phone = checkoutForm.querySelector('#borrower_phone');
        var type = checkoutForm.querySelector('#borrower_type');
        if (phone && !phone.value && opt.dataset.phone) phone.value = opt.dataset.phone;
        if (type && opt.dataset.type) type.value = opt.dataset.type;
      });
    }
  }

  // ---- Return form: untick a row to leave it out ----
  document.querySelectorAll('[data-ret-row]').forEach(function (row) {
    var cb = row.querySelector('input[type=checkbox]');
    var sync = function () {
      row.classList.toggle('is-off', !cb.checked);
      row.querySelectorAll('select, input[type=text], input[type=file]').forEach(function (el) { el.disabled = !cb.checked; });
    };
    cb.addEventListener('change', sync);
    sync();
  });

  // ---- Suggest a temporary password ----
  document.querySelectorAll('input[data-gen-password]').forEach(function (input) {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-sm mt-16';
    btn.textContent = 'Suggest a password';
    btn.addEventListener('click', function () {
      var words = ['camera', 'lens', 'bloom', 'pixel', 'studio', 'light', 'frame', 'shoot', 'audio', 'drone', 'tripod', 'focus'];
      var r = new Uint32Array(3);
      crypto.getRandomValues(r);
      input.value = words[r[0] % words.length] + '-' + words[r[1] % words.length] + '-' + (1000 + (r[2] % 9000));
      input.focus();
    });
    var hint = input.parentElement.querySelector('.hint');
    (hint || input).insertAdjacentElement('afterend', btn);
  });
})();
