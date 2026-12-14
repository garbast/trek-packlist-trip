const en = {
  'common.loading': 'Loading…',
  'common.retry': 'Retry',
  'sidebar.title': 'In this trip',
  'sidebar.you': 'you',
  'sidebar.noList': 'no list yet',
  'sidebar.unavailable': 'list no longer available',
  'sidebar.refresh': 'Refresh',
  'sidebar.progress': '{packed} of {total} packed',
  'pack.uncategorized': 'Uncategorized',
  'pack.noList': 'no list yet',
  'pack.unavailable': 'list no longer available',
  'pack.col.name': 'Item',
  'pack.col.product': 'Manufacturer / product',
  'pack.col.quantity': 'Qty',
  'pack.col.worn': 'Worn',
  'pack.col.weight': 'Weight',
  'pack.col.price': 'Price',
  'pack.col.actions': 'Actions',
  'pack.archived': 'archived',
  'pack.total': 'Total',
  'pack.wornTotal': 'Worn',
  'pack.packWeight': 'Pack weight',
  'pack.price': 'Price',
  'pack.hint': 'Edit this list on the Gear Closet page',
  'pack.unitPrice': 'Unit price: {price}',
  'pack.progress': '{packed} of {total} packed',
  'pack.packed': 'packed',
  'pack.notPacked': 'not packed',
  'pack.quantity': '{quantity}×',
  'pack.quantityPrice': '{quantity} × {price}',
  'pack.wornCount': '{worn} worn',
  'pack.hidePacked': 'Hide packed',
  'pack.showPacked': 'Show packed',
  'pack.allPacked': 'Everything is packed.',
  'pack.undoPacked': '{name} packed',
  'pack.undo': 'Undo',
  'picker.change': 'Change list',
  'picker.assign': 'Assign',
  'picker.label': 'List',
  'picker.empty': 'You have no lists yet — create one on the Gear Closet page',
  'notice.secret': 'The administrator needs to set the same bridge secret in Gear Closet and in Gear.',
  'notice.core': 'The Gear Closet plugin is not installed or not enabled.',
  'notice.generic': 'Something went wrong.',
  'notice.forbidden': 'You are not a member of this trip.',
  'notice.listAccess': 'You no longer have access to this list.',
  'offline.offline': 'Offline',
  'offline.waiting': 'Offline – {count} changes waiting',
  'offline.saving': 'Saving…',
  'offline.notPersisted': 'not kept if TREK is closed',
  'offline.needsConnection': 'Needs a connection',
  'offline.unavailable': 'Not available offline',
  'offline.rejectedTitle': 'Some changes could not be saved',
  'offline.rejectedOk': 'OK',
  'common.close': 'Close',
} as const;

export type MessageKey = keyof typeof en;
export type Language = 'de' | 'en';

const de: Record<MessageKey, string> = {
  'common.loading': 'Lädt…',
  'common.retry': 'Erneut versuchen',
  'sidebar.title': 'In dieser Reise',
  'sidebar.you': 'du',
  'sidebar.noList': 'noch keine Liste',
  'sidebar.unavailable': 'Liste nicht mehr verfügbar',
  'sidebar.refresh': 'Aktualisieren',
  'sidebar.progress': '{packed} von {total} gepackt',
  'pack.uncategorized': 'Ohne Kategorie',
  'pack.noList': 'noch keine Liste',
  'pack.unavailable': 'Liste nicht mehr verfügbar',
  'pack.col.name': 'Gegenstand',
  'pack.col.product': 'Hersteller / Produkt',
  'pack.col.quantity': 'Anz.',
  'pack.col.worn': 'Getragen',
  'pack.col.weight': 'Gewicht',
  'pack.col.price': 'Preis',
  'pack.col.actions': 'Aktionen',
  'pack.archived': 'archiviert',
  'pack.total': 'Gesamt',
  'pack.wornTotal': 'Getragen',
  'pack.packWeight': 'Packgewicht',
  'pack.price': 'Preis',
  'pack.hint': 'Bearbeite diese Liste auf der Seite Gear Closet',
  'pack.unitPrice': 'Einzelpreis: {price}',
  'pack.progress': '{packed} von {total} gepackt',
  'pack.packed': 'gepackt',
  'pack.notPacked': 'nicht gepackt',
  'pack.quantity': '{quantity}×',
  'pack.quantityPrice': '{quantity} × {price}',
  'pack.wornCount': '{worn} getragen',
  'pack.hidePacked': 'Gepacktes ausblenden',
  'pack.showPacked': 'Gepacktes zeigen',
  'pack.allPacked': 'Alles ist gepackt.',
  'pack.undoPacked': '{name} gepackt',
  'pack.undo': 'Rückgängig',
  'picker.change': 'Liste wechseln',
  'picker.assign': 'Zuweisen',
  'picker.label': 'Liste',
  'picker.empty': 'Du hast noch keine Listen – lege eine auf der Seite Gear Closet an',
  'notice.secret': 'Die Administration muss in Gear Closet und in Gear dasselbe Bridge-Secret eintragen.',
  'notice.core': 'Das Plugin Gear Closet ist nicht installiert oder nicht aktiviert.',
  'notice.generic': 'Etwas ist schiefgelaufen.',
  'notice.forbidden': 'Du bist kein Mitglied dieser Reise.',
  'notice.listAccess': 'Du hast keinen Zugriff mehr auf diese Liste.',
  'offline.offline': 'Offline',
  'offline.waiting': 'Offline – {count} Änderungen warten',
  'offline.saving': 'Speichere…',
  'offline.notPersisted': 'geht verloren, wenn TREK geschlossen wird',
  'offline.needsConnection': 'Braucht Verbindung',
  'offline.unavailable': 'Offline nicht verfügbar',
  'offline.rejectedTitle': 'Einige Änderungen konnten nicht gespeichert werden',
  'offline.rejectedOk': 'OK',
  'common.close': 'Schließen',
};

export const messages: Record<Language, Record<MessageKey, string>> = { de, en };

let language: Language = 'en';

export function pickLanguage(locale: string | undefined | null): Language {
  return locale?.toLowerCase().startsWith('de') ? 'de' : 'en';
}

export function setLanguage(next: Language): void {
  language = next;
}

export function t(key: MessageKey, vars?: Record<string, string | number>): string {
  const template = messages[language][key];
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) => (name in vars ? String(vars[name]) : match));
}
