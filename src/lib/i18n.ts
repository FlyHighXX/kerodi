import { getLocales } from 'expo-localization';
import { I18n } from 'i18n-js';

export type AppLocale = 'en' | 'sv';

/** Swedish UI strings. Keys are the English source strings so missing keys fall back to English. */
const sv = {
  Home: 'Hem',
  Settings: 'Inställningar',
  'Page not found': 'Sidan hittades inte',
  'The page you opened does not exist.': 'Sidan du öppnade finns inte.',
  'Go home': 'Gå hem',
  'Your Hertz Freerider companion.': 'Din följeslagare för Hertz Freerider.',
  FREERIDER: 'FREERIDER',
  'Browse available Hertz Freeride routes, filter by pickup and return, and listen for new offers.':
    'Bläddra bland tillgängliga Hertz Freeride-rutter, filtrera efter upphämtning och återlämning och bevaka nya erbjudanden.',
  'Quick links': 'Snabblänkar',
  'Browse routes': 'Bläddra bland rutter',
  'Manage listeners': 'Hantera lyssnare',
  'Hertz Freerider': 'Hertz Freerider',
  'Open the original site to browse all offers and complete a booking.':
    'Öppna den ursprungliga webbplatsen för att se alla erbjudanden och slutföra en bokning.',
  'Open hertzfreerider.se': 'Öppna hertzfreerider.se',
  'HERTZ FREERIDER COMPANION': 'HERTZ FREERIDER-FÖLJESLAGARE',
  'Find your next Freeride.': 'Hitta din nästa Freeride.',
  'Browse live Hertz Freeride routes, save the trips you want, and get alerted when a match appears.':
    'Bläddra bland aktuella Hertz Freeride-rutter, spara resorna du vill ha och få en avisering när en matchning dyker upp.',
  'Browse live routes': 'Bläddra bland live-rutter',
  'Hertz route feed': 'Hertz-ruttflöde',
  Alerts: 'Aviseringar',
  Booking: 'Bokning',
  'On Hertz': 'Hos Hertz',
  'BUILT FOR THE HUNT': 'BYGGD FÖR JAKTEN',
  'One place for routes, listeners, and settings.':
    'Allt på ett ställe för rutter, lyssnare och inställningar.',
  'Live route board': 'Live-ruttavla',
  'See current Hertz Freeride offers and narrow them down by pickup and return.':
    'Se aktuella Hertz Freeride-erbjudanden och filtrera dem efter upphämtning och återlämning.',
  'Listeners that work in the background': 'Lyssnare som jobbar i bakgrunden',
  'Save a FROM/TO pair and let Kerodi watch for matching routes.':
    'Spara ett FRÅN/TILL-par och låt Kerodi bevaka matchande rutter.',
  'Your worker, your settings': 'Din worker, dina inställningar',
  'Connect the worker, choose what the route list shows, and inspect traffic.':
    'Anslut workern, välj vad ruttlistan visar och granska trafiken.',
  'Open settings': 'Öppna inställningar',
  'Found the one? Finish it on Hertz.': 'Hittat rätt? Slutför bokningen hos Hertz.',
  'Kerodi watches the feed. Hertz handles the booking.':
    'Kerodi bevakar flödet. Hertz hanterar bokningen.',
  'Hertz Freerider companion': 'Hertz Freerider-följeslagare',
  'Hertz site': 'Hertz-sajten',
  'Browse Hertz Freeride routes, set up background listeners, and book on hertzfreerider.se.':
    'Bläddra bland Hertz Freeride-rutter, konfigurera bakgrundslyssnare och boka på hertzfreerider.se.',
  Stockholm: 'Stockholm',
  Göteborg: 'Göteborg',
  'Stockholm → Göteborg': 'Stockholm → Göteborg',
  'Volvo XC60': 'Volvo XC60',
  '~5 h': '~5 h',
  'EXAMPLE ROUTE': 'EXEMPELRUTT',
  Today: 'I dag',
  'Listener active': 'Bevakning aktiv',
  'New route detected': 'Ny rutt upptäckt',
  'Hertz feed · just now': 'Hertz-flöde · nyss',
  Delete: 'Ta bort',
  Change: 'Ändra',
  Remove: 'Ta bort',
  Close: 'Stäng',
  Edit: 'Redigera',
  Save: 'Spara',
  From: 'Från',
  To: 'Till',
  'From {{query}}': 'Från {{query}}',
  'To {{query}}': 'Till {{query}}',
  'NO excluded': 'NO uteslutet',
  'Updated {{time}}': 'Uppdaterad {{time}}',
  'Next update in {{seconds}}s': 'Nästa uppdatering om {{seconds}} s',
  'Ready for a new update': 'Redo för en ny uppdatering',
  'Refresh allowed': 'Uppdatering tillåten',
  'Pull down to check for new routes.': 'Dra ned för att söka efter nya rutter.',
  'Not loaded yet': 'Inte laddad ännu',
  History: 'Historik',
  'View full history': 'Visa full historik',
  '{{count}} new · Mark seen': '{{count}} nya · Markera som sedda',
  'Hidden: {{unavailable}} unavailable · {{expired}} expired':
    'Dolda: {{unavailable}} inte tillgängliga · {{expired}} utgångna',
  ' The site does not allow browser requests from other origins — try the native app.':
    ' Webbplatsen tillåter inte förfrågningar från andra ursprung — prova den inbyggda appen.',
  'New only': 'Endast nya',
  '{{count}} shown': '{{count}} visas',
  'Hertz routes. Alerts are sent by the worker.': 'Hertz-rutter. Aviseringar skickas av workern.',
  'No routes could be loaded.': 'Inga rutter kunde laddas.',
  'No routes are available right now.': 'Inga rutter är tillgängliga just nu.',
  'No routes match these filters.': 'Inga rutter matchar dessa filter.',
  NEW: 'NY',
  UNAVAILABLE: 'INTE TILLGÄNGLIG',
  EXPIRED: 'UTGÅNGEN',
  ACTIVE: 'AKTIV',
  'Car on request': 'Bil efter överenskommelse',
  'Available {{time}}': 'Tillgänglig {{time}}',
  'Return by {{time}}': 'Återlämnas senast {{time}}',
  'Expires {{time}}': 'Går ut {{time}}',
  'Detected {{time}}': 'Upptäckt {{time}}',
  'Baseline · time unknown': 'Baseline · tid okänd',
  ' · Gone {{time}}': ' · Försvann {{time}}',
  'Seen again {{count}}×': 'Sedd igen {{count}}×',
  ' · Last {{time}}': ' · Senast {{time}}',
  'Book on hertzfreerider.se': 'Boka på hertzfreerider.se',
  '{{duration}} left': '{{duration}} kvar',
  'Available again {{time}}': 'Tillgänglig igen {{time}}',
  'Unavailable {{time}}': 'Inte tillgänglig {{time}}',
  'Expired {{time}}': 'Utgången {{time}}',
  'Total unavailable {{duration}}': 'Totalt otillgänglig {{duration}}',
  '0m': '0m',
  '{{count}}m': '{{count}}m',
  '{{hours}}h {{minutes}}m': '{{hours}}h {{minutes}}m',
  '{{count}}h': '{{count}}h',
  '{{days}}d {{hours}}h': '{{days}}d {{hours}}h',
  '{{count}}d': '{{count}}d',

  'Enter a full URL, for example http://100.77.0.70:8787':
    'Ange en fullständig URL, till exempel http://100.77.0.70:8787',
  'Could not save the worker URL.': 'Kunde inte spara worker-URL:en.',
  'Could not reset the worker URL.': 'Kunde inte återställa worker-URL:en.',
  'Save the URL before testing it.': 'Spara URL:en innan du testar den.',
  'Save the URL and token before testing it.': 'Spara URL:en och token innan du testar.',
  'Save token': 'Spara token',
  'Set WORKER_TOKEN on worker and enter it here':
    'Ange WORKER_TOKEN på workern och skriv in den här',
  'Worker token (optional)': 'Worker-token (valfri)',
  'Worker reachable.': 'Workern är nåbar.',
  'Worker RAM: {{used}}': 'Worker-RAM: {{used}}',
  'Host RAM: {{available}} free of {{total}}': 'Värdens RAM: {{available}} ledigt av {{total}}',
  'New Freerider routes': 'Nya Freerider-rutter',
  'Alerts for new routes matching your From/To search':
    'Aviseringar för nya rutter som matchar ditt FRÅN/TILL-sök',
  'Worker status': 'Worker-status',
  'Alerts when the Freerider worker is unreachable or recovers':
    'Aviseringar när Freerider-workern inte kan nås eller blir nåbar igen',
  'Worker unreachable — showing cached routes':
    'Arbetaren kan inte nås — visar sparade rutter',
  'Could not reach the worker. Check the URL and network.':
    'Kunde inte nå workern. Kontrollera URL:en och nätverket.',
  Freerider: 'Freerider',
  'Freerider settings': 'Freerider-inställningar',
  'Used by the routes tab and the new-route watcher.':
    'Används av rutten och bevakningen av nya rutter.',
  'SEARCH LOCATIONS': 'SÖK PLATSER',
  '{{count}} store': '{{count}} butik',
  '{{count}} stores': '{{count}} butiker',
  'Loading stores…': 'Laddar butiker…',
  'Type a city or part of a name. “Stockholm” matches every Stockholm store.':
    'Skriv en stad eller en del av ett namn. ”Stockholm” matchar alla butiker i Stockholm.',
  FROM: 'FRÅN',
  TO: 'TILL',
  'e.g. Stockholm': 't.ex. Stockholm',
  'e.g. Göteborg': 't.ex. Göteborg',
  'Clear places': 'Rensa platser',
  Listeners: 'Lyssnare',
  'Saved listeners': 'Sparade lyssnare',
  'Saved FROM/TO pairs that send background alerts. The route list filter is separate.':
    'Sparade FRÅN/TILL-par som skickar bakgrundsaviseringar. Ruttfiltret är separat.',
  'No saved listeners yet. Add one to start listening.':
    'Inga sparade lyssnare än. Lägg till en för att börja lyssna.',
  'Add listener': 'Lägg till lyssnare',
  'Listening · {{time}}': 'Lyssnar · {{time}}',
  'Not listening': 'Lyssnar inte',
  Listen: 'Lyssna',
  Hide: 'Dölj',
  'Move up': 'Flytta upp',
  'Move down': 'Flytta ner',
  'Stop all': 'Stoppa alla',
  'Any location': 'Valfri plats',
  'Other active listeners': 'Andra aktiva lyssnare',
  'Route filter': 'Ruttfilter',
  'Worker connection, notifications, and route list options.':
    'Worker-anslutning, aviseringar och alternativ för ruttlistan.',
  'Notification permission is requested automatically when needed.':
    'Aviseringsbehörighet begärs automatiskt vid behov.',
  'Route list': 'Ruttlista',
  'Available routes are sorted A–Z by pickup location, then return location. New detections stay pinned to the top.':
    'Tillgängliga rutter sorteras A–Ö efter upphämtningsplats och sedan återlämningsplats. Nya upptäckter ligger kvar högst upp.',
  'Show unavailable routes': 'Visa inte tillgängliga rutter',
  'Show expired routes': 'Visa utgångna rutter',
  'Exclude Norway (NO)': 'Uteslut Norge (NO)',
  'Worker connection': 'Worker-anslutning',
  'Address of the machine running the Freerider worker. Fresh installs are pre-filled with http://100.77.0.70:8787 and saved per device. Tailscale must be connected; no worker token is needed. Notifications are set up automatically the first time you start a listener on the Freerider tab.':
    'Adressen till datorn som kör Freerider-workern. Nya installationer är förifyllda med http://100.77.0.70:8787 och sparas per enhet. Tailscale måste vara anslutet; ingen worker-token behövs. Aviseringar aktiveras automatiskt första gången du startar en bevakning på fliken Freerider.',
  'Address of the machine running the Freerider worker. Fresh installs are pre-filled with http://100.77.0.70:8787 and saved per device. Use HTTPS when exposed publicly. An optional worker token protects worker requests. Notification permission is requested automatically when needed.':
    'Adressen till datorn som kör Freerider-workern. Nya installationer är förifyllda med http://100.77.0.70:8787 och sparas per enhet. Använd HTTPS när den exponeras publikt. En valfri worker-token skyddar worker-förfrågningar. Aviseringsbehörighet begärs automatiskt vid behov.',
  'Saved: {{url}}': 'Sparad: {{url}}',
  'No worker URL saved yet.': 'Ingen worker-URL sparad ännu.',
  'Worker-down alerts': 'Worker-aviseringar',
  'Alerts when the watchdog cannot reach the worker. Uses a separate notification channel.':
    'Aviseringar när vaktposten inte kan nå workern. Använder en separat aviseringskanal.',
  'Could not enable worker alerts.': 'Kunde inte aktivera worker-aviseringar.',
  'Could not disable worker alerts.': 'Kunde inte inaktivera worker-aviseringar.',
  'Allow notifications to receive worker alerts.':
    'Tillåt aviseringar för att få worker-aviseringar.',
  Test: 'Testa',
  Reset: 'Återställ',
  'Traffic log': 'Trafiklogg',
  'See live requests between the app, worker and hertzfreerider.se.':
    'Se live-förfrågningar mellan appen, workern och hertzfreerider.se.',
  'Open traffic log': 'Öppna trafikloggen',
  'Live app → worker → hertzfreerider traffic. Updates while this screen is open.':
    'Live-trafik app → worker → hertzfreerider. Uppdateras medan den här skärmen är öppen.',
  'Hertz traffic': 'Hertz-trafik',
  '{{calls}} calls today · {{size}} usage · {{skipped}} skipped':
    '{{calls}} anrop i dag · {{size}} användning · {{skipped}} hoppade över',
  'Daily usage (MiB)': 'Daglig användning (MiB)',
  'Show stats': 'Visa statistik',
  'Hide stats': 'Dölj statistik',
  OK: 'OK',
  Errors: 'Fel',
  'Last log read: {{entries}} rows · {{response}} response · {{heap}} heap · {{duration}} ms':
    'Senaste loggläsning: {{entries}} rader · {{response}} svar · {{heap}} heap · {{duration}} ms',
  'Waiting for the next log read to measure memory.':
    'Väntar på nästa loggläsning för att mäta minne.',
  'Log buffer: {{entries}}/{{limit}} rows · {{size}} · ~{{average}}/row':
    'Loggbuffer: {{entries}}/{{limit}} rader · {{size}} · ~{{average}}/rad',
  Live: 'Live',
  'Could not load the traffic log.': 'Kunde inte ladda trafikloggen.',
  'No traffic recorded yet. Open the Freerider tab or test the worker to generate events.':
    'Ingen trafik registrerad ännu. Öppna fliken Freerider eller testa workern för att skapa händelser.',
  'Filter events…': 'Filtrera händelser…',
  'Hide log reads': 'Dölj loggläsningar',
  'Show log reads': 'Visa loggläsningar',
  All: 'Alla',
  Info: 'Info',
  Error: 'Fel',
  Skip: 'Hoppad över',
  SkipShort: 'Hopp.',
  TIME: 'TID',
  LEVEL: 'NIVÅ',
  SEND: 'SÄND',
  RECEIVE: 'MOTTA',
  REQUEST: 'FÖRFRÅGAN',
  EVENT: 'HÄNDELSE',
  DETAIL: 'DETALJ',
  'Pause following': 'Pausa följning',
  'Scroll to latest': 'Bläddra till senaste',
  'Clear log': 'Rensa logg',
  'Clear log?': 'Rensa loggen?',
  'Clearing…': 'Rensar…',
  Cancel: 'Avbryt',
  'This clears the log on this device only. The shared worker log is kept.':
    'Detta rensar loggen endast på den här enheten. Den delade worker-loggen finns kvar.',
  Details: 'Detaljer',
  'HTTP status': 'HTTP-status',
  Duration: 'Varaktighet',
  'Request ID': 'Förfrågnings-ID',
  Hertz: 'Hertz',
  Expo: 'Expo',
  Success: 'Lyckades',
  Failure: 'Misslyckades',
  Skipped: 'Hoppad över',
  App: 'App',
  Host: 'Värd',
  'Local host': 'Lokal värd',
  Worker: 'Worker',
  'Expo Push': 'Expo Push',
  On: 'På',
  Off: 'Av',
  'Show fewer': 'Visa färre',
  'Show all {{count}} stores': 'Visa alla {{count}} butiker',

  'Allow notifications for Kerodi in system settings to start a listener.':
    'Tillåt aviseringar för Kerodi i systeminställningarna för att starta en bevakning.',
  'Could not reach the worker.': 'Kunde inte nå workern.',
  Stop: 'Stoppa',
  Start: 'Starta',
  'Listen for': 'Bevaka i',
  'Active listeners': 'Aktiva bevakningar',
  Any: 'Alla',
  '{{count}} listening': '{{count}} bevakar',
  'Set the worker URL in Settings first.': 'Ange worker-URL:en i Inställningar först.',
  'Worker returned {{status}}': 'Workern svarade {{status}}',
  'hertzfreerider.se returned {{status}}': 'hertzfreerider.se svarade {{status}}',
  'hertzfreerider.se returned {{status}} for locations':
    'hertzfreerider.se svarade {{status}} för platser',
  'Unexpected response from hertzfreerider.se': 'Oväntat svar från hertzfreerider.se',
  'Unexpected locations response from hertzfreerider.se':
    'Oväntat svar för platser från hertzfreerider.se',
  'Could not load routes.': 'Kunde inte ladda rutter.',
  'Unknown pickup': 'Okänd upphämtning',
  'Unknown return': 'Okänd återlämning',
  'The request timed out. Check your connection and try again.':
    'Förfrågan tog för lång tid. Kontrollera din anslutning och försök igen.',

  'Route history': 'Rutthistorik',
  'Newest first.': 'Nyast först.',
  'Times are when Kerodi detected the route. Hertz does not publish a posted timestamp. Routes present at first launch are marked Baseline because their true detection time is unknown.':
    'Tiderna visar när Kerodi upptäckte rutten. Hertz publicerar ingen angiven tidpunkt. Rutter som fanns vid första starten är märkta Baseline eftersom den verkliga upptäcktstiden är okänd.',
  'No detected posts for this pair yet.': 'Inga upptäckta rutter för detta par ännu.',
  '{{count}} detected · {{rate}} per week': '{{count}} upptäckta · {{rate}} per vecka',
  '{{count}} reappearances recorded': '{{count}} återkomster registrerade',
  'Busiest day {{day}} · {{percent}}': 'Hetaste dag {{day}} · {{percent}}',
  'Busiest hour {{hour}} · {{percent}}': 'Hetaste timme {{hour}} · {{percent}}',
  'Last detected {{time}}': 'Senast upptäckt {{time}}',
  'Most seen pairs': 'Vanligaste par',
  'Recent routes': 'Senaste rutter',
  'Tap a route to see its state changes.': 'Tryck på en rutt för att se dess statusändringar.',
  'Nothing recorded yet.': 'Inget registrerat ännu.',
  'No state changes recorded yet.': 'Inga statusändringar registrerade ännu.',
  Sun: 'Sön',
  Mon: 'Mån',
  Tue: 'Tis',
  Wed: 'Ons',
  Thu: 'Tor',
  Fri: 'Fre',
  Sat: 'Lör',

  '← Back': '← Tillbaka',
  'Forward →': 'Framåt →',
  Reload: 'Ladda om',
  Route: 'Rutt',
  'Try editing': 'Prova att redigera',
} satisfies Record<string, string>;

