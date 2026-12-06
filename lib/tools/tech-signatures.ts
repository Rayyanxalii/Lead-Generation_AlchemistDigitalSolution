// Fingerprints used by detect_tech_and_signals.
// Each technology leaves recognizable traces: file paths in the HTML, response headers,
// or a <meta name="generator"> tag. To support a new technology, add one entry here.

export type TechCategory =
  | "cms_ecommerce"
  | "frontend_framework"
  | "hosting_cdn"
  | "analytics"
  | "marketing_pixel"
  | "chat_support"
  | "other";

export interface TechSignature {
  name: string;
  category: TechCategory;
  html?: RegExp[]; // matched against the raw HTML
  headers?: Record<string, RegExp>; // header name (lowercase) -> value pattern
  generator?: RegExp; // matched against <meta name="generator" content="...">
  implies?: string[]; // e.g. Next.js implies React
}

export const TECH_SIGNATURES: TechSignature[] = [
  // --- CMS & e-commerce platforms ---
  { name: "WordPress", category: "cms_ecommerce", html: [/\/wp-content\//i, /\/wp-includes\//i], generator: /wordpress/i },
  // Matches plugin paths and WooCommerce's own CSS/JS names, not the word itself
  // (a page that merely mentions "WooCommerce" must not count).
  { name: "WooCommerce", category: "cms_ecommerce", html: [/\/plugins\/woocommerce\//i, /woocommerce-(layout|general|js|no-js)\b/i, /wc-block-/i], implies: ["WordPress"] },
  { name: "Shopify", category: "cms_ecommerce", html: [/cdn\.shopify\.com/i, /Shopify\.theme/], headers: { "x-shopid": /.+/, "x-shopify-stage": /.+/, "powered-by": /shopify/i } },
  { name: "Wix", category: "cms_ecommerce", html: [/static\.parastorage\.com/i, /wixstatic\.com/i], headers: { "x-wix-request-id": /.+/ }, generator: /wix/i },
  { name: "Squarespace", category: "cms_ecommerce", html: [/static1\.squarespace\.com/i, /squarespace-cdn\.com/i], headers: { server: /squarespace/i } },
  { name: "Webflow", category: "cms_ecommerce", html: [/data-wf-(site|page)=/i, /website-files\.com/i, /webflow\.js/i], generator: /webflow/i },
  { name: "Framer", category: "cms_ecommerce", html: [/framerusercontent\.com/i], generator: /framer/i },
  { name: "BigCommerce", category: "cms_ecommerce", html: [/cdn\d*\.bigcommerce\.com/i] },
  { name: "Magento", category: "cms_ecommerce", html: [/Mage\.Cookies/, /\/static\/version\d+\//i, /mage\/cookies/i] },
  { name: "Salesforce Commerce Cloud", category: "cms_ecommerce", html: [/demandware\.(static|net)/i] },
  { name: "PrestaShop", category: "cms_ecommerce", html: [/prestashop/i], generator: /prestashop/i },
  { name: "Drupal", category: "cms_ecommerce", html: [/drupal-settings-json/i, /\/sites\/default\/files\//i], headers: { "x-drupal-cache": /.+/, "x-generator": /drupal/i }, generator: /drupal/i },
  { name: "Joomla", category: "cms_ecommerce", generator: /joomla/i },
  { name: "Ghost", category: "cms_ecommerce", generator: /ghost/i },
  { name: "HubSpot CMS", category: "cms_ecommerce", html: [/hs-sites\.com/i, /hubspotusercontent/i], generator: /hubspot/i },

  // --- Frontend frameworks & libraries ---
  { name: "Next.js", category: "frontend_framework", html: [/__NEXT_DATA__/, /\/_next\/static\//], headers: { "x-powered-by": /next\.js/i, "x-nextjs-cache": /.+/ }, implies: ["React"] },
  { name: "Nuxt", category: "frontend_framework", html: [/__NUXT__/, /\/_nuxt\//], implies: ["Vue.js"] },
  { name: "Gatsby", category: "frontend_framework", html: [/___gatsby/, /gatsby-(image|focus-wrapper|script)/i], implies: ["React"] },
  { name: "Remix", category: "frontend_framework", html: [/__remixContext/], implies: ["React"] },
  { name: "SvelteKit", category: "frontend_framework", html: [/__sveltekit/, /data-sveltekit/i] },
  { name: "Astro", category: "frontend_framework", html: [/<astro-island/i, /data-astro-cid/i] },
  { name: "Angular", category: "frontend_framework", html: [/ng-version=/i] },
  { name: "React", category: "frontend_framework", html: [/data-reactroot/i, /react-dom(\.production)?(\.min)?\.js/i] },
  { name: "Vue.js", category: "frontend_framework", html: [/data-v-[0-9a-f]{8}/i, /vue(\.min)?\.js/i] },
  { name: "jQuery", category: "frontend_framework", html: [/jquery[.-]?(\d[\d.]*)?(\.min)?\.js/i] },
  { name: "Bootstrap", category: "frontend_framework", html: [/bootstrap(\.bundle)?(\.min)?\.(css|js)/i] },

  // --- Hosting & CDN ---
  { name: "Vercel", category: "hosting_cdn", headers: { "x-vercel-id": /.+/, server: /vercel/i } },
  { name: "Netlify", category: "hosting_cdn", headers: { "x-nf-request-id": /.+/, server: /netlify/i } },
  { name: "Cloudflare", category: "hosting_cdn", headers: { "cf-ray": /.+/, server: /cloudflare/i } },
  { name: "Amazon CloudFront", category: "hosting_cdn", headers: { "x-amz-cf-id": /.+/ } },
  { name: "Fastly", category: "hosting_cdn", headers: { "x-fastly-request-id": /.+/, "x-served-by": /cache-/i } },
  { name: "Akamai", category: "hosting_cdn", headers: { "x-akamai-transformed": /.+/, server: /akamai/i } },
  { name: "GitHub Pages", category: "hosting_cdn", headers: { server: /github\.com/i } },
  { name: "Nginx", category: "hosting_cdn", headers: { server: /nginx/i } },
  { name: "Apache", category: "hosting_cdn", headers: { server: /apache/i } },

  // --- Analytics ---
  { name: "Google Analytics", category: "analytics", html: [/gtag\/js\?id=G-/i, /google-analytics\.com\/(analytics|ga)\.js/i, /['"]G-[A-Z0-9]{6,}['"]/] },
  { name: "Google Tag Manager", category: "analytics", html: [/googletagmanager\.com\/gtm\.js/i, /GTM-[A-Z0-9]{4,}/] },
  { name: "Segment", category: "analytics", html: [/cdn\.segment\.com/i] },
  { name: "Mixpanel", category: "analytics", html: [/cdn\.mxpnl\.com/i, /mixpanel/i] },
  { name: "Amplitude", category: "analytics", html: [/cdn\.amplitude\.com/i] },
  { name: "Heap", category: "analytics", html: [/heap(analytics)?\.(io|com)\/js/i, /cdn\.heapanalytics\.com/i] },
  { name: "PostHog", category: "analytics", html: [/posthog/i] },
  { name: "Plausible", category: "analytics", html: [/plausible\.io\/js/i] },
  { name: "Hotjar", category: "analytics", html: [/static\.hotjar\.com/i] },
  { name: "Microsoft Clarity", category: "analytics", html: [/clarity\.ms\/tag/i] },
  { name: "Vercel Analytics", category: "analytics", html: [/\/_vercel\/insights/i, /va\.vercel-scripts\.com/i] },

  // --- Marketing pixels & email ---
  { name: "Meta Pixel", category: "marketing_pixel", html: [/connect\.facebook\.net\/[^"']*fbevents\.js/i, /fbq\(['"]init/i] },
  { name: "TikTok Pixel", category: "marketing_pixel", html: [/analytics\.tiktok\.com/i] },
  { name: "LinkedIn Insight Tag", category: "marketing_pixel", html: [/snap\.licdn\.com/i] },
  { name: "Google Ads", category: "marketing_pixel", html: [/googleadservices\.com/i, /['"]AW-\d{6,}['"]/] },
  { name: "Klaviyo", category: "marketing_pixel", html: [/klaviyo\.com/i] },
  { name: "HubSpot", category: "marketing_pixel", html: [/js\.hs-scripts\.com/i, /js\.hs-analytics\.net/i] },
  { name: "Mailchimp", category: "marketing_pixel", html: [/chimpstatic\.com/i, /list-manage\.com/i] },

  // --- Chat & support widgets ---
  { name: "Intercom", category: "chat_support", html: [/widget\.intercom\.io/i, /intercomSettings/] },
  { name: "Drift", category: "chat_support", html: [/js\.driftt\.com/i] },
  { name: "Zendesk", category: "chat_support", html: [/static\.zdassets\.com/i, /zopim/i] },
  { name: "Tidio", category: "chat_support", html: [/code\.tidio\.co/i] },
  { name: "Crisp", category: "chat_support", html: [/client\.crisp\.chat/i] },
  { name: "LiveChat", category: "chat_support", html: [/cdn\.livechatinc\.com/i] },
  { name: "tawk.to", category: "chat_support", html: [/embed\.tawk\.to/i] },
  { name: "HubSpot Chat", category: "chat_support", html: [/js\.usemessages\.com/i] },
  { name: "Gorgias", category: "chat_support", html: [/gorgias/i] },
  { name: "Freshchat", category: "chat_support", html: [/wchat\.freshchat\.com/i] },
  { name: "Olark", category: "chat_support", html: [/static\.olark\.com/i] },

  // --- Other business tools ---
  { name: "Stripe", category: "other", html: [/js\.stripe\.com/i] },
  { name: "Calendly", category: "other", html: [/assets\.calendly\.com/i, /calendly\.com\/[a-z0-9-]+/i] },
  { name: "Google reCAPTCHA", category: "other", html: [/google\.com\/recaptcha/i, /grecaptcha/] },
];
