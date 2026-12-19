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
    // These are also the quote form's interest values.
    const services = ['operations', 'shared', 'implementation', 'training'];
    const valid = (k) => Object.hasOwn(routes, k),
      model = (m) => services.includes(m);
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
      pricing = one('[data-price-topics]');
    const explicit = valid(q.get('issue')),
      explicitMode = model(q.get('mode'));
    const sameVisit = !q.has('issue') && !q.has('mode') && last?.chosen;
    let task = explicit ? q.get('issue') : sameVisit ? last.task : 'calls';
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
    if (pricing) {
      // Carry an earlier choice into each quote. A fresh visit never assumes a task.
      const names = JSON.parse(pricing.dataset.priceTopics);
      const context = one('[data-price-context]');
      const quotes = many('[data-quote-service]');
      let savedTopic = explicit || sameVisit ? task : null;
      let savedInterest = explicit || explicitMode || sameVisit ? mode : null;
      const bookmarks = new Map([['#shared', 'shared'], ['#phone', 'operations'], ['#consulting', 'implementation']]);
      function showQuotes(topic, interest) {
        for (const a of quotes) {
          const service = a.dataset.quoteService;
          const next = service === 'operations' && interest === 'shared' ? 'shared' : service;
          a.href = '/contact/?interest=' + next + (topic ? '&workflow=' + topic : '') + '#form-content';
          a.toggleAttribute('data-chosen', next === interest);
        }
        const description = [interest === 'shared' && 'Shared coverage', names[topic]].filter(Boolean);
        context.hidden = !description.length;
        context.querySelector('span').textContent = description.join(' · ');
      }
      function restore() {
        // Preserve old service bookmarks without adding more visible choices.
        const hash = location.hash;
        const bookmark = bookmarks.get(hash);
        const service = bookmark || quotes.find((a) => '#' + a.id === hash)?.dataset.quoteService;
        if (service) showQuotes(hash === '#phone' ? 'calls' : null, service);
        else showQuotes(savedTopic, savedInterest);
        if (bookmark) {
          one('[data-chosen]').scrollIntoView({ block: 'nearest', behavior: 'instant' });
        }
      }
      restore();
      window.addEventListener('hashchange', restore);
      one('[data-reset]').addEventListener('click', () => {
        forget();
        savedTopic = null;
        savedInterest = null;
        showQuotes(null, null);
        try {
          history.replaceState(history.state, '', path);
        } catch (error) {
          if (error.name !== 'SecurityError') throw error;
        }
        quotes[0].focus();
      });
    }
    if (home) {
      const { examples, problems } = JSON.parse(one('#scopeData').textContent);
      const picker = one('[data-task-choice]');
      const reset = one('[data-reset]');
      const buttons = many('.jobPicker [data-example], .jobPicker [data-mode]');
      function render(active) {
        const problem = problems.find((item) => item.id === task);
        const [name, title, total, totalLabel, done, doneLabel, open, openLabel, , decision, measure, , challenge, handoff] = examples[task];
        const training = mode === 'training';
        const setup = mode === 'implementation';
        const action = {
          operations: problem.specialist,
          shared: handoff,
          implementation: problem.automation,
          training: 'Our trainer uses a sample case. ' + challenge,
        }[mode];
        const tools = setup
          ? 'We build a custom AI assistant in your practice’s workspace. We test it with sample cases and show your staff how to check its work.'
          : problem.software;
        picker.value = task;
        reset.hidden = !active;
        buttons.forEach((button) => {
          const selected = button.dataset.example === task || button.dataset.mode === mode;
          button.setAttribute('aria-pressed', String(selected));
        });
        one('#sample-report').dataset.task = task;
        prep('[data-r-title]', title);
        many('.adTotals dd').forEach((n, i) => (n.textContent = [total, done, open][i]));
        many('.adTotals dt').forEach((n, i) => (n.textContent = [totalLabel, doneLabel, openLabel][i]));
        one('.progressLine span').style.width = 100 * done / total + '%';
        prep('[data-r-tech]', tools);
        prep('[data-r-owner]', action);
        prep('[data-r-decide]', decision);
        prep('[data-r-check]', measure);
        link('[data-scope-link]', active ? '/pricing/' + current() + '#scope' : '/pricing/');
        if (setup) link('[data-another]', '/ai-implementation/', 'See how we set up AI');
        else if (training) link('[data-another]', '/optometry-staff-training/?role=' + task + '#practice', 'Try the staff exercise');
        else link('[data-another]', problem.href, name);
        link('#closing-time a[href^="/contact/"]', active ? request() : '/contact/?interest=operations');
      }
      function showSelection(active) {
        render(active);
        // Safari can limit rapid history changes. Keep the quote tied to the visible choice.
        const url = path + (active ? current() : '') + '#work';
        try {
          history.replaceState(history.state, '', url);
        } catch (error) {
          if (error.name !== 'SecurityError') throw error;
        }
      }
      function choose(nextTask, nextMode) {
        if (!valid(nextTask) || !model(nextMode)) return;
        task = nextTask;
        mode = nextMode;
        remember(task, mode, true);
        showSelection(true);
        if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
          const updated = one('#sample-report [aria-atomic]');
          updated.animate?.([{ opacity: .6, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none' }], 220);
        }
      }
      if (explicit) remember(task, mode, true);
      if (q.has('issue') && !explicit) forget();
      render(!!(explicit || explicitMode || sameVisit));
      picker.addEventListener('change', () => choose(picker.value, mode));
      buttons.forEach((button) =>
        button.addEventListener('click', () => choose(button.dataset.example || task, button.dataset.mode || mode)),
      );
      reset.addEventListener('click', () => {
        forget();
        task = 'calls';
        mode = 'operations';
        showSelection(false);
        (picker.offsetWidth ? picker : one('[data-example="calls"]')).focus();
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
