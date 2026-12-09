export function pushLocale(locale) {
  return locale === 'sv' ? 'sv' : 'en';
}

export function routePushMessage(locale, matches, kind = 'new') {
  const sv = pushLocale(locale) === 'sv';
  const count = matches.length;
  const first = matches[0] ?? {};
  const availableAgain = kind === 'available-again';

  let title;
  if (availableAgain) {
    title = sv
      ? count === 1
        ? 'Freerider-rutt tillgänglig igen'
        : `${count} Freerider-rutter tillgängliga igen`
      : count === 1
        ? 'Freerider route available again'
        : `${count} Freerider routes available again`;
  } else {
    title = sv
      ? count === 1
        ? 'Ny Freerider-rutt'
        : `${count} nya Freerider-rutter`
      : count === 1
        ? 'New Freerider route'
        : `${count} new Freerider routes`;
  }

  const pickupName = routePoint(
    first.pickupName,
    'Unknown pickup',
    sv ? 'Okänd upphämtning' : 'Unknown pickup',
  );
  const returnName = routePoint(
    first.returnName,
    'Unknown return',
    sv ? 'Okänd återlämning' : 'Unknown return',
  );
  let summary = `${pickupName} → ${returnName}`;
  if (count > 1) {
    const remaining = count - 1;
    summary += sv ? ` och ${remaining} till` : ` and ${remaining} more`;
  }

  const body = availableAgain ? `${sv ? 'Tillbaka' : 'Back'}: ${summary}` : summary;
  return { title, body };
}

function routePoint(value, englishFallback, localizedFallback) {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text || text === englishFallback) return localizedFallback;
  return text;
}

export function workerAlertMessage(locale, kind) {
  const sv = pushLocale(locale) === 'sv';
  if (kind === 'worker-up') {
    return sv
      ? {
          title: 'Workern kan nås igen',
          body: 'Freerider-ruttuppdateringar har återupptagits.',
        }
      : {
          title: 'Worker reachable again',
          body: 'Freerider route updates have resumed.',
        };
  }

  return sv
    ? {
        title: 'Worker kan inte nås',
        body: 'Freerider-rutter kan vara inaktuella. Vaktposten försöker starta om workern.',
      }
    : {
        title: 'Worker unreachable',
        body: 'Freerider routes may be stale. The watchdog will try to restart the worker.',
      };
}
