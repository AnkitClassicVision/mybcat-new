(() => {
  const $ = (s) => document.querySelector(s),
    all = (s) => Array.from(document.querySelectorAll(s));
  const burger = $('.burger'),
    menu = $('nav'),
    chooser = all('.dropdown > button');
  for (const link of menu.querySelectorAll('a')) {
    if (link.pathname === location.pathname) link.setAttribute('aria-current', 'page');
  }
  function hideMenus() {
    chooser.forEach((b) => {
      b.setAttribute('aria-expanded', 'false');
      b.nextElementSibling.hidden = true;
    });
  }
  function hideSmall() {
    burger.setAttribute('aria-expanded', 'false');
    menu.classList.remove('open');
  }
  chooser.forEach((b) =>
    b.addEventListener('click', () => {
      const open = b.nextElementSibling.hidden;
      hideMenus();
      b.setAttribute('aria-expanded', String(open));
      b.nextElementSibling.hidden = !open;
    }),
  );
  burger.addEventListener('click', () => {
    hideMenus();
    burger.setAttribute('aria-expanded', String(menu.classList.toggle('open')));
  });
  document.addEventListener('click', (ev) => {
    if (!ev.target.closest('.dropdown') || ev.target.closest('a')) hideMenus();
    if (!ev.target.closest('header') || ev.target.closest('a')) hideSmall();
  });
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') {
      const active = chooser.find((b) => b.getAttribute('aria-expanded') === 'true');
      if (active) {
        active.focus();
        hideMenus();
      } else if (menu.classList.contains('open')) {
        hideSmall();
        burger.focus();
      }
    }
  });
  document.addEventListener('focusin', (e) => {
    if (!e.target.closest('.dropdown')) hideMenus();
    if (!e.target.closest('header')) hideSmall();
  });
  const calc = $('#estimator');
  if (calc) {
    const money = new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
      maximumFractionDigits: 2,
      minimumFractionDigits: 0,
    });
    const display = (key, value) =>
      ($('#' + key).textContent =
        typeof value === 'number' ? value.toLocaleString('en-US', { maximumFractionDigits: 1 }) : value);
    const val = (key) => $('#' + key).valueAsNumber;
    function estimate() {
      const fields = all('#estimator input'),
        missing = fields.find((i) => !i.validity.valid);
      display('mode', fields.some((i) => i.value !== i.defaultValue) ? 'Your estimate' : 'Example estimate');
      if (missing || val('rebook') > val('missed')) {
        for (const key of ['attend', 'demand', 'unresolved', 'fit', 'net']) display(key, '—');
        display(
          'reason',
          missing
            ? 'Check the value for “' +
                missing.labels[0].textContent +
                '”. Use a positive number or zero and keep percentages at 100 or below.'
            : 'Patients already booked cannot exceed missed requests.',
        );
        return;
      }
      const pending = val('missed') - val('rebook'),
        potential = (pending * val('reach') * val('convert')) / 10000,
        fit = Math.min(potential, val('capacity')),
        finished = (fit * val('show')) / 100;
      display('unresolved', pending);
      display('demand', potential);
      display('fit', fit);
      display('attend', finished);
      display('net', money.format(finished * val('margin') - val('cost')));
      display(
        'reason',
        pending === 0
          ? 'There are no unresolved requests in this scenario.'
          : potential > fit
            ? 'Open slots limit your bookings. Check which visit types and locations could take more patients.'
            : potential === 0
              ? 'Your assumptions leave no new bookings. Check reach and booking rates.'
              : 'Estimated bookings fit your available slots. Confirm the timing and visit types with your team.',
      );
    }
    calc.oninput = estimate;
    calc.onreset = () => requestAnimationFrame(estimate);
    calc.onsubmit = (e) => e.preventDefault();
    estimate();
  }
  const form = $('#contact-form');
  if (form) {
    const type = $('#cf-interest'),
      requested = new URLSearchParams(location.search).get('interest');
    if (Array.from(type.options).some((o) => o.value === requested)) type.value = requested;
    const workflow = $('#workflow'),
      wanted = new URLSearchParams(location.search).get('workflow');
    if (Array.from(workflow.options).some((o) => o.value === wanted)) workflow.value = wanted;
    const intro = $('.contact h1'),
      copy = intro.nextElementSibling,
      initialTitle = intro.textContent,
      initialText = copy.textContent;
    const updateTopic = () => {
      const consulting = type.value === 'consulting',
        training = type.value === 'training',
        ops = type.value === 'operations';
      const share = type.value === 'shared',
        setup = type.value === 'implementation';
      $('#workflowField').hidden = !(
        consulting ||
        training ||
        ops ||
        share ||
        setup ||
        type.value === 'general'
      );
      $('#teamField').hidden = $('#teamSize').disabled = !training;
      $('#topic').textContent = share
        ? 'Plan shared coverage'
        : setup
          ? 'Plan an AI implementation'
          : training
            ? 'Plan AI training'
            : ops
              ? 'Have MyBCAT do it'
              : consulting
                ? 'Discuss AI consulting'
                : ['ai', 'live', 'hybrid'].includes(type.value)
                  ? 'Request a quote'
                  : type.value === 'review'
                    ? 'Request a call review'
                    : 'Discuss your practice';
      intro.textContent = share
        ? 'Which part would you like us to take on?'
        : setup
          ? 'What should your AI workspace help people do?'
          : training
            ? 'Where would AI help your staff most?'
            : ops
              ? 'What should we take off your plate?'
              : consulting
                ? 'What’s eating up your team’s time?'
                : initialTitle;
      copy.textContent = share
        ? 'Start with your busiest shift, a weekly backlog or a task that needs a reliable backup.'
        : setup
          ? 'We’ll map your existing tools, the people who need access and the decisions that still require a person. Use fictional examples only.'
          : training
            ? 'Choose a task your staff do often. We’ll plan a hands-on AI session with fictional examples, a review checklist and a follow-up exercise. Please leave out patient details.'
            : ops
              ? 'Think of the last thing you stayed late to finish. We’ll talk through who can take it over, what needs your approval and how you’ll know it’s done.'
              : consulting
                ? 'Start with one task that takes too long or gets missed. Tell us which system your team uses when we meet. No patient records are needed.'
                : initialText;
    };
    const moments = {
      coverage: [
        'Who covers when someone’s out?',
        'Tell us what stopped the last time someone was out. We’ll pick one task, name a backup and agree on what should still come to you.',
      ],
      calls: [
        'Why is tomorrow’s schedule still open?',
        'We’ll look at which requests need a callback, which times patients can use and where follow-up stops.',
      ],
      optical: [
        'Who’s calling the patient about those glasses?',
        'We’ll trace one delayed order from the lab to the pickup message and agree on who updates the patient.',
      ],
      benefits: [
        'Could that check-in delay have been avoided?',
        'We’ll look at what’s missing from the benefits check and decide who clears it before the visit.',
      ],
      inventory: [
        'Did the credit ever show up?',
        'We’ll walk through how a return gets matched to your statement and who follows up on missing credits.',
      ],
      billing: [
        'Still matching payments after hours?',
        'We’ll identify which deposits need review and who can research the differences for your billing lead.',
      ],
      manager: [
        'Why does every decision come back to you?',
        'We’ll pick one repeat issue and work out what your staff can decide and when you need to step in.',
      ],
      recall: [
        'Are overdue patients getting a second chance to book?',
        'We’ll look at who needs a reminder, who already booked and how the team checks the result.',
      ],
    };
    const showSituation = () => {
      updateTopic();
      const m = moments[workflow.value];
      if (m && type.value === 'shared') {
        intro.textContent = m[0];
        copy.textContent = m[1] + ' We’ll agree on what stays with your staff and where our team takes over.';
        return;
      }
      if (!m || !['operations', 'training'].includes(type.value)) return;
      intro.textContent = m[0];
      copy.textContent =
        type.value === 'operations'
          ? m[1] + ' You choose which steps we take on.'
          : m[1] +
            ' We’ll use a fictional example to practice giving AI instructions, checking its work and escalating exceptions.';
    };
    type.onchange = workflow.onchange = showSituation;
    showSituation();
    window.addEventListener('pageshow', showSituation);
  }
  const cases = all('[data-example]');
  function example(key) {
    cases.forEach((item) => {
      const active = key === item.dataset.example;
      item.setAttribute('aria-pressed', String(active));
      document.getElementById(item.getAttribute('aria-controls')).hidden = !active;
    });
  }
  if (cases.length) {
    const requested = new URLSearchParams(location.search).get('issue');
    const initial = cases.find((b) => b.dataset.example === requested) || cases[0];
    example(initial.dataset.example);
    cases.forEach((b) =>
      b.addEventListener('click', () => {
        example(b.dataset.example);
        const u = new URL(location.href);
        u.searchParams.set('issue', b.dataset.example);
        u.hash = $('#work') ? 'work' : 'examples';
        history.replaceState(history.state, '', u);
      }),
    );
  }
  const indexData = $('#postindex');
  if (indexData) {
    const posts = JSON.parse(indexData.textContent),
      field = $('#findArticle'),
      host = $('#matchingRows'),
      more = $('#moreRows');
    const normalize = (t) =>
      t
        .toLowerCase()
        .normalize('NFKD')
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
    let matched = [],
      shown = 0;
    function el(tag, cl, txt) {
      const n = document.createElement(tag);
      n.className = cl;
      if (txt) n.textContent = txt;
      return n;
    }
    function batch() {
      const first = shown;
      for (const item of matched.slice(first, first + 18)) {
        const a = el('a', 'postrow'),
          md = el('div', ''),
          copy = el('div', '');
        md.append(el('span', 'posttopic', item.group), el('span', 'postmeta', item.stamp));
        copy.append(el('h3', '', item.t), el('p', '', item.d));
        a.href = item.u;
        a.append(md, copy);
        host.append(a);
        shown++;
      }
      more.hidden = shown >= matched.length;
      if (first && host.children[first]) host.children[first].focus();
    }
    function searchBlog() {
      const input = field.value.trim(),
        terms = normalize(input).split(' ').filter(Boolean);
      $('#matches').hidden = !input;
      $('#regular').hidden = !!input;
      host.replaceChildren();
      if (!input) return;
      const words = (t) => ' ' + normalize(t) + ' ';
      matched = posts
        .map((item) => {
          const title = words(item.t),
            others = words([item.d, item.s, item.group, item.by].join(' '));
          const has = (txt, t) => (t.length <= 2 ? txt.includes(' ' + t + ' ') : txt.includes(t));
          const points = terms.map((t) => (has(title, t) ? 5 : has(others, t) ? 1 : 0));
          return {
            item,
            score: points.length && points.every(Boolean) ? points.reduce((a, b) => a + b, 0) : 0,
          };
        })
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score)
        .map((x) => x.item);
      $('#matchTitle').textContent =
        matched.length + ' ' + (matched.length === 1 ? 'article' : 'articles') + ' for “' + input + '”';
      if (!matched.length) host.append(el('p', '', 'Try a shorter phrase or choose a topic above.'));
      shown = 0;
      batch();
    }
    function restoreSearch() {
      field.value = (new URLSearchParams(location.search).get('q') || '').slice(0, 120);
      searchBlog();
    }
    field.form.onsubmit = (e) => {
      e.preventDefault();
      searchBlog();
    };
    field.addEventListener('input', searchBlog);
    more.onclick = batch;
    window.addEventListener('popstate', restoreSearch);
    restoreSearch();
  }
  if (matchMedia('(max-width: 820px)').matches && $('.reading aside details'))
    $('.reading aside details').open = false;

  // All sample decisions are fictional. Store answers only in this tab until reload.
  if ($('#practiceCases')) {
    const lessons = JSON.parse($('#practiceCases').textContent),
      states = new Map();
    const findLesson = (k) => lessons.find((r) => r[0] === k) || lessons[0];
    let lesson = findLesson(new URLSearchParams(location.search).get('role'));
    function reset() {
      return { stage: 0, picks: [null, null] };
    }
    function render(focus = false) {
      const [key, label] = lesson;
      if (!states.has(key)) states.set(key, reset());
      const s = states.get(key),
        stage = s.stage,
        pick = s.picks[stage],
        correct = lesson[stage ? 10 : 6];
      const answered = pick !== null;
      all('[data-lane]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.lane === key)));
      $('#caseLabel').textContent = label + ' · ' + (stage ? 'Follow-up case' : 'First case');
      $('#caseTitle').textContent = stage ? 'A different situation' : lesson[3];
      $('#scenario').textContent = lesson[stage ? 8 : 4];
      $('#teach').textContent = lesson[12];
      $('#samplePrompt').textContent = lesson[16];
      $('#metric').textContent = lesson[15];
      const choices = $('#choices');
      choices.replaceChildren();
      lesson[stage ? 9 : 5].forEach((answer, i) => {
        const b = document.createElement('button'),
          mark = document.createElement('span');
        mark.textContent = String.fromCharCode(65 + i);
        b.type = 'button';
        b.append(mark, document.createTextNode(answer));
        if (answered) {
          b.disabled = true;
          if (i === correct) {
            b.className = 'good';
            mark.textContent = '✓';
            b.setAttribute('aria-label', 'Best response. ' + answer);
          }
          if (i === pick && pick !== correct) {
            b.className = 'picked';
            mark.textContent = '×';
            b.setAttribute('aria-label', 'Your choice. ' + answer);
          }
        } else
          b.addEventListener('click', () => {
            s.picks[stage] = i;
            render();
            $('#outcome').focus();
          });
        choices.append(b);
      });
      const msg = $('#outcome');
      msg.hidden = !answered;
      msg.tabIndex = -1;
      msg.replaceChildren();
      if (answered) {
        const lead = document.createElement('strong');
        lead.textContent = pick === correct ? 'That’s the best next step.' : 'A step to review';
        msg.append(lead, document.createTextNode(lesson[stage ? 11 : 7]));
        if (stage) {
          const results = document.createElement('p');
          results.textContent =
            'First case ' +
            (s.picks[0] === lesson[6] ? '✓' : 'needs review') +
            ' · Follow-up ' +
            (pick === correct ? '✓' : 'needs review');
          msg.append(results);
        }
      }
      $('#again').hidden = !answered && !stage;
      $('#nextCase').hidden = !answered || !!stage;
      $('#roleCta').href = '/contact/?interest=training&workflow=' + key;
      if (focus) $('#caseTitle').focus();
    }
    all('[data-lane],[data-begin]').forEach((b) =>
      b.addEventListener('click', () => {
        lesson = findLesson(b.dataset.lane || b.dataset.begin);
        render();
      }),
    );
    $('#nextCase').onclick = () => {
      states.get(lesson[0]).stage = 1;
      render(true);
    };
    $('#again').onclick = () => {
      states.set(lesson[0], reset());
      render(true);
    };
    render();
  }

  if ($('.modelSwitch')) {
    const validModes = ['operations', 'shared', 'training'];
    function applyMode(mode) {
      const selected = validModes.includes(mode) ? mode : 'operations';
      all('[data-mode]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === selected)));
      all('[data-detail]').forEach((item) => (item.hidden = item.dataset.detail !== selected));
    }
    window.selectPracticeTask = (key, mode) => {
      example(key);
      applyMode(mode);
    };
    applyMode(new URL(location.href).searchParams.get('mode'));
    all('[data-mode]').forEach((b) =>
      b.addEventListener('click', () => {
        applyMode(b.dataset.mode);
        const url = new URL(location.href);
        url.searchParams.set('mode', b.dataset.mode);
        url.hash = 'work';
        history.replaceState(history.state, '', url);
      }),
    );
  }
  function revealDetail() {
    const item = document.getElementById(location.hash.slice(1));
    if (item && item.matches('.opList details')) item.open = true;
  }
  window.addEventListener('hashchange', revealDetail);
  revealDetail();
  if ($('#compareForm')) {
    const f = $('#compareForm');
    function compareCosts() {
      const dollars = (n) =>
        n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 });
      if (all('#compareForm input').some((i) => !i.validity.valid)) {
        $('#costGap').textContent = 'Check the amounts';
        $('#costTotals').textContent = 'Use zero or a positive dollar amount in each field.';
        return;
      }
      const cents = (id) => Math.round($('#' + id).valueAsNumber * 100);
      const staff = cents('labor') + cents('backup'),
        managed = cents('partner') + cents('retained');
      $('#costGap').textContent =
        staff === managed
          ? 'The costs are equal.'
          : dollars(Math.abs(staff - managed) / 100) +
            ' less per month ' +
            (staff > managed ? 'with managed coverage.' : 'in-house.');
      $('#costTotals').textContent =
        'In-house ' + dollars(staff / 100) + '  ·  Managed ' + dollars(managed / 100);
    }
    f.oninput = compareCosts;
    f.onreset = () => requestAnimationFrame(compareCosts);
    f.onsubmit = (e) => e.preventDefault();
    compareCosts();
  }
})();
