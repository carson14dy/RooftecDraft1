<!-- BEGIN PRINTED DOCUMENT, PART A. Regular type, 11 or 12 point. -->

**{{company_display_name}}**
{{seller_name}} 
{{seller_address}}
Teléfono {{company_phone}} · Correo electrónico {{company_email}}
Licencia de contratista de la ciudad: {{city_licence_number}} · Licencia estatal de impuesto especial (excise): {{state_excise_licence_number}}

# Nota de crédito

- Número de nota de crédito: {{memo_number}}
- Fecha: {{issued_on}}
- Cliente: {{customer_names}}, {{customer_mailing_address}}
- Trabajo en: {{property_address}}
- Contrato: {{agreement_number}} · Número de trabajo: {{job_number}}

Esta nota de crédito corrige {{#if corrected_invoice_number_set}}la factura {{corrected_invoice_number}}, {{/if}}la factura de {{corrected_installment}} con fecha {{corrected_invoice_date}}. Esa factura queda tal como se envió. Esta nota es la corrección.

| | Monto |
|---|---|
| **Crédito** | **{{credit_amount}}** |
| Saldo antes de este crédito | {{balance_before}} |
| Saldo después de este crédito | {{balance_after}} |

**Motivo:** {{credit_reason}}

Este crédito reduce el saldo que usted debe.

{{#if refund_follows}}

Usted ha pagado más que el saldo después de este crédito. Le reembolsaremos la diferencia y le enviaremos una constancia de reembolso.
{{/if}}

Preguntas: llame al {{company_phone}} o escriba a {{company_email}}.

---

{{company_display_name}} · Nota de crédito {{memo_number}} · Contrato {{agreement_number}} · Huella digital {{document_fingerprint}} · Paquete de reglas {{rules_pack_version}}{{pending_counsel}} · Página {{page}} de {{pages}}
Las líneas marcadas como pendientes de abogado aún no han sido revisadas por un abogado.

<!-- END PRINTED DOCUMENT, PART A -->

---

<!-- BEGIN PRINTED DOCUMENT, PART B. Regular type, 11 or 12 point. -->

**{{company_display_name}}**
{{seller_name}} 
{{seller_address}}
Teléfono {{company_phone}} · Correo electrónico {{company_email}}
Licencia de contratista de la ciudad: {{city_licence_number}} · Licencia estatal de impuesto especial (excise): {{state_excise_licence_number}}

# Constancia de reembolso

- Número de constancia de reembolso: {{refund_number}}
- Fecha: {{issued_on}}
- Pagado a: {{customer_names}}, {{customer_mailing_address}}
- Trabajo en: {{property_address}}
- Contrato: {{agreement_number}} · Número de trabajo: {{job_number}}

| | |
|---|---|
| **Monto reembolsado** | **{{refund_amount}}** |
| Motivo | {{refund_reason}} |
| Cómo lo reembolsamos | {{refund_method}} |
| Fecha de envío | {{refund_sent_on}} |

{{#if cancellation_refund}}

Recibimos su cancelación el {{cancellation_received_on}}. Usted nos había pagado {{payments_received_total}} conforme al contrato.
{{#each kept_back_lines}}
- Retenido: {{amount}} por {{reason}}. El documento correspondiente está adjunto.
{{/each}}
{{#if no_kept_back}}
Devolvimos cada pago que usted hizo. No se retuvo nada.
{{/if}}
{{/if}}

Si no recibe este reembolso dentro de unos días a partir de la fecha de envío, llámenos al {{company_phone}} o escriba a {{company_email}}.

---

{{company_display_name}} · Constancia de reembolso {{refund_number}} · Contrato {{agreement_number}} · Huella digital {{document_fingerprint}} · Paquete de reglas {{rules_pack_version}}{{pending_counsel}} · Página {{page}} de {{pages}}
Las líneas marcadas como pendientes de abogado aún no han sido revisadas por un abogado.

<!-- END PRINTED DOCUMENT, PART B -->
