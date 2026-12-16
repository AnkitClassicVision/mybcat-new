import { phonePricingSummary, phonePricingNote } from './pricing';

/**
 * FAQ data for FAQ sections and page
 * Organized by category for flexibility
 */

export interface FAQ {
  question: string;
  answer: string;
  category: 'general' | 'pricing' | 'security' | 'technical' | 'onboarding';
}

export const faqs: FAQ[] = [
  // General
  {
    question: 'Who manages the team?',
    answer: 'MyBCAT manages the people doing the work. Your practice sets the rules for scheduling, access and when to ask for help.',
    category: 'general'
  },
  {
    question: 'Do your team members actually understand healthcare?',
    answer: 'We train the team on your scheduling rules, insurance checks and follow-up tasks. Your practice shows us which questions to send back to your staff.',
    category: 'general'
  },
  {
    question: 'Can you cover more than one office?',
    answer: 'We can plan coverage across offices. Start with the rules for each location, which schedules we can use and who handles exceptions.',
    category: 'general'
  },
  {
    question: 'What happens when someone on your team is sick?',
    answer: 'Agree on backup hours and a contact for missed calls. Ask who will cover each shift and what happens when a request is still open.',
    category: 'general'
  },
  {
    question: 'How will you answer our phones?',
    answer: 'We agree on a greeting with your office. Choose how staff introduce themselves and when to transfer calls to the practice.',
    category: 'general'
  },
  {
    question: 'What if a patient has a complex question you can\'t answer?',
    answer: 'We can help with office questions such as hours and scheduling. Clinical questions go to the person your practice has named for that type of call.',
    category: 'general'
  },
  {
    question: 'Can I choose how calls are handled?',
    answer: 'Yes. Share the greeting, booking rules and situations your staff should handle. Decide how to review sample calls and give feedback.',
    category: 'general'
  },

  // Onboarding
  {
    question: 'How fast can we get started?',
    answer: 'Start dates depend on staff training, software access and a test of the job. Ask for a timeline that lists who needs to do each step.',
    category: 'onboarding'
  },
  {
    question: 'How do you learn our specific workflows?',
    answer: 'Show us a typical request using made-up details. We write down the steps, check the exceptions with you and try the task together.',
    category: 'onboarding'
  },
  {
    question: 'Which practice systems can you use?',
    answer: 'Tell us the software name and version. We check the permissions, license and vendor rules before confirming how the team can work in it.',
    category: 'onboarding'
  },

  // Security
  {
    question: 'What about HIPAA compliance?',
    answer: 'Review the business associate agreement and the safeguards for your systems with your privacy lead. Leave patient information out of website forms.',
    category: 'security'
  },
  {
    question: 'Where is patient data stored?',
    answer: 'Ask for a list of the systems that will hold records, messages or recordings for your service. Check who can see them and how long they are kept.',
    category: 'security'
  },
  {
    question: 'Do you sign a BAA?',
    answer: 'We can provide a business associate agreement (BAA) before sharing patient information. Check what the agreement covers with your privacy lead.',
    category: 'security'
  },

  // Pricing
  {
    question: 'How does pricing work?',
    answer: phonePricingSummary + ' ' + phonePricingNote,
    category: 'pricing'
  },
  {
    question: 'Is there a contract?',
    answer: 'Ask for the agreement with your quote. Check the start date, minimum term, renewal date and how much notice you need to give to cancel.',
    category: 'pricing'
  },
  {
    question: 'How can I tell if the cost is worth it?',
    answer: 'Compare the cost of coverage with the value of extra visits that patients actually attend. Subtract your cost of providing those visits before you count a gain.',
    category: 'pricing'
  },

  // Technical
  {
    question: 'How do you connect to our phone system?',
    answer: 'Depending on your system, you may be able to forward calls or connect through your phone provider. Test the routing, transfers and backup number first.',
    category: 'technical'
  },
  {
    question: 'Can we still see call recordings?',
    answer: 'Ask which calls can be recorded, what notice is needed, who can listen and how long recordings are kept. Confirm the settings for your phone system.',
    category: 'technical'
  },
  {
    question: 'What hours are you available?',
    answer: 'List the hours you need, including any nights, weekends and holidays. Ask which hours the quote covers and who will return calls outside that window.',
    category: 'technical'
  }
];

// Helper functions
export function getFAQsByCategory(category: FAQ['category']): FAQ[] {
  return faqs.filter(f => f.category === category);
}

export function getGeneralFAQs(): FAQ[] {
  return getFAQsByCategory('general');
}

export function getTopFAQs(count: number = 5): FAQ[] {
  return faqs.slice(0, count);
}
