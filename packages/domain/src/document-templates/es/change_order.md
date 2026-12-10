<!-- BEGIN PRINTED DOCUMENT -->

{{#if practice_mode}}
**Copia de práctica. Esto no es una orden de cambio y no obliga a nadie.**

{{/if}}

**{{company_display_name}}**
{{seller_name}} 
{{seller_address}}
Teléfono {{company_phone}} · Correo electrónico {{company_email}}
Licencia de contratista de la ciudad: {{city_licence_number}} · Licencia estatal de impuesto especial (excise): {{state_excise_licence_number}}

# Orden de cambio

- Número de orden de cambio: {{change_order_number}}
- Fecha de esta orden de cambio: {{transaction_date}}
- Vendedor: {{seller_name}}, {{seller_address}}
- Para el contrato de techado: {{agreement_number}}
- Propiedad: {{property_address}}
- Esta orden de cambio modifica la versión {{contract_version_number}} del contrato y se convierte en la versión {{new_contract_version_number}} del contrato.
- Precio válido hasta: {{price_valid_until}}. Esta orden de cambio solo se puede firmar en esa fecha o antes.

## 1. Por qué cambia el trabajo {{pending_counsel}}

{{change_reason}}

## 2. Qué cambia {{pending_counsel}}

Agregado:
{{#each added_lines}}
- {{line_description}}: {{line_amount}}
{{/each}}

Quitado:
{{#each removed_lines}}
- {{line_description}}: {{line_amount}}
{{/each}}

- Impuesto especial (excise) del contratista sobre este cambio: {{excise_change_amount}} 

## 3. El precio del contrato {{pending_counsel}}

- Precio del contrato antes de este cambio: {{price_before}}
- Este cambio: {{change_amount}}
- **Precio del contrato después de este cambio: {{price_after}}**

El total es el precio completo del trabajo. Cualquier impuesto especial (excise) del contratista está incluido en el total y nunca se suma aparte.

## 4. Sus pagos después de este cambio {{pending_counsel}}

Su depósito y sus pagos de avance no cambian. El cambio se suma o se resta de su pago final.

{{#each revised_installments}}
- {{installment_name}}: {{installment_amount}}, pagadero {{due_upon}}
{{/each}}

Pague con cheque a nombre de {{company_display_name}}.

## 5. Fechas {{pending_counsel}}

Efecto en el calendario: {{schedule_effect}}

Todo lo demás en el contrato de techado sigue igual.

{{#if change_order_notice}}
## 6. Su derecho de cancelar este cambio {{pending_counsel}}

El aviso de cancelación adjunto{{#if change_order_storm_notice}} y el aviso de cancelación adjunto para contratos de techado por daños de tormenta{{/if}} explican su derecho de cancelar esta orden de cambio. Cada uno viene en dos copias. Nada en esta orden de cambio le quita ni le limita ningún derecho de cancelar que la ley le dé.
{{/if}}

## Firmas

{{#if change_order_storm_notice}}
<!-- statute's words: SDCL 37-24-51, re-read 2026-11-17 at https://sdlegislature.gov/api/Statutes/37-24-51.html. FORMAT: bold type of at least 10 points, given before signing. Prints only when counsel says a storm-job change order carries the right (condition "yes"; drafting note). Never edit; never add "pending counsel" inside it. -->
**Usted puede cancelar este contrato dentro de las setenta y dos horas después de que usted: (a) haya celebrado el contrato; o (b) haya sido notificado de que su aseguradora de la propiedad le ha negado la cobertura de su reclamo, en todo o en parte, para pagar los bienes y servicios que se proporcionarán conforme a este contrato. Vea el formulario de aviso de cancelación adjunto para una explicación de este derecho.**
{{/if}}

{{#each signers}}
**Cliente: {{name}} ({{relationship}})**

Estoy de acuerdo con esta orden de cambio.{{#if change_order_notice}} Recibí una copia completa de ella y dos copias completas de cada aviso de cancelación adjunto, y se me explicó en voz alta mi derecho de cancelar.{{/if}}

{{#if change_order_notice}}
<!-- statute's words: SDCL 37-24-5.3(1), re-read 2026-11-17; the same words are in 16 CFR 429.1(a), re-read 2026-11-17. FORMAT: bold type of at least 10 points, directly above every customer signer's signature line. Never edit; never add "pending counsel" inside it. -->
**USTED, EL COMPRADOR, PUEDE CANCELAR ESTA TRANSACCIÓN EN CUALQUIER MOMENTO ANTES DE LA MEDIANOCHE DEL TERCER DÍA HÁBIL DESPUÉS DE LA FECHA DE ESTA TRANSACCIÓN. VEA EL FORMULARIO DE AVISO DE CANCELACIÓN ADJUNTO PARA UNA EXPLICACIÓN DE ESTE DERECHO.**
{{/if}}

Firma: ______________________________ Fecha y hora: ____________________

{{/each}}

**Por {{seller_name}}**

Aprobado por: {{approver_name}}, {{approver_role}}, el {{approved_on}}

Firmado por: {{company_signer_name}}, {{company_signer_role}}

Firma: ______________________________ Fecha y hora: ____________________

---

{{company_display_name}} · Contrato {{agreement_number}} · Orden de cambio {{change_order_number}} · Versión {{new_contract_version_number}} · Huella digital {{document_fingerprint}} · Paquete de reglas {{rules_pack_version}}{{pending_counsel}} · Página {{page}} de {{pages}}
Las líneas marcadas como pendientes de abogado aún no han sido revisadas por un abogado.

<!-- END PRINTED DOCUMENT -->
