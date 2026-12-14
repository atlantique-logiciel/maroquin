// Fictitious quote in the catalog format, number 209999-1: client, texts and amounts made up.
// Test fixture (tests/quote.test.mjs), never loaded by the Worker.

export default {
  cle: "essai", prefixe: "es", indy: "00000000-0000-4000-8000-000000000001",
  offre: { type: "devis", numero: "209999-1", emis: "15/10/2026", valide: "14/11/2026", annexe: "liste des postes", pages: {"devis": 2, "annexe": 2}, titre: "Inventaire des postes de travail", montant: "1 230,00 €", ttc: "1 476,00 €", libelle: "essai", client: { nom: "Société Exemple", pour: "la Société Exemple", adresse: "1 rue de l’Exemple, 44000 Nantes" } },
  sections: [
    { id: "es-resume", classe: "resume", groupe: "Inventaire des postes de travail", titre: "Résumé", html: "\n<p>Résumé d’essai.</p>" },
    { id: "es-lignes", groupe: "Inventaire des postes de travail", titre: "Prestation", html: "\n<table class=\"lignes\">\n  <thead><tr><th>Prestation</th><th class=\"num\">Montant HT</th></tr></thead>\n  <tbody>\n    <tr><td><strong>Inventaire des postes de travail</strong>\n      <p>Texte d’essai, sans client réel.</p></td>\n      <td class=\"num\">1 230,00 €</td></tr>\n  </tbody>\n  <tfoot>\n    <tr><td>Total HT</td><td class=\"num\">1 230,00 €</td></tr>\n    <tr><td>TVA 20 %</td><td class=\"num\">246,00 €</td></tr>\n    <tr class=\"ttc\"><td>Total TTC</td><td class=\"num\">1 476,00 €</td></tr>\n  </tfoot>\n</table>" },
    { id: "es-conditions", classe: "conditions", groupe: "Inventaire des postes de travail", titre: "Conditions", html: "\n<ul>\n  <li>Acompte de 30 % à la commande.</li>\n</ul>" },
  ],
};
