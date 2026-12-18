// Fixed routing metadata. Never infer a campaign from arbitrary URL parameters.
export const campaigns = {
  idoc: { path: '/idoc/', source: 'idoc', promo: 'iDoc' },
  odof: { path: '/ods-on-finance/', source: 'odof', promo: 'ODF' },
  'idoc-qr': { path: '/idoc-connections-2026/', source: 'idoc-connections', variant: 'qr' },
  'idoc-booth': { path: '/idoc-connections-2026/booth/', source: 'idoc-connections', variant: 'booth' },
  'idoc-followup': {
    path: '/idoc-connections-2026/follow-up/',
    source: 'idoc-connections',
    variant: 'followup',
  },
  'roi-calculator': { path: '/resources/roi-calculator/', source: 'roi-calculator' },
};

// These two forms have their own required fields and never use the campaign bridge.
export const growthForms = {
  'optometry-analysis': { path: '/optometry-analysis/', source: 'optometry-analysis' },
  'practice-growth-onboard': { path: '/practice-growth/onboard/', source: 'practice-growth-onboard' },
};
export const inquiryPages = { ...campaigns, ...growthForms };
