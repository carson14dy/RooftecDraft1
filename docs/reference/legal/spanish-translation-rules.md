# Spanish translation rules for the customer documents (A32c, 2026-12-10)

The rules and glossary the A32c translators followed. Spanish wording versions live in `packages/domain/src/document-templates/es/`; English sources are the printed sections of the drafts in `drafts/`. Translations are practice-mode papers pending counsel.

Input: the English template of the kind (comments stripped except the kept markers).
Output: packages/domain/src/document-templates/es/<kind>.md (UTF-8, Unix newlines).

1. Translate every printed sentence into clear, neutral United States Spanish for a homeowner, formal "usted". Plain words; no legal Latin. Meaning must not change: never shorten a deadline, never add or drop a right, a promise, a condition or a number.
2. Keep every `{{...}}` token byte for byte, in the same order and the same count, including `{{#if x}}`, `{{else}}`, `{{/if}}`, `{{#each x}}`, `{{/each}}`, `{{pending_counsel}}`, `{{document_fingerprint}}`, `{{page}}`, `{{pages}}`. Do not translate field names. Keep the Markdown structure (headings, lists, tables, bold `**`, the `---` rules, the ✂ cut line, blank signature lines) in the same order.
3. Keep these HTML comments exactly where they are in the input: `<!-- FORM BEGINS ... -->`, `<!-- FORM ENDS ... -->`, any `<!-- statute's words ... -->` marker, `<!-- BEGIN PRINTED ... -->`, `<!-- END PRINTED ... -->`. Add no other comment.
4. Statutory forms and bold statements (inside FORM BEGINS..FORM ENDS, and the bold buyer/storm statements): translate faithfully and completely, sentence by sentence, keeping capitals where the English is in capitals. A caption "NOTICE OF CANCELLATION" becomes "AVISO DE CANCELACIÓN (NOTICE OF CANCELLATION)" so the caption the State requires still appears. "I HEREBY CANCEL THIS TRANSACTION." becomes "POR LA PRESENTE CANCELO ESTA TRANSACCIÓN." The labels "(Date)", "(Buyer's signature)", "(Insured's signature)" become "(Fecha)", "(Firma del comprador)", "(Firma del asegurado)". "OR SEND A TELEGRAM" becomes "O ENVÍE UN TELEGRAMA" and "OR SEND AN ELECTRONIC NOTICE" becomes "O ENVÍE UN AVISO ELECTRÓNICO".
5. Fixed glossary (use exactly):
   - footer second line: "Las líneas marcadas como pendientes de abogado aún no han sido revisadas por un abogado."
   - Fingerprint → Huella digital; Rules pack → Paquete de reglas; Page {{page}} of {{pages}} → Página {{page}} de {{pages}}
   - workmanship warranty → garantía de mano de obra; Limited Workmanship Warranty → Garantía limitada de mano de obra
   - business days → días hábiles; Central time → hora del Centro; midnight → medianoche
   - City contractor license → Licencia de contratista de la ciudad; State excise license → Licencia estatal de impuesto especial (excise)
   - agreement → contrato; quote → cotización; change order → orden de cambio; invoice → factura; receipt → recibo; credit memo → nota de crédito; refund record → constancia de reembolso; certificate of completion → certificado de terminación; punch list → lista de pendientes; work order → orden de trabajo; selection sheet → hoja de selección; Material and Color Selection Sheet → Hoja de selección de materiales y color; notice of cancellation → aviso de cancelación; deductible → deducible; lien → gravamen (derecho de retención); lien waiver → renuncia de gravamen; contractor's excise tax → impuesto especial (excise) del contratista
   - The excise sentence: "El total es el precio completo del trabajo. Cualquier impuesto especial (excise) del contratista está incluido en el total y nunca se suma aparte."
6. Never print a card or bank payment line, a late fee, a store or brand name, "$0.00", a constant ID (like CLK-7), or any drafting note ("counsel to confirm", "header note"). Do not add "Carson", "DeYoung" or any company detail: those are fields.
7. The work order (work_order) is a crew paper: translate its fixed labels; typed lines stay as typed (they are fields).
8. A translation never edits the English drafts.