export type TranslationKey = keyof typeof sv;
export type TranslationOptions = Record<string, string | number>;

export function resolveLocale(languageCode?: string | null): AppLocale {
  const normalized = languageCode?.trim().toLowerCase().replace(/_/g, '-') ?? '';
  return normalized === 'sv' || normalized.startsWith('sv-') ? 'sv' : 'en';
}

function deviceLanguageCode(): string | null | undefined {
  const firstLocale = getLocales()[0];
  return firstLocale?.languageCode ?? firstLocale?.languageTag;
}

export function deviceLocale(): AppLocale {
  return resolveLocale(deviceLanguageCode());
}

function createTranslator(locale: AppLocale) {
  const instance = new I18n({ en: {}, sv });
  instance.defaultLocale = 'en';
  instance.enableFallback = true;
  instance.locale = locale;
  return instance;
}

const translators: Record<AppLocale, I18n> = {
  en: createTranslator('en'),
  sv: createTranslator('sv'),
};

export function translatorFor(locale: AppLocale) {
  return (key: TranslationKey, options?: TranslationOptions): string => {
    const instance = translators[locale];
    const value = instance.t(key, { ...(options ?? {}), defaultValue: key });
    return typeof value === 'string' ? value : key;
  };
}

export function translate(key: TranslationKey, options?: TranslationOptions): string {
  return translatorFor(deviceLocale())(key, options);
}
