/* ==========================================================================
   Erika Prime Pharmacy — app.js
   Vanilla JS. No framework, no build step, no backend.

   Responsibility of this file:
   - load the published Google Sheets CSV (only dynamic dependency)
   - validate and normalise the header row
   - render a paginated, searchable, sortable medicine price table
     (Medicine Name, Salt, PTR, PTC — display only, no export or print)
   - refresh on demand and on a timer
   - expose the loading / empty / error / not-configured states
   ========================================================================== */

(function () {
  'use strict';

  var CONFIG = Object.assign(
    {
      medicineCsvUrl: '',
      autoRefreshMinutes: 15,
      lastUpdatedFallback: '',
      phone: '',
      email: '',
      pageSizeOptions: [25, 50, 100],
      defaultPageSize: 25
    },
    window.ERIKA_CONFIG || {}
  );

  /* ------------------------------------------------------------------ */
  /* DOM                                                                 */
  /* ------------------------------------------------------------------ */
  var $ = function (sel, root) { return (root || document).querySelector(sel); };

  var el = {
    header: $('#siteHeader'),
    navToggle: $('#navToggle'),
    nav: $('#primaryNav'),
    year: $('#year'),

    search: $('#medicineSearch'),
    pageSize: $('#pageSize'),
    refreshBtn: $('#refreshBtn'),

    summary: $('#resultSummary'),
    lastUpdated: $('#lastUpdated'),

    state: $('#tableState'),
    stateIcon: $('#stateIcon'),
    stateTitle: $('#stateTitle'),
    stateMessage: $('#stateMessage'),
    stateActions: $('#stateActions'),
    retryBtn: $('#retryBtn'),

    shell: $('#tableShell'),
    table: $('#priceTable'),
    body: $('#priceBody'),
    head: $('#priceTable thead'),

    foot: $('#tableFoot'),
    pageStatus: $('#pageStatus'),
    pagination: $('#pagination'),

    contactPhone: $('#contactPhone'),
    contactEmail: $('#contactEmail')
  };

  /* ------------------------------------------------------------------ */
  /* State                                                               */
  /* ------------------------------------------------------------------ */
  var state = {
    all: [],
    view: [],
    page: 1,
    pageSize: CONFIG.defaultPageSize || 25,
    sortKey: null,
    sortDir: 1,
    query: '',
    requestId: 0,
    loading: false,
    loadedAt: 0,
    lastUpdated: ''
  };

  var MESSAGES = {
    notConfigured: 'Medicine price list is currently being updated. Please check again shortly.',
    empty: 'No medicines match your search.'
  };

  var moneyFmt = (function () {
    try {
      return new Intl.NumberFormat('en-IN', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
      });
    } catch (e) {
      return { format: function (n) { return Number(n).toFixed(2); } };
    }
  })();

  function formatMoney(n) {
    return n == null ? null : moneyFmt.format(n);
  }

  function formatCount(n) {
    try { return n.toLocaleString('en-IN'); } catch (e) { return String(n); }
  }

  /* ------------------------------------------------------------------ */
  /* Sheet schema                                                        */
  /* ------------------------------------------------------------------ */
  /* Header names are matched after stripping everything except a-z0-9,
     so "PTR (₹)", "PTR(₹)", "P.T.R" and "ptr" all resolve to one key. */
  function normHeader(value) {
    return String(value == null ? '' : value)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '');
  }

  var FIELDS = [
    {
      key: 'name',
      label: 'Medicine Name',
      required: true,
      aliases: ['medicinename', 'medicine', 'productname', 'product', 'itemname', 'item', 'drugname', 'particulars', 'particular', 'description', 'name']
    },
    {
      /* Not displayed: folded into the search index so a manufacturer can
         still be typed into the single search box. */
      key: 'manufacturer',
      label: 'Manufacturer',
      aliases: ['manufacturer', 'manufacturercompany', 'company', 'companyname', 'mfr', 'mfg', 'mfgname', 'manufacturedby', 'brand']
    },
    {
      key: 'composition',
      label: 'Salt',
      aliases: ['composition', 'compositionsalt', 'salt', 'saltcomposition', 'genericname', 'content', 'ingredients']
    },
    {
      /* Not displayed: part of the search index only. */
      key: 'packing',
      label: 'Packing',
      aliases: ['packing', 'pack', 'packsize', 'packingsize', 'unit', 'size', 'packtype']
    },
    {
      key: 'ptr',
      label: 'PTR',
      aliases: ['ptr', 'pricetoretailer', 'ptrrate', 'purchaserate', 'purrate', 'ptrvalue']
    },
    {
      key: 'ptc',
      label: 'PTC',
      aliases: ['ptc', 'pricetocustomer', 'sellingprice', 'sellrate', 'salerate', 'retailprice', 'sellingrate', 'ptcrate']
    },
    {
      key: 'updated',
      label: 'Last Updated',
      optional: true,
      aliases: ['lastupdated', 'lastupdatedon', 'updatedon', 'updated', 'lastupdate', 'asondate']
    }
  ];

  function mapHeaders(headers) {
    var normalised = {};
    headers.forEach(function (h) {
      var key = normHeader(h);
      if (key && !(key in normalised)) normalised[key] = h;
    });

    var map = {};
    FIELDS.forEach(function (field) {
      for (var i = 0; i < field.aliases.length; i++) {
        var alias = field.aliases[i];
        if (normalised[alias]) {
          map[field.key] = normalised[alias];
          return;
        }
      }
    });
    return map;
  }

  function parseMoney(value) {
    if (value == null) return null;
    var cleaned = String(value).replace(/[₹,\s]/g, '').replace(/[^0-9.\-]/g, '');
    if (!cleaned) return null;
    var n = Number(cleaned);
    return isFinite(n) ? n : null;
  }

  function clean(value) {
    if (value == null) return '';
    return String(value).replace(/\s+/g, ' ').trim();
  }

  /* ------------------------------------------------------------------ */
  /* Data loading                                                        */
  /* ------------------------------------------------------------------ */
  function cacheBusted(url) {
    var sep = url.indexOf('?') === -1 ? '?' : '&';
    return url + sep + '_=' + Date.now();
  }

  function load() {
    if (!CONFIG.medicineCsvUrl) {
      state.all = [];
      state.view = [];
      showNotConfigured();
      return;
    }

    if (typeof window.Papa === 'undefined') {
      showError('The CSV parser could not be loaded. Please check that vendor/papaparse.min.js is present and reload the page.');
      return;
    }

    var requestId = ++state.requestId;
    state.loading = true;
    setBusy(true);
    showLoading();

    fetch(cacheBusted(CONFIG.medicineCsvUrl), { cache: 'no-store', redirect: 'follow' })
      .then(function (response) {
        if (!response.ok) {
          throw new Error('The published sheet returned HTTP ' + response.status + '.');
        }
        return response.text();
      })
      .then(function (text) {
        if (requestId !== state.requestId) return;

        var csv = text.replace(/^\uFEFF/, '');
        if (!csv.trim()) throw new Error('The published sheet is empty.');
        if (csv.trim().charAt(0) === '<') {
          throw new Error('The published link returned a web page instead of CSV. Re-publish the sheet as "Comma-separated values (.csv)".');
        }

        var parsed = window.Papa.parse(csv, {
          header: true,
          skipEmptyLines: 'greedy',
          transformHeader: function (h) { return String(h).trim(); }
        });

        var fields = parsed.meta && parsed.meta.fields ? parsed.meta.fields : [];
        if (!fields.length || !parsed.data.length) {
          throw new Error('The published sheet does not contain any medicine rows.');
        }

        var map = mapHeaders(fields);
        if (!map.name) {
          throw new Error('The published sheet is missing the required "Medicine Name" column. Found: ' + fields.join(', ') + '.');
        }

        applyRows(parsed.data, map);
      })
      .catch(function (err) {
        if (requestId !== state.requestId) return;
        showError(err && err.message ? err.message : 'The medicine price list could not be loaded.');
      })
      .then(function () {
        if (requestId !== state.requestId) return;
        state.loading = false;
        setBusy(false);
      });
  }

  function applyRows(rawRows, map) {
    var rows = [];
    var stamps = [];

    rawRows.forEach(function (raw) {
      var name = clean(raw[map.name]);
      var manufacturer = clean(map.manufacturer ? raw[map.manufacturer] : '');
      var composition = clean(map.composition ? raw[map.composition] : '');
      var packing = clean(map.packing ? raw[map.packing] : '');

      // Drop rows that carry no medicine information at all.
      if (!name && !manufacturer && !composition) return;

      var ptc = map.ptc ? parseMoney(raw[map.ptc]) : null;

      rows.push({
        order: rows.length + 1,
        name: name || '—',
        composition: composition,
        ptr: map.ptr ? parseMoney(raw[map.ptr]) : null,
        ptc: ptc,
        hay: (name + ' ' + manufacturer + ' ' + composition + ' ' + packing).toLowerCase()
      });

      if (map.updated) {
        var stamp = clean(raw[map.updated]);
        if (stamp) stamps.push(stamp);
      }
    });

    if (!rows.length) {
      throw new Error('The published sheet does not contain any medicine rows.');
    }

    state.all = rows;
    state.lastUpdated = pickLatest(stamps) || clean(CONFIG.lastUpdatedFallback);
    state.loadedAt = Date.now();

    renderLastUpdated();
    render();
  }

  function pickLatest(stamps) {
    var best = null;
    var bestTime = -Infinity;

    stamps.forEach(function (stamp) {
      var time = Date.parse(stamp);
      if (!isNaN(time) && time > bestTime) {
        bestTime = time;
        best = stamp;
      }
    });

    return best || stamps[stamps.length - 1] || '';
  }

  /* ------------------------------------------------------------------ */
  /* Filter, sort, page                                                  */
  /* ------------------------------------------------------------------ */
  function applyFilter() {
    var query = state.query.trim().toLowerCase();
    var source = state.all;

    var rows = source;
    if (query) {
      var tokens = query.split(/\s+/).filter(Boolean);
      rows = rows.filter(function (row) {
        for (var i = 0; i < tokens.length; i++) {
          if (row.hay.indexOf(tokens[i]) === -1) return false;
        }
        return true;
      });
    }

    if (state.sortKey) {
      var key = state.sortKey;
      var dir = state.sortDir;
      rows = rows.slice().sort(function (a, b) {
        var av = a[key];
        var bv = b[key];

        var aMissing = av == null || av === '';
        var bMissing = bv == null || bv === '';
        if (aMissing && bMissing) return a.order - b.order;
        if (aMissing) return 1;
        if (bMissing) return -1;

        if (typeof av === 'number' && typeof bv === 'number') return (av - bv) * dir;
        return String(av).localeCompare(String(bv), 'en', { sensitivity: 'base', numeric: true }) * dir;
      });
    }

    state.view = rows;
    var pages = pageCount();
    if (state.page > pages) state.page = pages;
    if (state.page < 1) state.page = 1;
  }

  function pageCount() {
    return Math.max(1, Math.ceil(state.view.length / state.pageSize));
  }

  function pageRows() {
    var start = (state.page - 1) * state.pageSize;
    return state.view.slice(start, start + state.pageSize);
  }

  /* ------------------------------------------------------------------ */
  /* Render                                                             */
  /* ------------------------------------------------------------------ */
  function render() {
    applyFilter();

    if (!state.view.length) {
      showEmpty();
      el.summary.textContent = '0 of ' + formatCount(state.all.length) + ' medicines shown';
      el.foot.hidden = true;
      return;
    }

    hideState();
    renderRows();
    renderSummary();
    renderPagination();
  }

  function renderRows() {
    var rows = pageRows();
    var fragment = document.createDocumentFragment();

    rows.forEach(function (row) {
      var tr = document.createElement('tr');

      tr.appendChild(td(row.name, 'cell-name'));
      tr.appendChild(td(row.composition || null, 'cell-salt'));
      tr.appendChild(td(formatMoney(row.ptr), 'num cell-ptr'));
      tr.appendChild(td(formatMoney(row.ptc), 'num cell-ptc'));

      fragment.appendChild(tr);
    });

    el.body.innerHTML = '';
    el.body.appendChild(fragment);
    el.shell.hidden = false;
    el.foot.hidden = false;
  }

  function td(value, className) {
    var cell = document.createElement('td');
    if (className) cell.className = className;
    if (value == null || value === '') {
      cell.textContent = '—';
      cell.classList.add('na');
    } else {
      cell.textContent = value;
    }
    return cell;
  }

  function renderSummary() {
    var total = state.all.length;
    var shown = state.view.length;
    var start = (state.page - 1) * state.pageSize + 1;
    var end = Math.min(state.page * state.pageSize, shown);

    var text = 'Showing ' + formatCount(start) + '–' + formatCount(end) + ' of ';
    text += state.query
      ? formatCount(shown) + ' matching medicines (total ' + formatCount(total) + ' in list)'
      : formatCount(total) + ' medicines';
    el.summary.textContent = text;

    el.pageStatus.textContent =
      'Page ' + formatCount(state.page) + ' of ' + formatCount(pageCount()) +
      ' · ' + formatCount(state.view.length) + ' entries';
  }

  function renderPagination() {
    var pages = pageCount();
    var current = state.page;
    var nav = el.pagination;

    nav.innerHTML = '';

    nav.appendChild(pagerButton('prev', 'Previous page', current - 1, current === 1, 'i-left'));

    pageList(pages, current).forEach(function (item) {
      if (item === '…') {
        var gap = document.createElement('span');
        gap.className = 'ellipsis';
        gap.textContent = '…';
        gap.setAttribute('aria-hidden', 'true');
        nav.appendChild(gap);
        return;
      }

      var button = document.createElement('button');
      button.type = 'button';
      button.textContent = formatCount(item);
      button.dataset.page = String(item);
      if (item === current) {
        button.className = 'is-current';
        button.setAttribute('aria-current', 'page');
        button.setAttribute('aria-label', 'Page ' + item + ', current page');
      } else {
        button.setAttribute('aria-label', 'Go to page ' + item);
      }
      nav.appendChild(button);
    });

    nav.appendChild(pagerButton('next', 'Next page', current + 1, current === pages, 'i-right'));
  }

  function pagerButton(dir, label, target, disabled, icon) {
    var button = document.createElement('button');
    button.type = 'button';
    button.dataset.page = String(target);
    button.setAttribute('aria-label', label);
    button.disabled = disabled;

    var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    var use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', '#' + icon);
    svg.appendChild(use);
    button.appendChild(svg);

    return button;
  }

  function pageList(pages, current) {
    if (pages <= 7) {
      var list = [];
      for (var i = 1; i <= pages; i++) list.push(i);
      return list;
    }

    var items = [1];
    var from = Math.max(2, current - 1);
    var to = Math.min(pages - 1, current + 1);

    if (from > 2) items.push('…');
    for (var p = from; p <= to; p++) items.push(p);
    if (to < pages - 1) items.push('…');
    items.push(pages);

    return items;
  }

  function renderLastUpdated() {
    var stamp = state.lastUpdated;
    if (!stamp) {
      el.lastUpdated.hidden = true;
      el.lastUpdated.textContent = '';
      return;
    }

    var parsed = new Date(stamp);
    var label = !isNaN(parsed.getTime())
      ? parsed.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })
      : stamp;

    el.lastUpdated.hidden = false;
    el.lastUpdated.textContent = 'Last updated: ' + label;
  }

  /* ------------------------------------------------------------------ */
  /* States                                                             */
  /* ------------------------------------------------------------------ */
  function setBusy(busy) {
    el.refreshBtn.disabled = busy;
    el.refreshBtn.classList.toggle('is-busy', busy);
    el.shell.setAttribute('aria-busy', busy ? 'true' : 'false');
  }

  function showLoading() {
    el.shell.hidden = true;
    el.foot.hidden = true;
    el.state.hidden = false;
    el.state.className = 'table-state';
    el.stateIcon.innerHTML = '<span class="spinner"></span>';
    el.stateTitle.textContent = 'Loading medicine price list';
    el.stateMessage.textContent = 'Fetching the latest published data from the pharmacy sheet.';
    el.stateActions.hidden = true;
    el.summary.textContent = 'Loading medicine price list…';
  }

  function showNotConfigured() {
    el.shell.hidden = true;
    el.foot.hidden = true;
    el.state.hidden = false;
    el.state.className = 'table-state is-notice';
    el.stateIcon.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><use href="#i-db"></use></svg>';
    el.stateTitle.textContent = 'Medicine price list is being updated';
    el.stateMessage.textContent = MESSAGES.notConfigured;
    el.stateActions.hidden = true;
    el.summary.textContent = 'Price list unavailable';
    el.lastUpdated.hidden = true;
    el.search.disabled = true;
  }

  function showEmpty() {
    el.shell.hidden = true;
    el.foot.hidden = true;
    el.state.hidden = false;
    el.state.className = 'table-state';
    el.stateIcon.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><use href="#i-search"></use></svg>';
    el.stateTitle.textContent = 'No matching medicines';
    el.stateMessage.textContent = MESSAGES.empty;

    el.stateActions.hidden = false;
    el.retryBtn.textContent = 'Clear search and filters';
    el.retryBtn.dataset.action = 'clear';
  }

  function showError(message) {
    el.shell.hidden = true;
    el.foot.hidden = true;
    el.state.hidden = false;
    el.state.className = 'table-state is-error';
    el.stateIcon.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><use href="#i-alert"></use></svg>';
    el.stateTitle.textContent = 'Medicine price list could not be loaded';
    el.stateMessage.textContent = message || 'Please check the connection and try again.';

    el.stateActions.hidden = false;
    el.retryBtn.textContent = 'Try again';
    el.retryBtn.dataset.action = 'reload';

    el.summary.textContent = 'Price list unavailable';
  }

  function hideState() {
    el.state.hidden = true;
    el.retryBtn.dataset.action = 'reload';
    el.search.disabled = false;
  }

  /* ------------------------------------------------------------------ */
  /* Interactions                                                       */
  /* ------------------------------------------------------------------ */
  var searchTimer = 0;
  el.search.addEventListener('input', function () {
    var value = el.search.value;
    window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(function () {
      state.query = value;
      state.page = 1;
      render();
    }, 140);
  });

  el.pageSize.addEventListener('change', function () {
    var size = parseInt(el.pageSize.value, 10);
    state.pageSize = isFinite(size) && size > 0 ? size : 25;
    state.page = 1;
    render();
  });

  el.head.addEventListener('click', function (event) {
    var button = event.target.closest('.sort-btn');
    if (!button) return;
    var th = button.closest('th');
    var key = th && th.dataset.key;
    if (!key) return;

    if (state.sortKey === key) {
      state.sortDir = -state.sortDir;
    } else {
      state.sortKey = key;
      state.sortDir = 1;
    }
    state.page = 1;
    syncSortHeaders();
    render();
  });

  function syncSortHeaders() {
    Array.prototype.forEach.call(el.head.querySelectorAll('th'), function (th) {
      if (th.dataset.key === state.sortKey) {
        th.setAttribute('aria-sort', state.sortDir === 1 ? 'ascending' : 'descending');
      } else {
        th.setAttribute('aria-sort', 'none');
      }
    });
  }

  el.pagination.addEventListener('click', function (event) {
    var button = event.target.closest('button[data-page]');
    if (!button || button.disabled) return;
    var target = parseInt(button.dataset.page, 10);
    if (!isFinite(target) || target === state.page) return;
    state.page = target;
    render();
    scrollTableIntoView();
  });

  function scrollTableIntoView() {
    if (window.matchMedia && window.matchMedia('(max-width: 900px)').matches) {
      var top = el.table.parentElement.getBoundingClientRect().top + window.pageYOffset - 90;
      window.scrollTo({ top: top, behavior: 'smooth' });
    } else {
      el.shell.scrollTop = 0;
    }
  }

  el.retryBtn.addEventListener('click', function () {
    if (el.retryBtn.dataset.action === 'clear') {
      el.search.value = '';
      state.query = '';
      state.page = 1;
      el.retryBtn.dataset.action = 'reload';
      render();
      return;
    }
    load();
  });

  el.refreshBtn.addEventListener('click', function () {
    if (state.loading) return;
    load();
  });

  /* ------------------------------------------------------------------ */
  /* Navigation                                                          */
  /* ------------------------------------------------------------------ */
  function closeNav() {
    el.nav.classList.remove('is-open');
    el.navToggle.setAttribute('aria-expanded', 'false');
    el.navToggle.setAttribute('aria-label', 'Open navigation menu');
  }

  el.navToggle.addEventListener('click', function () {
    var open = el.nav.classList.toggle('is-open');
    el.navToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    el.navToggle.setAttribute('aria-label', open ? 'Close navigation menu' : 'Open navigation menu');
  });

  el.nav.addEventListener('click', function (event) {
    if (event.target.closest('a')) closeNav();
  });

  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape') closeNav();
  });

  window.addEventListener('resize', function () {
    if (window.innerWidth > 900) closeNav();
  });

  window.addEventListener('scroll', function () {
    el.header.classList.toggle('is-stuck', window.pageYOffset > 8);
  }, { passive: true });

  /* Highlight the navigation link for the section in view. */
  if ('IntersectionObserver' in window) {
    var links = Array.prototype.slice.call(document.querySelectorAll('.primary-nav a'));
    var byHash = {};
    links.forEach(function (link) {
      var id = link.getAttribute('href');
      if (id && id.charAt(0) === '#') byHash[id.slice(1)] = link;
    });

    var observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        var link = byHash[entry.target.id];
        if (!link) return;
        links.forEach(function (item) { item.classList.remove('is-active'); });
        link.classList.add('is-active');
      });
    }, { rootMargin: '-45% 0px -50% 0px', threshold: 0 });

    ['home', 'about', 'licences', 'prices', 'contact'].forEach(function (id) {
      var section = document.getElementById(id);
      if (section) observer.observe(section);
    });
  }

  /* ------------------------------------------------------------------ */
  /* Optional contact details                                            */
  /* ------------------------------------------------------------------ */
  if (CONFIG.phone && el.contactPhone) {
    var tel = document.createElement('a');
    tel.href = 'tel:' + String(CONFIG.phone).replace(/[^+\d]/g, '');
    tel.textContent = CONFIG.phone;
    el.contactPhone.replaceWith(tel);
    tel.className = 'contact-value';
  }

  if (CONFIG.email && el.contactEmail) {
    var mail = document.createElement('a');
    mail.href = 'mailto:' + CONFIG.email;
    mail.textContent = CONFIG.email;
    el.contactEmail.replaceWith(mail);
    mail.className = 'contact-value';
  }

  /* ------------------------------------------------------------------ */
  /* Asset fallbacks (photos / licence scans not yet uploaded)           */
  /* ------------------------------------------------------------------ */
  Array.prototype.forEach.call(document.querySelectorAll('img[data-fallback]'), function (img) {
    var swap = function () {
      if (img.dataset.swapped) return;
      img.dataset.swapped = '1';
      img.src = img.dataset.fallback;
      img.classList.add('is-placeholder');
    };
    img.addEventListener('error', swap);
    if (img.complete && img.naturalWidth === 0) swap();
  });

  Array.prototype.forEach.call(document.querySelectorAll('.licence-figure img'), function (img) {
    var markMissing = function () {
      var card = img.closest('.licence-card');
      var figure = img.closest('.licence-figure');
      var note = card && card.querySelector('.doc-note');
      if (figure) figure.hidden = true;
      if (note) {
        note.hidden = false;
        note.textContent = 'The scanned licence for this form has not been added to the site yet. Please contact the pharmacy to obtain a copy.';
      }
    };
    img.addEventListener('error', markMissing);
    if (img.complete && img.naturalWidth === 0) markMissing();
  });

  /* Licence scans enlarge in place, inside a dialog. No link, no download. */
  var licenceDialog = $('#licenceDialog');
  var licenceDialogImage = $('#licenceDialogImage');
  var licenceDialogClose = $('#licenceDialogClose');

  if (licenceDialog && typeof licenceDialog.showModal === 'function') {
    Array.prototype.forEach.call(document.querySelectorAll('[data-licence-zoom]'), function (trigger) {
      trigger.addEventListener('click', function () {
        var source = trigger.querySelector('img');
        licenceDialogImage.src = trigger.getAttribute('data-licence-zoom');
        licenceDialogImage.alt = source ? source.alt : 'Licence scan';
        licenceDialog.showModal();
      });
    });

    if (licenceDialogClose) {
      licenceDialogClose.addEventListener('click', function () { licenceDialog.close(); });
    }

    licenceDialog.addEventListener('click', function (event) {
      if (event.target === licenceDialog) licenceDialog.close();
    });

    licenceDialog.addEventListener('close', function () {
      licenceDialogImage.removeAttribute('src');
    });
  }

  /* ------------------------------------------------------------------ */
  /* Boot                                                                */
  /* ------------------------------------------------------------------ */
  if (el.year) el.year.textContent = String(new Date().getFullYear());

  el.pageSize.innerHTML = '';
  (CONFIG.pageSizeOptions || [25, 50, 100]).forEach(function (size) {
    var option = document.createElement('option');
    option.value = String(size);
    option.textContent = String(size);
    el.pageSize.appendChild(option);
  });
  el.pageSize.value = String(state.pageSize);

  load();

  if (CONFIG.autoRefreshMinutes > 0) {
    window.setInterval(function () {
      if (document.hidden || state.loading) return;
      load();
    }, CONFIG.autoRefreshMinutes * 60 * 1000);

    document.addEventListener('visibilitychange', function () {
      if (document.hidden || state.loading) return;
      var age = Date.now() - state.loadedAt;
      if (state.loadedAt && age > CONFIG.autoRefreshMinutes * 60 * 1000) load();
    });
  }
})();
