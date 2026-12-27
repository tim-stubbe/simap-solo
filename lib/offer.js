// Offerte-Entwurf aus ausgewählten Referenzen. Rein lokal, kein LLM nötig.
export function buildOfferDraft({ tender, references = [], company = {} }) {
  const lines = references.map(r => `- ${r.title} (${r.client || 'Kunde nicht angegeben'}, ${r.year || 'Jahr unbekannt'}): ${r.description || ''}`.trim()).join('\n');
  return [
    `OFFERTENENTWURF — bitte prüfen, nicht versenden (Entwurf)`,
    ``,
    `Betreff: ${tender.title}`,
    `Ausschreibung: ${tender.id} · ${company.name || 'Ihr Name / Firma'}`,
    ``,
    `Sehr geehrte Damen und Herren`,
    ``,
    `vielen Dank für die Ausschreibung «${tender.title}». Ich beabsichtige, eine Offerte einzureichen.`,
    ``,
    `Ausgewählte Referenzen:`,
    lines || '- (noch keine Referenz ausgewählt)',
    ``,
    `Ich bestätige die Eignungskriterien nach meiner Checkliste und melde mich bis zur Eingabefrist.`,
    ``,
    `Mit freundlichen Grüssen`,
    `${company.name || 'Ihr Name'}`,
    `${company.email || ''}`,
  ].join('\n');
}
