(() => {
  /* Bounded, same-tab task memory. No analytics, form fields, search terms or identity in storage. */
  (() => {
    const one = (s) => document.querySelector(s);
    const many = (s) => Array.from(document.querySelectorAll(s));
    const path = location.pathname,
      q = new URLSearchParams(location.search);
    const routes = {
      coverage: '/solutions/front-desk-outsourcing/',
      calls: '/solutions/medical-answering-service/',
      recall: '/solutions/patient-recall/',
      benefits: '/solutions/insurance-verification/',
      optical: '/solutions/optical-support/',
      inventory: '/solutions/optical-inventory/',
      billing: '/solutions/billing-support/',
      manager: '/enterprise/optometry-groups/',
    };
    const labels = { operations: 'Managed work', shared: 'Shared work', training: 'In-house with AI' };
    const valid = (k) => Object.hasOwn(routes, k),
      model = (m) => Object.hasOwn(labels, m);
    const key = 'mybcat.task.v1',
      ttl = 30 * 60 * 1000;
    function forget() {
      try {
        sessionStorage.removeItem(key);
      } catch {}
    }
    const optout = navigator.globalPrivacyControl === true || navigator.doNotTrack === '1';
    function remember(task, mode, chosen) {
      if (optout || !valid(task) || !model(mode)) return;
      try {
        sessionStorage.setItem(key, JSON.stringify({ task, mode, chosen, until: Date.now() + ttl }));
      } catch {}
    }
    function previous() {
      if (!optout)
        try {
          const p = JSON.parse(sessionStorage.getItem(key));
          if (
            p &&
            valid(p.task) &&
            model(p.mode) &&
            typeof p.chosen === 'boolean' &&
            p.until > Date.now() &&
            p.until <= Date.now() + ttl
          )
            return p;
        } catch {}
      forget();
      return null;
    }
    const service = Object.keys(routes).find((k) => routes[k] === path);
    const last = previous();
    if (service) {
      // A different service supersedes an old selection, but browsing alone never chooses a form answer.
      if (last?.task !== service) remember(service, 'operations', false);
    } else if (['/ai-consulting/', '/ai-implementation/', '/optometry-staff-training/'].includes(path))
      forget();
    many('a[href*="/careers/"]').forEach((a) => a.addEventListener('click', forget));
    const home = !!one('.jobPicker'),
      pricing = !!one('.adPrice');
    const explicit = valid(q.get('issue')),
      explicitMode = model(q.get('mode'));
    const sameVisit = !q.has('issue') && !q.has('mode') && last && (pricing || last.chosen);
    let task = explicit ? q.get('issue') : sameVisit ? last.task : pricing ? 'benefits' : 'coverage';
    let mode = explicitMode ? q.get('mode') : sameVisit ? last.mode : 'operations';
    const current = () => '?issue=' + task + '&mode=' + mode;
    const request = () => '/contact/?interest=' + mode + '&workflow=' + task;
    const prep = (s, v) => {
      one(s).textContent = v;
    };
    const link = (s, href, label) => {
      const a = one(s);
      a.href = href;
      if (label) a.textContent = label;
    };
    const scopes = home || pricing ? JSON.parse(one('#scopeData').textContent) : null;
    const info = () => scopes[task];
    function updateReport(active) {
      const [
        name,
        title,
        total,
        totalLabel,
        done,
        doneLabel,
        open,
        openLabel,
        owner,
        decision,
        measure,
        ,
        challenge,
        handoff,
      ] = info();
      const training = mode === 'training',
        shared = mode === 'shared',
        box = one('#sample-report');
      box.dataset.task = task;
      box.dataset.selected = String(active);
      box.dataset.view = mode;
      prep(
        '[data-r-label]',
        training ? 'Practice with your team' : shared ? 'At the handoff' : 'Manager’s view',
      );
      prep('[data-r-name]', name);
      prep('[data-r-title]', training ? challenge : title);
      prep(
        '[data-r-owner]',
        training
          ? 'Give your team a fictional case. Have each person check the source and explain what they would do before accepting an AI suggestion.'
          : shared
            ? handoff
            : owner,
      );
      prep('[data-r-decide]', decision);
      many('.adTotals dd').forEach((n, i) => (n.textContent = [total, done, open][i]));
      many('.adTotals dt').forEach((n, i) => (n.textContent = [totalLabel, doneLabel, openLabel][i]));
      prep('[data-r-prompt]', training ? 'Manager’s review' : shared ? 'Next action' : 'What to measure');
      prep(
        '[data-r-check]',
        training
          ? 'Use a second case without coaching. Check whether the same rule holds when a detail changes.'
          : shared
            ? owner
            : measure,
      );
      link(
        '[data-scope-link]',
        training
          ? '/optometry-staff-training/?role=' + task + '#practice'
          : '/pricing/' + current() + '#scope',
        training ? 'Try the staff exercise' : shared ? 'Price shared work' : 'See a sample scope',
      );
      link(
        '[data-another]',
        training ? '/ai-implementation/' : '#work',
        training ? 'Plan a custom AI setup' : 'Change task',
      );
      link('#closing-time a[href^="/contact/"]', active ? request() : '/contact/?interest=operations');
      const strip = one('.adCurrent');
      strip.hidden = !active;
      strip.querySelector('span').textContent = name + ' · ' + labels[mode];
      if (active) {
        prep('.pitch .trust a', 'See the ' + name.toLowerCase() + ' example');
        one('.pitch .trust a').href = '#sample-report';
      } else {
        link('.pitch .trust a', '/case-studies/', 'See how one practice grew to five locations');
      }
    }
    const sharedScope = {
      coverage: 'For example, ask us to cover lunch and follow up on five outstanding callbacks.',
      calls: 'For example, send us six booking requests still open after the morning rush.',
      recall: 'For example, start with the 12 names still awaiting review after the first reminder.',
      benefits: 'For example, your team checks 24 visits. We take over the six that still need verification.',
      optical: 'For example, ask us to follow up with the lab on three overdue orders.',
      inventory: 'For example, ask us to investigate four missing credits on this month’s statement.',
      billing: 'For example, have us research the three deposits that did not match.',
      manager: 'For example, ask us to review two offices with outstanding work at shift change.',
    };
    function updatePrice(active) {
      const [name, , , , , , , , , , , scope, challenge, shared] = info();
      one('.adPrice').dataset.task = task;
      one('.adPrice').dataset.selected = String(active);
      one('.adPrice').dataset.view = mode;
      const team = mode === 'training',
        split = mode === 'shared',
        compare = ['coverage', 'calls'].includes(task);
      prep('[data-s-name]', name);
      prep('[data-s-kind]', labels[mode]);
      prep(
        '[data-s-brief]',
        team
          ? challenge +
              ' Start with one team, a practice-owned workspace and two fictional cases for this task.'
          : split
            ? shared
            : scope,
      );
      prep(
        '[data-s-basis]',
        team
          ? 'Price setup and coaching as a project. Quote ongoing review or staff coverage separately.'
          : split
            ? sharedScope[task] + ' Include the time your staff still spend on approvals.'
            : compare
              ? 'Compare the same hours, supervision and backup when you price an in-house hire.'
              : 'Base the quote on volume, systems, deadlines and the number of exceptions that need investigation.',
      );
      link(
        '[data-s-quote]',
        request(),
        team ? 'Plan team training' : split ? 'Discuss shared coverage' : 'Discuss this scope',
      );
      link(
        '.adPrice .actions .primary',
        active ? request() : '/contact/?interest=operations',
        team ? 'Request a project quote' : 'Request a quote',
      );
      link(
        '[data-s-next]',
        team ? '/ai-implementation/' : compare ? '/compare/build-vs-buy/' : routes[task] + '#sample-report',
        team ? 'See a custom AI setup' : compare ? 'Compare in-house costs' : 'Review a sample report',
      );
      link('[data-s-change]', active ? '/' + current() + '#work' : '/#work');
      one('[data-reset]').hidden = !active;
    }
    function choose() {
      task = one('[data-example][aria-pressed="true"]').dataset.example;
      mode = one('[data-mode][aria-pressed="true"]').dataset.mode;
      remember(task, mode, true);
      history.replaceState(history.state, '', '/' + current() + '#work');
      updateReport(true);
    }
    if (home || pricing) {
      const active = !!(explicit || explicitMode || sameVisit);
      if (explicit) remember(task, mode, true);
      if (q.has('issue') && !explicit) forget();
      if (home) {
        if (sameVisit) window.selectPracticeTask(task, mode);
        many('.jobPicker [data-example], .jobPicker [data-mode]').forEach((b) =>
          b.addEventListener('click', choose),
        );
        updateReport(active);
      } else updatePrice(active);
      one('[data-reset]').addEventListener('click', () => {
        forget();
        task = pricing ? 'benefits' : 'coverage';
        mode = 'operations';
        history.replaceState(history.state, '', path + (home ? '#work' : '#scope'));
        if (home) {
          window.selectPracticeTask(task, mode);
          updateReport(false);
          one('[data-example="coverage"]').focus();
        } else {
          updatePrice(false);
          one('[data-s-change]').focus();
        }
      });
    }
    if (one('.adRecall')) {
      const choices = {
        operations: [
          'Our coordinators can check the list, make the calls and follow each booking through to attendance where records allow.',
          'Discuss managed recall',
        ],
        shared: [
          'Your team handles the first reminder. Our coordinators work the remaining list, check new bookings and report who still needs follow-up.',
          'Plan shared recall',
        ],
        training: [
          'Keep the list in your office. Practice spotting stale AI suggestions and checking current bookings before anyone calls.',
          'Plan recall training',
        ],
      };
      many('[data-choice]').forEach((b) =>
        b.addEventListener('click', () => {
          const k = b.dataset.choice;
          many('[data-choice]').forEach((el) => el.setAttribute('aria-pressed', String(el === b)));
          prep('[data-response]', choices[k][0]);
          link('[data-action]', '/contact/?interest=' + k + '&workflow=recall', choices[k][1]);
          remember('recall', k, true);
        }),
      );
    }
    many('[data-verdict]').forEach((b) =>
      b.addEventListener('click', () => {
        many('[data-verdict]').forEach((el) => el.setAttribute('aria-pressed', String(el === b)));
        prep(
          '[data-lesson]',
          b.dataset.verdict === 'hold'
            ? 'Correct. Ask the optician to confirm receipt and inspection. Only then can staff send a pickup message.'
            : 'Hold the message. A shipping notice tells you the order left the lab. The optician still needs to receive and inspect it.',
        );
      }),
    );
    if (one('#contact-form')) {
      const activity = one('#workflow'),
        help = one('#cf-interest');
      if (last?.chosen && !q.has('interest') && !q.has('workflow')) {
        activity.value = last.task;
        help.value = last.mode;
        help.dispatchEvent(new Event('change'));
      }
      function agenda() {
        const specific = activity.value && !one('#workflowField').hidden;
        one('.adAgenda').hidden = !specific;
        prep(
          '[data-agenda]',
          specific
            ? help.selectedOptions[0].textContent +
                ' · ' +
                activity.selectedOptions[0].textContent +
                '. Let’s cover volume, deadlines and who approves exceptions.'
            : '',
        );
        prep('.adAgenda [role="status"]', '');
      }
      agenda();
      window.addEventListener('pageshow', agenda);
      [help, activity].forEach((el) =>
        el.addEventListener('change', () => {
          if (model(help.value) && valid(activity.value)) remember(activity.value, help.value, true);
          else forget();
          agenda();
        }),
      );
      one('[data-copy-agenda]').addEventListener('click', async () => {
        const p = one('[data-agenda]');
        try {
          await navigator.clipboard.writeText(p.textContent);
          prep('.adAgenda [role="status"]', 'Agenda copied.');
        } catch {
          const range = document.createRange(),
            selection = window.getSelection();
          range.selectNodeContents(p);
          selection.removeAllRanges();
          selection.addRange(range);
          prep('.adAgenda [role="status"]', 'Select Copy on your device.');
        }
      });
    }
  })();
})();
