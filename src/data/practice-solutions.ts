import type examples from './practice-examples.json';

// Use the same problem and service identifiers on the homepage, pricing and inquiry form.
type Problem = {
  id: keyof typeof examples;
  label: string;
  goal: string;
  specialist: string;
  software: string;
  factors: string;
  href: string;
};

export const problems: Problem[] = [
  {
    id: 'calls',
    label: 'Gaps in the schedule',
    goal: 'Book more visits',
    specialist: 'A scheduling specialist checks what exam the caller needs and calls back with times that fit.',
    software: 'Our Practice Intelligence dashboard helps us match calls to bookings. That way, we skip the callback if someone already booked online.',
    factors: 'How many calls you get, when you need help and how many offices we book for.',
    href: '/solutions/medical-answering-service/',
  },
  {
    id: 'coverage',
    label: 'Front desk overload',
    goal: 'Free up the front desk',
    specialist: 'A coordinator takes calls so your optician can finish a fitting. A lead checks for open requests at shift change.',
    software: 'We set up call routing and a shared list that shows who owes each callback.',
    factors: 'Your busiest times, how many calls need help and which tasks we take on.',
    href: '/solutions/front-desk-outsourcing/',
  },
  {
    id: 'recall',
    label: 'Overdue visits',
    goal: 'Bring patients back',
    specialist: 'A recall specialist checks who is due, follows your contact rules and helps patients choose a visit.',
    software: 'We check the recall list against new bookings so a patient who just scheduled can leave the follow-up list.',
    factors: 'The size of your recall list, how often it changes and which ways you reach patients.',
    href: '/solutions/patient-recall/',
  },
  {
    id: 'benefits',
    label: 'Insurance surprises',
    goal: 'Check benefits early',
    specialist: 'A benefits specialist checks coverage, calls about missing details and flags questions for your front desk.',
    software: 'We set up a daily list that shows which visits still need a benefit check before patients arrive.',
    factors: 'How many visits you have, which plans you take and how early you need an answer.',
    href: '/solutions/insurance-verification/',
  },
  {
    id: 'optical',
    label: 'Late glasses',
    goal: 'Catch late orders',
    specialist: 'An optical coordinator checks with the lab and updates the patient. Your optician decides when the glasses are ready.',
    software: 'We track the frame and lenses separately. A frame delivery alone should never trigger a pickup message.',
    factors: 'How many orders you place, how many labs you use and who handles updates.',
    href: '/solutions/optical-support/',
  },
  {
    id: 'billing',
    label: 'Missing payments',
    goal: 'Find missing payments',
    specialist: 'A billing specialist checks gaps with the payer and brings disputed payments to your lead for a decision.',
    software: 'We compare claims with payments and group the gaps by payer and age so your team can see where to start.',
    factors: 'How many claims need work, how old they are and which billing system you use.',
    href: '/solutions/billing-support/',
  },
  {
    id: 'inventory',
    label: 'Missing frame credits',
    goal: 'Track missing credits',
    specialist: 'An inventory coordinator asks the vendor about returns that still have no credit and checks the next statement.',
    software: 'We match return records to vendor credits and flag amounts that still need an answer.',
    factors: 'How many frames you return, which vendors you use and how far back to check.',
    href: '/solutions/optical-inventory/',
  },
  {
    id: 'manager',
    label: 'Multiple offices',
    goal: 'Coordinate offices',
    specialist: 'An operations lead works with your managers to decide what each office can resolve and what needs your input.',
    software: 'We set up one view of open issues across offices, with an owner and next step for each one.',
    factors: 'How many offices you run, how their rules differ and what each manager needs to see.',
    href: '/enterprise/optometry-groups/',
  },
];
