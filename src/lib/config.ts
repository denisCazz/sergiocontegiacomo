// Production URL - always use this for canonical URLs and SEO tags
const productionUrl = 'https://www.sergiocontegiacomo.it';

function normalizeHttpsUrl(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) return trimmed;
  return `https://${trimmed}`;
}

// Current deployment URL (Coolify/prod)
const resolvedPublicSiteUrl =
  normalizeHttpsUrl(import.meta.env.PUBLIC_SITE_URL) ??
  normalizeHttpsUrl(import.meta.env.COOLIFY_FQDN) ??
  productionUrl;

export const siteConfig = {
  name: 'Sergio Contegiacomo',
  role: 'Consulente Patrimoniale & Coach Finanziario',
  siteUrl: productionUrl,
  currentUrl: resolvedPublicSiteUrl,
  contactEmail: 'info@sergiocontegiacomo.it',
  phone: '0172 44191',
  mobilePhone: '333 987 7939',
  // WhatsApp sul cellulare (formato internazionale senza +)
  whatsappNumber: '393339877939',
  whatsappMessage: 'Buongiorno Sergio, ho visitato il sito e vorrei fissare una call conoscitiva.',
  address: 'Piazza Roma 39 - 12042 Bra (CN)',
  googlePlaceId: 'ChIJxd24-3Sr0hIRmTjD_4K4nEg',
  mapsDirectionsUrl: 'https://www.google.com/maps/dir//Piazza+Roma,+39,+12042+Bra+CN',
  allianzProfileUrl: 'https://www.allianzbankfa.it/sergiocontegiacomo/',
  newsletterEndpoint: '/api/newsletter',
  analytics: {
    gaMeasurementId: import.meta.env.PUBLIC_GA_MEASUREMENT_ID ?? '',
  },
  social: {
    linkedin: 'https://www.linkedin.com/in/sergio-contegiacomo-b180b921',
  },
};
